import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { parseDocxToQuizDocument } from '@/lib/parser/docxParser';
import { packageQuizToQtiZip } from '@/lib/qti/qtiPackager';
import { buildSyntheticDocxBuffer } from './fixtures/docxBuilder';

const SAMPLE_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

describe('packageQuizToQtiZip', () => {
  it('generates imsmanifest.xml, QTI 1.2 assessment XML, and media/ files inside a valid .zip', async () => {
    const docxBuffer = await buildSyntheticDocxBuffer({
      images: [
        {
          relId: 'rId10',
          filename: 'graph.png',
          mimeType: 'image/png',
          base64: SAMPLE_PNG_BASE64,
        },
      ],
      paragraphs: [
        { text: 'Physics Mini Quiz', heading: 'Heading1' },
        { text: '1. Identify the velocity from the image below.' },
        { imageRelId: 'rId10' },
        { text: 'A. 5 m/s *' },
        { text: 'B. 10 m/s' },
        { text: 'Points: 3' },
        { text: 'Feedback: Check the slope of the line.' },
        { text: '2. Compute 10 / 2 with tolerance.' },
        { text: 'Ans: 5 ± 0.1' },
      ],
    });

    const quiz = await parseDocxToQuizDocument(docxBuffer, 'physics.docx');
    const result = await packageQuizToQtiZip(quiz);

    const outZip = await JSZip.loadAsync(result.zipBuffer);
    expect(outZip.file('imsmanifest.xml')).not.toBeNull();
    expect(outZip.file(result.assessmentXmlPath)).not.toBeNull();
    expect(outZip.file('media/image_001.png')).not.toBeNull();

    const manifest = await outZip.file('imsmanifest.xml')!.async('text');
    expect(manifest).toContain('imsqti_xmlv1p2');
    expect(manifest).toContain(`href="${result.assessmentXmlPath}"`);
    expect(manifest).toContain('href="media/image_001.png"');

    const assessment = await outZip.file(result.assessmentXmlPath)!.async('text');
    expect(assessment).toContain('<questestinterop');
    expect(assessment).toContain('<fieldentry>multiple_choice_question</fieldentry>');
    expect(assessment).toContain('<fieldentry>numerical_question</fieldentry>');
    expect(assessment).toContain('<fieldentry>3</fieldentry>');
    expect(assessment).toContain('media/image_001.png');
    expect(assessment).toContain('<vargte respident="response1">4.9</vargte>');
    expect(assessment).toContain('<varlte respident="response1">5.1</varlte>');
    expect(assessment).toContain('general_fb');
  });
});
