import * as cheerio from 'cheerio';
import type {
  AnswerSpec,
  BlankAnswer,
  ConversionWarning,
  DropdownBlank,
  FormulaVariable,
  MatchingPair,
  Question,
  QuestionMetadata,
  QuestionOption,
  QuestionType,
} from '@/types/quiz';
import {
  matchInlineAnswerLine,
  parseNumericAnswerString,
  resolveChoiceOptionsFromKey,
  stripTrailingOptionAsterisk,
} from './answerResolver';
import { extractMediaPathsFromHtml, htmlToPlainText, sanitizeQuizHtml } from './htmlSanitizer';
import { extractQuestionMetadata } from './metadataParser';

const OPTION_PREFIX_REGEX = /^\s*\(?([A-Za-z]|[1-9]\d?)\s*[.)]\s+([\s\S]+)$/;
const TRUE_FALSE_PAIR_REGEX = /^(true|false|t|f)$/i;
const LIKERT_SCALE_HINTS =
  /\b(strongly\s+agree|strongly\s+disagree|somewhat\s+agree|neither\s+agree|very\s+satisfied|very\s+dissatisfied|always|never|rarely|often|frequently|neutral)\b/i;

const EXPLICIT_TYPE_TAG_REGEX =
  /^\s*\[(?:type\s*:\s*)?(true\s*\/?\s*false|t\/f|mcq|multiple\s+choice|mrq|multiple\s+response|multiple\s+answers?|cloze(?:\s+dropdown|\s+blank)?|fill[- ]in[- ]the[- ]blanks?|fib|open[- ]ended|essay|matching|likert|numeric(?:al)?|formula)\]\s*/i;

const MULTI_ANSWER_STEM_HINTS =
  /\b(select\s+all\s+that\s+apply|choose\s+all\s+that\s+apply|check\s+all\s+that\s+apply|select\s+(?:two|three|four|\d+)\b|choose\s+(?:two|three|four|\d+)\b|multiple\s+responses?)\b/i;

const BLANK_TOKEN_REGEX = /(_{4,}|\[\[blank_?\d*\]\]|\[blank(?:_\d+)?\])/gi;
const INLINE_BRACKET_DROPDOWN_REGEX = /\[([^\[\]]+\/[^\[\]]+)\]/g;
const CURLY_DROPDOWN_REGEX = /\{\{([^{}]+\|[^{}]+)\}\}/g;
const INLINE_CLOZE_ANSWER_REGEX = /\[([^\[\]]+)\]/g;

export interface RawQuestionDraft {
  number: number;
  blocks: Array<{ html: string; text: string }>;
  stimulusId?: string;
}

export interface BuildQuestionContext {
  draft: RawQuestionDraft;
  answerKeyEntry?: string;
  skipMetadataExtraction: boolean;
  defaultPoints?: number;
  mediaPathToId: Map<string, string>;
  warnings: ConversionWarning[];
}

function normalizeExplicitTypeTag(rawTag: string): QuestionType | undefined {
  const t = rawTag.toLowerCase().replace(/\s+/g, ' ').trim();
  if (/^(true\s*\/?\s*false|t\/f)$/.test(t)) return 'true_false';
  if (/^(mcq|multiple choice)$/.test(t)) return 'multiple_choice';
  if (/^(mrq|multiple response|multiple answers?)$/.test(t)) return 'multiple_response';
  if (t === 'cloze dropdown') return 'cloze_dropdown';
  if (t === 'cloze blank' || t === 'cloze') return 'cloze_blank';
  if (/^(fill[- ]in[- ]the[- ]blanks?|fib)$/.test(t)) return 'fill_in_blank';
  if (/^(open[- ]ended|essay)$/.test(t)) return 'open_ended';
  if (t === 'matching') return 'matching';
  if (t === 'likert') return 'likert';
  if (/^numeric(?:al)?$/.test(t)) return 'numeric';
  if (t === 'formula') return 'formula';
  return undefined;
}

function extractInlineOptionsFromListHtml(html: string): Array<{ html: string; text: string }> {
  const $ = cheerio.load(html);
  const items: Array<{ html: string; text: string }> = [];
  $('ol > li, ul > li').each((_, li) => {
    const innerHtml = ($(li).html() ?? '').trim();
    const text = $(li).text().trim();
    if (text) {
      items.push({ html: innerHtml, text });
    }
  });
  return items;
}

