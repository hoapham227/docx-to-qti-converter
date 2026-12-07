/**
 * Intermediate Data Model for DOCX-to-Canvas QTI 1.2 Conversion.
 *
 * This module defines the framework-agnostic, JSON-serializable schema produced
 * by the DOCX parser and consumed by both the preview UI and the QTI 1.2 packager.
 */

/** Top-level normalized representation of an ingested `.docx` quiz document. */
export interface QuizDocument {
  /** Original uploaded filename (e.g. "midterm-quiz.docx"). */
  sourceFilename: string;
  /** Inferred quiz title (from document heading/title or filename fallback). */
  title: string;
  /** Optional quiz-level instructions or description preceding Question 1. */
  descriptionHtml?: string;
  /** Document-level parsing directives detected in opening paragraphs. */
  directives: Directives;
  /** Shared reading passages, tables, or media blocks linked to question ranges. */
  stimuli: StimulusBlock[];
  /** Ordered list of parsed quiz questions. */
  questions: Question[];
  /** Extracted media assets packaged under `media/` in the output QTI `.zip`. */
  media: MediaAsset[];
  /** Non-fatal issues, conversion caveats, and remediation hints surfaced to the user. */
  warnings: ConversionWarning[];
  /** Summary statistics for UI preview and validation checks. */
  stats: QuizDocumentStats;
}

/** Aggregate counts for quick inspection in the preview UI. */
export interface QuizDocumentStats {
  totalQuestions: number;
  totalPoints: number;
  stimuliCount: number;
  mediaCount: number;
  warningCount: number;
  /** Count of questions broken down by canonical QuestionType. */
  byType: Partial<Record<QuestionType, number>>;
}

/**
 * Document-level behavioral flags parsed from special directives
 * (e.g. `@getmarked skip metadata extraction` in the first paragraph).
 */
export interface Directives {
  /**
   * When true, `Key: Value` metadata tags (such as `DOK:`) are preserved inside
   * the question body instead of being stripped into `QuestionMetadata`.
   */
  skipMetadataExtraction: boolean;
  /** Default points per question if omitted at the item level (Canvas default: 1). */
  defaultPoints?: number;
  /** Raw directive lines discovered in the document header. */
  rawDirectives: string[];
}

/**
 * Shared stimulus (passage, table, code snippet, or media) referenced by a range
 * of questions (e.g. "Use the passage below to answer questions 3 to 6" or
 * "... to answer the next 4 questions").
 */
export interface StimulusBlock {
  /** Stable identifier (e.g. "stimulus_1") referenced by `Question.stimulusId`. */
  id: string;
  /** Optional heading or label for the stimulus block. */
  title?: string;
  /** Sanitized HTML content (paragraphs, lists, tables, pre/code, `media/...` imgs). */
  contentHtml: string;
  /** Plain-text fallback of the stimulus content. */
  contentText: string;
  /** IDs of `MediaAsset` items embedded inside this stimulus. */
  mediaIds: string[];
  /** Resolved 1-based question number range targeted by this stimulus, if detected. */
  questionRange?: {
    start: number;
    end: number;
    /** Raw cue phrase matched in the document (e.g. "to answer the next 3 questions"). */
    matchedPhrase?: string;
  };
}

/** Supported Canvas QTI 1.2 and classroom quiz question types. */
export type QuestionType =
  | 'true_false'
  | 'multiple_choice'
  | 'multiple_response'
  | 'cloze_blank'
  | 'cloze_dropdown'
  | 'fill_in_blank'
  | 'open_ended'
  | 'matching'
  | 'likert'
  | 'numeric'
  | 'formula';

