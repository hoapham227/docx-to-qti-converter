import path from 'node:path';
import * as cheerio from 'cheerio';
import mammoth from 'mammoth';
import type {
  ConversionWarning,
  Question,
  QuestionType,
  QuizDocument,
  QuizDocumentStats,
  StimulusBlock,
} from '@/types/quiz';
import { validateAndLoadDocx } from '@/lib/validation/docxValidator';
import { parseDirectives } from './directiveParser';
import { htmlToPlainText, sanitizeQuizHtml } from './htmlSanitizer';
import { MediaCollector } from './mediaExtractor';
import { buildQuestionFromDraft, type RawQuestionDraft } from './questionClassifier';
import { extractTrailingAnswerKeySection } from './answerResolver';
import {
  detectStimulusCue,
  finalizeStimulusBlock,
  type RawStimulusDraft,
} from './stimulusDetector';

const MONOSPACE_FONT_REGEX =
  /(consolas|courier|monaco|menlo|fira\s*code|jetbrains\s*mono|source\s*code\s*pro|lucida\s*console|cascadia|dejavu\s*sans\s*mono)/i;

const QUESTION_START_REGEX = /^\s*(?:Q(?:uestion)?\.?\s*)?(\d+)\s*[.):\-]\s+([\s\S]+)$/i;
const OPTION_LINE_REGEX = /^\s*\(?[A-Za-z]\s*[.)]\s+/;

interface DocBlock {
  html: string;
  text: string;
  tag: string;
}

interface MammothNode {
  type: string;
  styleName?: string | null;
  font?: string | null;
  children?: MammothNode[];
}

function isMonospaceFont(font?: string | null): boolean {
  return Boolean(font && MONOSPACE_FONT_REGEX.test(font));
}

function transformWordDocument(node: MammothNode): MammothNode {
  if (!node.children || node.children.length === 0) return node;

  const transformedChildren = node.children.map((child) => transformWordDocument(child));

  if (node.type === 'paragraph') {
    const runs = transformedChildren.filter((c) => c.type === 'run');
    const hasCodeStyle = Boolean(node.styleName && /^(code|source\s*code|html\s*preformatted)/i.test(node.styleName));
    const allRunsMono =
      runs.length > 0 &&
      runs.every((r) => isMonospaceFont(r.font));

    if (hasCodeStyle || allRunsMono) {
      return {
        ...node,
        styleName: 'QuizCodeBlock',
        children: transformedChildren,
      };
    }

    const updatedRuns = transformedChildren.map((child) => {
      if (child.type === 'run' && isMonospaceFont(child.font)) {
        return { ...child, styleName: 'QuizCodeChar' };
      }
      return child;
    });

    return { ...node, children: updatedRuns };
  }

  return { ...node, children: transformedChildren };
}

function extractTopLevelBlocks(html: string): DocBlock[] {
  const $ = cheerio.load(`<div id="doc-root">${html}</div>`, { xmlMode: false });
  const root = $('#doc-root');
  const blocks: DocBlock[] = [];

  const topNodes = root.children().toArray();
  const hasExplicitNumberedParagraphs = topNodes.some((el) => {
    const tag = el.tagName?.toLowerCase();
    return tag === 'p' && QUESTION_START_REGEX.test($(el).text().trim());
  });

  for (const el of topNodes) {
    const tag = (el.tagName ?? 'p').toLowerCase();
    const node = $(el);

    // Expand top-level ordered lists into numbered question blocks when Word
    // auto-numbered the questions as an <ol> instead of literal "1. " text.
    if (tag === 'ol' && !hasExplicitNumberedParagraphs) {
      let itemNumber = 0;
      node.children('li').each((_, li) => {
        itemNumber += 1;
        const liNode = $(li).clone();
        const nestedLists = liNode.children('ol, ul').toArray();
        liNode.children('ol, ul').remove();

        const stemHtml = `<p>${itemNumber}. ${(liNode.html() ?? '').trim()}</p>`;
        const stemText = `${itemNumber}. ${liNode.text().trim()}`;
        if (liNode.text().trim()) {
          blocks.push({ tag: 'p', html: stemHtml, text: stemText });
        }

        for (const nested of nestedLists) {
          const nestedHtml = $.html(nested);
          const nestedText = $(nested).text().trim();
          if (nestedText) {
            blocks.push({ tag: nested.tagName.toLowerCase(), html: nestedHtml, text: nestedText });
          }
        }
      });
      continue;
    }

    // Merge consecutive <pre> lines into one clean code block
    if (tag === 'pre' && blocks.length > 0 && blocks[blocks.length - 1].tag === 'pre') {
      const prev = blocks[blocks.length - 1];
      const codeInner = node.find('code').length ? node.find('code').html() : node.html();
      const prevInner = cheerio.load(prev.html)('pre > code').html() ?? cheerio.load(prev.html)('pre').html() ?? '';
      const mergedHtml = `<pre><code>${prevInner}\n${codeInner ?? ''}</code></pre>`;
      blocks[blocks.length - 1] = {
        tag: 'pre',
        html: mergedHtml,
        text: `${prev.text}\n${node.text()}`,
      };
      continue;
    }

    const outerHtml = $.html(el);
    const text = node.text().replace(/\u00a0/g, ' ').trim();
    const hasImg = node.find('img').length > 0;
    if (!text && !hasImg) continue;

    blocks.push({ tag, html: outerHtml, text });
  }

  return blocks;
}