function parseDropdownsFromStem(
  stemHtml: string,
  stemText: string,
): {
  dropdowns: DropdownBlank[];
  normalizedHtml: string;
  normalizedText: string;
} | null {
  const dropdowns: DropdownBlank[] = [];
  let index = 0;

  const replacePattern = (input: string, regex: RegExp, separator: RegExp): string =>
    input.replace(regex, (_, groupContent: string) => {
      const rawChoices = groupContent
        .split(separator)
        .map((c) => c.trim())
        .filter(Boolean);
      if (rawChoices.length < 2) return _;

      index += 1;
      const blankId = `dropdown_${index}`;
      const options: QuestionOption[] = rawChoices.map((choice, optIdx) => {
        const hasAsterisk = /\*\s*$/.test(choice) || /^\*/.test(choice);
        const clean = choice.replace(/^\*|\*$/g, '').trim();
        return {
          id: `${blankId}_opt_${optIdx + 1}`,
          label: String(optIdx + 1),
          html: clean,
          text: clean,
          isCorrect: hasAsterisk,
        };
      });

      const correct = options.find((o) => o.isCorrect) ?? options[0];
      if (!options.some((o) => o.isCorrect)) {
        correct.isCorrect = true;
      }

      dropdowns.push({
        blankId,
        index,
        options,
        correctOptionId: correct.id,
      });

      return `[[${blankId}]]`;
    });

  let normalizedHtml = replacePattern(stemHtml, CURLY_DROPDOWN_REGEX, /\|/);
  let normalizedText = replacePattern(stemText, CURLY_DROPDOWN_REGEX, /\|/);

  if (dropdowns.length === 0) {
    normalizedHtml = replacePattern(normalizedHtml, INLINE_BRACKET_DROPDOWN_REGEX, /\//);
    normalizedText = replacePattern(normalizedText, INLINE_BRACKET_DROPDOWN_REGEX, /\//);
  }

  if (dropdowns.length === 0) return null;
  return { dropdowns, normalizedHtml, normalizedText };
}

/**
 * Normalizes blank placeholders in a `fill_in_blank` or `cloze_blank` stem.
 * Enforces numbered response fields of at least 4 underscores (`____(1)` / `____`)
 * whenever 3 or more blanks appear in the same item.
 */
function normalizeTextBlanks(
  stemHtml: string,
  stemText: string,
  inlineAnswer: string | null,
  answerKeyEntry: string | undefined,
): {
  blanks: BlankAnswer[];
  normalizedHtml: string;
  normalizedText: string;
  isInlineCloze: boolean;
} | null {
  const underscoreMatches = stemText.match(BLANK_TOKEN_REGEX) ?? [];
  const rawAnswerString = inlineAnswer ?? answerKeyEntry ?? '';

  // Case A: Explicit underscore / [[blank]] placeholders
  if (underscoreMatches.length > 0) {
    const totalBlanks = underscoreMatches.length;
    const useNumberedFields = totalBlanks >= 3;
    const perBlankAnswers = splitMultiBlankAnswerString(rawAnswerString, totalBlanks);

    let counter = 0;
    const blanks: BlankAnswer[] = [];

    const replaceToken = (): string => {
      counter += 1;
      const blankId = `blank_${counter}`;
      const rawAns = perBlankAnswers[counter - 1] ?? '';
      const acceptedAnswers = rawAns
        ? rawAns.split(/\s*\|\s*|\s*\/\s*/).map((s) => s.trim()).filter(Boolean)
        : [];

      blanks.push({
        blankId,
        index: counter,
        ...(useNumberedFields ? { numberedField: true } : {}),
        acceptedAnswers,
        caseSensitive: false,
      });

      return useNumberedFields ? `____(${counter})` : '____';
    };

    const normalizedHtml = stemHtml.replace(BLANK_TOKEN_REGEX, replaceToken);
    counter = 0;
    const normalizedText = stemText.replace(BLANK_TOKEN_REGEX, () => {
      counter += 1;
      return useNumberedFields ? `____(${counter})` : '____';
    });

    return {
      blanks,
      normalizedHtml,
      normalizedText,
      isInlineCloze: false,
    };
  }

  // Case B: Cloze inline bracket answers like `Water boils at [100] degrees [Celsius].`
  // Only treat as cloze if brackets don't match explicit [Type] tags and have plausible answers.
  const bracketMatches = [...stemText.matchAll(INLINE_CLOZE_ANSWER_REGEX)].filter(
    (m) => !normalizeExplicitTypeTag(m[1]),
  );

  if (bracketMatches.length > 0 && !rawAnswerString) {
    const totalBlanks = bracketMatches.length;
    const useNumberedFields = totalBlanks >= 3;
    const blanks: BlankAnswer[] = [];
    let counter = 0;

    const replacer = (full: string, inner: string): string => {
      if (normalizeExplicitTypeTag(inner)) return full;
      counter += 1;
      const blankId = `blank_${counter}`;
      const acceptedAnswers = inner
        .split(/\s*\|\s*|\s*\/\s*/)
        .map((s) => s.trim())
        .filter(Boolean);
      blanks.push({
        blankId,
        index: counter,
        ...(useNumberedFields ? { numberedField: true } : {}),
        acceptedAnswers,
        caseSensitive: false,
      });
      return useNumberedFields ? `____(${counter})` : '____';
    };

    const normalizedHtml = stemHtml.replace(INLINE_CLOZE_ANSWER_REGEX, replacer);
    counter = 0;
    const normalizedText = stemText.replace(INLINE_CLOZE_ANSWER_REGEX, replacer);

    if (blanks.length > 0) {
      return {
        blanks,
        normalizedHtml,
        normalizedText,
        isInlineCloze: true,
      };
    }
  }

  return null;
}

function splitMultiBlankAnswerString(raw: string, expectedCount: number): string[] {
  if (!raw.trim()) return [];
  if (expectedCount <= 1) return [raw.trim()];

  // Support numbered formats like "1. alpha; 2. beta" or "[1] alpha, [2] beta"
  const numberedParts = raw
    .split(/(?:;|,|\n)\s*(?=\[?\d+[.\])]\s*)/)
    .map((p) => p.replace(/^\s*\[?\d+[.\])]\s*/, '').trim())
    .filter(Boolean);

  if (numberedParts.length >= expectedCount) {
    return numberedParts;
  }

  // Otherwise split on `;` or `,`
  const parts = raw
    .split(/\s*;\s*|\s*,\s*/)
    .map((p) => p.trim())
    .filter(Boolean);

  return parts.length > 0 ? parts : [raw.trim()];
}

