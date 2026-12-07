import type { QuizDocument } from '@/types/quiz';
import { createXmlDocument, toSafeIdent } from './xmlUtils';

/**
 * Generates `imsmanifest.xml` declaring the QTI 1.2 assessment resource and
 * all extracted `media/*` asset files.
 */
export function buildImsManifestXml(
  quiz: QuizDocument,
  manifestIdent: string,
  assessmentIdent: string,
  assessmentXmlPath: string,
): string {
  const safeManifestId = toSafeIdent(manifestIdent, 'manifest_quiz');
  const safeAssessmentId = toSafeIdent(assessmentIdent, 'assessment_quiz');

  const { doc, root } = createXmlDocument('manifest', {
    identifier: safeManifestId,
    xmlns: 'http://www.imsglobal.org/xsd/imscp_v1p1',
    'xmlns:imsmd': 'http://www.imsglobal.org/xsd/imsmd_v1p2',
    'xmlns:xsi': 'http://www.w3.org/2001/XMLSchema-instance',
    'xsi:schemaLocation':
      'http://www.imsglobal.org/xsd/imscp_v1p1 http://www.imsglobal.org/xsd/imscp_v1p1.xsd http://www.imsglobal.org/xsd/imsmd_v1p2 http://www.imsglobal.org/xsd/imsmd_v1p2.xsd',
  });

  const metadata = root.ele('metadata');
  metadata.ele('schema').txt('IMS Content');
  metadata.ele('schemaversion').txt('1.1.3');

  const lom = metadata.ele('imsmd:lom').ele('imsmd:general');
  lom.ele('imsmd:title').ele('imsmd:string').txt(quiz.title);

  root.ele('organizations');

  const resources = root.ele('resources');
  const assessmentRes = resources.ele('resource', {
    identifier: safeAssessmentId,
    type: 'imsqti_xmlv1p2',
    href: assessmentXmlPath,
  });
  assessmentRes.ele('file', { href: assessmentXmlPath });

  for (const asset of quiz.media) {
    assessmentRes.ele('file', { href: asset.zipPath });
  }

  return doc.end({ prettyPrint: true });
}
