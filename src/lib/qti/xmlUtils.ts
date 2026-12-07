import { create } from 'xmlbuilder2';

/**
 * Escapes XML special characters for safe embedding in text nodes or attributes.
 */
export function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/**
 * Sanitizes an identifier so it is a valid XML NCName (`[A-Za-z_][A-Za-z0-9._-]*`).
 */
export function toSafeIdent(raw: string, fallback = 'id'): string {
  const cleaned = raw.replace(/[^A-Za-z0-9._-]/g, '_');
  if (!cleaned) return fallback;
  return /^[A-Za-z_]/.test(cleaned) ? cleaned : `id_${cleaned}`;
}

/**
 * Creates an `xmlbuilder2` XML document with UTF-8 XML declaration and clean formatting.
 */
export function createXmlDocument(rootName: string, attrs?: Record<string, string>) {
  const doc = create({ version: '1.0', encoding: 'UTF-8' });
  const root = doc.ele(rootName, attrs);
  return { doc, root };
}