function parseMatchingFromBlocks(
  blocks: Array<{ html: string; text: string }>,
  inlineAnswer: string | null,
  answerKeyEntry: string | undefined,
): { pairs: MatchingPair[]; distractors: string[]; stemBlocks: Array<{ html: string; text: string }> } | null {
  const pairs: MatchingPair[] = [];
  const distractors: string[] = [];
  const stemBlocks: Array<{ html: string; text: string }> = [];

  for (const block of blocks) {
    // 1. Two-column table in matching questions
    if (block.html.includes('<table') && block.text.match(/->|=>|\|/) === null) {
      const $ = cheerio.load(block.html);
      const tablePairs: MatchingPair[] = [];
      $('tr').each((idx, tr) => {
        const cells = $(tr)
          .find('td, th')
          .map((__, c) => $(c).text().trim())
          .get();
        if (cells.length >= 2 && cells[0] && cells[1]) {
          // Skip header rows like "Term | Definition"
          if (idx === 0 && /^(term|prompt|left|column\s*a)$/i.test(cells[0])) return;
          tablePairs.push({
            id: `pair_${tablePairs.length + 1}`,
            prompt: cells[0],
            match: cells[1],
          });
        } else if (cells.length >= 2 && !cells[0] && cells[1]) {
          distractors.push(cells[1]);
        }
      });
      if (tablePairs.length >= 2) {
        pairs.push(...tablePairs);
        continue;
      }
    }

    // 2. Inline arrow / double-colon / pipe pairs: "1. Mitochondria -> Powerhouse of the cell"
    const arrowMatch = block.text.trim().match(/^(?:\d+[.)]\s*|[A-Za-z][.)]\s*)?(.+?)\s*(?:->|=>|::|\|)\s*(.+)$/);
    if (arrowMatch) {
      pairs.push({
        id: `pair_${pairs.length + 1}`,
        prompt: arrowMatch[1].trim(),
        match: arrowMatch[2].trim(),
      });
      continue;
    }

    stemBlocks.push(block);
  }

  // 3. Support "1. Term" + "A. Match" lists with `Ans: 1-B, 2-A`
  if (pairs.length === 0) {
    const rawAns = inlineAnswer ?? answerKeyEntry ?? '';
    const mapMatches = [...rawAns.matchAll(/(\d+)\s*[-=:]\s*([A-Za-z])/g)];
    if (mapMatches.length >= 2) {
      const leftMap = new Map<string, string>();
      const rightMap = new Map<string, string>();
      const remainingStem: Array<{ html: string; text: string }> = [];

      for (const block of blocks) {
        const leftM = block.text.trim().match(/^(\d+)[.)]\s+(.+)$/);
        const rightM = block.text.trim().match(/^([A-Za-z])[.)]\s+(.+)$/);
        if (leftM) {
          leftMap.set(leftM[1], leftM[2].trim());
        } else if (rightM) {
          rightMap.set(rightM[1].toUpperCase(), rightM[2].trim());
        } else {
          remainingStem.push(block);
        }
      }

      if (leftMap.size >= 2 && rightMap.size >= 2) {
        const usedRight = new Set<string>();
        for (const m of mapMatches) {
          const leftKey = m[1];
          const rightKey = m[2].toUpperCase();
          const prompt = leftMap.get(leftKey);
          const match = rightMap.get(rightKey);
          if (prompt && match) {
            usedRight.add(rightKey);
            pairs.push({ id: `pair_${pairs.length + 1}`, prompt, match });
          }
        }
        for (const [k, v] of rightMap.entries()) {
          if (!usedRight.has(k)) distractors.push(v);
        }
        if (pairs.length >= 2) {
          return { pairs, distractors, stemBlocks: remainingStem };
        }
      }
    }
  }

  if (pairs.length >= 2) {
    return { pairs, distractors, stemBlocks };
  }
  return null;
}

