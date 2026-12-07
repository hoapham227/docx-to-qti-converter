import type {
  BlankAnswer,
  DropdownBlank,
  MatchingPair,
  Question,
  QuestionOption,
  QuestionType,
  QuizDocument,
  QuizDocumentStats,
} from '@/types/quiz';

function escapeHtmlBasic(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export function textToParagraphHtml(text: string): string {
  const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length === 0) return '<p></p>';
  return lines.map((l) => `<p>${escapeHtmlBasic(l)}</p>`).join('\n');
}

/**
 * Recomputes `QuizDocument.stats` from the current `questions`, `stimuli`,
 * `media`, and `warnings` arrays.
 */
export function recomputeQuizStats(quiz: QuizDocument): QuizDocument {
  const byType: Partial<Record<QuestionType, number>> = {};
  let totalPoints = 0;

  for (const q of quiz.questions) {
    byType[q.type] = (byType[q.type] ?? 0) + 1;
    totalPoints += q.type === 'likert' ? 0 : (q.metadata.points ?? 1);
  }

  const stats: QuizDocumentStats = {
    totalQuestions: quiz.questions.length,
    totalPoints,
    stimuliCount: quiz.stimuli.length,
    mediaCount: quiz.media.length,
    warningCount: quiz.warnings.length,
    byType,
  };

  return { ...quiz, stats };
}

/** Creates an empty quiz from scratch so users can author questions without a DOCX. */
export function createEmptyQuizDocument(title = 'New Custom Quiz'): QuizDocument {
  const firstQuestion = createDefaultQuestion(1, 'multiple_choice');
  return recomputeQuizStats({
    sourceFilename: 'manual-quiz.json',
    title,
    directives: {
      skipMetadataExtraction: false,
      rawDirectives: [],
    },
    stimuli: [],
    questions: [firstQuestion],
    media: [],
    warnings: [],
    stats: {
      totalQuestions: 1,
      totalPoints: 1,
      stimuliCount: 0,
      mediaCount: 0,
      warningCount: 0,
      byType: { multiple_choice: 1 },
    },
  });
}

/** Creates a well-formed default `Question` for any `QuestionType`. */
export function createDefaultQuestion(
  number: number,
  type: QuestionType = 'multiple_choice',
  defaultPoints = 1,
): Question {
  const id = `q_${number}_${Math.random().toString(36).slice(2, 6)}`;
  const base: Question = {
    id,
    number,
    type,
    title: `Question ${number}`,
    promptHtml: `<p>Enter question ${number} prompt here.</p>`,
    promptText: `Enter question ${number} prompt here.`,
    options: [],
    answer: { kind: 'open_ended' },
    metadata: {
      points: type === 'likert' ? 0 : defaultPoints,
      custom: {},
    },
    mediaIds: [],
    answerSource: 'inline_asterisk',
  };

  return applyQuestionTypeConversion(base, type);
}

/** Updates a single question's point value. */
export function updateQuestionPoints(
  quiz: QuizDocument,
  questionId: string,
  points: number,
): QuizDocument {
  const safePoints = Number.isFinite(points) && points >= 0 ? points : 0;
  const questions = quiz.questions.map((q) =>
    q.id === questionId
      ? { ...q, metadata: { ...q.metadata, points: safePoints } }
      : q,
  );
  return recomputeQuizStats({ ...quiz, questions });
}

/**
 * Batch-updates points across either the specified `questionIds` or all questions
 * when `questionIds` is omitted or empty.
 */
export function batchUpdateQuestionPoints(
  quiz: QuizDocument,
  points: number,
  questionIds?: string[],
): QuizDocument {
  const safePoints = Number.isFinite(points) && points >= 0 ? points : 0;
  const targetSet = questionIds && questionIds.length > 0 ? new Set(questionIds) : null;

  const questions = quiz.questions.map((q) => {
    if (targetSet && !targetSet.has(q.id)) return q;
    return { ...q, metadata: { ...q.metadata, points: safePoints } };
  });

  return recomputeQuizStats({ ...quiz, questions });
}

