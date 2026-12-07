'use client';

import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  Code2,
  Download,
  FilePlus2,
  FileText,
  Image as ImageIcon,
  Layers,
  Loader2,
  Plus,
  Upload,
  XCircle,
} from 'lucide-react';
import type { MediaAsset, QuestionType, QuizDocument } from '@/types/quiz';
import {
  addQuestionToQuiz,
  batchUpdateQuestionFeedback,
  batchUpdateQuestionPoints,
  changeQuestionType,
  createEmptyQuizDocument,
  deleteQuestionFromQuiz,
  updateQuestionById,
  updateQuestionFeedback,
  updateQuestionPoints,
  updateQuestionPrompt,
} from '@/lib/quiz/quizEditor';
import { BatchToolbar, QUESTION_TYPE_LABELS } from '@/components/BatchToolbar';
import { FormattingGuide } from '@/components/FormattingGuide';
import { QuestionEditorCard } from '@/components/QuestionEditorCard';

interface ApiErrorPayload {
  code?: string;
  error: string;
  suggestion?: string;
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

export default function HomePage() {
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [quiz, setQuiz] = useState<QuizDocument | null>(null);
  const [selectedQuestionIds, setSelectedQuestionIds] = useState<string[]>([]);
  const [newlyAddedIds, setNewlyAddedIds] = useState<Set<string>>(new Set());
  const [footerNewType, setFooterNewType] = useState<QuestionType>('multiple_choice');
  const [errorInfo, setErrorInfo] = useState<ApiErrorPayload | null>(null);
  const [isLoadingPreview, setIsLoadingPreview] = useState(false);
  const [isDownloading, setIsDownloading] = useState(false);
  const [showRawJson, setShowRawJson] = useState(false);
  const [showFormattingGuide, setShowFormattingGuide] = useState(false);
  const [isDragging, setIsDragging] = useState(false);

  const stimulusMap = useMemo(() => {
    const map = new Map<string, string>();
    if (!quiz) return map;
    for (const stim of quiz.stimuli) {
      map.set(stim.id, hydratePreviewHtml(stim.contentHtml, quiz.media));
    }
    return map;
  }, [quiz]);

  async function handleFileSelection(file: File) {
    setSelectedFile(file);
    setErrorInfo(null);
    setQuiz(null);
    setSelectedQuestionIds([]);
    setNewlyAddedIds(new Set());
    setIsLoadingPreview(true);

    try {
      const formData = new FormData();
      formData.append('file', file);

      const response = await fetch('/api/preview', {
        method: 'POST',
        body: formData,
      });

      const payload = await response.json();
      if (!response.ok) {
        setErrorInfo(payload as ApiErrorPayload);
        setShowFormattingGuide(true);
        return;
      }

      const parsedQuiz = payload.quiz as QuizDocument;
      setQuiz(parsedQuiz);
      if (parsedQuiz.questions.length === 0) {
        setShowFormattingGuide(true);
      }
    } catch {
      setErrorInfo({
        error: 'Failed to communicate with the conversion server.',
        suggestion: 'Verify the local server is running and try again.',
      });
    } finally {
      setIsLoadingPreview(false);
    }
  }

  async function handleDownloadQti() {
    if (!quiz) return;
    setIsDownloading(true);
    setErrorInfo(null);

    try {
      const response = await fetch('/api/convert', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ quiz }),
      });

      if (!response.ok) {
        const errPayload = (await response.json()) as ApiErrorPayload;
        setErrorInfo(errPayload);
        return;
      }