function parseFormulaSpec(
  blocks: Array<{ html: string; text: string }>,
  inlineAnswer: string | null,
  answerKeyEntry: string | undefined,
): Extract<AnswerSpec, { kind: 'formula' }> | null {
  const combined = [...blocks.map((b) => b.text), inlineAnswer ?? '', answerKeyEntry ?? ''].join('\n');
  const formulaMatch = combined.match(/(?:formula|expr(?:ession)?)\s*[:=]\s*([^\n;]+)/i);
  const rawExpr = formulaMatch?.[1]?.trim() ?? inlineAnswer?.replace(/^=\s*/, '').trim();

  if (!rawExpr) return null;

  // Variable specifications like `x=[1..10]`, `x: 1..10`, `x in [1, 10]`
  const variables: FormulaVariable[] = [];
  const varRegex = /\b([a-zA-Z][a-zA-Z0-9_]*)\s*(?:=|:|\bin\b)\s*\[?\s*(-?\d+(?:\.\d+)?)\s*(?:\.\.|to|-|,)\s*(-?\d+(?:\.\d+)?)\s*\]?/gi;
  for (const m of combined.matchAll(varRegex)) {
    const name = m[1];
    if (/^(formula|expr|expression|tol|tolerance|decimals?)$/i.test(name)) continue;
    const min = Number.parseFloat(m[2]);
    const max = Number.parseFloat(m[3]);
    if (Number.isFinite(min) && Number.isFinite(max) && max >= min) {
      variables.push({ name, min, max, decimals: 0 });
    }
  }

  // Fallback: infer variable tokens inside `[x]` or `{x}` in prompt
  if (variables.length === 0) {
    const tokenMatches = [...combined.matchAll(/\[([a-zA-Z][a-zA-Z0-9_]*)\]|\{([a-zA-Z][a-zA-Z0-9_]*)\}/g)];
    const seen = new Set<string>();
    for (const m of tokenMatches) {
      const name = (m[1] ?? m[2]).trim();
      if (!seen.has(name)) {
        seen.add(name);
        variables.push({ name, min: 1, max: 10, decimals: 0 });
      }
    }
  }

  if (variables.length === 0 && !formulaMatch) {
    return null;
  }

  const tolMatch = combined.match(/(?:tol(?:erance)?|±|\+-)\s*[:=]?\s*(\d+(?:\.\d+)?)\s*(%)?/i);
  const decMatch = combined.match(/decimals?\s*[:=]\s*(\d+)/i);

  return {
    kind: 'formula',
    expression: rawExpr,
    variables,
    ...(tolMatch
      ? {
          tolerance: Number.parseFloat(tolMatch[1]),
          toleranceType: tolMatch[2] === '%' ? 'percent' : 'absolute',
        }
      : { tolerance: 0, toleranceType: 'absolute' }),
    ...(decMatch ? { decimals: Number.parseInt(decMatch[1], 10) } : { decimals: 2 }),
  };
}

