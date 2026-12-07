import JSZip from 'jszip';
import type { ConversionWarning } from '@/types/quiz';

export type DocxValidationErrorCode =
  | 'EMPTY_FILE'
  | 'FILE_TOO_LARGE'
  | 'MHT_FILE_DETECTED'
  | 'INVALID_EXTENSION'
  | 'INVALID_DOCX';

export class DocxValidationError extends Error {
  readonly code: DocxValidationErrorCode;
  readonly suggestion: string;

  constructor(code: DocxValidationErrorCode, message: string, suggestion: string) {
    super(message);
    this.name = 'DocxValidationError';
    this.code = code;
    this.suggestion = suggestion;
  }
}

export interface ValidatedDocx {
  buffer: Buffer;
  zip: JSZip;
  documentXml: string;
  warnings: ConversionWarning[];
}

const MAX_DOCX_BYTES = 50 * 1024 * 1024; // 50 MB

const MHT_OR_HTML_MARKERS = [
  'MIME-Version:',
  'Content-Type: multipart/related',
  'Content-Location:',
  '<!DOCTYPE html',
  '<html',
  '<HTML',
  'From: <Saved by',
];

function looksLikeMhtOrHtml(buffer: Buffer): boolean {
  // Check both UTF-8 and UTF-16LE decoded prefixes for MHT/HTML headers.
  const prefixUtf8 = buffer.subarray(0, Math.min(buffer.length, 4096)).toString('utf8');
  const prefixUtf16 = buffer.subarray(0, Math.min(buffer.length, 4096)).toString('utf16le');

  for (const marker of MHT_OR_HTML_MARKERS) {
    if (prefixUtf8.includes(marker) || prefixUtf16.includes(marker)) {
      return true;
    }
  }
  return false;
}

function hasZipSignature(buffer: Buffer): boolean {
  return buffer.length >= 4 && buffer[0] === 0x50 && buffer[1] === 0x4b;
}

/**
 * Inspects raw `word/document.xml` (and rels) for charts, drawing shapes, SmartArt,
 * and native Word / MathType equations that need user review or screenshot fallback.
 */
async function scanRawWordObjects(zip: JSZip, documentXml: string): Promise<ConversionWarning[]> {
  const warnings: ConversionWarning[] = [];

  // 1. Native Word Charts (<c:chart .../> or chart relationships)
  const hasChartXml = /<c:chart\b/i.test(documentXml) ||
    Object.keys(zip.files).some((name) => /^word\/charts\/chart\d+\.xml$/i.test(name));
  if (hasChartXml) {
    warnings.push({
      code: 'CHART_OR_SHAPE_DETECTED',
      severity: 'warning',
      location: 'Document body (DrawingML chart)',
      message:
        'Embedded Word chart detected. Native Word charts cannot be exported directly into Canvas QTI 1.2.',
      suggestion:
        'Take a screenshot of the chart (PNG/JPG) and paste it into the Word document as a standard picture.',
    });
  }

  // 2. Shapes, Textboxes, SmartArt, legacy VML drawings
  const hasShapesOrTextboxes =
    /<wps:wsp\b|<w:txbxContent\b|<dgm:relIds\b|<v:shape\b|<v:textbox\b/i.test(documentXml);
  if (hasShapesOrTextboxes) {
    warnings.push({
      code: 'CHART_OR_SHAPE_DETECTED',
      severity: 'warning',
      location: 'Document body (Word shapes / textboxes / SmartArt)',
      message:
        'Word drawing shapes, SmartArt, or floating textboxes were detected. Text inside shapes or diagram layouts may be omitted or flattened.',
      suggestion:
        'Convert complex diagrams or labeled shapes into a screenshot image, or move textbox text into regular paragraphs.',
    });
  }

  // 3. OMML Equations (<m:oMath>) or OLE / MathType objects (<w:object>, DSMT4)
  const hasOmml = /<m:oMath(?:Para)?\b/i.test(documentXml);
  const hasOleEquation =
    /<w:object\b/i.test(documentXml) &&
    /(Equation\.DSMT4|Equation\.3|MathType)/i.test(documentXml);

  if (hasOmml || hasOleEquation) {
    warnings.push({
      code: 'MATHTYPE_OR_EQUATION_CAVEAT',
      severity: 'warning',
      location: 'Document equations',
      message: hasOleEquation
        ? 'MathType / OLE equation object detected. Embedded OLE equations often export only as low-res previews or are skipped.'
        : 'Native Word equation (OMML) detected. Complex fractions, matrices, or symbols may not convert cleanly to plain HTML.',
      suggestion:
        'Verify rendered math in the preview; for complex formulas, use Canvas LaTeX delimiters (\\(...\\)) or insert crisp PNG screenshots.',
    });
  }

  // 4. Unsupported media formats (e.g. .wmf / .emf vector metafiles)
  const unsupportedMedia = Object.keys(zip.files).filter((name) =>
    /^word\/media\/.+\.(wmf|emf|tiff?)$/i.test(name),
  );
  if (unsupportedMedia.length > 0) {
    warnings.push({
      code: 'UNSUPPORTED_MEDIA_FORMAT',
      severity: 'warning',
      location: unsupportedMedia.join(', '),
      message: `Unsupported Word media format detected (${unsupportedMedia.map((f) => f.split('/').pop()).join(', ')}). Web browsers and Canvas QTI do not render WMF/EMF/TIFF reliably.`,
      suggestion: 'Convert WMF/EMF/TIFF graphics to PNG or JPEG before importing into Canvas.',
    });
  }

  return warnings;
}