      const blob = await response.blob();
      const disposition = response.headers.get('content-disposition') ?? '';
      const filenameMatch = disposition.match(/filename="([^"]+)"/);
      const downloadName = filenameMatch?.[1] ?? 'quiz_qti12.zip';

      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = downloadName;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
    } catch {
      setErrorInfo({
        error: 'Failed to package QTI 1.2 .zip archive.',
      });
    } finally {
      setIsDownloading(false);
    }
  }

  function handleStartBlankQuiz() {
    setSelectedFile(null);
    setErrorInfo(null);
    const created = createEmptyQuizDocument();
    setQuiz(created);
    setSelectedQuestionIds([]);
    setNewlyAddedIds(new Set(created.questions.map((q) => q.id)));
  }

  function handleToggleSelect(questionId: string) {
    setSelectedQuestionIds((prev) =>
      prev.includes(questionId)
        ? prev.filter((id) => id !== questionId)
        : [...prev, questionId],
    );
  }

  function handleAddQuestion(type: QuestionType) {
    if (!quiz) return;
    const { quiz: nextQuiz, newQuestionId } = addQuestionToQuiz(quiz, type);
    setQuiz(nextQuiz);
    setNewlyAddedIds((prev) => new Set(prev).add(newQuestionId));
  }

  function handleDeleteQuestion(questionId: string) {
    if (!quiz) return;
    setQuiz(deleteQuestionFromQuiz(quiz, questionId));
    setSelectedQuestionIds((prev) => prev.filter((id) => id !== questionId));
  }

  return (
    <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6 lg:px-8">
      <header className="mb-8 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
            DOCX → Canvas QTI 1.2 Converter
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Ingest classroom Word quizzes, edit points, general feedback, and question types,
            or add new questions before exporting to Canvas QTI 1.2.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowFormattingGuide((prev) => !prev)}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-3.5 py-2 text-sm font-medium shadow-xs transition ${
              showFormattingGuide
                ? 'border-indigo-300 bg-indigo-50 text-indigo-800'
                : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            <BookOpen className="h-4 w-4" />
            {showFormattingGuide ? 'Hide Formatting Guide' : 'Formatting Guide'}
          </button>

          {quiz && (
            <>
              <button
                type="button"
                onClick={() => setShowRawJson((prev) => !prev)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 shadow-xs transition hover:bg-slate-50"
              >
                <Code2 className="h-4 w-4" />
                {showRawJson ? 'Hide JSON' : 'Inspect JSON'}
              </button>

              <button
                type="button"
                onClick={handleDownloadQti}
                disabled={isDownloading || quiz.questions.length === 0}
                className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white shadow-xs transition hover:bg-indigo-700 disabled:opacity-60"
              >
                {isDownloading ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Download className="h-4 w-4" />
                )}
                Download QTI 1.2 (.zip)
              </button>
            </>
          )}
        </div>
      </header>

      {/* Dropzone */}
      <section
        onDragOver={(e) => {
          e.preventDefault();
          setIsDragging(true);
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setIsDragging(false);
          const dropped = e.dataTransfer.files?.[0];
          if (dropped) void handleFileSelection(dropped);
        }}
        className={`rounded-xl border-2 border-dashed p-8 text-center transition ${
          isDragging
            ? 'border-indigo-500 bg-indigo-50/60'
            : 'border-slate-300 bg-white hover:border-slate-400'
        }`}
      >
        <input
          id="docx-upload"
          type="file"
          accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void handleFileSelection(file);
          }}
        />
        <label
          htmlFor="docx-upload"
          className="flex cursor-pointer flex-col items-center justify-center gap-2"
        >
          <div className="rounded-full bg-indigo-50 p-3 text-indigo-600">
            {isLoadingPreview ? (
              <Loader2 className="h-6 w-6 animate-spin" />
            ) : (
              <Upload className="h-6 w-6" />
            )}
          </div>
          <span className="text-base font-semibold text-slate-800">
            {isLoadingPreview
              ? `Parsing ${selectedFile?.name ?? 'document'}...`
              : 'Drop your .docx quiz file here or click to browse'}
          </span>
          <span className="text-xs text-slate-500">
            Supports MCQ, MRQ, True/False, Cloze, Fill-in-the-blanks, Matching, Numeric, Formula,
            Likert &amp; Open-Ended
          </span>
        </label>

        {!quiz && (
          <div className="mt-4 flex justify-center">
            <button
              type="button"
              onClick={handleStartBlankQuiz}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-slate-50 px-3.5 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-100"
            >
              <FilePlus2 className="h-4 w-4 text-indigo-600" />
              Or start a blank quiz from scratch
            </button>
          </div>
        )}
      </section>

      {/* Error Banner */}
      {errorInfo && (
        <div className="mt-6 rounded-xl border border-red-200 bg-red-50 p-4 text-red-900">
          <div className="flex items-start gap-3">
            <XCircle className="mt-0.5 h-5 w-5 shrink-0 text-red-600" />
            <div className="flex-1">
              <h2 className="font-semibold">
                {errorInfo.code === 'MHT_FILE_DETECTED'
                  ? 'MHT-Saved Document Detected'
                  : 'Could Not Process File'}
              </h2>
              <p className="mt-1 text-sm">{errorInfo.error}</p>
              {errorInfo.suggestion && (
                <p className="mt-2 rounded-md bg-white/80 px-3 py-2 text-xs font-medium text-red-800">
                  Tip: {errorInfo.suggestion}
                </p>
              )}
              {!showFormattingGuide && (
                <button
                  type="button"
                  onClick={() => setShowFormattingGuide(true)}
                  className="mt-2.5 inline-flex items-center gap-1.5 rounded-md border border-red-300 bg-white px-2.5 py-1 text-xs font-semibold text-red-800 hover:bg-red-100/60"
                >
                  <BookOpen className="h-3.5 w-3.5" />
                  Open Formatting Guide
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Formatting Guide */}
      {showFormattingGuide && (
        <div className="mt-6">
          <FormattingGuide
            isOpen={showFormattingGuide}
            onClose={() => setShowFormattingGuide(false)}
          />
        </div>
      )}

      {/* Parsed & Editable Quiz Workspace */}
      {quiz && (
        <div className="mt-8 space-y-6">
          {/* Summary Cards */}
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
            <StatCard
              icon={<FileText className="h-4 w-4 text-indigo-600" />}
              label="Questions"
              value={String(quiz.stats.totalQuestions)}
              sub={`${quiz.stats.totalPoints} total pts`}
            />
            <StatCard
              icon={<Layers className="h-4 w-4 text-emerald-600" />}
              label="Shared Stimuli"
              value={String(quiz.stats.stimuliCount)}
              sub="Attached to ranges"
            />
            <StatCard
              icon={<ImageIcon className="h-4 w-4 text-sky-600" />}
              label="Media Assets"
              value={String(quiz.stats.mediaCount)}
              sub="Bundled in media/"
            />
            <StatCard
              icon={<AlertTriangle className="h-4 w-4 text-amber-600" />}
              label="Warnings"
              value={String(quiz.stats.warningCount)}
              sub={quiz.directives.skipMetadataExtraction ? 'Metadata preserved' : 'Metadata parsed'}
            />
          </div>

          {/* Batch Editing & Add Question Toolbar */}
          <BatchToolbar
            quizTitle={quiz.title}
            totalQuestions={quiz.questions.length}
            selectedCount={selectedQuestionIds.length}
            onTitleChange={(title) => setQuiz({ ...quiz, title })}
            onSelectAll={() => setSelectedQuestionIds(quiz.questions.map((q) => q.id))}
            onClearSelection={() => setSelectedQuestionIds([])}
            onBatchPoints={(pts) =>
              setQuiz(batchUpdateQuestionPoints(quiz, pts, selectedQuestionIds))
            }
            onBatchFeedback={(fb) =>
              setQuiz(batchUpdateQuestionFeedback(quiz, fb, selectedQuestionIds))
            }
            onAddQuestion={handleAddQuestion}
          />

          {/* Type Breakdown + Directives */}
          <div className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-white p-4">
            <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              Question Types:
            </span>
            {Object.entries(quiz.stats.byType).map(([type, count]) => (
              <span
                key={type}
                className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-700"
              >
                {QUESTION_TYPE_LABELS[type as QuestionType] ?? type}: {count}
              </span>
            ))}
            {quiz.directives.skipMetadataExtraction && (
              <span className="ml-auto rounded-full bg-amber-100 px-3 py-1 text-xs font-medium text-amber-800">
                @getmarked skip metadata extraction active
              </span>
            )}
          </div>

          {/* Warnings Panel */}
          {quiz.warnings.length > 0 && (
            <section className="rounded-xl border border-amber-200 bg-amber-50/70 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="flex items-center gap-2 text-sm font-semibold text-amber-900">
                  <AlertTriangle className="h-4 w-4 text-amber-600" />
                  Conversion Warnings ({quiz.warnings.length})
                </h2>
                {!showFormattingGuide && (
                  <button
                    type="button"
                    onClick={() => setShowFormattingGuide(true)}
                    className="inline-flex items-center gap-1 rounded-md border border-amber-300 bg-white px-2.5 py-1 text-xs font-semibold text-amber-900 hover:bg-amber-100/60"
                  >
                    <BookOpen className="h-3.5 w-3.5" />
                    Check Formatting Guide
                  </button>
                )}
              </div>
              <ul className="mt-3 space-y-2">
                {quiz.warnings.map((w, idx) => (
                  <li
                    key={`${w.code}-${idx}`}
                    className="rounded-lg border border-amber-200/80 bg-white px-3 py-2 text-sm text-slate-800"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded bg-amber-100 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-amber-800">
                        {w.code}
                      </span>
                      {w.location && (
                        <span className="text-xs font-medium text-slate-500">{w.location}</span>
                      )}
                    </div>
                    <p className="mt-1">{w.message}</p>
                    {w.suggestion && (
                      <p className="mt-1 text-xs text-slate-600">
                        Suggestion: {w.suggestion}
                      </p>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          )}

          {/* Optional Raw Intermediate JSON */}
          {showRawJson && (
            <section className="rounded-xl border border-slate-200 bg-slate-900 p-4 text-slate-100">
              <div className="mb-2 flex items-center justify-between text-xs text-slate-400">
                <span>Intermediate QuizDocument JSON</span>
                <span>{quiz.sourceFilename}</span>
              </div>
              <pre className="max-h-96 overflow-auto text-xs leading-relaxed">
                {JSON.stringify(
                  {
                    ...quiz,
                    media: quiz.media.map((m) => ({
                      ...m,
                      dataBase64: `<${m.byteLength} bytes base64>`,
                    })),
                  },
                  null,
                  2,
                )}
              </pre>
            </section>
          )}

          {/* Editable Question Cards */}
          <section className="space-y-4">
            <h2 className="text-lg font-semibold text-slate-900">
              Questions ({quiz.questions.length})
            </h2>
            {quiz.questions.map((q) => (
              <QuestionEditorCard
                key={q.id}
                question={q}
                media={quiz.media}
                stimulusHtml={q.stimulusId ? stimulusMap.get(q.stimulusId) : undefined}
                isSelected={selectedQuestionIds.includes(q.id)}
                defaultEditing={newlyAddedIds.has(q.id)}
                onToggleSelect={handleToggleSelect}
                onPointsChange={(qId, pts) => setQuiz(updateQuestionPoints(quiz, qId, pts))}
                onTypeChange={(qId, newType) => setQuiz(changeQuestionType(quiz, qId, newType))}
                onFeedbackChange={(qId, fb) => setQuiz(updateQuestionFeedback(quiz, qId, fb))}
                onPromptChange={(qId, text) => setQuiz(updateQuestionPrompt(quiz, qId, text))}
                onUpdateQuestion={(qId, updater) =>
                  setQuiz(updateQuestionById(quiz, qId, updater))
                }
                onDelete={handleDeleteQuestion}
              />
            ))}

            {/* Bottom Quick-Add Bar */}
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-dashed border-emerald-300 bg-emerald-50/40 p-4">
              <span className="text-sm font-medium text-emerald-950">
                Need another item? Append a new question to this quiz:
              </span>
              <div className="flex items-center gap-2">
                <select
                  aria-label="Footer new question type"
                  value={footerNewType}
                  onChange={(e) => setFooterNewType(e.target.value as QuestionType)}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900"
                >
                  {(Object.keys(QUESTION_TYPE_LABELS) as QuestionType[]).map((typeKey) => (
                    <option key={typeKey} value={typeKey}>
                      {QUESTION_TYPE_LABELS[typeKey]}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => handleAddQuestion(footerNewType)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-1.5 text-sm font-semibold text-white transition hover:bg-emerald-700"
                >
                  <Plus className="h-4 w-4" />
                  Add Question
                </button>
              </div>
            </div>
          </section>
        </div>
      )}
    </main>
  );
}

function StatCard({
  icon,
  label,
  value,
  sub,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  sub: string;
}) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-2xs">
      <div className="flex items-center justify-between text-xs font-medium text-slate-500">
        <span>{label}</span>
        {icon}
      </div>
      <div className="mt-2 text-2xl font-bold text-slate-900">{value}</div>
      <div className="mt-0.5 text-xs text-slate-500">{sub}</div>
    </div>
  );
}