/**
 * Converts a segmented `RawQuestionDraft` into a fully typed `Question`,
 * resolving metadata, formatting, options, blanks, type classification, and answer key.
 */
export function buildQuestionFromDraft(ctx: BuildQuestionContext): Question {
  const { draft, answerKeyEntry, skipMetadataExtraction, defaultPoints, mediaPathToId, warnings } =
    ctx;

  // 1. Extract trailing metadata (`Key: Value`) unless directive skips it.
  const { metadata, remainingBlocks } = extractQuestionMetadata(draft.blocks, {
    skipMetadataExtraction,
    defaultPoints,
  });

  // 2. Separate any inline answer line (`Ans: ...` / `Answer: ...`).
  let inlineAnswer: string | null = null;
  const contentBlocks: Array<{ html: string; text: string }> = [];

  for (const block of remainingBlocks) {
    const ans = matchInlineAnswerLine(block.text);
    if (ans !== null) {
      inlineAnswer = ans;
    } else {
      contentBlocks.push(block);
    }
  }

  // Strip leading question number from the very first block (e.g. "1. ", "Q1) ")
  if (contentBlocks.length > 0) {
    const first = contentBlocks[0];
    const strippedText = first.text.replace(/^\s*(?:Q(?:uestion)?\.?\s*)?\d+\s*[.):\-]\s*/i, '');
    const strippedHtml = first.html.replace(
      /^(\s*(?:<[^>]+>)*)\s*(?:Q(?:uestion)?\.?\s*)?\d+\s*[.):\-]\s*/i,
      '$1',
    );
    contentBlocks[0] = { html: strippedHtml, text: strippedText };
  }

  // Check for explicit `[Type]` prefix in the first block
  let explicitType: QuestionType | undefined;
  if (contentBlocks.length > 0) {
    const tagMatch = contentBlocks[0].text.match(EXPLICIT_TYPE_TAG_REGEX);
    if (tagMatch) {
      explicitType = normalizeExplicitTypeTag(tagMatch[1]);
      contentBlocks[0] = {
        text: contentBlocks[0].text.replace(EXPLICIT_TYPE_TAG_REGEX, '').trim(),
        html: contentBlocks[0].html.replace(
          new RegExp(`(\\[(?:type\\s*:\\s*)?${escapeRegex(tagMatch[1])}\\])\\s*`, 'i'),
          '',
        ),
      };
    }
  }

  // Check metadata `Type:` if provided
  if (!explicitType && metadata.custom.Type) {
    explicitType = normalizeExplicitTypeTag(metadata.custom.Type);
  }

  const effectiveAnswerRaw = inlineAnswer ?? answerKeyEntry ?? '';
  let answerSource: Question['answerSource'] = inlineAnswer
    ? 'inline_answer_line'
    : answerKeyEntry
      ? 'answer_key_section'
      : 'none';

  // 3. Try Matching structure first if explicit or matching cues detected
  if (
    explicitType === 'matching' ||
    contentBlocks.some((b) => /\s(?:->|=>|::)\s/.test(b.text))
  ) {
    const matching = parseMatchingFromBlocks(contentBlocks, inlineAnswer, answerKeyEntry);
    if (matching) {
      return finalizeQuestion({
        draft,
        type: 'matching',
        stemBlocks: matching.stemBlocks.length > 0 ? matching.stemBlocks : [contentBlocks[0]],
        options: [],
        answer: {
          kind: 'matching',
          pairs: matching.pairs,
          ...(matching.distractors.length > 0 ? { distractors: matching.distractors } : {}),
        },
        metadata,
        mediaPathToId,
        answerSource: matching.pairs.length > 0 ? (inlineAnswer ? 'inline_answer_line' : answerKeyEntry ? 'answer_key_section' : 'inline_asterisk') : 'none',
      });
    }
  }

  // 4. Separate choice options from stem blocks (either `A. ...` paragraphs or trailing `ol/ul`)
  const stemBlocks: Array<{ html: string; text: string }> = [];
  let options: QuestionOption[] = [];
  let foundOptionStart = false;

  for (let i = 0; i < contentBlocks.length; i += 1) {
    const block = contentBlocks[i];
    const lines = block.text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);

    // Check if the block is an HTML <ol>/<ul> representing choices (only after stem exists)
    if (
      i > 0 &&
      /^\s*<(?:ol|ul)\b/i.test(block.html) &&
      !block.html.includes('<pre')
    ) {
      const listItems = extractInlineOptionsFromListHtml(block.html);
      if (listItems.length >= 2) {
        foundOptionStart = true;
        listItems.forEach((li, idx) => {
          const { html, text, hasAsterisk } = stripTrailingOptionAsterisk(li.html, li.text);
          const label = String.fromCharCode(65 + idx);
          options.push({
            id: `opt_${label.toLowerCase()}`,
            label,
            html: sanitizeQuizHtml(html, text),
            text,
            isCorrect: hasAsterisk,
          });
        });
        continue;
      }
    }

    // Check single-line option (`A. ...`, `B) ...`)
    const singleOptMatch = lines.length === 1 ? block.text.match(OPTION_PREFIX_REGEX) : null;
    if (singleOptMatch && (i > 0 || foundOptionStart)) {
      foundOptionStart = true;
      const label = singleOptMatch[1];
      const rawOptHtml = block.html.replace(
        /^\s*(?:<[^>]+>)*\s*\(?[A-Za-z1-9]\d?\s*[.)]\s+/i,
        '',
      );
      const { html, text, hasAsterisk } = stripTrailingOptionAsterisk(rawOptHtml, singleOptMatch[2]);
      options.push({
        id: `opt_${options.length + 1}`,
        label: label.toUpperCase(),
        html: sanitizeQuizHtml(html, text),
        text,
        isCorrect: hasAsterisk,
      });
      continue;
    }

    // Check multi-line paragraph containing multiple options (`A. ... \n B. ...`)
    if (i > 0 && lines.length >= 2 && lines.every((l) => OPTION_PREFIX_REGEX.test(l))) {
      foundOptionStart = true;
      for (const l of lines) {
        const m = l.match(OPTION_PREFIX_REGEX);
        if (!m) continue;
        const { html, text, hasAsterisk } = stripTrailingOptionAsterisk(m[2], m[2]);
        options.push({
          id: `opt_${options.length + 1}`,
          label: m[1].toUpperCase(),
          html: sanitizeQuizHtml(html, text),
          text,
          isCorrect: hasAsterisk,
        });
      }
      continue;
    }

    if (!foundOptionStart) {
      stemBlocks.push(block);
    } else {
      // Trailing explanatory paragraph after options? Keep on stem only if no options were parsed;
      // otherwise append as feedback/note or keep in stem.
      stemBlocks.push(block);
    }
  }

  // Synthesize True/False options if explicit or answer is True/False with no options
  if (
    options.length === 0 &&
    (explicitType === 'true_false' || TRUE_FALSE_PAIR_REGEX.test(effectiveAnswerRaw.trim()))
  ) {
    options = [
      { id: 'opt_true', label: 'A', html: 'True', text: 'True', isCorrect: false },
      { id: 'opt_false', label: 'B', html: 'False', text: 'False', isCorrect: false },
    ];
  }

  // 5. Resolve choice-based questions (MCQ, MRQ, True/False, Likert)
  if (options.length >= 2) {
    const hasInlineAsterisk = options.some((o) => o.isCorrect);
    if (hasInlineAsterisk) {
      answerSource = 'inline_asterisk';
    } else if (effectiveAnswerRaw) {
      const resolved = resolveChoiceOptionsFromKey(options, effectiveAnswerRaw);
      options = resolved.options;
    }

    const correctOptions = options.filter((o) => o.isCorrect);
    const stemPlain = stemBlocks.map((b) => b.text).join(' ');

    // Likert detection
    const isLikert =
      explicitType === 'likert' ||
      (!hasInlineAsterisk &&
        !effectiveAnswerRaw &&
        options.length >= 4 &&
        options.some((o) => LIKERT_SCALE_HINTS.test(o.text)));

    if (isLikert) {
      return finalizeQuestion({
        draft,
        type: 'likert',
        stemBlocks,
        options,
        answer: {
          kind: 'likert',
          scaleLabels: options.map((o) => o.text),
        },
        metadata,
        mediaPathToId,
        answerSource: 'none',
      });
    }

    // True/False detection
    const isTrueFalse =
      explicitType === 'true_false' ||
      (options.length === 2 &&
        options.every((o) => TRUE_FALSE_PAIR_REGEX.test(o.text.trim())));

    if (isTrueFalse) {
      if (correctOptions.length === 0) {
        warnings.push({
          code: 'MISSING_ANSWER_KEY',
          severity: 'warning',
          questionNumber: draft.number,
          location: `Question ${draft.number}`,
          message: `No correct answer found for True/False Question ${draft.number}.`,
          suggestion: 'Add an asterisk (*) next to True/False or provide an Answer Key entry.',
        });
      }
      return finalizeQuestion({
        draft,
        type: 'true_false',
        stemBlocks,
        options,
        answer:
          correctOptions.length >= 1
            ? { kind: 'single_choice', correctOptionId: correctOptions[0].id }
            : { kind: 'unresolved', reason: 'No True/False answer marked.' },
        metadata,
        mediaPathToId,
        answerSource,
      });
    }

    // Multiple Response vs Multiple Choice
    const isMultipleResponse =
      explicitType === 'multiple_response' ||
      correctOptions.length > 1 ||
      MULTI_ANSWER_STEM_HINTS.test(stemPlain);

    if (correctOptions.length === 0) {
      warnings.push({
        code: 'MISSING_ANSWER_KEY',
        severity: 'warning',
        questionNumber: draft.number,
        location: `Question ${draft.number}`,
        message: `No correct choice marked for Question ${draft.number}.`,
        suggestion: 'Mark the correct option(s) with a trailing asterisk (*) or add an Answer Key.',
      });
    }

    return finalizeQuestion({
      draft,
      type: isMultipleResponse ? 'multiple_response' : 'multiple_choice',
      stemBlocks,
      options,
      answer:
        correctOptions.length === 0
          ? { kind: 'unresolved', reason: 'No correct option marked.' }
          : isMultipleResponse
            ? { kind: 'multiple_choice', correctOptionIds: correctOptions.map((o) => o.id) }
            : { kind: 'single_choice', correctOptionId: correctOptions[0].id },
      metadata,
      mediaPathToId,
      answerSource,
    });
  }

  // 6. Cloze Dropdown (`[opt1 / opt2* / opt3]` or `{{opt1|opt2*|opt3}}`)
  const combinedRawHtml = stemBlocks.map((b) => b.html).join('\n');
  const combinedRawText = stemBlocks.map((b) => b.text).join('\n');
  const dropdownResult = parseDropdownsFromStem(combinedRawHtml, combinedRawText);
  if (dropdownResult || explicitType === 'cloze_dropdown') {
    if (dropdownResult) {
      return finalizeQuestion({
        draft,
        type: 'cloze_dropdown',
        stemBlocks: [{ html: dropdownResult.normalizedHtml, text: dropdownResult.normalizedText }],
        options: [],
        answer: { kind: 'dropdown_blanks', dropdowns: dropdownResult.dropdowns },
        metadata,
        mediaPathToId,
        answerSource: 'inline_asterisk',
      });
    }
  }

  // 7. Formula Question
  if (
    explicitType === 'formula' ||
    /\bformula\s*[:=]/i.test(combinedRawText) ||
    /\bformula\s*[:=]/i.test(effectiveAnswerRaw)
  ) {
    const formula = parseFormulaSpec(stemBlocks, inlineAnswer, answerKeyEntry);
    if (formula) {
      if (formula.variables.length === 0) {
        warnings.push({
          code: 'FORMULA_SYNTAX_APPROXIMATED',
          severity: 'warning',
          questionNumber: draft.number,
          location: `Question ${draft.number}`,
          message: `Formula Question ${draft.number} has no explicit variable bounds; verify generated ranges in Canvas.`,
          suggestion: 'Specify variable ranges like "x=[1..10]" in the question or metadata.',
        });
      }
      const formulaStemBlocks = stemBlocks.filter(
        (b) => !/^\s*(?:formula|expr(?:ession)?)\s*[:=]/i.test(b.text.trim()),
      );
      return finalizeQuestion({
        draft,
        type: 'formula',
        stemBlocks: formulaStemBlocks.length > 0 ? formulaStemBlocks : stemBlocks,
        options: [],
        answer: formula,
        metadata,
        mediaPathToId,
        answerSource: answerSource === 'none' ? 'inline_answer_line' : answerSource,
      });
    }
  }

  // 8. Cloze Blank / Fill-in-the-Blanks (`____` or `[inline_blank]`)
  const blankResult = normalizeTextBlanks(
    combinedRawHtml,
    combinedRawText,
    inlineAnswer,
    answerKeyEntry,
  );
  if (
    blankResult ||
    explicitType === 'fill_in_blank' ||
    explicitType === 'cloze_blank'
  ) {
    const blanks = blankResult?.blanks ?? [
      {
        blankId: 'blank_1',
        index: 1,
        acceptedAnswers: effectiveAnswerRaw ? [effectiveAnswerRaw] : [],
        caseSensitive: false,
      },
    ];

    const hasMissingBlankAnswers = blanks.some((b) => b.acceptedAnswers.length === 0);
    if (hasMissingBlankAnswers) {
      warnings.push({
        code: 'MISSING_ANSWER_KEY',
        severity: 'warning',
        questionNumber: draft.number,
        location: `Question ${draft.number}`,
        message: `Fill-in-the-blank Question ${draft.number} is missing accepted answer text.`,
        suggestion: 'Add an "Ans: ..." line or include answers in the trailing Answer Key.',
      });
    }

    const qType: QuestionType =
      explicitType === 'cloze_blank' || blankResult?.isInlineCloze
        ? 'cloze_blank'
        : 'fill_in_blank';

    return finalizeQuestion({
      draft,
      type: qType,
      stemBlocks: blankResult
        ? [{ html: blankResult.normalizedHtml, text: blankResult.normalizedText }]
        : stemBlocks,
      options: [],
      answer: { kind: 'text_blanks', blanks },
      metadata,
      mediaPathToId,
      answerSource: blankResult?.isInlineCloze ? 'inline_asterisk' : answerSource,
    });
  }

  // 9. Numeric Response (including `±` or `+-` tolerances)
  if (effectiveAnswerRaw) {
    const numericSpec = parseNumericAnswerString(effectiveAnswerRaw);
    if (numericSpec && (explicitType === 'numeric' || numericSpec.tolerance !== 0 || numericSpec.range || /^\s*[-+\d.,±\s%]+$/.test(effectiveAnswerRaw))) {
      return finalizeQuestion({
        draft,
        type: 'numeric',
        stemBlocks,
        options: [],
        answer: numericSpec,
        metadata,
        mediaPathToId,
        answerSource,
      });
    }
  }

  // 10. Fallback: Open-Ended / Essay
  return finalizeQuestion({
    draft,
    type: explicitType ?? 'open_ended',
    stemBlocks,
    options: [],
    answer: {
      kind: 'open_ended',
      ...(effectiveAnswerRaw ? { sampleAnswerHtml: effectiveAnswerRaw } : {}),
    },
    metadata,
    mediaPathToId,
    answerSource,
  });
}

