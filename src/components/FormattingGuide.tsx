'use client';

import React, { useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  FileWarning,
  X,
} from 'lucide-react';

interface FormattingGuideProps {
  isOpen: boolean;
  onClose?: () => void;
  variant?: 'panel' | 'collapsible';
}

interface ExampleItem {
  id: string;
  title: string;
  badge: string;
  notes: string;
  snippet: string;
}

const QUESTION_EXAMPLES: ExampleItem[] = [
  {
    id: 'mcq-tf',
    title: 'Multiple Choice & True/False',
    badge: 'MCQ / T-F',
    notes: 'Mark the right option with a trailing * OR use Ans: / Answer Key.',
    snippet: `1. Which planet is closest to the Sun?
A. Venus
B. Mercury *
C. Mars
Points: 2
Feedback: Mercury orbits closest to the Sun.

2. Water boils at 100°C at standard atmospheric pressure.
A. True *
B. False`,
  },
  {
    id: 'mrq',
    title: 'Multiple Response (Select All)',
    badge: 'MRQ',
    notes: 'Mark 2+ options with * or list multiple letters in Ans: (e.g., Ans: A, C).',
    snippet: `3. Select all that apply: Which numbers are prime?
A. 2 *
B. 4
C. 5 *
D. 9`,
  },
  {
    id: 'fib-cloze',
    title: 'Fill-in-the-Blanks & Cloze',
    badge: 'Blanks',
    notes:
      'Use at least 4 underscores (____). When 3+ blanks appear, responses are numbered automatically.',
    snippet: `4. The three states of matter are ____, ____, and ____.
Ans: 1. solid; 2. liquid; 3. gas

5. Inline cloze: Water freezes at [0] degrees [Celsius].`,
  },
  {
    id: 'dropdown',
    title: 'Cloze Dropdown',
    badge: 'Dropdown',
    notes: 'Wrap slash-separated choices in brackets and mark the correct one with *.',
    snippet: `6. The chemical formula for water is [H2O* / CO2 / NaCl] at [room* / plasma] temperature.`,
  },
  {
    id: 'numeric-formula',
    title: 'Numeric (with Tolerance) & Formula',
    badge: 'Math',
    notes:
      'Supports ± or +- tolerances, ranges (10..15), and Canvas Formula questions with variable bounds.',
    snippet: `7. Estimate pi to two decimal places.
Ans: 3.14 ± 0.02

8. [Formula] Find the area of a rectangle with width [w] and height [h].
Formula: w * h; w=[2..10]; h=[3..12]; tolerance=0.01`,
  },
  {
    id: 'matching-likert',
    title: 'Matching, Likert & Open-Ended',
    badge: 'Other Types',
    notes:
      'Use -> for matching pairs, standard agreement scales (no *) for Likert, or omit choices for Open-Ended.',
    snippet: `9. [Matching] Match each protocol to its default port.
HTTP -> 80
HTTPS -> 443
SSH -> 22

10. I feel confident using this converter.
A. Strongly Disagree
B. Disagree
C. Neutral
D. Agree
E. Strongly Agree`,
  },
  {
    id: 'stimuli-meta',
    title: 'Shared Stimuli, Directives & Metadata',
    badge: 'Advanced',
    notes:
      'Link passages to question ranges, add trailing Key: Value metadata, or keep tags in the body with @getmarked skip metadata extraction.',
    snippet: `Read the passage below to answer questions 1 to 2.
Cellular respiration converts glucose into ATP inside mitochondria.

1. Which organelle produces most ATP?
A. Ribosome
B. Mitochondrion *
Bloom: Remember
Difficulty: Easy
Topic: Cell Biology
Points: 2
Explanation: Oxidative phosphorylation occurs in mitochondria.

Answer Key
2. True`,
  },
];