/**
 * Parses a `.docx` quiz file buffer into a normalized `QuizDocument`.
 */
export async function parseDocxToQuizDocument(
  input: Buffer | Uint8Array,
  filename: string,
): Promise<QuizDocument> {
  const { buffer, warnings: validationWarnings } = await validateAndLoadDocx(input, filename);

  const mediaCollector = new MediaCollector();

  const mammothResult = await mammoth.convertToHtml(
    { buffer },
    {
      styleMap: [
        "p[style-name='QuizCodeBlock'] => pre > code:fresh",
        "p[style-name='Code'] => pre > code:fresh",
        "p[style-name='Code Block'] => pre > code:fresh",
        "p[style-name='Source Code'] => pre > code:fresh",
        "r[style-name='QuizCodeChar'] => code",
      ],
      transformDocument: (doc) => transformWordDocument(doc as unknown as MammothNode) as never,
      convertImage: mammoth.images.imgElement(async (image) => {
        const base64 = await image.read('base64');
        const asset = mediaCollector.registerImage(base64, image.contentType);
        return {
          src: asset.zipPath,
          alt: asset.altText ?? '',
        };
      }),
    },
  );

  const allBlocks = extractTopLevelBlocks(mammothResult.value);
  const warnings: ConversionWarning[] = [
    ...validationWarnings,
    ...mediaCollector.getWarnings(),
  ];

  // Build lookup map from `media/...` path to `MediaAsset.id`
  const mediaAssets = mediaCollector.getAssets();
  const mediaPathToId = new Map<string, string>();
  for (const asset of mediaAssets) {
    mediaPathToId.set(asset.zipPath, asset.id);
  }

  // Scan opening paragraphs for `@getmarked` directives
  const { directives, consumedLeadingCount } = parseDirectives(
    allBlocks.slice(0, 3).map((b) => b.text),
  );
  const workingBlocks = allBlocks.slice(consumedLeadingCount);

  // Extract trailing Answer Key / Answer Scheme section if present
  const answerKeySection = extractTrailingAnswerKeySection(workingBlocks);
  const bodyBlocks =
    answerKeySection.startBlockIndex >= 0
      ? workingBlocks.slice(0, answerKeySection.startBlockIndex)
      : workingBlocks;

  // Segment bodyBlocks into title/description, shared stimuli, and questions
  const defaultTitle = path.basename(filename, path.extname(filename)) || 'Converted Quiz';
  let inferredTitle = defaultTitle;
  const descriptionBlocks: DocBlock[] = [];
  const stimulusDrafts: RawStimulusDraft[] = [];
  const questionDrafts: RawQuestionDraft[] = [];

  let activeStimulus: RawStimulusDraft | null = null;
  let activeQuestion: RawQuestionDraft | null = null;

  for (let i = 0; i < bodyBlocks.length; i += 1) {
    const block = bodyBlocks[i];
    const isHeading = /^h[1-3]$/.test(block.tag);

    // Detect leading quiz title before any stimulus or question
    if (
      !activeQuestion &&
      !activeStimulus &&
      questionDrafts.length === 0 &&
      stimulusDrafts.length === 0 &&
      isHeading &&
      inferredTitle === defaultTitle
    ) {
      inferredTitle = block.text.trim();
      continue;
    }

    // Check for stimulus intro cue ("... to answer questions X to Y" / "next X questions")
    const stimulusCue = detectStimulusCue(block.text);
    if (stimulusCue && !OPTION_LINE_REGEX.test(block.text)) {
      if (activeQuestion) {
        questionDrafts.push(activeQuestion);
        activeQuestion = null;
      }
      if (activeStimulus) {
        stimulusDrafts.push(activeStimulus);
      }
      activeStimulus = {
        id: `stimulus_${stimulusDrafts.length + 1}`,
        blocks: [{ html: block.html, text: block.text }],
        cue: stimulusCue,
      };
      continue;
    }

    // Check for numbered question start (`1. ...`, `Q2) ...`, etc.)
    const qMatch = block.text.match(QUESTION_START_REGEX);
    const isNumberedQuestionStart =
      Boolean(qMatch) &&
      !isHeading &&
      // Guard against numbered options inside a matching/ordered-option block unless no question is active
      !(activeQuestion && activeQuestion.blocks.some((b) => /^\s*\[matching\]/i.test(b.text)));

    if (isNumberedQuestionStart && qMatch) {
      const qNum = Number.parseInt(qMatch[1], 10);

      if (activeStimulus) {
        if (activeStimulus.anchorNextQuestionNumber === undefined) {
          activeStimulus.anchorNextQuestionNumber = qNum;
        }
        stimulusDrafts.push(activeStimulus);
        activeStimulus = null;
      }

      if (activeQuestion) {
        questionDrafts.push(activeQuestion);
      }

      activeQuestion = {
        number: qNum,
        blocks: [{ html: block.html, text: block.text }],
      };
      continue;
    }

    // Append block to active stimulus, active question, or quiz description
    if (activeStimulus) {
      activeStimulus.blocks.push({ html: block.html, text: block.text });
    } else if (activeQuestion) {
      activeQuestion.blocks.push({ html: block.html, text: block.text });
    } else {
      descriptionBlocks.push(block);
    }
  }

  if (activeStimulus) {
    stimulusDrafts.push(activeStimulus);
  }
  if (activeQuestion) {
    questionDrafts.push(activeQuestion);
  }

  // Finalize stimuli and map questionNumber -> stimulusId
  const stimuli: StimulusBlock[] = stimulusDrafts.map((draft) =>
    finalizeStimulusBlock(draft, mediaPathToId, warnings),
  );

  const stimulusByQuestionNumber = new Map<number, string>();
  for (const stim of stimuli) {
    if (stim.questionRange) {
      for (let qn = stim.questionRange.start; qn <= stim.questionRange.end; qn += 1) {
        stimulusByQuestionNumber.set(qn, stim.id);
      }
    }
  }

  // Build Question objects
  const questions: Question[] = questionDrafts.map((draft) => {
    const stimulusId = stimulusByQuestionNumber.get(draft.number);
    return buildQuestionFromDraft({
      draft: { ...draft, ...(stimulusId ? { stimulusId } : {}) },
      answerKeyEntry: answerKeySection.entries.get(draft.number),
      skipMetadataExtraction: directives.skipMetadataExtraction,
      defaultPoints: directives.defaultPoints,
      mediaPathToId,
      warnings,
    });
  });

  if (questions.length === 0) {
    warnings.push({
      code: 'UNPARSED_BLOCK',
      severity: 'error',
      location: 'Document body',
      message: 'No numbered questions could be detected in this document.',
      suggestion: 'Number each question clearly (e.g., "1. Question text...") and ensure options use A., B., C., etc.',
    });
  }

  const descriptionRawHtml = descriptionBlocks.map((b) => b.html).join('\n');
  const descriptionText = htmlToPlainText(descriptionRawHtml);
  const descriptionHtml = descriptionRawHtml
    ? sanitizeQuizHtml(descriptionRawHtml, descriptionText)
    : undefined;

  const stats = computeStats(questions, stimuli, mediaAssets.length, warnings.length);

  return {
    sourceFilename: filename,
    title: inferredTitle,
    ...(descriptionHtml ? { descriptionHtml } : {}),
    directives,
    stimuli,
    questions,
    media: mediaAssets,
    warnings,
    stats,
  };
}

function computeStats(
  questions: Question[],
  stimuli: StimulusBlock[],
  mediaCount: number,
  warningCount: number,
): QuizDocumentStats {
  const byType: Partial<Record<QuestionType, number>> = {};
  let totalPoints = 0;

  for (const q of questions) {
    byType[q.type] = (byType[q.type] ?? 0) + 1;
    totalPoints += q.metadata.points ?? 1;
  }

  return {
    totalQuestions: questions.length,
    totalPoints,
    stimuliCount: stimuli.length,
    mediaCount,
    warningCount,
    byType,
  };
}