/** Updates a single question's general feedback (`metadata.feedbackHtml`). */
export function updateQuestionFeedback(
  quiz: QuizDocument,
  questionId: string,
  feedbackText: string,
): QuizDocument {
  const trimmed = feedbackText.trim();
  const questions = quiz.questions.map((q) =>
    q.id === questionId
      ? {
          ...q,
          metadata: {
            ...q.metadata,
            feedbackHtml: trimmed ? escapeHtmlBasic(trimmed).replace(/\r?\n/g, '<br/>') : undefined,
          },
        }
      : q,
  );
  return recomputeQuizStats({ ...quiz, questions });
}

/**
 * Batch-updates general feedback across either `questionIds` or all questions.
 */
export function batchUpdateQuestionFeedback(
  quiz: QuizDocument,
  feedbackText: string,
  questionIds?: string[],
): QuizDocument {
  const trimmed = feedbackText.trim();
  const feedbackHtml = trimmed
    ? escapeHtmlBasic(trimmed).replace(/\r?\n/g, '<br/>')
    : undefined;
  const targetSet = questionIds && questionIds.length > 0 ? new Set(questionIds) : null;

  const questions = quiz.questions.map((q) => {
    if (targetSet && !targetSet.has(q.id)) return q;
    return {
      ...q,
      metadata: {
        ...q.metadata,
        feedbackHtml,
      },
    };
  });

  return recomputeQuizStats({ ...quiz, questions });
}

/** Updates a question's stem text and keeps `promptHtml` synchronized. */
export function updateQuestionPrompt(
  quiz: QuizDocument,
  questionId: string,
  promptText: string,
): QuizDocument {
  const questions = quiz.questions.map((q) =>
    q.id === questionId
      ? {
          ...q,
          promptText,
          promptHtml: textToParagraphHtml(promptText),
        }
      : q,
  );
  return recomputeQuizStats({ ...quiz, questions });
}

/** Updates a question in place using a transform callback and refreshes stats. */
export function updateQuestionById(
  quiz: QuizDocument,
  questionId: string,
  updater: (q: Question) => Question,
): QuizDocument {
  const questions = quiz.questions.map((q) => (q.id === questionId ? updater(q) : q));
  return recomputeQuizStats({ ...quiz, questions });
}

/** Changes a question's `QuestionType` while migrating `options` and `answer` cleanly. */
export function changeQuestionType(
  quiz: QuizDocument,
  questionId: string,
  newType: QuestionType,
): QuizDocument {
  const questions = quiz.questions.map((q) =>
    q.id === questionId ? applyQuestionTypeConversion(q, newType) : q,
  );
  return recomputeQuizStats({ ...quiz, questions });
}

/** Appends a new question of the requested type with sequential numbering. */
export function addQuestionToQuiz(
  quiz: QuizDocument,
  type: QuestionType = 'multiple_choice',
): { quiz: QuizDocument; newQuestionId: string } {
  const nextNumber =
    quiz.questions.reduce((max, q) => Math.max(max, q.number), 0) + 1;
  const newQuestion = createDefaultQuestion(
    nextNumber,
    type,
    quiz.directives.defaultPoints ?? 1,
  );

  const updated = recomputeQuizStats({
    ...quiz,
    questions: [...quiz.questions, newQuestion],
  });
  return { quiz: updated, newQuestionId: newQuestion.id };
}

/** Removes a question and renumbers remaining items sequentially (`1..N`). */
export function deleteQuestionFromQuiz(
  quiz: QuizDocument,
  questionId: string,
): QuizDocument {
  const filtered = quiz.questions
    .filter((q) => q.id !== questionId)
    .map((q, idx) => ({
      ...q,
      number: idx + 1,
      title: `Question ${idx + 1}`,
    }));

  return recomputeQuizStats({ ...quiz, questions: filtered });
}

/**
 * Adapts a `Question` cleanly when switching to `newType` so `options` and
 * `AnswerSpec` remain valid for both UI editing and Canvas QTI 1.2 export.
 */