/** Normalized representation of a single quiz question item. */
export interface Question {
  /** Stable item identifier used for QTI `ident` generation (e.g. "q_1"). */
  id: string;
  /** 1-based display/source question number as parsed or assigned sequentially. */
  number: number;
  /** Canonical question classification. */
  type: QuestionType;
  /** Optional short title for Canvas item banks (often derived from question number). */
  title: string;
  /**
   * Sanitized question stem HTML.
   * - Unnecessary bold/underline/italic styling is stripped unless semantically required.
   * - Monospace/code runs are preserved as `<pre><code>` or `<code>`.
   * - Embedded images reference relative `media/<filename>` paths.
   * - Blank/dropdown placeholders use deterministic markers (e.g. `[[blank_1]]`).
   */
  promptHtml: string;
  /** Plain-text representation of the question stem for previews and diagnostics. */
  promptText: string;
  /** Optional link to a shared `StimulusBlock.id`. */
  stimulusId?: string;
  /** Choice options for MCQ, MRQ, True/False, and Likert items. */
  options: QuestionOption[];
  /** Structured answer key specification for the question type. */
  answer: AnswerSpec;
  /** Extracted `Key: Value` metadata and point weighting. */
  metadata: QuestionMetadata;
  /** IDs of `MediaAsset` items referenced directly in the stem or options. */
  mediaIds: string[];
  /** Source provenance showing how the answer was resolved. */
  answerSource?: 'inline_asterisk' | 'inline_answer_line' | 'answer_key_section' | 'none';
}

/** Single selectable option for choice-based questions or dropdown blanks. */
export interface QuestionOption {
  /** Stable choice identifier within the question (e.g. "opt_a", "opt_1"). */
  id: string;
  /** Original label prefix if present (e.g. "A", "B", "1", "True"). */
  label?: string;
  /** Sanitized option HTML. */
  html: string;
  /** Plain-text option content. */
  text: string;
  /** Whether this option was marked correct (e.g. via trailing `*` or answer key). */
  isCorrect: boolean;
  /** Optional option-specific feedback if provided. */
  feedbackHtml?: string;
}

/** Single blank field definition for `fill_in_blank` and `cloze_blank` items. */
export interface BlankAnswer {
  /** Placeholder identifier matching `[[blank_1]]` or numbered `[1]` in `promptHtml`. */
  blankId: string;
  /** 1-based index of the blank within the question. */
  index: number;
  /**
   * True when rendered as a numbered response field with >= 4 underscores
   * (applied when 3 or more blanks appear in the same question).
   */
  numberedField?: boolean;
  /** Accepted correct text responses for this blank. */
  acceptedAnswers: string[];
  /** Whether grading should be case-sensitive (default: false). */
  caseSensitive?: boolean;
}

/** Single dropdown definition for `cloze_dropdown` items. */
export interface DropdownBlank {
  /** Placeholder identifier matching `[[dropdown_1]]` in `promptHtml`. */
  blankId: string;
  /** 1-based index of the dropdown within the question. */
  index: number;
  /** Selectable choices inside this dropdown. */
  options: QuestionOption[];
  /** Identifier of the correct `QuestionOption`. */
  correctOptionId: string;
}

/** Matching prompt-to-answer pair for `matching` items. */
export interface MatchingPair {
  /** Stable pair identifier. */
  id: string;
  /** Left-hand prompt text/HTML. */
  prompt: string;
  /** Right-hand matching answer text/HTML. */
  match: string;
}

/** Variable range specification for Canvas `formula` questions. */
export interface FormulaVariable {
  /** Variable token name (e.g. "x", "n"). */
  name: string;
  min: number;
  max: number;
  /** Step increment or decimal precision used to generate sample solutions. */
  decimals?: number;
}

