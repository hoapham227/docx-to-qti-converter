import type { Directives } from '@/types/quiz';

const SKIP_METADATA_REGEX = /@getmarked\s+skip\s+metadata\s+extraction/i;
const DEFAULT_POINTS_REGEX = /@getmarked\s+default\s+points?\s*[:=]?\s*(\d+(?:\.\d+)?)/i;

export interface DirectiveScanResult {
  directives: Directives;
  /** Number of leading text blocks consumed entirely by directive commands. */
  consumedLeadingCount: number;
}

/**
 * Scans the opening paragraphs of a quiz document for `@getmarked` directives.
 * Spec: `@getmarked skip metadata extraction` in the first paragraph keeps
 * `Key: Value` tags (such as `DOK:`) inside the question body instead of stripping them.
 */
export function parseDirectives(leadingTexts: string[]): DirectiveScanResult {
  const directives: Directives = {
    skipMetadataExtraction: false,
    rawDirectives: [],
  };

  let consumedLeadingCount = 0;

  for (let i = 0; i < Math.min(leadingTexts.length, 3); i += 1) {
    const line = leadingTexts[i].trim();
    if (!line) {
      if (i === consumedLeadingCount) consumedLeadingCount += 1;
      continue;
    }

    // Spec highlights checking the first paragraph for `@getmarked skip metadata extraction`.
    const hasDirectiveToken = /@getmarked\b/i.test(line);
    if (!hasDirectiveToken) {
      break;
    }

    directives.rawDirectives.push(line);

    if (SKIP_METADATA_REGEX.test(line)) {
      directives.skipMetadataExtraction = true;
    }

    const ptsMatch = line.match(DEFAULT_POINTS_REGEX);
    if (ptsMatch) {
      const parsed = Number.parseFloat(ptsMatch[1]);
      if (Number.isFinite(parsed) && parsed > 0) {
        directives.defaultPoints = parsed;
      }
    }

    // If the paragraph is purely directive text, omit it from quiz description/questions.
    const remainder = line
      .replace(SKIP_METADATA_REGEX, '')
      .replace(DEFAULT_POINTS_REGEX, '')
      .trim();
    if (!remainder && i === consumedLeadingCount) {
      consumedLeadingCount += 1;
    }
  }

  return { directives, consumedLeadingCount };
}
