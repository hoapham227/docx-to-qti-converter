import JSZip from 'jszip';

export interface SyntheticParagraph {
  text?: string;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  font?: string;
  heading?: 'Heading1' | 'Heading2';
  rawInnerXml?: string;
  imageRelId?: string;
}

export interface SyntheticDocxOptions {
  paragraphs: SyntheticParagraph[];
  images?: Array<{
    relId: string;
    filename: string;
    mimeType: string;
    base64: string;
  }>;
  extraFiles?: Record<string, string>;
}

function escapeXmlText(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Generates a valid `.docx` OOXML ZIP buffer for testing Mammoth parsing,
 * raw XML warnings (charts/shapes/OMML), media extraction, and QTI packaging.
 */
export async function buildSyntheticDocxBuffer(
  options: SyntheticDocxOptions,
): Promise<Buffer> {
  const zip = new JSZip();

  const imageExts = new Set(
    (options.images ?? []).map((img) => img.filename.split('.').pop()?.toLowerCase() ?? 'png'),
  );
  const mediaDefaults = [...imageExts]
    .map((ext) => {
      const mime =
        ext === 'jpg' || ext === 'jpeg'
          ? 'image/jpeg'
          : ext === 'gif'
            ? 'image/gif'
            : 'image/png';
      return `<Default Extension="${ext}" ContentType="${mime}"/>`;
    })
    .join('');

  zip.file(
    '[Content_Types].xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  ${mediaDefaults}
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
</Types>`,
  );

  zip.file(
    '_rels/.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`,
  );

  const imageRels = (options.images ?? [])
    .map(
      (img) =>
        `<Relationship Id="${img.relId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/${img.filename}"/>`,
    )
    .join('\n  ');

  zip.file(
    'word/_rels/document.xml.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  ${imageRels}
</Relationships>`,
  );

  const bodyXml = options.paragraphs
    .map((p) => {
      if (p.rawInnerXml) {
        return `<w:p>${p.rawInnerXml}</w:p>`;
      }
      const pStyle = p.heading ? `<w:pPr><w:pStyle w:val="${p.heading}"/></w:pPr>` : '';

      if (p.imageRelId) {
        return `<w:p>${pStyle}<w:r><w:drawing><wp:inline xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"><wp:extent cx="952500" cy="952500"/><wp:docPr id="1" name="Picture 1"/><a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="0" name="pic.png"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${p.imageRelId}" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"/></pic:blipFill><pic:spPr/></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>`;
      }

      const rPrParts: string[] = [];
      if (p.bold) rPrParts.push('<w:b/>');
      if (p.italic) rPrParts.push('<w:i/>');
      if (p.underline) rPrParts.push('<w:u w:val="single"/>');
      if (p.font) rPrParts.push(`<w:rFonts w:ascii="${escapeXmlText(p.font)}" w:hAnsi="${escapeXmlText(p.font)}"/>`);
      const rPr = rPrParts.length > 0 ? `<w:rPr>${rPrParts.join('')}</w:rPr>` : '';

      return `<w:p>${pStyle}<w:r>${rPr}<w:t xml:space="preserve">${escapeXmlText(p.text ?? '')}</w:t></w:r></w:p>`;
    })
    .join('\n');

  zip.file(
    'word/document.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document
  xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"
  xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"
  xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math"
  xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart"
  xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape">
  <w:body>
    ${bodyXml}
    <w:sectPr/>
  </w:body>
</w:document>`,
  );

  for (const img of options.images ?? []) {
    zip.file(`word/media/${img.filename}`, img.base64, { base64: true });
  }

  for (const [filePath, content] of Object.entries(options.extraFiles ?? {})) {
    zip.file(filePath, content);
  }

  return zip.generateAsync({ type: 'nodebuffer' });
}
