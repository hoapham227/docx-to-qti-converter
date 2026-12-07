import type { XMLBuilder } from 'xmlbuilder2/lib/interfaces';
import type {
  Question,
  QuestionMetadata,
  QuestionType,
  StimulusBlock,
} from '@/types/quiz';
import { toSafeIdent } from './xmlUtils';

const CANVAS_QUESTION_TYPE_MAP: Record<QuestionType, string> = {
  true_false: 'true_false_question',
  multiple_choice: 'multiple_choice_question',
  multiple_response: 'multiple_answers_question',
  cloze_blank: 'fill_in_multiple_blanks_question',
  cloze_dropdown: 'multiple_dropdowns_question',
  fill_in_blank: 'short_answer_question',
  open_ended: 'essay_question',
  matching: 'matching_question',
  likert: 'multiple_choice_question',
  numeric: 'numerical_question',
  formula: 'calculated_question',
};

function resolveCanvasQuestionType(question: Question): string {
  if (
    question.type === 'fill_in_blank' &&
    question.answer.kind === 'text_blanks' &&
    question.answer.blanks.length > 1
  ) {
    return 'fill_in_multiple_blanks_question';
  }
  return CANVAS_QUESTION_TYPE_MAP[question.type];
}

function addQtiMetadataField(
  parent: XMLBuilder,
  label: string,
  entry: string,
): void {
  const field = parent.ele('qtimetadatafield');
  field.ele('fieldlabel').txt(label);
  field.ele('fieldentry').txt(entry);
}

function appendItemMetadata(
  itemEle: XMLBuilder,
  question: Question,
  canvasType: string,
): void {
  const meta = itemEle.ele('itemmetadata').ele('qtimetadata');
  const points = question.type === 'likert' ? 0 : (question.metadata.points ?? 1);

  addQtiMetadataField(meta, 'question_type', canvasType);
  addQtiMetadataField(meta, 'points_possible', String(points));

  const m: QuestionMetadata = question.metadata;
  if (m.bloom) addQtiMetadataField(meta, 'bloom', m.bloom);
  if (m.difficulty) addQtiMetadataField(meta, 'difficulty', m.difficulty);
  if (m.topic) addQtiMetadataField(meta, 'topic', m.topic);
  if (m.dok) addQtiMetadataField(meta, 'dok', m.dok);
  if (question.type === 'likert') {
    addQtiMetadataField(meta, 'assessment_question_type', 'survey');
  }
  for (const [k, v] of Object.entries(m.custom)) {
    addQtiMetadataField(meta, k, v);
  }
}

function buildStemHtml(
  question: Question,
  stimulusMap: Map<string, StimulusBlock>,
): string {
  let stem = question.promptHtml;

  // Convert internal placeholders to Canvas QTI token syntax `[blank_1]` / `[dropdown_1]`
  if (
    (question.type === 'cloze_blank' ||
      (question.type === 'fill_in_blank' &&
        question.answer.kind === 'text_blanks' &&
        question.answer.blanks.length > 1)) &&
    question.answer.kind === 'text_blanks'
  ) {
    let idx = 0;
    stem = stem.replace(/____(?:\(\d+\))?/g, () => {
      idx += 1;
      const blank = question.answer.kind === 'text_blanks' ? question.answer.blanks[idx - 1] : undefined;
      return `[${blank?.blankId ?? `blank_${idx}`}]`;
    });
  }

  if (question.type === 'cloze_dropdown') {
    stem = stem.replace(/\[\[(dropdown_\d+)\]\]/g, '[$1]');
  }

  if (question.stimulusId) {
    const stim = stimulusMap.get(question.stimulusId);
    if (stim) {
      return `<div class="quiz-stimulus">${stim.contentHtml}</div><hr />${stem}`;
    }
  }

  return stem;
}

/**
 * Appends a single Canvas QTI 1.2 `<item>` element to the parent `<section>`.
 */
