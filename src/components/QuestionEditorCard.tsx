'use client';

import React, { useState } from 'react';
import {
  CheckCircle2,
  MessageSquare,
  Pencil,
  Plus,
  Trash2,
} from 'lucide-react';
import type { MediaAsset, Question, QuestionOption, QuestionType } from '@/types/quiz';
import { feedbackHtmlToText } from '@/lib/quiz/quizEditor';
import { QUESTION_TYPE_LABELS } from './BatchToolbar';

interface QuestionEditorCardProps {
  question: Question;
  media: MediaAsset[];
  stimulusHtml?: string;
  isSelected: boolean;
  defaultEditing?: boolean;
  onToggleSelect: (questionId: string) => void;
  onPointsChange: (questionId: string, points: number) => void;
  onTypeChange: (questionId: string, newType: QuestionType) => void;
  onFeedbackChange: (questionId: string, feedbackText: string) => void;
  onPromptChange: (questionId: string, promptText: string) => void;
  onUpdateQuestion: (questionId: string, updater: (q: Question) => Question) => void;
  onDelete: (questionId: string) => void;
}

function hydratePreviewHtml(html: string, media: MediaAsset[]): string {
  if (!html || media.length === 0) return html;
  let hydrated = html;
  for (const asset of media) {
    const dataUri = `data:${asset.mimeType};base64,${asset.dataBase64}`;
    hydrated = hydrated.replaceAll(`src="${asset.zipPath}"`, `src="${dataUri}"`);
  }
  return hydrated;
}

