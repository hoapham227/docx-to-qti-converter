import * as cheerio from 'cheerio';

const MEANINGFUL_EMPHASIS_WORDS = new Set([
  'NOT',
  'EXCEPT',
  'LEAST',
  'MOST',
  'BEST',
  'WORST',
  'TRUE',
  'FALSE',
  'ONLY',
  'ALWAYS',
  'NEVER',
  'MUST',
  'INCORRECT',
  'CORRECT',
  'ALL',
  'NONE',
]);

const FORMATTING_REFERENCE_PATTERN =
  /\b(bold(?:ed)?|italic(?:s|ized)?|underlin(?:e|ed)|highlighted|shaded|in\s+red|capitalized)\b/i;

/**
 * Strips unnecessary `<b>`/`<strong>`, `<i>`/`<em>`, and `<u>` tags while
 * preserving formatting inside `<code>`/`<pre>`, `<sup>`/`<sub>`, semantic
 * emphasis tokens (e.g. NOT / EXCEPT), or formatting explicitly referenced by
 * the question context.
 */
export function sanitizeQuizHtml(rawHtml: string, contextText?: string): string {
  if (!rawHtml.trim()) return '';

  const $ = cheerio.load(`<div id="root">${rawHtml}</div>`, { xmlMode: false });
  const root = $('#root');

  const fullText = (contextText ?? root.text()).trim();
  const promptMentionsFormatting = FORMATTING_REFERENCE_PATTERN.test(fullText);

  // Remove empty formatting wrappers first.
  root.find('strong, b, em, i, u, span').each((_, el) => {
    const node = $(el);
    if (!node.text().trim() && node.find('img, br').length === 0) {
      node.remove();
    }
  });

  // Unwrap span tags that carry no semantic meaning.
  root.find('span').each((_, el) => {
    const node = $(el);
    if (node.closest('pre, code').length > 0) return;
    node.replaceWith(node.contents());
  });

  // Evaluate bold / italic / underline tags from innermost to outermost.
  const tags = root.find('strong, b, em, i, u').toArray().reverse();
  for (const el of tags) {
    const node = $(el);
    if (node.closest('pre, code').length > 0) continue;

    const innerText = node.text().replace(/\s+/g, ' ').trim();
    if (!innerText) {
      node.replaceWith(node.contents());
      continue;
    }

    // If the prompt explicitly refers to bold/italic/underlined text, preserve
    // targeted inline spans (unless the tag wraps virtually the entire block).
    const coverageRatio = fullText.length > 0 ? innerText.length / fullText.length : 1;
    const isWholeBlockFormatting = coverageRatio >= 0.72;

    if (isWholeBlockFormatting) {
      node.replaceWith(node.contents());
      continue;
    }

    const isNegationOrCueWord = MEANINGFUL_EMPHASIS_WORDS.has(innerText.toUpperCase());
    const isShortInlineCue = innerText.split(/\s+/).length <= 5;

    if (promptMentionsFormatting || isNegationOrCueWord) {
      // Keep meaningful inline emphasis; normalize <b> -> <strong>, <i> -> <em>.
      const tagName = el.tagName.toLowerCase();
      if (tagName === 'b') {
        node.replaceWith(`<strong>${node.html() ?? ''}</strong>`);
      } else if (tagName === 'i') {
        node.replaceWith(`<em>${node.html() ?? ''}</em>`);
      } else {
        // Keep <strong>, <em>, <u>
      }
      continue;
    }

    // Preserve short italic titles/terms in <em> only if they look like a specific
    // foreign/scientific/title phrase; strip arbitrary bold/underline noise.
    const tagName = el.tagName.toLowerCase();
    if ((tagName === 'i' || tagName === 'em') && isShortInlineCue && innerText.length >= 3) {
      if (tagName === 'i') {
        node.replaceWith(`<em>${node.html() ?? ''}</em>`);
      }
      continue;
    }

    node.replaceWith(node.contents());
  }

  // Collapse adjacent whitespace inside regular paragraphs (not pre/code).
  return (root.html() ?? '').trim();
}

/** Extracts plain text from an HTML snippet while collapsing excess whitespace. */
export function htmlToPlainText(html: string): string {
  if (!html) return '';
  const $ = cheerio.load(`<div id="root">${html}</div>`);
  $('#root br').replaceWith('\n');
  $('#root p, #root li, #root tr, #root div').each((_, el) => {
    $(el).append('\n');
  });
  return $('#root')
    .text()
    .replace(/\u00a0/g, ' ')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** Collects `media/...` image IDs/paths referenced inside an HTML fragment. */
export function extractMediaPathsFromHtml(html: string): string[] {
  if (!html) return [];
  const $ = cheerio.load(html);
  const paths = new Set<string>();
  $('img').each((_, el) => {
    const src = $(el).attr('src');
    if (src && src.startsWith('media/')) {
      paths.add(src);
    }
  });
  return [...paths];
}