export function applyQuestionTypeConversion(
  question: Question,
  newType: QuestionType,
): Question {
  const existingOptions = question.options;

  switch (newType) {
    case 'true_false': {
      const prevCorrectText = existingOptions
        .find((o) => o.isCorrect)
        ?.text.trim()
        .toLowerCase();
      const falseIsCorrect = prevCorrectText === 'false' || prevCorrectText === 'f';
      const tfOptions: QuestionOption[] = [
        {
          id: 'opt_true',
          label: 'A',
          html: 'True',
          text: 'True',
          isCorrect: !falseIsCorrect,
        },
        {
          id: 'opt_false',
          label: 'B',
          html: 'False',
          text: 'False',
          isCorrect: falseIsCorrect,
        },
      ];
      return {
        ...question,
        type: 'true_false',
        options: tfOptions,
        answer: {
          kind: 'single_choice',
          correctOptionId: falseIsCorrect ? 'opt_false' : 'opt_true',
        },
      };
    }

    case 'multiple_choice': {
      const options: QuestionOption[] =
        existingOptions.length >= 2
          ? existingOptions.map((o, idx) => ({
              ...o,
              label: o.label ?? String.fromCharCode(65 + idx),
            }))
          : [
              { id: 'opt_1', label: 'A', html: 'Option A', text: 'Option A', isCorrect: true },
              { id: 'opt_2', label: 'B', html: 'Option B', text: 'Option B', isCorrect: false },
              { id: 'opt_3', label: 'C', html: 'Option C', text: 'Option C', isCorrect: false },
            ];
      const firstCorrect = options.find((o) => o.isCorrect) ?? options[0];
      const normalized = options.map((o) => ({
        ...o,
        isCorrect: o.id === firstCorrect.id,
      }));
      return {
        ...question,
        type: 'multiple_choice',
        options: normalized,
        answer: { kind: 'single_choice', correctOptionId: firstCorrect.id },
      };
    }

    case 'multiple_response': {
      const options: QuestionOption[] =
        existingOptions.length >= 2
          ? existingOptions.map((o, idx) => ({
              ...o,
              label: o.label ?? String.fromCharCode(65 + idx),
            }))
          : [
              { id: 'opt_1', label: 'A', html: 'Option A', text: 'Option A', isCorrect: true },
              { id: 'opt_2', label: 'B', html: 'Option B', text: 'Option B', isCorrect: true },
              { id: 'opt_3', label: 'C', html: 'Option C', text: 'Option C', isCorrect: false },
            ];
      const correctIds = options.filter((o) => o.isCorrect).map((o) => o.id);
      const finalCorrectIds = correctIds.length > 0 ? correctIds : [options[0].id];
      const normalized = options.map((o) => ({
        ...o,
        isCorrect: finalCorrectIds.includes(o.id),
      }));
      return {
        ...question,
        type: 'multiple_response',
        options: normalized,
        answer: { kind: 'multiple_choice', correctOptionIds: finalCorrectIds },
      };
    }

    case 'likert': {
      const defaultScale = [
        'Strongly Disagree',
        'Disagree',
        'Neutral',
        'Agree',
        'Strongly Agree',
      ];
      const options: QuestionOption[] =
        existingOptions.length >= 3
          ? existingOptions.map((o, idx) => ({
              ...o,
              label: String(idx + 1),
              isCorrect: false,
            }))
          : defaultScale.map((labelText, idx) => ({
              id: `opt_${idx + 1}`,
              label: String(idx + 1),
              html: labelText,
              text: labelText,
              isCorrect: false,
            }));
      return {
        ...question,
        type: 'likert',
        options,
        answer: {
          kind: 'likert',
          scaleLabels: options.map((o) => o.text),
        },
        metadata: { ...question.metadata, points: 0 },
      };
    }

    case 'fill_in_blank':
    case 'cloze_blank': {
      const existingBlanks: BlankAnswer[] =
        question.answer.kind === 'text_blanks' && question.answer.blanks.length > 0
          ? question.answer.blanks
          : [
              {
                blankId: 'blank_1',
                index: 1,
                acceptedAnswers: [
                  existingOptions.find((o) => o.isCorrect)?.text || 'answer',
                ],
                caseSensitive: false,
              },
            ];
      const hasBlankMarker = /____|\[\[blank_?\d*\]\]|\[blank_?\d*\]/i.test(
        question.promptText,
      );
      const promptText = hasBlankMarker
        ? question.promptText
        : `${question.promptText.trim()} ____`;
      return {
        ...question,
        type: newType,
        promptText,
        promptHtml: hasBlankMarker ? question.promptHtml : textToParagraphHtml(promptText),
        options: [],
        answer: { kind: 'text_blanks', blanks: existingBlanks },
      };
    }

    case 'cloze_dropdown': {
      const existingDropdowns: DropdownBlank[] =
        question.answer.kind === 'dropdown_blanks' &&
        question.answer.dropdowns.length > 0
          ? question.answer.dropdowns
          : [
              {
                blankId: 'dropdown_1',
                index: 1,
                options:
                  existingOptions.length >= 2
                    ? existingOptions
                    : [
                        { id: 'dd_1_1', label: '1', html: 'Choice 1', text: 'Choice 1', isCorrect: true },
                        { id: 'dd_1_2', label: '2', html: 'Choice 2', text: 'Choice 2', isCorrect: false },
                      ],
                correctOptionId:
                  existingOptions.find((o) => o.isCorrect)?.id ??
                  existingOptions[0]?.id ??
                  'dd_1_1',
              },
            ];
      const hasDropdownToken = /\[\[dropdown_\d+\]\]|\[dropdown_\d+\]/.test(
        question.promptText,
      );
      const promptText = hasDropdownToken
        ? question.promptText
        : `${question.promptText.trim()} [[dropdown_1]]`;
      return {
        ...question,
        type: 'cloze_dropdown',
        promptText,
        promptHtml: hasDropdownToken ? question.promptHtml : textToParagraphHtml(promptText),
        options: [],
        answer: { kind: 'dropdown_blanks', dropdowns: existingDropdowns },
      };
    }

    case 'matching': {
      const existingPairs: MatchingPair[] =
        question.answer.kind === 'matching' && question.answer.pairs.length > 0
          ? question.answer.pairs
          : [
              { id: 'pair_1', prompt: 'Item 1', match: 'Match 1' },
              { id: 'pair_2', prompt: 'Item 2', match: 'Match 2' },
            ];
      return {
        ...question,
        type: 'matching',
        options: [],
        answer: { kind: 'matching', pairs: existingPairs },
      };
    }

    case 'numeric': {
      const existingNum =
        question.answer.kind === 'numeric'
          ? question.answer
          : {
              kind: 'numeric' as const,
              value: 0,
              tolerance: 0,
              toleranceType: 'absolute' as const,
            };
      return {
        ...question,
        type: 'numeric',
        options: [],
        answer: existingNum,
      };
    }

    case 'formula': {
      const existingFormula =
        question.answer.kind === 'formula'
          ? question.answer
          : {
              kind: 'formula' as const,
              expression: 'x + y',
              variables: [
                { name: 'x', min: 1, max: 10, decimals: 0 },
                { name: 'y', min: 1, max: 10, decimals: 0 },
              ],
              tolerance: 0,
              toleranceType: 'absolute' as const,
              decimals: 2,
            };
      return {
        ...question,
        type: 'formula',
        options: [],
        answer: existingFormula,
      };
    }

    case 'open_ended':
    default:
      return {
        ...question,
        type: 'open_ended',
        options: [],
        answer:
          question.answer.kind === 'open_ended'
            ? question.answer
            : { kind: 'open_ended' },
      };
  }
}

/** Strips basic HTML tags from feedbackHtml so it can populate a plain textarea. */
export function feedbackHtmlToText(html?: string): string {
  if (!html) return '';
  return html
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .trim();
}
