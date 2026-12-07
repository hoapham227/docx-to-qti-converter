import * as cheerio from 'cheerio';
import type { AnswerSpec, QuestionOption } from '@/types/quiz';

export interface ParsedAnswerKeySection {
  /** Map of 1-based question number -> raw answer text from trailing Answer Key/Scheme. */
  entries: Map<number, string>;
  /** Index of the block where the Answer Key / Answer Scheme section starts (-1 if none). */
  startBlockIndex: number;
}

const ANSWER_KEY_HEADING_REGEX =
  /^\s*(?:answer\s+(?:key|scheme|sheet|guide)|marking\s+scheme|solutions?)\s*[:\-—]?\s*$/i;

const INLINE_ANSWER_LINE_REGEX =
  /^\s*(?:ans(?:wer)?|correct\s+answer|correct\s+option|key|solution)\s*[:\-]\s*(.+)$/i;

const NUMBERED_KEY_ENTRY_REGEX =
  /^\s*(?:Q\.?\s*)?(\d+)\s*[.):\-]\s*(.+)$/i;

/**
 * Scans document blocks from the bottom (or heading) to locate a trailing
 * `Answer Scheme` / `Answer Key` section and extract `questionNumber -> rawAnswer`.
 */
export function extractTrailingAnswerKeySection(
  blocks: Array<{ html: string; text: string }>,
): ParsedAnswerKeySection {
  const entries = new Map<number, string>();
  let headingIndex = -1;

  for (let i = 0; i < blocks.length; i += 1) {
    const trimmed = blocks[i].text.trim();
    if (ANSWER_KEY_HEADING_REGEX.test(trimmed)) {
      headingIndex = i;
    }
  }

  if (headingIndex === -1) {
    return { entries, startBlockIndex: -1 };
  }

  for (let i = headingIndex + 1; i < blocks.length; i += 1) {
    const rawText = blocks[i].text.trim();
    if (!rawText) continue;

    // Support multiple entries separated by newlines inside a single Word paragraph or table.
    const lines = rawText.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    for (const line of lines) {
      const m = line.match(NUMBERED_KEY_ENTRY_REGEX);
      if (m) {
        const qNum = Number.parseInt(m[1], 10);
        const ans = m[2].trim();
        if (Number.isFinite(qNum) && ans) {
          entries.set(qNum, ans);
        }
      }
    }

    // Also parse 2-column answer key tables (`<td>1</td><td>B</td>`).
    if (blocks[i].html.includes('<table')) {
      const $ = cheerio.load(blocks[i].html);
      $('tr').each((_, tr) => {
        const cells = $(tr)
          .find('th, td')
          .map((__, td) => $(td).text().trim())
          .get();
        if (cells.length >= 2) {
          const numMatch = cells[0].match(/^(\d+)[.)]?$/);
          if (numMatch && cells[1]) {
            const qNum = Number.parseInt(numMatch[1], 10);
            if (Number.isFinite(qNum)) {
              entries.set(qNum, cells[1]);
            }
          }
        }
      });
    }
  }

  return { entries, startBlockIndex: headingIndex };
}

/**
 * Checks if a line is an inline answer line (`Ans: ...` / `Answer: ...`)
 * and returns the extracted answer value, or null.
 */
export function matchInlineAnswerLine(text: string): string | null {
  const m = text.trim().match(INLINE_ANSWER_LINE_REGEX);
  return m ? m[1].trim() : null;
}

/**
 * Strips a trailing inline asterisk (`*`) immediately to the right of an option
 * (e.g. `A. Paris *`, `Paris*`) and reports whether the option was marked correct.
 */
export function stripTrailingOptionAsterisk(
  html: string,
  text: string,
): { html: string; text: string; hasAsterisk: boolean } {
  const trimmedText = text.trim();
  const hasTrailingAsterisk = /\*\s*$/.test(trimmedText);
  if (!hasTrailingAsterisk) {
    return { html, text, hasAsterisk: false };
  }

  const cleanedText = trimmedText.replace(/\s*\*\s*$/, '').trim();
  // Remove the trailing `*` from HTML text nodes without breaking tags.
  const cleanedHtml = html.replace(/\s*\*(?=(?:\s|<\/(?:p|li|strong|em|b|i|u|span)>)*$)/i, '').trim();

  return {
    html: cleanedHtml,
    text: cleanedText,
    hasAsterisk: true,
  };
}