export function QuestionEditorCard({
  question,
  media,
  stimulusHtml,
  isSelected,
  defaultEditing = false,
  onToggleSelect,
  onPointsChange,
  onTypeChange,
  onFeedbackChange,
  onPromptChange,
  onUpdateQuestion,
  onDelete,
}: QuestionEditorCardProps) {
  const [isEditingContent, setIsEditingContent] = useState(defaultEditing);
  const [showFeedbackEditor, setShowFeedbackEditor] = useState(
    Boolean(question.metadata.feedbackHtml),
  );

  const hydratedStem = hydratePreviewHtml(question.promptHtml, media);
  const currentFeedbackText = feedbackHtmlToText(question.metadata.feedbackHtml);

  function handleOptionTextChange(optId: string, text: string) {
    onUpdateQuestion(question.id, (q) => ({
      ...q,
      options: q.options.map((o) =>
        o.id === optId ? { ...o, text, html: text } : o,
      ),
      ...(q.type === 'likert'
        ? {
            answer: {
              kind: 'likert',
              scaleLabels: q.options.map((o) => (o.id === optId ? text : o.text)),
            },
          }
        : {}),
    }));
  }

  function handleToggleCorrectOption(optId: string) {
    onUpdateQuestion(question.id, (q) => {
      if (q.type === 'multiple_response') {
        const updatedOptions = q.options.map((o) =>
          o.id === optId ? { ...o, isCorrect: !o.isCorrect } : o,
        );
        const correctIds = updatedOptions.filter((o) => o.isCorrect).map((o) => o.id);
        return {
          ...q,
          options: updatedOptions,
          answer:
            correctIds.length > 0
              ? { kind: 'multiple_choice', correctOptionIds: correctIds }
              : { kind: 'unresolved', reason: 'Select at least one correct option.' },
        };
      }

      const updatedOptions = q.options.map((o) => ({
        ...o,
        isCorrect: o.id === optId,
      }));
      return {
        ...q,
        options: updatedOptions,
        answer: { kind: 'single_choice', correctOptionId: optId },
      };
    });
  }

  function handleAddOption() {
    onUpdateQuestion(question.id, (q) => {
      const nextIdx = q.options.length + 1;
      const label = String.fromCharCode(64 + nextIdx);
      const newOpt: QuestionOption = {
        id: `opt_${Date.now()}_${nextIdx}`,
        label,
        html: `Option ${label}`,
        text: `Option ${label}`,
        isCorrect: false,
      };
      const nextOptions = [...q.options, newOpt];
      return {
        ...q,
        options: nextOptions,
        ...(q.type === 'likert'
          ? { answer: { kind: 'likert', scaleLabels: nextOptions.map((o) => o.text) } }
          : {}),
      };
    });
  }

  function handleRemoveOption(optId: string) {
    onUpdateQuestion(question.id, (q) => {
      const nextOptions = q.options.filter((o) => o.id !== optId);
      const correctIds = nextOptions.filter((o) => o.isCorrect).map((o) => o.id);
      let nextAnswer = q.answer;
      if (q.type === 'multiple_response') {
        nextAnswer =
          correctIds.length > 0
            ? { kind: 'multiple_choice', correctOptionIds: correctIds }
            : { kind: 'unresolved', reason: 'Select at least one correct option.' };
      } else if (q.type === 'multiple_choice') {
        nextAnswer =
          correctIds.length > 0
            ? { kind: 'single_choice', correctOptionId: correctIds[0] }
            : nextOptions[0]
              ? { kind: 'single_choice', correctOptionId: nextOptions[0].id }
              : { kind: 'unresolved', reason: 'No options remaining.' };
      } else if (q.type === 'likert') {
        nextAnswer = { kind: 'likert', scaleLabels: nextOptions.map((o) => o.text) };
      }
      return { ...q, options: nextOptions, answer: nextAnswer };
    });
  }

  return (
    <article
      className={`rounded-xl border bg-white p-5 shadow-2xs transition ${
        isSelected ? 'border-indigo-400 ring-1 ring-indigo-200' : 'border-slate-200'
      }`}
    >
      {/* Card Header Controls */}
      <div className="mb-3 flex flex-wrap items-center gap-2 border-b border-slate-100 pb-3">
        <input
          type="checkbox"
          aria-label={`Select Question ${question.number}`}
          checked={isSelected}
          onChange={() => onToggleSelect(question.id)}
          className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
        />

        <span className="rounded-md bg-slate-900 px-2.5 py-0.5 text-xs font-semibold text-white">
          Q{question.number}
        </span>

        {/* Question Type Switcher */}
        <select
          aria-label={`Question ${question.number} type`}
          value={question.type}
          onChange={(e) => onTypeChange(question.id, e.target.value as QuestionType)}
          className="rounded-md border border-indigo-200 bg-indigo-50 px-2 py-0.5 text-xs font-medium text-indigo-800 focus:border-indigo-500 focus:outline-none"
        >
          {(Object.keys(QUESTION_TYPE_LABELS) as QuestionType[]).map((typeKey) => (
            <option key={typeKey} value={typeKey}>
              {QUESTION_TYPE_LABELS[typeKey]}
            </option>
          ))}
        </select>

        {/* Individual Points Editor */}
        <div className="flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5">
          <label
            htmlFor={`pts-${question.id}`}
            className="text-xs font-medium text-slate-500"
          >
            Pts:
          </label>
          <input
            id={`pts-${question.id}`}
            type="number"
            min={0}
            step={0.5}
            disabled={question.type === 'likert'}
            value={question.type === 'likert' ? 0 : (question.metadata.points ?? 1)}
            onChange={(e) => {
              const val = Number.parseFloat(e.target.value);
              onPointsChange(question.id, Number.isFinite(val) ? val : 0);
            }}
            className="w-14 bg-transparent text-xs font-semibold text-slate-900 focus:outline-none disabled:text-slate-400"
          />
        </div>

        {question.stimulusId && (
          <span className="rounded-md bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-700">
            Stimulus: {question.stimulusId}
          </span>
        )}
        {question.metadata.bloom && (
          <span className="rounded-md bg-purple-50 px-2 py-0.5 text-xs text-purple-700">
            Bloom: {question.metadata.bloom}
          </span>
        )}
        {question.metadata.difficulty && (
          <span className="rounded-md bg-sky-50 px-2 py-0.5 text-xs text-sky-700">
            Difficulty: {question.metadata.difficulty}
          </span>
        )}
        {question.metadata.topic && (
          <span className="rounded-md bg-slate-100 px-2 py-0.5 text-xs text-slate-700">
            Topic: {question.metadata.topic}
          </span>
        )}
        {question.metadata.dok && (
          <span className="rounded-md bg-orange-50 px-2 py-0.5 text-xs text-orange-700">
            DOK: {question.metadata.dok}
          </span>
        )}

        <div className="ml-auto flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setShowFeedbackEditor((prev) => !prev)}
            className="inline-flex items-center gap-1 whitespace-nowrap rounded-md border border-slate-200 px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <MessageSquare className="h-3.5 w-3.5" />
            {currentFeedbackText ? 'Edit Feedback' : 'Add Feedback'}
          </button>

          <button
            type="button"
            onClick={() => setIsEditingContent((prev) => !prev)}
            className={`inline-flex items-center gap-1 whitespace-nowrap rounded-md border px-2 py-1 text-xs font-medium ${
              isEditingContent
                ? 'border-indigo-300 bg-indigo-50 text-indigo-700'
                : 'border-slate-200 text-slate-700 hover:bg-slate-50'
            }`}
          >
            <Pencil className="h-3.5 w-3.5" />
            {isEditingContent ? 'Done' : 'Edit Question'}
          </button>

          <button
            type="button"
            aria-label={`Delete Question ${question.number}`}
            onClick={() => onDelete(question.id)}
            className="inline-flex items-center rounded-md border border-red-200 p-1 text-red-600 hover:bg-red-50"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Shared Stimulus */}
      {stimulusHtml && (
        <div className="mb-4 rounded-lg border border-emerald-200 bg-emerald-50/40 p-3">
          <div className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-emerald-800">
            Shared Stimulus
          </div>
          <div
            className="quiz-prose text-sm text-slate-800"
            dangerouslySetInnerHTML={{ __html: stimulusHtml }}
          />
        </div>
      )}

      {/* Question Stem */}
      {isEditingContent ? (
        <div className="mb-3">
          <label className="mb-1 block text-xs font-semibold text-slate-600">
            Question Prompt
          </label>
          <textarea
            rows={3}
            value={question.promptText}
            onChange={(e) => onPromptChange(question.id, e.target.value)}
            className="w-full rounded-lg border border-slate-300 p-2.5 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none"
          />
        </div>
      ) : (
        <div
          className="quiz-prose text-sm leading-relaxed text-slate-900"
          dangerouslySetInnerHTML={{ __html: hydratedStem }}
        />
      )}

      {/* Choice Options */}
      {question.options.length > 0 && (
        <ul className="mt-3 space-y-1.5">
          {question.options.map((opt) => (
            <li
              key={opt.id}
              className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-sm ${
                opt.isCorrect
                  ? 'border-emerald-300 bg-emerald-50/70 text-emerald-950'
                  : 'border-slate-200 bg-slate-50/50 text-slate-800'
              }`}
            >
              {isEditingContent ? (
                <>
                  {question.type !== 'likert' && (
                    <input
                      type={question.type === 'multiple_response' ? 'checkbox' : 'radio'}
                      name={`correct-${question.id}`}
                      checked={opt.isCorrect}
                      onChange={() => handleToggleCorrectOption(opt.id)}
                      aria-label={`Mark option ${opt.text} correct`}
                      className="h-4 w-4 text-emerald-600"
                    />
                  )}
                  <input
                    type="text"
                    value={opt.text}
                    onChange={(e) => handleOptionTextChange(opt.id, e.target.value)}
                    className="flex-1 rounded border border-slate-300 bg-white px-2 py-1 text-sm text-slate-900"
                  />
                  {question.type !== 'true_false' && question.options.length > 2 && (
                    <button
                      type="button"
                      onClick={() => handleRemoveOption(opt.id)}
                      className="text-xs text-red-600 hover:underline"
                    >
                      Remove
                    </button>
                  )}
                </>
              ) : (
                <>
                  {opt.isCorrect ? (
                    <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                  ) : (
                    <span className="inline-block h-4 w-4 shrink-0 text-center text-xs font-semibold text-slate-400">
                      {opt.label ?? '•'}
                    </span>
                  )}
                  <div
                    className="quiz-prose flex-1"
                    dangerouslySetInnerHTML={{
                      __html: hydratePreviewHtml(opt.html || opt.text, media),
                    }}
                  />
                </>
              )}
            </li>
          ))}
        </ul>
      )}

      {isEditingContent &&
        (question.type === 'multiple_choice' ||
          question.type === 'multiple_response' ||
          question.type === 'likert') && (
          <button
            type="button"
            onClick={handleAddOption}
            className="mt-2 inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <Plus className="h-3.5 w-3.5" />
            Add Option
          </button>
        )}

      {/* Blanks Editor / Summary */}
      {question.answer.kind === 'text_blanks' && (
        <div className="mt-3 rounded-lg bg-slate-50 p-3 text-xs text-slate-700">
          {isEditingContent ? (
            <div className="space-y-2">
              <div className="font-semibold text-slate-700">
                Accepted Blank Answers (separate variants with `|`)
              </div>
              {question.answer.blanks.map((b, idx) => (
                <div key={b.blankId} className="flex items-center gap-2">
                  <span className="w-16 font-medium">Blank #{b.index}:</span>
                  <input
                    type="text"
                    value={b.acceptedAnswers.join(' | ')}
                    onChange={(e) => {
                      const variants = e.target.value
                        .split('|')
                        .map((s) => s.trim())
                        .filter(Boolean);
                      onUpdateQuestion(question.id, (q) => {
                        if (q.answer.kind !== 'text_blanks') return q;
                        const blanks = q.answer.blanks.map((item, i) =>
                          i === idx ? { ...item, acceptedAnswers: variants } : item,
                        );
                        return { ...q, answer: { kind: 'text_blanks', blanks } };
                      });
                    }}
                    className="flex-1 rounded border border-slate-300 bg-white px-2 py-1 text-xs text-slate-900"
                  />
                </div>
              ))}
            </div>
          ) : (
            <>
              <span className="font-semibold">Accepted Blanks: </span>
              {question.answer.blanks
                .map((b) => `#${b.index}: ${b.acceptedAnswers.join(' | ') || '(missing)'}`)
                .join(' ; ')}
            </>
          )}
        </div>
      )}

      {/* Dropdown Blanks */}
      {question.answer.kind === 'dropdown_blanks' && (
        <div className="mt-3 space-y-1 rounded-lg bg-slate-50 p-3 text-xs text-slate-700">
          {question.answer.dropdowns.map((dd) => (
            <div key={dd.blankId}>
              <span className="font-semibold">[{dd.blankId}]: </span>
              {dd.options
                .map((o) => (o.id === dd.correctOptionId ? `${o.text} (correct)` : o.text))
                .join(' | ')}
            </div>
          ))}
        </div>
      )}

      {/* Matching Editor / Summary */}
      {question.answer.kind === 'matching' && (
        <div className="mt-3 grid gap-1.5 rounded-lg bg-slate-50 p-3 text-xs text-slate-700">
          {isEditingContent
            ? question.answer.pairs.map((pair, idx) => (
                <div key={pair.id} className="flex items-center gap-2">
                  <input
                    type="text"
                    value={pair.prompt}
                    onChange={(e) => {
                      onUpdateQuestion(question.id, (q) => {
                        if (q.answer.kind !== 'matching') return q;
                        const pairs = q.answer.pairs.map((p, i) =>
                          i === idx ? { ...p, prompt: e.target.value } : p,
                        );
                        return { ...q, answer: { ...q.answer, pairs } };
                      });
                    }}
                    className="flex-1 rounded border border-slate-300 bg-white px-2 py-1"
                  />
                  <span>→</span>
                  <input
                    type="text"
                    value={pair.match}
                    onChange={(e) => {
                      onUpdateQuestion(question.id, (q) => {
                        if (q.answer.kind !== 'matching') return q;
                        const pairs = q.answer.pairs.map((p, i) =>
                          i === idx ? { ...p, match: e.target.value } : p,
                        );
                        return { ...q, answer: { ...q.answer, pairs } };
                      });
                    }}
                    className="flex-1 rounded border border-slate-300 bg-white px-2 py-1"
                  />
                </div>
              ))
            : question.answer.pairs.map((p) => (
                <div key={p.id}>
                  <span className="font-semibold">{p.prompt}</span> → {p.match}
                </div>
              ))}
        </div>
      )}

      {/* Numeric Editor / Summary */}
      {question.answer.kind === 'numeric' && (
        <div className="mt-3 rounded-lg bg-slate-50 p-3 text-xs text-slate-700">
          {isEditingContent ? (
            <div className="flex flex-wrap items-center gap-3">
              <label className="flex items-center gap-1.5">
                <span className="font-semibold">Value:</span>
                <input
                  type="number"
                  step="any"
                  value={question.answer.value}
                  onChange={(e) => {
                    const val = Number.parseFloat(e.target.value);
                    onUpdateQuestion(question.id, (q) => {
                      if (q.answer.kind !== 'numeric') return q;
                      return {
                        ...q,
                        answer: { ...q.answer, value: Number.isFinite(val) ? val : 0 },
                      };
                    });
                  }}
                  className="w-24 rounded border border-slate-300 bg-white px-2 py-1"
                />
              </label>
              <label className="flex items-center gap-1.5">
                <span className="font-semibold">Tolerance (±):</span>
                <input
                  type="number"
                  step="any"
                  min={0}
                  value={question.answer.tolerance ?? 0}
                  onChange={(e) => {
                    const tol = Number.parseFloat(e.target.value);
                    onUpdateQuestion(question.id, (q) => {
                      if (q.answer.kind !== 'numeric') return q;
                      return {
                        ...q,
                        answer: {
                          ...q.answer,
                          tolerance: Number.isFinite(tol) && tol >= 0 ? tol : 0,
                        },
                      };
                    });
                  }}
                  className="w-24 rounded border border-slate-300 bg-white px-2 py-1"
                />
              </label>
            </div>
          ) : (
            <>
              <span className="font-semibold">Numeric Target: </span>
              {question.answer.value}
              {question.answer.tolerance
                ? ` ± ${question.answer.tolerance}${question.answer.toleranceType === 'percent' ? '%' : ''}`
                : ''}
            </>
          )}
        </div>
      )}

      {/* Formula Editor / Summary */}
      {question.answer.kind === 'formula' && (
        <div className="mt-3 rounded-lg bg-slate-50 p-3 text-xs text-slate-700">
          {isEditingContent ? (
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-semibold">Formula:</span>
              <input
                type="text"
                value={question.answer.expression}
                onChange={(e) => {
                  onUpdateQuestion(question.id, (q) => {
                    if (q.answer.kind !== 'formula') return q;
                    return {
                      ...q,
                      answer: { ...q.answer, expression: e.target.value },
                    };
                  });
                }}
                className="flex-1 rounded border border-slate-300 bg-white px-2 py-1 font-mono"
              />
            </div>
          ) : (
            <>
              <div>
                <span className="font-semibold">Formula: </span>
                <code>{question.answer.expression}</code>
              </div>
              {question.answer.variables.length > 0 && (
                <div className="mt-1">
                  <span className="font-semibold">Variables: </span>
                  {question.answer.variables
                    .map((v) => `${v.name} ∈ [${v.min}, ${v.max}]`)
                    .join(', ')}
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* General Feedback Editor */}
      {showFeedbackEditor && (
        <div className="mt-3 rounded-lg border border-indigo-200 bg-indigo-50/40 p-3">
          <label
            htmlFor={`fb-${question.id}`}
            className="mb-1 block text-xs font-semibold text-indigo-900"
          >
            General Feedback (exported in Canvas QTI `general_fb`)
          </label>
          <textarea
            id={`fb-${question.id}`}
            rows={2}
            placeholder="Enter feedback shown to students after answering..."
            value={currentFeedbackText}
            onChange={(e) => onFeedbackChange(question.id, e.target.value)}
            className="w-full rounded-md border border-indigo-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none"
          />
        </div>
      )}

      {question.metadata.explanationHtml && (
        <div className="mt-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-700">
          <span className="font-semibold">Explanation: </span>
          <span
            dangerouslySetInnerHTML={{ __html: question.metadata.explanationHtml }}
          />
        </div>
      )}
    </article>
  );
}
