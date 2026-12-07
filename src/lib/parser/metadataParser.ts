import type { QuestionMetadata } from '@/types/quiz';

/**
 * Known quiz metadata keys (`Key: Value`) that appear at the end of questions.
 * Also supports arbitrary `WordKey: Value` pairs when `skipMetadataExtraction` is false,
 * while avoiding false positives on normal sentences with colons.
 */
const KNOWN_METADATA_KEYS = new Set([
  'points',
  'pts',
  'point',
  'bloom',
  'blooms',
  'bloom_level',
  'difficulty',
  'diff',
  'topic',
  'subject',
  'unit',
  'standard',
  'dok',
  'feedback',
  'explanation',
  'rationale',
  'tags',
  'tag',
  'category',
  'objective',
  'learning_objective',
  'lo',
  'type',
]);

const KEY_VALUE_LINE_REGEX = /^([A-Za-z][A-Za-z0-9 _-]{1,28})\s*:\s*(.+)$/;

export interface MetadataExtractionResult {
  metadata: QuestionMetadata;
  /** Remaining lines/blocks after stripping extracted trailing metadata lines. */
  remainingBlocks: Array<{ html: string; text: string }>;
}

/**
 * Parses trailing `Key: Value` metadata lines from a question's block list.
 * When `skipMetadataExtraction` is true, metadata lines are preserved inside the
 * question body and recorded in `metadata.preservedLines`, except `Points`/`Pts`
 * can still optionally inform scoring if explicitly isolated? Wait: per spec:
 * "Scan the first paragraph for `@getmarked skip metadata extraction`. When present,
 * keep metadata tags (such as DOK) inside the question body instead of stripping them."
 */
export function extractQuestionMetadata(
  blocks: Array<{ html: string; text: string }>,
  options: { skipMetadataExtraction: boolean; defaultPoints?: number },
): MetadataExtractionResult {
  const metadata: QuestionMetadata = {
    points: options.defaultPoints,
    custom: {},
  };

  if (blocks.length === 0) {
    return { metadata, remainingBlocks: blocks };
  }

  if (options.skipMetadataExtraction) {
    const preservedLines: string[] = [];
    for (const block of blocks) {
      const trimmed = block.text.trim();
      const match = trimmed.match(KEY_VALUE_LINE_REGEX);
      if (match) {
        const normalizedKey = match[1].trim().toLowerCase().replace(/\s+/g, '_');
        if (KNOWN_METADATA_KEYS.has(normalizedKey)) {
          preservedLines.push(trimmed);
        }
      }
    }
    if (preservedLines.length > 0) {
      metadata.preservedLines = preservedLines;
    }
    return { metadata, remainingBlocks: blocks };
  }

  const remaining = [...blocks];
  const extractedReversed: Array<{ key: string; rawKey: string; value: string; html: string }> = [];

  // Walk backwards from the end of the question blocks to strip trailing metadata tags.
  while (remaining.length > 1) {
    const last = remaining[remaining.length - 1];
    const trimmed = last.text.trim();
    if (!trimmed) {
      remaining.pop();
      continue;
    }

    // Do not consume answer lines (`Ans:` / `Answer:`) or formula definitions (`Formula:`) as metadata here.
    if (/^(ans(?:wer)?|correct(?:\s+answer)?|key|formula|expr(?:ession)?)\s*:/i.test(trimmed)) {
      break;
    }

    const match = trimmed.match(KEY_VALUE_LINE_REGEX);
    if (!match) {
      break;
    }

    const rawKey = match[1].trim();
    const normalizedKey = rawKey.toLowerCase().replace(/[\s-]+/g, '_');
    const value = match[2].trim();

    // Accept known metadata keys or single-word TitleCase keys (<= 2 words)
    const wordCount = rawKey.split(/\s+/).length;
    const isLikelyMetadataKey =
      KNOWN_METADATA_KEYS.has(normalizedKey) || (wordCount <= 2 && /^[A-Za-z][A-Za-z0-9 _-]+$/.test(rawKey));

    if (!isLikelyMetadataKey) {
      break;
    }

    extractedReversed.push({
      key: normalizedKey,
      rawKey,
      value,
      html: last.html,
    });
    remaining.pop();
  }

  for (const item of extractedReversed.reverse()) {
    switch (item.key) {
      case 'points':
      case 'pts':
      case 'point': {
        const num = Number.parseFloat(item.value.replace(/[^\d.]/g, ''));
        if (Number.isFinite(num) && num >= 0) {
          metadata.points = num;
        }
        break;
      }
      case 'bloom':
      case 'blooms':
      case 'bloom_level':
        metadata.bloom = item.value;
        break;
      case 'difficulty':
      case 'diff':
        metadata.difficulty = item.value;
        break;
      case 'topic':
      case 'subject':
        metadata.topic = item.value;
        break;
      case 'dok':
        metadata.dok = item.value;
        break;
      case 'feedback':
        metadata.feedbackHtml = stripLeadingKeyFromHtml(item.html, item.rawKey);
        break;
      case 'explanation':
      case 'rationale':
        metadata.explanationHtml = stripLeadingKeyFromHtml(item.html, item.rawKey);
        break;
      default:
        metadata.custom[item.rawKey] = item.value;
        break;
    }
  }

  return { metadata, remainingBlocks: remaining };
}

function stripLeadingKeyFromHtml(html: string, rawKey: string): string {
  const escaped = rawKey.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return html.replace(new RegExp(`(<[^>]+>)*\\s*${escaped}\\s*:\\s*`, 'i'), '$1').trim();
}