export function appendQtiItem(
  sectionEle: XMLBuilder,
  question: Question,
  stimulusMap: Map<string, StimulusBlock>,
): void {
  const itemIdent = toSafeIdent(question.id, `q_${question.number}`);
  const canvasType = resolveCanvasQuestionType(question);

  const itemEle = sectionEle.ele('item', {
    ident: itemIdent,
    title: question.title || `Question ${question.number}`,
  });

  appendItemMetadata(itemEle, question, canvasType);

  const presentation = itemEle.ele('presentation');
  const stemHtml = buildStemHtml(question, stimulusMap);
  presentation
    .ele('material')
    .ele('mattext', { texttype: 'text/html' })
    .txt(stemHtml);

  const resprocessing = itemEle.ele('resprocessing');
  const outcomes = resprocessing.ele('outcomes');
  outcomes.ele('decvar', {
    maxvalue: '100',
    minvalue: '0',
    varname: 'SCORE',
    vartype: 'Decimal',
  });

  // --- Branch by AnswerSpec / Canvas Type ---
  if (
    question.answer.kind === 'single_choice' ||
    question.answer.kind === 'likert' ||
    (question.answer.kind === 'unresolved' && question.options.length >= 2)
  ) {
    const resp = presentation.ele('response_lid', {
      ident: 'response1',
      rcardinality: 'Single',
    });
    const renderChoice = resp.ele('render_choice');
    for (const opt of question.options) {
      renderChoice
        .ele('response_label', { ident: toSafeIdent(opt.id) })
        .ele('material')
        .ele('mattext', { texttype: 'text/html' })
        .txt(opt.html || opt.text);
    }

    if (question.answer.kind === 'single_choice') {
      const cond = resprocessing.ele('respcondition', { continue: 'No' });
      cond
        .ele('conditionvar')
        .ele('varequal', { respident: 'response1' })
        .txt(toSafeIdent(question.answer.correctOptionId));
      cond.ele('setvar', { action: 'Set', varname: 'SCORE' }).txt('100');
    }
  } else if (question.answer.kind === 'multiple_choice') {
    const resp = presentation.ele('response_lid', {
      ident: 'response1',
      rcardinality: 'Multiple',
    });
    const renderChoice = resp.ele('render_choice');
    for (const opt of question.options) {
      renderChoice
        .ele('response_label', { ident: toSafeIdent(opt.id) })
        .ele('material')
        .ele('mattext', { texttype: 'text/html' })
        .txt(opt.html || opt.text);
    }

    const correctSet = new Set(question.answer.correctOptionIds);
    const cond = resprocessing.ele('respcondition', { continue: 'No' });
    const andEle = cond.ele('conditionvar').ele('and');
    for (const opt of question.options) {
      const ident = toSafeIdent(opt.id);
      if (correctSet.has(opt.id)) {
        andEle.ele('varequal', { respident: 'response1' }).txt(ident);
      } else {
        andEle.ele('not').ele('varequal', { respident: 'response1' }).txt(ident);
      }
    }
    cond.ele('setvar', { action: 'Set', varname: 'SCORE' }).txt('100');
  } else if (question.answer.kind === 'text_blanks') {
    if (question.answer.blanks.length <= 1 && question.type === 'fill_in_blank') {
      // Single-blank short_answer_question
      presentation
        .ele('response_str', { ident: 'response1', rcardinality: 'Single' })
        .ele('render_fib')
        .ele('response_label', { ident: 'answer1', rshuffle: 'No' });

      const accepted = question.answer.blanks[0]?.acceptedAnswers ?? [];
      if (accepted.length > 0) {
        const cond = resprocessing.ele('respcondition', { continue: 'No' });
        const condVar = cond.ele('conditionvar');
        for (const ans of accepted) {
          condVar
            .ele('varequal', {
              respident: 'response1',
              case: question.answer.blanks[0]?.caseSensitive ? 'Yes' : 'No',
            })
            .txt(ans);
        }
        cond.ele('setvar', { action: 'Set', varname: 'SCORE' }).txt('100');
      }
    } else {
      // Multi-blank / Cloze fill_in_multiple_blanks_question
      const perBlankScore = (100 / Math.max(question.answer.blanks.length, 1)).toFixed(2);
      for (const blank of question.answer.blanks) {
        const respIdent = toSafeIdent(`response_${blank.blankId}`);
        const resp = presentation.ele('response_lid', {
          ident: respIdent,
          rcardinality: 'Single',
        });
        resp.ele('material').ele('mattext').txt(blank.blankId);
        const rc = resp.ele('render_choice');
        const choiceIdents: string[] = [];

        blank.acceptedAnswers.forEach((ansText, idx) => {
          const cIdent = toSafeIdent(`${blank.blankId}_ans_${idx + 1}`);
          choiceIdents.push(cIdent);
          rc.ele('response_label', { ident: cIdent })
            .ele('material')
            .ele('mattext', { texttype: 'text/plain' })
            .txt(ansText);
        });

        if (choiceIdents.length > 0) {
          const cond = resprocessing.ele('respcondition', { continue: 'Yes' });
          const condVar = cond.ele('conditionvar');
          const container = choiceIdents.length > 1 ? condVar.ele('or') : condVar;
          for (const cIdent of choiceIdents) {
            container.ele('varequal', { respident: respIdent }).txt(cIdent);
          }
          cond.ele('setvar', { action: 'Add', varname: 'SCORE' }).txt(perBlankScore);
        }
      }
    }
  } else if (question.answer.kind === 'dropdown_blanks') {
    const perDropScore = (100 / Math.max(question.answer.dropdowns.length, 1)).toFixed(2);
    for (const dd of question.answer.dropdowns) {
      const respIdent = toSafeIdent(`response_${dd.blankId}`);
      const resp = presentation.ele('response_lid', {
        ident: respIdent,
        rcardinality: 'Single',
      });
      resp.ele('material').ele('mattext').txt(dd.blankId);
      const rc = resp.ele('render_choice');
      for (const opt of dd.options) {
        rc.ele('response_label', { ident: toSafeIdent(opt.id) })
          .ele('material')
          .ele('mattext', { texttype: 'text/html' })
          .txt(opt.html || opt.text);
      }

      const cond = resprocessing.ele('respcondition', { continue: 'Yes' });
      cond
        .ele('conditionvar')
        .ele('varequal', { respident: respIdent })
        .txt(toSafeIdent(dd.correctOptionId));
      cond.ele('setvar', { action: 'Add', varname: 'SCORE' }).txt(perDropScore);
    }
  } else if (question.answer.kind === 'matching') {
    const allChoices = new Map<string, string>();
    question.answer.pairs.forEach((p, idx) => {
      allChoices.set(toSafeIdent(`match_opt_${idx + 1}`), p.match);
    });
    (question.answer.distractors ?? []).forEach((d, idx) => {
      allChoices.set(toSafeIdent(`match_dist_${idx + 1}`), d);
    });

    const perPairScore = (100 / Math.max(question.answer.pairs.length, 1)).toFixed(2);
    question.answer.pairs.forEach((pair, idx) => {
      const respIdent = toSafeIdent(`response_${pair.id}`);
      const correctChoiceIdent = toSafeIdent(`match_opt_${idx + 1}`);
      const resp = presentation.ele('response_lid', {
        ident: respIdent,
        rcardinality: 'Single',
      });
      resp.ele('material').ele('mattext', { texttype: 'text/html' }).txt(pair.prompt);
      const rc = resp.ele('render_choice');
      for (const [choiceIdent, choiceText] of allChoices.entries()) {
        rc.ele('response_label', { ident: choiceIdent })
          .ele('material')
          .ele('mattext', { texttype: 'text/html' })
          .txt(choiceText);
      }

      const cond = resprocessing.ele('respcondition', { continue: 'Yes' });
      cond
        .ele('conditionvar')
        .ele('varequal', { respident: respIdent })
        .txt(correctChoiceIdent);
      cond.ele('setvar', { action: 'Add', varname: 'SCORE' }).txt(perPairScore);
    });
  } else if (question.answer.kind === 'numeric') {
    presentation
      .ele('response_str', { ident: 'response1', rcardinality: 'Single' })
      .ele('render_fib', { fibtype: 'Decimal' })
      .ele('response_label', { ident: 'answer1' });

    const numAns = question.answer;
    let minVal = numAns.value;
    let maxVal = numAns.value;
    if (numAns.range) {
      minVal = numAns.range.min;
      maxVal = numAns.range.max;
    } else if (numAns.tolerance !== undefined && numAns.tolerance > 0) {
      const delta =
        numAns.toleranceType === 'percent'
          ? Math.abs(numAns.value) * (numAns.tolerance / 100)
          : numAns.tolerance;
      minVal = numAns.value - delta;
      maxVal = numAns.value + delta;
    }

    const cond = resprocessing.ele('respcondition', { continue: 'No' });
    const andEle = cond.ele('conditionvar').ele('and');
    andEle.ele('vargte', { respident: 'response1' }).txt(String(minVal));
    andEle.ele('varlte', { respident: 'response1' }).txt(String(maxVal));
    cond.ele('setvar', { action: 'Set', varname: 'SCORE' }).txt('100');
  } else if (question.answer.kind === 'formula') {
    presentation
      .ele('response_str', { ident: 'response1', rcardinality: 'Single' })
      .ele('render_fib', { fibtype: 'Decimal' })
      .ele('response_label', { ident: 'answer1' });

    const cond = resprocessing.ele('respcondition', { continue: 'No' });
    cond.ele('conditionvar').ele('varequal', { respident: 'response1' }).txt('0');
    cond.ele('setvar', { action: 'Set', varname: 'SCORE' }).txt('100');

    const procExt = itemEle.ele('itemproc_extension').ele('calculated');
    procExt.ele('answer_tolerance').txt(
      question.answer.toleranceType === 'percent'
        ? `${question.answer.tolerance ?? 0}%`
        : String(question.answer.tolerance ?? 0),
    );
    procExt.ele('formulas', { decimal_places: String(question.answer.decimals ?? 2) })
      .ele('formula')
      .txt(question.answer.expression);
    const varsEle = procExt.ele('vars');
    for (const v of question.answer.variables) {
      const vEle = varsEle.ele('var', { name: v.name, scale: String(v.decimals ?? 0) });
      vEle.ele('min').txt(String(v.min));
      vEle.ele('max').txt(String(v.max));
    }
  } else {
    // Open-ended / Essay / Unresolved fallback
    presentation
      .ele('response_str', { ident: 'response1', rcardinality: 'Single' })
      .ele('render_fib')
      .ele('response_label', { ident: 'answer1', rshuffle: 'No' });
  }

  // Optional general feedback / explanation
  const combinedFeedback = [
    question.metadata.feedbackHtml,
    question.metadata.explanationHtml,
  ]
    .filter(Boolean)
    .join('<br/>');

  if (combinedFeedback) {
    const fbCond = resprocessing.ele('respcondition', { continue: 'Yes' });
    fbCond.ele('conditionvar').ele('other');
    fbCond.ele('displayfeedback', {
      feedbacktype: 'Response',
      linkrefid: 'general_fb',
    });

    itemEle
      .ele('itemfeedback', { ident: 'general_fb' })
      .ele('flow_mat')
      .ele('material')
      .ele('mattext', { texttype: 'text/html' })
      .txt(combinedFeedback);
  }
}