function finalizeQuestion(input: {
  draft: RawQuestionDraft;
  type: QuestionType;
  stemBlocks: Array<{ html: string; text: string }>;
  options: QuestionOption[];
  answer: AnswerSpec;
  metadata: QuestionMetadata;
  mediaPathToId: Map<string, string>;
  answerSource: Question['answerSource'];
}): Question {
  const rawHtml = input.stemBlocks.map((b) => b.html).join('\n');
  const promptText = htmlToPlainText(rawHtml);
  const promptHtml = sanitizeQuizHtml(rawHtml, promptText);

  const mediaIds = new Set<string>();
  for (const path of extractMediaPathsFromHtml(promptHtml)) {
    const id = input.mediaPathToId.get(path);
    if (id) mediaIds.add(id);
  }
  for (const opt of input.options) {
    for (const path of extractMediaPathsFromHtml(opt.html)) {
      const id = input.mediaPathToId.get(path);
      if (id) mediaIds.add(id);
    }
  }

  return {
    id: `q_${input.draft.number}`,
    number: input.draft.number,
    type: input.type,
    title: `Question ${input.draft.number}`,
    promptHtml,
    promptText,
    ...(input.draft.stimulusId ? { stimulusId: input.draft.stimulusId } : {}),
    options: input.options,
    answer: input.answer,
    metadata: input.metadata,
    mediaIds: [...mediaIds],
    answerSource: input.answerSource,
  };
}

function escapeRegex(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
