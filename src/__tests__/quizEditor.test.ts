import { describe, expect, it } from 'vitest';
import {
  addQuestionToQuiz,
  batchUpdateQuestionFeedback,
  batchUpdateQuestionPoints,
  changeQuestionType,
  createEmptyQuizDocument,
  deleteQuestionFromQuiz,
  updateQuestionFeedback,
  updateQuestionPoints,
} from '@/lib/quiz/quizEditor';
import { packageQuizToQtiZip } from '@/lib/qti/qtiPackager';

describe('quizEditor helpers', () => {
  it('updates individual and batch question points and recalculates stats', () => {
    let quiz = createEmptyQuizDocument('Points Test');
    const added = addQuestionToQuiz(quiz, 'true_false');
    quiz = added.quiz;
    const added2 = addQuestionToQuiz(quiz, 'numeric');
    quiz = added2.quiz;

    expect(quiz.stats.totalQuestions).toBe(3);
    expect(quiz.stats.totalPoints).toBe(3);

    // Individual update on Q1
    quiz = updateQuestionPoints(quiz, quiz.questions[0].id, 5);
    expect(quiz.questions[0].metadata.points).toBe(5);
    expect(quiz.stats.totalPoints).toBe(7);

    // Batch update only Q2 & Q3
    quiz = batchUpdateQuestionPoints(quiz, 2.5, [
      quiz.questions[1].id,
      quiz.questions[2].id,
    ]);
    expect(quiz.questions[0].metadata.points).toBe(5);
    expect(quiz.questions[1].metadata.points).toBe(2.5);
    expect(quiz.questions[2].metadata.points).toBe(2.5);
    expect(quiz.stats.totalPoints).toBe(10);

    // Batch update all questions when no IDs supplied
    quiz = batchUpdateQuestionPoints(quiz, 4);
    expect(quiz.stats.totalPoints).toBe(12);
  });

  it('adds individual and batch general feedback and exports general_fb in QTI 1.2', async () => {
    let quiz = createEmptyQuizDocument('Feedback Test');
    quiz = addQuestionToQuiz(quiz, 'open_ended').quiz;

    quiz = updateQuestionFeedback(quiz, quiz.questions[0].id, 'Check unit conversions.');
    expect(quiz.questions[0].metadata.feedbackHtml).toBe('Check unit conversions.');

    quiz = batchUpdateQuestionFeedback(quiz, 'Review Chapter 4 notes.');
    expect(quiz.questions[0].metadata.feedbackHtml).toBe('Review Chapter 4 notes.');
    expect(quiz.questions[1].metadata.feedbackHtml).toBe('Review Chapter 4 notes.');

    const packaged = await packageQuizToQtiZip(quiz);
    expect(packaged.assessmentXml).toContain('<itemfeedback ident="general_fb">');
    expect(packaged.assessmentXml).toContain('Review Chapter 4 notes.');
  });

  it('converts question types cleanly and adds/deletes questions with renumbering', async () => {
    let quiz = createEmptyQuizDocument('Type Switch Test');
    const q1Id = quiz.questions[0].id;

    // MCQ -> Multiple Response (retains existing correct choice)
    quiz = changeQuestionType(quiz, q1Id, 'multiple_response');
    expect(quiz.questions[0].type).toBe('multiple_response');
    expect(quiz.questions[0].answer.kind).toBe('multiple_choice');

    // Multiple Response -> True/False
    quiz = changeQuestionType(quiz, q1Id, 'true_false');
    expect(quiz.questions[0].type).toBe('true_false');
    expect(quiz.questions[0].options).toHaveLength(2);

    // True/False -> Fill-in-blank
    quiz = changeQuestionType(quiz, q1Id, 'fill_in_blank');
    expect(quiz.questions[0].type).toBe('fill_in_blank');
    expect(quiz.questions[0].answer.kind).toBe('text_blanks');

    // Add a Matching question and delete Q1 -> Q2 renumbers to Q1
    const added = addQuestionToQuiz(quiz, 'matching');
    quiz = added.quiz;
    expect(quiz.questions).toHaveLength(2);

    quiz = deleteQuestionFromQuiz(quiz, q1Id);
    expect(quiz.questions).toHaveLength(1);
    expect(quiz.questions[0].number).toBe(1);
    expect(quiz.questions[0].type).toBe('matching');

    const packaged = await packageQuizToQtiZip(quiz);
    expect(packaged.assessmentXml).toContain('matching_question');
  });
});
