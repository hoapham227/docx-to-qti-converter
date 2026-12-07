'use client';

import React, { useState } from 'react';
import { CheckSquare, MessageSquarePlus, Plus, Coins, Square } from 'lucide-react';
import type { QuestionType } from '@/types/quiz';

export const QUESTION_TYPE_LABELS: Record<QuestionType, string> = {
  multiple_choice: 'Multiple Choice',
  multiple_response: 'Multiple Response',
  true_false: 'True / False',
  fill_in_blank: 'Fill-in-the-Blank',
  cloze_blank: 'Cloze (Blank)',
  cloze_dropdown: 'Cloze (Dropdown)',
  matching: 'Matching',
  numeric: 'Numeric',
  formula: 'Formula',
  likert: 'Likert',
  open_ended: 'Open-Ended',
};

interface BatchToolbarProps {
  quizTitle: string;
  totalQuestions: number;
  selectedCount: number;
  onTitleChange: (title: string) => void;
  onSelectAll: () => void;
  onClearSelection: () => void;
  onBatchPoints: (points: number) => void;
  onBatchFeedback: (feedback: string) => void;
  onAddQuestion: (type: QuestionType) => void;
}

export function BatchToolbar({
  quizTitle,
  totalQuestions,
  selectedCount,
  onTitleChange,
  onSelectAll,
  onClearSelection,
  onBatchPoints,
  onBatchFeedback,
  onAddQuestion,
}: BatchToolbarProps) {
  const [batchPoints, setBatchPoints] = useState<string>('1');
  const [batchFeedback, setBatchFeedback] = useState<string>('');
  const [newQuestionType, setNewQuestionType] = useState<QuestionType>('multiple_choice');

  const scopeLabel =
    selectedCount > 0 ? `Selected (${selectedCount})` : `All (${totalQuestions})`;

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-2xs space-y-4">
      {/* Row 1: Quiz Title & Selection */}
      <div className="flex flex-col gap-3 border-b border-slate-100 pb-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-1 items-center gap-2">
          <label
            htmlFor="quiz-title-input"
            className="text-xs font-semibold uppercase tracking-wide text-slate-500 shrink-0"
          >
            Quiz Title
          </label>
          <input
            id="quiz-title-input"
            type="text"
            value={quizTitle}
            onChange={(e) => onTitleChange(e.target.value)}
            className="w-full max-w-md rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-medium text-slate-900 focus:border-indigo-500 focus:outline-none"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onSelectAll}
            className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
          >
            <CheckSquare className="h-3.5 w-3.5" />
            Select All
          </button>
          <button
            type="button"
            onClick={onClearSelection}
            disabled={selectedCount === 0}
            className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-40"
          >
            <Square className="h-3.5 w-3.5" />
            Clear ({selectedCount})
          </button>
        </div>
      </div>

      {/* Row 2: Batch Points, Batch Feedback, Add Question */}
      <div className="grid gap-3 lg:grid-cols-3">
        {/* Batch Points */}
        <div className="flex min-w-0 flex-wrap items-center gap-2 rounded-lg border border-slate-200 bg-slate-50/70 p-2.5">
          <Coins className="h-4 w-4 shrink-0 text-amber-600" />
          <input
            type="number"
            min={0}
            step={0.5}
            aria-label="Batch points value"
            value={batchPoints}
            onChange={(e) => setBatchPoints(e.target.value)}
            className="w-20 rounded-md border border-slate-300 bg-white px-2 py-1 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none"
          />
          <button
            type="button"
            onClick={() => {
              const parsed = Number.parseFloat(batchPoints);
              if (Number.isFinite(parsed) && parsed >= 0) {
                onBatchPoints(parsed);
              }
            }}
            className="min-w-0 flex-1 whitespace-nowrap rounded-md bg-slate-800 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-slate-900"
          >
            Set Points ({scopeLabel})
          </button>
        </div>

        {/* Batch General Feedback */}
        <div className="flex min-w-0 flex-wrap items-center gap-2 rounded-lg border border-slate-200 bg-slate-50/70 p-2.5">
          <MessageSquarePlus className="h-4 w-4 shrink-0 text-indigo-600" />
          <input
            type="text"
            aria-label="Batch general feedback"
            placeholder="General feedback for items..."
            value={batchFeedback}
            onChange={(e) => setBatchFeedback(e.target.value)}
            className="min-w-0 flex-1 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none"
          />
          <button
            type="button"
            onClick={() => onBatchFeedback(batchFeedback)}
            className="shrink-0 whitespace-nowrap rounded-md bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-indigo-700"
          >
            Apply ({scopeLabel})
          </button>
        </div>

        {/* Add Question */}
        <div className="flex min-w-0 flex-wrap items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50/50 p-2.5">
          <select
            aria-label="New question type"
            value={newQuestionType}
            onChange={(e) => setNewQuestionType(e.target.value as QuestionType)}
            className="min-w-0 flex-1 rounded-md border border-slate-300 bg-white px-2 py-1 text-sm text-slate-900 focus:border-emerald-600 focus:outline-none"
          >
            {(Object.keys(QUESTION_TYPE_LABELS) as QuestionType[]).map((typeKey) => (
              <option key={typeKey} value={typeKey}>
                {QUESTION_TYPE_LABELS[typeKey]}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => onAddQuestion(newQuestionType)}
            className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-emerald-700"
          >
            <Plus className="h-3.5 w-3.5" />
            Add Question
          </button>
        </div>
      </div>
    </section>
  );
}
