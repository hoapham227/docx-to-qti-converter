import type { QuizDocument, StimulusBlock } from '@/types/quiz';
import { appendQtiItem } from './qtiItemBuilder';
import { createXmlDocument, toSafeIdent } from './xmlUtils';

/**
 * Generates the Canvas QTI 1.2 assessment XML (`<questestinterop>`).
 */
export function buildQtiAssessmentXml(
  quiz: QuizDocument,
  assessmentIdent: string,
): string {
  const safeAssessmentIdent = toSafeIdent(assessmentIdent, 'quiz_assessment');
  const { doc, root } = createXmlDocument('questestinterop', {
    xmlns: 'http://www.imsglobal.org/xsd/ims_qtiasiv1p2',
    'xmlns:xsi': 'http://www.w3.org/2001/XMLSchema-instance',
    'xsi:schemaLocation':
      'http://www.imsglobal.org/xsd/ims_qtiasiv1p2 http://www.imsglobal.org/xsd/ims_qtiasiv1p2p1.xsd',
  });

  const assessment = root.ele('assessment', {
    ident: safeAssessmentIdent,
    title: quiz.title,
  });

  const qtiMeta = assessment.ele('qtimetadata');
  const attemptsField = qtiMeta.ele('qtimetadatafield');
  attemptsField.ele('fieldlabel').txt('cc_maxattempts');
  attemptsField.ele('fieldentry').txt('1');

  if (quiz.descriptionHtml) {
    assessment
      .ele('rubric', { view: 'All' })
      .ele('material')
      .ele('mattext', { texttype: 'text/html' })
      .txt(quiz.descriptionHtml);
  }

  const section = assessment.ele('section', { ident: 'root_section' });

  const stimulusMap = new Map<string, StimulusBlock>();
  for (const stim of quiz.stimuli) {
    stimulusMap.set(stim.id, stim);
  }

  for (const question of quiz.questions) {
    appendQtiItem(section, question, stimulusMap);
  }

  return doc.end({ prettyPrint: true });
}
