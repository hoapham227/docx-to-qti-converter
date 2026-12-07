import { describe, expect, it } from 'vitest';
import { parseDocxToQuizDocument } from '@/lib/parser/docxParser';
import { buildSyntheticDocxBuffer } from './fixtures/docxBuilder';

// 1x1 transparent PNG
const SAMPLE_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

describe('parseDocxToQuizDocument', () => {
  it('parses MCQ, MRQ, True/False, Cloze Dropdown, Fill-in-Blanks (3+ numbered), Numeric, Formula, Matching, Likert, Open-Ended, Stimuli & Media', async () => {
    const buffer = await buildSyntheticDocxBuffer({
      images: [
        {
          relId: 'rIdImg1',
          filename: 'diagram.png',
          mimeType: 'image/png',
          base64: SAMPLE_PNG_BASE64,
        },
      ],
      paragraphs: [
        { text: 'Biology & Computing Midterm', heading: 'Heading1' },

        // Shared Stimulus targeting Q1 to Q2
        { text: 'Read the passage below to answer questions 1 to 2.' },
        { text: 'Cellular respiration converts glucose into ATP inside mitochondria.' },
        { imageRelId: 'rIdImg1' },

        // Q1: MCQ with inline asterisk + trailing metadata + unnecessary whole-line bold stripped
        { text: '1. Which organelle produces most cellular ATP?', bold: true },
        { text: 'A. Ribosome', bold: true },
        { text: 'B. Mitochondrion *', bold: true },
        { text: 'C. Golgi apparatus', bold: true },
        { text: 'Bloom: Remember' },
        { text: 'Points: 2' },
        { text: 'Feedback: Mitochondria generate ATP via oxidative phosphorylation.' },

        // Q2: True/False answered via trailing Answer Key
        { text: '2. Cellular respiration requires glucose as an input.' },
        { text: 'A. True' },
        { text: 'B. False' },

        // Q3: Multiple Response (MRQ) with inline Ans:
        { text: '3. Select all that apply: Which are prime numbers?' },
        { text: 'A. 2' },
        { text: 'B. 4' },
        { text: 'C. 5' },
        { text: 'Ans: A, C' },

        // Q4: Fill-in-the-blanks with 3+ blanks -> numbered ____(1), ____(2), ____(3)
        { text: '4. The three states of matter are ____, ____, and ____.' },
        { text: 'Ans: 1. solid; 2. liquid; 3. gas' },

        // Q5: Cloze Dropdown
        { text: '5. The chemical symbol for water is [H2O* / CO2 / NaCl] at [room* / plasma] temperature.' },

        // Q6: Numeric with tolerance ±
        { text: '6. Estimate pi to two decimal places.' },
        { text: 'Ans: 3.14 ± 0.02' },

        // Q7: Formula question
        { text: '7. [Formula] Compute the area of a rectangle with width [w] and height [h].' },
        { text: 'Formula: w * h; w=[2..10]; h=[3..12]; tolerance=0.01' },

        // Q8: Matching
        { text: '8. [Matching] Match each protocol to its default port.' },
        { text: 'HTTP -> 80' },
        { text: 'HTTPS -> 443' },
        { text: 'SSH -> 22' },

        // Q9: Likert
        { text: '9. I feel confident writing unit tests.' },
        { text: 'A. Strongly Disagree' },
        { text: 'B. Disagree' },
        { text: 'C. Neutral' },
        { text: 'D. Agree' },
        { text: 'E. Strongly Agree' },

        // Q10: Open-ended with monospace code block preserved
        { text: '10. Explain what the following Python function returns:' },
        { text: 'def double(x):\n    return x * 2', font: 'Consolas' },

        // Trailing Answer Key section
        { text: 'Answer Key' },
        { text: '2. True' },
      ],
    });

    const quiz = await parseDocxToQuizDocument(buffer, 'midterm.docx');

    expect(quiz.title).toBe('Biology & Computing Midterm');
    expect(quiz.directives.skipMetadataExtraction).toBe(false);
    expect(quiz.stimuli).toHaveLength(1);
    expect(quiz.stimuli[0].questionRange).toMatchObject({ start: 1, end: 2 });
    expect(quiz.media).toHaveLength(1);
    expect(quiz.media[0].zipPath).toBe('media/image_001.png');

    expect(quiz.questions).toHaveLength(10);

    // Q1 checks: stimulus attached, whole-line bold stripped, metadata parsed, answer B
    const q1 = quiz.questions[0];
    expect(q1.type).toBe('multiple_choice');
    expect(q1.stimulusId).toBe(quiz.stimuli[0].id);
    expect(q1.promptHtml).not.toContain('<strong>');
    expect(q1.metadata.bloom).toBe('Remember');
    expect(q1.metadata.points).toBe(2);
    expect(q1.metadata.feedbackHtml).toContain('Mitochondria');
    expect(q1.answer).toEqual({ kind: 'single_choice', correctOptionId: 'opt_2' });

    // Q2 checks: stimulus attached, resolved from Answer Key
    const q2 = quiz.questions[1];
    expect(q2.type).toBe('true_false');
    expect(q2.stimulusId).toBe(quiz.stimuli[0].id);
    expect(q2.answerSource).toBe('answer_key_section');
    expect(q2.answer).toEqual({ kind: 'single_choice', correctOptionId: 'opt_1' });

    // Q3 checks: MRQ
    const q3 = quiz.questions[2];
    expect(q3.type).toBe('multiple_response');
    expect(q3.answer).toEqual({
      kind: 'multiple_choice',
      correctOptionIds: ['opt_1', 'opt_3'],
    });

    // Q4 checks: 3+ blanks -> numbered response fields with >= 4 underscores
    const q4 = quiz.questions[3];
    expect(q4.type).toBe('fill_in_blank');
    expect(q4.promptText).toContain('____(1)');
    expect(q4.promptText).toContain('____(2)');
    expect(q4.promptText).toContain('____(3)');
    expect(q4.answer.kind).toBe('text_blanks');
    if (q4.answer.kind === 'text_blanks') {
      expect(q4.answer.blanks).toHaveLength(3);
      expect(q4.answer.blanks[0].numberedField).toBe(true);
      expect(q4.answer.blanks[2].acceptedAnswers).toEqual(['gas']);
    }

    // Q5 checks: Cloze Dropdown
    const q5 = quiz.questions[4];
    expect(q5.type).toBe('cloze_dropdown');
    expect(q5.answer.kind).toBe('dropdown_blanks');

    // Q6 checks: Numeric with tolerance
    const q6 = quiz.questions[5];
    expect(q6.type).toBe('numeric');
    expect(q6.answer).toMatchObject({ kind: 'numeric', value: 3.14, tolerance: 0.02 });

    // Q7 checks: Formula
    const q7 = quiz.questions[6];
    expect(q7.type).toBe('formula');
    expect(q7.answer.kind).toBe('formula');

    // Q8 checks: Matching
    const q8 = quiz.questions[7];
    expect(q8.type).toBe('matching');
    expect(q8.answer.kind).toBe('matching');

    // Q9 checks: Likert
    const q9 = quiz.questions[8];
    expect(q9.type).toBe('likert');

    // Q10 checks: Open-ended with monospace code block
    const q10 = quiz.questions[9];
    expect(q10.type).toBe('open_ended');
    expect(q10.promptHtml).toContain('<pre><code>');
  });

  it('honors @getmarked skip metadata extraction and keeps DOK inside question body', async () => {
    const buffer = await buildSyntheticDocxBuffer({
      paragraphs: [
        { text: '@getmarked skip metadata extraction' },
        { text: '1. Explain photosynthesis.' },
        { text: 'DOK: 3' },
        { text: 'Topic: Biology' },
      ],
    });

    const quiz = await parseDocxToQuizDocument(buffer, 'skip-meta.docx');
    expect(quiz.directives.skipMetadataExtraction).toBe(true);
    expect(quiz.questions).toHaveLength(1);
    expect(quiz.questions[0].promptText).toContain('DOK: 3');
    expect(quiz.questions[0].promptText).toContain('Topic: Biology');
    expect(quiz.questions[0].metadata.dok).toBeUndefined();
    expect(quiz.questions[0].metadata.preservedLines).toContain('DOK: 3');
  });

  it('supports "to answer the next X questions" relative stimulus range', async () => {
    const buffer = await buildSyntheticDocxBuffer({
      paragraphs: [
        { text: 'Use the table to answer the next 2 questions.' },
        { text: 'Sample dataset: X = 10, Y = 20.' },
        { text: '4. What is X?' },
        { text: 'A. 10 *' },
        { text: 'B. 20' },
        { text: '5. What is Y?' },
        { text: 'A. 10' },
        { text: 'B. 20 *' },
      ],
    });

    const quiz = await parseDocxToQuizDocument(buffer, 'next-n.docx');
    expect(quiz.stimuli).toHaveLength(1);
    expect(quiz.stimuli[0].questionRange).toMatchObject({ start: 4, end: 5 });
    expect(quiz.questions[0].stimulusId).toBe(quiz.stimuli[0].id);
    expect(quiz.questions[1].stimulusId).toBe(quiz.stimuli[0].id);
  });
});
