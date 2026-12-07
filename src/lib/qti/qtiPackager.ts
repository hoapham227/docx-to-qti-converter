import JSZip from 'jszip';
import type { QuizDocument } from '@/types/quiz';
import { buildImsManifestXml } from './imsManifestBuilder';
import { buildQtiAssessmentXml } from './qtiAssessmentBuilder';
import { toSafeIdent } from './xmlUtils';

export interface PackagedQtiResult {
  zipBuffer: Buffer;
  outputFilename: string;
  assessmentXmlPath: string;
  manifestXml: string;
  assessmentXml: string;
}

/**
 * Packages a `QuizDocument` into a Canvas-compatible QTI 1.2 `.zip` archive
 * containing `imsmanifest.xml`, `<assessment>.xml`, and `media/*` assets.
 */
export async function packageQuizToQtiZip(
  quiz: QuizDocument,
): Promise<PackagedQtiResult> {
  const baseSlug = toSafeIdent(
    quiz.title.toLowerCase().replace(/\s+/g, '_'),
    'quiz_export',
  );
  const assessmentIdent = `${baseSlug}_assessment`;
  const manifestIdent = `${baseSlug}_manifest`;
  const assessmentXmlPath = `${assessmentIdent}/${assessmentIdent}.xml`;

  const assessmentXml = buildQtiAssessmentXml(quiz, assessmentIdent);
  const manifestXml = buildImsManifestXml(
    quiz,
    manifestIdent,
    assessmentIdent,
    assessmentXmlPath,
  );

  const zip = new JSZip();
  zip.file('imsmanifest.xml', manifestXml);
  zip.file(assessmentXmlPath, assessmentXml);

  for (const asset of quiz.media) {
    zip.file(asset.zipPath, asset.dataBase64, { base64: true });
  }

  const zipBuffer = await zip.generateAsync({
    type: 'nodebuffer',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
  });

  return {
    zipBuffer,
    outputFilename: `${baseSlug}_qti12.zip`,
    assessmentXmlPath,
    manifestXml,
    assessmentXml,
  };
}