/**
 * Parses a numeric answer string supporting exact values, `±` / `+-` tolerances,
 * percentage tolerances (`12 ± 5%`), or ranges (`10 to 15`, `10..15`).
 */
export function parseNumericAnswerString(raw: string): Extract<AnswerSpec, { kind: 'numeric' }> | null {
  const cleaned = raw.trim().replace(/,/g, '');

  // Pattern: value ± tolerance(%)  OR  value +- tolerance(%)
  const tolMatch = cleaned.match(
    /^([+-]?\d+(?:\.\d+)?)\s*(?:±|\+\/-|\+-)\s*(\d+(?:\.\d+)?)\s*(%)?$/,
  );
  if (tolMatch) {
    const value = Number.parseFloat(tolMatch[1]);
    const tolerance = Number.parseFloat(tolMatch[2]);
    if (Number.isFinite(value) && Number.isFinite(tolerance)) {
      return {
        kind: 'numeric',
        value,
        tolerance,
        toleranceType: tolMatch[3] === '%' ? 'percent' : 'absolute',
      };
    }
  }

  // Pattern: explicit range `10..15` or `10 to 15` or `[10, 15]`
  const rangeMatch = cleaned.match(
    /^\[?\s*([+-]?\d+(?:\.\d+)?)\s*(?:\.\.|to|-|–)\s*([+-]?\d+(?:\.\d+)?)\s*\]?$/i,
  );
  if (rangeMatch && !cleaned.startsWith('-')) {
    const min = Number.parseFloat(rangeMatch[1]);
    const max = Number.parseFloat(rangeMatch[2]);
    if (Number.isFinite(min) && Number.isFinite(max) && max >= min) {
      const mid = (min + max) / 2;
      const half = (max - min) / 2;
      return {
        kind: 'numeric',
        value: Number(mid.toFixed(6)),
        tolerance: Number(half.toFixed(6)),
        toleranceType: 'absolute',
        range: { min, max },
      };
    }
  }

  // Pattern: plain number
  const singleMatch = cleaned.match(/^([+-]?\d+(?:\.\d+)?)$/);
  if (singleMatch) {
    const value = Number.parseFloat(singleMatch[1]);
    if (Number.isFinite(value)) {
      return {
        kind: 'numeric',
        value,
        tolerance: 0,
        toleranceType: 'absolute',
      };
    }
  }

  return null;
}

/**
 * Matches an answer string like `"B"`, `"A, C"`, `"True"`, or exact option text
 * against a list of `QuestionOption` items and marks `isCorrect`.
 */
export function resolveChoiceOptionsFromKey(
  options: QuestionOption[],
  rawAnswerKey: string,
): { matchedOptionIds: string[]; options: QuestionOption[] } {
  const tokens = rawAnswerKey
    .split(/[,;&]+|\band\b/i)
    .map((t) => t.trim())
    .filter(Boolean);

  const matchedIds: string[] = [];
  const updated = options.map((opt) => ({ ...opt }));

  for (const token of tokens) {
    const normalizedToken = token.replace(/[.)]$/, '').trim().toUpperCase();

    const found = updated.find((opt) => {
      if (opt.label && opt.label.toUpperCase() === normalizedToken) return true;
      if (opt.text.trim().toUpperCase() === normalizedToken) return true;
      // Handle T/F shorthand
      if (normalizedToken === 'T' && opt.text.trim().toUpperCase() === 'TRUE') return true;
      if (normalizedToken === 'F' && opt.text.trim().toUpperCase() === 'FALSE') return true;
      return false;
    });

    if (found) {
      found.isCorrect = true;
      if (!matchedIds.includes(found.id)) {
        matchedIds.push(found.id);
      }
    }
  }

  return { matchedOptionIds: matchedIds, options: updated };
}