export function FormattingGuide({
  isOpen,
  onClose,
  variant = 'panel',
}: FormattingGuideProps) {
  const [activeTab, setActiveTab] = useState<string>(QUESTION_EXAMPLES[0].id);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [expandedTroubleshooting, setExpandedTroubleshooting] = useState(true);

  if (!isOpen) return null;

  const activeExample =
    QUESTION_EXAMPLES.find((e) => e.id === activeTab) ?? QUESTION_EXAMPLES[0];

  async function handleCopy(item: ExampleItem) {
    try {
      await navigator.clipboard.writeText(item.snippet);
      setCopiedId(item.id);
      setTimeout(() => setCopiedId((prev) => (prev === item.id ? null : prev)), 1800);
    } catch {
      // Clipboard API unavailable; ignore gracefully.
    }
  }

  return (
    <section
      aria-label="DOCX Quiz Formatting Guide"
      className="rounded-xl border border-indigo-200 bg-white p-5 shadow-xs"
    >
      <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3">
        <div className="flex items-center gap-2.5">
          <div className="rounded-lg bg-indigo-50 p-2 text-indigo-600">
            <BookOpen className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-base font-bold text-slate-900">
              DOCX Quiz Formatting Guide
            </h2>
            <p className="text-xs text-slate-600">
              Follow these rules and copy-ready patterns if your Word file fails to upload or
              questions are misclassified.
            </p>
          </div>
        </div>

        {onClose && variant === 'panel' && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close formatting guide"
            className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      {/* Troubleshooting Checklist */}
      <div className="mt-4 rounded-lg border border-amber-200 bg-amber-50/50 p-3.5">
        <button
          type="button"
          onClick={() => setExpandedTroubleshooting((prev) => !prev)}
          className="flex w-full items-center justify-between text-left text-xs font-semibold uppercase tracking-wide text-amber-900"
        >
          <span className="flex items-center gap-1.5">
            <FileWarning className="h-4 w-4 text-amber-600" />
            Common Upload &amp; Parsing Fixes
          </span>
          {expandedTroubleshooting ? (
            <ChevronUp className="h-4 w-4" />
          ) : (
            <ChevronDown className="h-4 w-4" />
          )}
        </button>

        {expandedTroubleshooting && (
          <ul className="mt-2.5 grid gap-2 text-xs text-slate-700 sm:grid-cols-2">
            <li className="flex items-start gap-2 rounded-md bg-white/80 p-2.5 border border-amber-100">
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-red-600" />
              <div>
                <span className="font-semibold text-slate-900">
                  MHT / Web-saved .docx error:
                </span>{' '}
                Open the file in Microsoft Word, choose <strong>File → Save As</strong>, and select{' '}
                <strong>Word Document (*.docx)</strong>.
              </div>
            </li>
            <li className="flex items-start gap-2 rounded-md bg-white/80 p-2.5 border border-amber-100">
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600" />
              <div>
                <span className="font-semibold text-slate-900">
                  No questions detected:
                </span>{' '}
                Number every question clearly (<code>1. </code>, <code>2. </code>, or{' '}
                <code>Q1. </code>) and put options on separate lines (<code>A. </code>,{' '}
                <code>B. </code>).
              </div>
            </li>
            <li className="flex items-start gap-2 rounded-md bg-white/80 p-2.5 border border-amber-100">
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600" />
              <div>
                <span className="font-semibold text-slate-900">
                  Charts, SmartArt &amp; Equations:
                </span>{' '}
                Native Word charts/shapes do not export to QTI—replace them with PNG/JPG
                screenshots. Verify Word/MathType equations in the preview.
              </div>
            </li>
            <li className="flex items-start gap-2 rounded-md bg-white/80 p-2.5 border border-amber-100">
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-indigo-600" />
              <div>
                <span className="font-semibold text-slate-900">
                  Metadata &amp; Code Blocks:
                </span>{' '}
                Put <code>@getmarked skip metadata extraction</code> in paragraph 1 to keep tags
                like <code>DOK:</code> in the stem. Use <code>Consolas</code>/<code>Courier</code>{' '}
                for code blocks.
              </div>
            </li>
          </ul>
        )}
      </div>

      {/* Supported Format Examples */}
      <div className="mt-4">
        <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
          Supported Question Syntax Examples
        </div>

        <div className="flex flex-wrap gap-1.5">
          {QUESTION_EXAMPLES.map((item) => {
            const isActive = item.id === activeExample.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`rounded-lg px-2.5 py-1.5 text-xs font-medium transition ${
                  isActive
                    ? 'bg-indigo-600 text-white shadow-2xs'
                    : 'border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                }`}
              >
                {item.title}
              </button>
            );
          })}
        </div>

        <div className="mt-3 rounded-lg border border-slate-200 bg-slate-950 p-3.5 text-slate-100">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-2">
            <div>
              <span className="mr-2 rounded bg-indigo-500/20 px-1.5 py-0.5 text-[11px] font-semibold text-indigo-300">
                {activeExample.badge}
              </span>
              <span className="text-xs text-slate-300">{activeExample.notes}</span>
            </div>
            <button
              type="button"
              onClick={() => void handleCopy(activeExample)}
              className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-slate-900 px-2.5 py-1 text-xs font-medium text-slate-200 hover:bg-slate-800"
            >
              {copiedId === activeExample.id ? (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald-400" />
                  Copied
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" />
                  Copy
                </>
              )}
            </button>
          </div>
          <pre className="overflow-x-auto text-xs leading-relaxed text-slate-100">
            <code>{activeExample.snippet}</code>
          </pre>
        </div>
      </div>
    </section>
  );
}
