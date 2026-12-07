import { describe, expect, it } from 'vitest';
import { DocxValidationError, validateAndLoadDocx } from '@/lib/validation/docxValidator';
import { buildSyntheticDocxBuffer } from './fixtures/docxBuilder';

describe('validateAndLoadDocx', () => {
  it('rejects empty buffers', async () => {
    await expect(validateAndLoadDocx(Buffer.alloc(0), 'empty.docx')).rejects.toMatchObject({
      code: 'EMPTY_FILE',
    });
  });

  it('rejects MHT-saved HTML files disguised as .docx with Save As guidance', async () => {
    const mhtContent = Buffer.from(
      'MIME-Version: 1.0\r\nContent-Type: multipart/related; boundary="----=_NextPart"\r\n<html><body>Quiz</body></html>',
      'utf8',
    );

    try {
      await validateAndLoadDocx(mhtContent, 'exported-from-web.docx');
      expect.unreachable('Expected MHT file to be rejected');
    } catch (err) {
      expect(err).toBeInstanceOf(DocxValidationError);
      const valErr = err as DocxValidationError;
      expect(valErr.code).toBe('MHT_FILE_DETECTED');
      expect(valErr.suggestion).toMatch(/Save As/i);
      expect(valErr.suggestion).toMatch(/\.docx/i);
    }
  });

  it('flags Word charts, shapes, and OMML equations as actionable warnings', async () => {
    const buffer = await buildSyntheticDocxBuffer({
      paragraphs: [
        { text: '1. Interpret the chart below.' },
        { rawInnerXml: '<w:r><c:chart r:id="rIdChart"/></w:r>' },
        { rawInnerXml: '<w:r><wps:wsp><wps:txbx/></wps:wsp></w:r>' },
        { rawInnerXml: '<m:oMathPara><m:oMath><m:r><m:t>x^2</m:t></m:r></m:oMath></m:oMathPara>' },
      ],
      extraFiles: {
        'word/charts/chart1.xml': '<c:chartSpace/>',
      },
    });

    const validated = await validateAndLoadDocx(buffer, 'charts-and-math.docx');
    const codes = validated.warnings.map((w) => w.code);
    expect(codes).toContain('CHART_OR_SHAPE_DETECTED');
    expect(codes).toContain('MATHTYPE_OR_EQUATION_CAVEAT');
  });
});
