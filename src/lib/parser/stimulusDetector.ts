import type { ConversionWarning, StimulusBlock } from '@/types/quiz';
import { extractMediaPathsFromHtml, htmlToPlainText, sanitizeQuizHtml } from './htmlSanitizer';

export interface StimulusRangeMatch {
  start?: number;
  end?: number;
  nextCount?: number;
  matchedPhrase: string;
}

const RANGE_PATTERNS: RegExp[] = [
  // "... to answer questions 3 to 6" / "questions 3-6" / "questions 3 through 6" / "Q3 to Q6"
  /\b(?:to\s+answer|for|refer\s+to\s+.*?for|base\s+your\s+answers?\s+.*?on)\s+(?:questions?|qs?|items?)\s*#?\s*(\d+)\s*(?:to|through|thru|-|–|—|and)\s*#?\s*(\d+)\b/i,
  /\b(?:questions?|qs?|items?)\s*#?\s*(\d+)\s*(?:to|through|thru|-|–|—)\s*#?\s*(\d+)\s*(?:refer\s+to|are\s+based\s+on|use)\b/i,
  // "Questions 3–6:" at start of stimulus intro
  /^\s*(?:questions?|qs?)\s*#?\s*(\d+)\s*(?:to|through|thru|-|–|—)\s*#?\s*(\d+)\s*[:.]?/i,
];

const NEXT_N_PATTERNS: RegExp[] = [
  // "... to answer the next 3 questions" / "for the following 4 questions"
  /\b(?:to\s+answer|for|refer\s+to\s+.*?for)\s+(?:the\s+)?(?:next|following)\s+(\d+|two|three|four|five|six|seven|eight|nine|ten)\s+(?:questions?|items?)\b/i,
  /\b(?:the\s+)?(?:next|following)\s+(\d+|two|three|four|five|six|seven|eight|nine|ten)\s+(?:questions?|items?)\s+(?:refer\s+to|are\s+based\s+on)\b/i,
];

const WORD_NUMBERS: Record<string, number> = {
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
};

function parseCountToken(token: string): number | undefined {
  const lower = token.toLowerCase();
  if (lower in WORD_NUMBERS) return WORD_NUMBERS[lower];
  const n = Number.parseInt(lower, 10);
  return Number.isFinite(n) && n > 0 ? n : undefined;
}

/**
 * Detects whether a text block introduces a shared stimulus targeting either
 * an explicit question range (`X to Y`) or a relative count (`next X questions`).
 */
export function detectStimulusCue(text: string): StimulusRangeMatch | null {
  const normalized = text.replace(/\s+/g, ' ').trim();
  if (!normalized) return null;

  for (const regex of RANGE_PATTERNS) {
    const m = normalized.match(regex);
    if (m) {
      const start = Number.parseInt(m[1], 10);
      const end = Number.parseInt(m[2], 10);
      if (Number.isFinite(start) && Number.isFinite(end) && end >= start) {
        return { start, end, matchedPhrase: m[0].trim() };
      }
    }
  }

  for (const regex of NEXT_N_PATTERNS) {
    const m = normalized.match(regex);
    if (m) {
      const nextCount = parseCountToken(m[1]);
      if (nextCount !== undefined) {
        return { nextCount, matchedPhrase: m[0].trim() };
      }
    }
  }

  return null;
}

export interface RawStimulusDraft {
  id: string;
  title?: string;
  blocks: Array<{ html: string; text: string }>;
  cue: StimulusRangeMatch;
  /** 1-based question number that immediately follows this stimulus block, if known. */
  anchorNextQuestionNumber?: number;
}

/**
 * Materializes a collected stimulus draft into a `StimulusBlock` with resolved
 * 1-based `questionRange` and linked `mediaIds`.
 */
export function finalizeStimulusBlock(
  draft: RawStimulusDraft,
  mediaPathToId: Map<string, string>,
  warnings: ConversionWarning[],
): StimulusBlock {
  const rawHtml = draft.blocks.map((b) => b.html).join('\n');
  const contentText = htmlToPlainText(rawHtml);
  const contentHtml = sanitizeQuizHtml(rawHtml, contentText);
  const mediaPaths = extractMediaPathsFromHtml(contentHtml);
  const mediaIds = mediaPaths
    .map((p) => mediaPathToId.get(p))
    .filter((id): id is string => Boolean(id));

  let start = draft.cue.start;
  let end = draft.cue.end;

  if (start === undefined && draft.cue.nextCount !== undefined) {
    const anchor = draft.anchorNextQuestionNumber;
    if (anchor !== undefined) {
      start = anchor;
      end = anchor + draft.cue.nextCount - 1;
    } else {
      warnings.push({
        code: 'AMBIGUOUS_STIMULUS_RANGE',
        severity: 'warning',
        location: draft.id,
        message: `Stimulus cue "${draft.cue.matchedPhrase}" could not be anchored to a following numbered question.`,
        suggestion: 'Ensure numbered questions immediately follow the shared passage or specify explicit question numbers (e.g., "questions 3 to 5").',
      });
    }
  }

  return {
    id: draft.id,
    ...(draft.title ? { title: draft.title } : {}),
    contentHtml,
    contentText,
    mediaIds,
    ...(start !== undefined && end !== undefined
      ? {
          questionRange: {
            start,
            end,
            matchedPhrase: draft.cue.matchedPhrase,
          },
        }
      : {}),
  };
}