/**
 * Validates that an uploaded buffer is a genuine OOXML `.docx` archive,
 * explicitly rejecting MHT/HTML-disguised `.docx` files with actionable guidance.
 */
export async function validateAndLoadDocx(
  input: Buffer | Uint8Array,
  filename: string,
): Promise<ValidatedDocx> {
  const buffer = Buffer.isBuffer(input) ? input : Buffer.from(input);

  if (buffer.length === 0) {
    throw new DocxValidationError(
      'EMPTY_FILE',
      'The uploaded file is empty.',
      'Please choose a non-empty .docx quiz file.',
    );
  }

  if (buffer.length > MAX_DOCX_BYTES) {
    throw new DocxValidationError(
      'FILE_TOO_LARGE',
      `File exceeds the ${MAX_DOCX_BYTES / (1024 * 1024)} MB limit.`,
      'Reduce embedded image sizes or split the quiz into smaller .docx files.',
    );
  }

  if (looksLikeMhtOrHtml(buffer)) {
    throw new DocxValidationError(
      'MHT_FILE_DETECTED',
      `"${filename}" appears to be an MHT/HTML file saved with a .docx extension, not a standard Word OOXML document.`,
      'Open this file in Microsoft Word, choose File > Save As, and select "Word Document (*.docx)" before uploading again.',
    );
  }

  if (!hasZipSignature(buffer)) {
    throw new DocxValidationError(
      'INVALID_DOCX',
      `"${filename}" is not a valid .docx archive (missing ZIP header).`,
      'Make sure the file is a standard Word (.docx) file rather than legacy .doc, RTF, or PDF.',
    );
  }

  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(buffer);
  } catch {
    throw new DocxValidationError(
      'INVALID_DOCX',
      `"${filename}" could not be opened as a valid ZIP/OOXML package.`,
      'Re-save the document in Microsoft Word or Google Docs as a standard .docx file.',
    );
  }

  const documentEntry = zip.file('word/document.xml');
  if (!documentEntry) {
    throw new DocxValidationError(
      'INVALID_DOCX',
      `"${filename}" is a ZIP archive, but it is missing "word/document.xml".`,
      'Ensure you uploaded a genuine Microsoft Word .docx file.',
    );
  }

  const documentXml = await documentEntry.async('text');
  const warnings = await scanRawWordObjects(zip, documentXml);

  return {
    buffer,
    zip,
    documentXml,
    warnings,
  };
}