/** Discriminated union representing the grading rule for each `QuestionType`. */
export type AnswerSpec =
  | {
      kind: 'single_choice';
      correctOptionId: string;
    }
  | {
      kind: 'multiple_choice';
      correctOptionIds: string[];
    }
  | {
      kind: 'text_blanks';
      blanks: BlankAnswer[];
    }
  | {
      kind: 'dropdown_blanks';
      dropdowns: DropdownBlank[];
    }
  | {
      kind: 'matching';
      pairs: MatchingPair[];
      /** Optional unmatched distractor choices on the right-hand side. */
      distractors?: string[];
    }
  | {
      kind: 'numeric';
      /** Target numeric value. */
      value: number;
      /** Symmetric tolerance (`±` or `+-`), e.g. `0.5` for `12 ± 0.5`. */
      tolerance?: number;
      /** Whether tolerance is an absolute delta or percentage. */
      toleranceType?: 'absolute' | 'percent';
      /** Optional explicit inclusive bounds (`min`..`max`) when specified as a range. */
      range?: {
        min: number;
        max: number;
      };
    }
  | {
      kind: 'formula';
      /** Formula expression used to evaluate the answer (e.g. "2 * x + y"). */
      expression: string;
      /** Declared variables and numeric bounds. */
      variables: FormulaVariable[];
      /** Allowed grading margin around evaluated result. */
      tolerance?: number;
      toleranceType?: 'absolute' | 'percent';
      /** Number of decimal places for evaluated answers. */
      decimals?: number;
    }
  | {
      kind: 'open_ended';
      /** Optional model answer / grading guide. */
      sampleAnswerHtml?: string;
    }
  | {
      kind: 'likert';
      /** Ordered scale labels (ungraded survey item). */
      scaleLabels: string[];
    }
  | {
      kind: 'unresolved';
      /** Reason no valid answer key could be bound to this item. */
      reason: string;
    };

/**
 * Structured metadata extracted from trailing `Key: Value` lines on a question
 * (unless `Directives.skipMetadataExtraction` is active).
 */
export interface QuestionMetadata {
  /** Point value parsed from `Points:` or `Pts:` (defaults to 1 in QTI export). */
  points?: number;
  bloom?: string;
  difficulty?: string;
  topic?: string;
  dok?: string;
  /** General item feedback (`Feedback:`). */
  feedbackHtml?: string;
  /** Answer rationale/explanation (`Explanation:`). */
  explanationHtml?: string;
  /** Any additional normalized `Key: Value` entries preserved for inspection/QTI tags. */
  custom: Record<string, string>;
  /** Raw metadata lines left intact in the prompt when `skipMetadataExtraction` is true. */
  preservedLines?: string[];
}

/** Extracted embedded binary media asset destined for `media/` in the QTI `.zip`. */
export interface MediaAsset {
  /** Unique asset identifier referenced by `Question.mediaIds` or `StimulusBlock.mediaIds`. */
  id: string;
  /** Sanitized basename inside `media/` (e.g. "img_001.png"). */
  filename: string;
  /** Relative archive path inside the QTI `.zip` (e.g. "media/img_001.png"). */
  zipPath: string;
  /** MIME type (e.g. "image/png", "image/jpeg"). */
  mimeType: string;
  /** Raw file size in bytes. */
  byteLength: number;
  /** Base64-encoded binary payload so `QuizDocument` stays JSON-serializable. */
  dataBase64: string;
  /** Optional alt text extracted from the Word document. */
  altText?: string;
}

/** Machine-readable categories for non-fatal parsing or QTI export caveats. */
export type WarningCode =
  | 'CHART_OR_SHAPE_DETECTED'
  | 'MATHTYPE_OR_EQUATION_CAVEAT'
  | 'UNSUPPORTED_WORD_OBJECT'
  | 'UNSUPPORTED_MEDIA_FORMAT'
  | 'MISSING_ANSWER_KEY'
  | 'AMBIGUOUS_STIMULUS_RANGE'
  | 'DROPDOWN_FALLBACK_APPLIED'
  | 'FORMULA_SYNTAX_APPROXIMATED'
  | 'MALFORMED_METADATA'
  | 'UNPARSED_BLOCK';

/** Actionable diagnostic surfaced to the user alongside the converted QTI archive. */
export interface ConversionWarning {
  code: WarningCode;
  severity: 'info' | 'warning' | 'error';
  message: string;
  /** 1-based question number where the issue occurred, if localized to an item. */
  questionNumber?: number;
  /** Short snippet or structural context (e.g. "Paragraph 14", "Answer Key"). */
  location?: string;
  /** Recommended user action (e.g. "Replace Word chart with a PNG screenshot"). */
  suggestion?: string;
}
