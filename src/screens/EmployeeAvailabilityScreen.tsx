import React, { useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Check,
  CheckCircle2,
  Clock,
  Loader2,
  Save,
  Sparkles,
  X,
} from 'lucide-react';
import { GeminiApiKeyControl } from '../components/GeminiApiKeyControl';
import { WeekSelector } from '../components/WeekSelector';
import { useApp } from '../context/useApp';
import { parseEmployeePromptWithGemini } from '../services/geminiService';
import {
  type AvailabilityStatus,
  DAYS_OF_WEEK,
  DEFAULT_GRID_DAYS,
  type DayOfWeek,
  type EmployeeAIParseResult,
  SHIFT_TYPES,
  type SlotKey,
  getShortDateForDay,
  makeSlotKey,
} from '../types';

function formatStatusLabel(status: AvailabilityStatus): string {
  if (status === 'Unavailable') return 'Unavailable (Time-off)';
  return status;
}

export const EmployeeAvailabilityScreen: React.FC = () => {
  const {
    state,
    currentUser,
    selectedWeekId,
    setSelectedWeekId,
    saveEmployeeAvailability,
  } = useApp();

  const currentWeek = state.weeks[selectedWeekId];
  const weeksMeta = {
    current: state.weeks.current.meta,
    next: state.weeks.next.meta,
  };

  const savedAvailability = currentUser
    ? currentWeek.availability[currentUser.id]
    : undefined;

  const [draftSlots, setDraftSlots] = useState<
    Record<SlotKey, AvailabilityStatus>
  >(
    () =>
      ({
        ...(savedAvailability?.slots ?? {}),
      }) as Record<SlotKey, AvailabilityStatus>
  );
  const [recentlyAppliedKeys, setRecentlyAppliedKeys] = useState<Set<SlotKey>>(
    new Set()
  );
  const [banner, setBanner] = useState<{
    type: 'success' | 'info';
    message: string;
  } | null>(null);

  // Employee AI Assistant state
  const [aiPrompt, setAiPrompt] = useState('');
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiPreview, setAiPreview] = useState<EmployeeAIParseResult | null>(
    null
  );
  const aiTextareaRef = useRef<HTMLTextAreaElement | null>(null);

  const gridDays: DayOfWeek[] = useMemo(() => {
    const hasSaturday = currentWeek.shifts.some((s) => s.day === 'Saturday');
    return hasSaturday ? [...DAYS_OF_WEEK] : [...DEFAULT_GRID_DAYS];
  }, [currentWeek.shifts]);

  const isDirty = useMemo(() => {
    if (!savedAvailability) return false;
    for (const day of DAYS_OF_WEEK) {
      for (const st of SHIFT_TYPES) {
        const key = makeSlotKey(day, st);
        const saved = savedAvailability.slots[key] ?? 'Available';
        const draft = draftSlots[key] ?? 'Available';
        if (saved !== draft) return true;
      }
    }
    return false;
  }, [savedAvailability, draftSlots]);

  // Detect conflicts between AI-parsed items and current grid selections
  const previewConflicts = useMemo(() => {
    if (!aiPreview) return [];
    return aiPreview.items
      .map((item) => {
        const key = makeSlotKey(item.day, item.shiftType);
        const currentStatus = draftSlots[key] ?? 'Available';
        if (currentStatus !== item.status) {
          return {
            key,
            day: item.day,
            shiftType: item.shiftType,
            currentStatus,
            newStatus: item.status,
            message: `Conflict detected: ${item.day} ${item.shiftType} is currently marked ${formatStatusLabel(currentStatus)}. Confirming will override it to ${formatStatusLabel(item.status)}.`,
          };
        }
        return null;
      })
      .filter((c): c is NonNullable<typeof c> => c !== null);
  }, [aiPreview, draftSlots]);

  if (!currentUser || currentUser.userRole !== 'Employee') return null;

  const handleSetSlot = (
    day: DayOfWeek,
    shiftType: 'Morning' | 'Evening',
    status: AvailabilityStatus
  ) => {
    const key = makeSlotKey(day, shiftType);
    setDraftSlots((prev) => ({
      ...prev,
      [key]: status,
    }));
    setRecentlyAppliedKeys((prev) => {
      if (!prev.has(key)) return prev;
      const next = new Set(prev);
      next.delete(key);
      return next;
    });
    setBanner(null);
  };

  const submittedAt = savedAvailability?.submittedAt ?? null;
  const canSaveAvailability = !submittedAt || isDirty;

  const handleSaveAvailability = () => {
    if (!canSaveAvailability) return;
    const ts = saveEmployeeAvailability(
      selectedWeekId,
      currentUser.id,
      draftSlots
    );
    setRecentlyAppliedKeys(new Set());
    setBanner({
      type: 'success',
      message: `Availability saved for ${currentWeek.meta.label} (${ts}). Your manager will use this on the next schedule generation.`,
    });
  };

  const handleParseWithAI = async () => {
    if (!aiPrompt.trim() || aiLoading) return;
    setAiLoading(true);
    setAiError(null);
    setAiPreview(null);
    setBanner(null);

    try {
      const parsed = await parseEmployeePromptWithGemini(
        aiPrompt,
        currentUser.name
      );
      setAiPreview(parsed);
    } catch (err) {
      setAiError(
        err instanceof Error
          ? err.message
          : 'Failed to parse availability note with Gemini API.'
      );
    } finally {
      setAiLoading(false);
    }
  };

  const canConfirmAI = Boolean(
    aiPreview && !aiPreview.ambiguous && aiPreview.items.length > 0
  );

  const handleConfirmAndApply = () => {
    if (!aiPreview || !canConfirmAI) return;
    const updatedKeys = new Set<SlotKey>();
    const nextSlots: Record<SlotKey, AvailabilityStatus> = { ...draftSlots };

    for (const item of aiPreview.items) {
      const key = makeSlotKey(item.day, item.shiftType);
      nextSlots[key] = item.status;
      updatedKeys.add(key);
    }

    setDraftSlots(nextSlots);
    setRecentlyAppliedKeys(updatedKeys);
    setAiPreview(null);
    setAiPrompt('');
    setBanner({
      type: 'info',
      message: `Applied ${aiPreview.items.length} availability update${aiPreview.items.length === 1 ? '' : 's'} to your grid. Review and click "Save Availability" to submit.`,
    });
  };

  const handleCancelAI = () => {
    setAiPreview(null);
    setAiError(null);
    aiTextareaRef.current?.focus();
  };

  return (
    <main className="mx-auto max-w-7xl space-y-6 px-4 py-6 sm:px-6 lg:px-8">
      {/* Header Row */}
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-2xl font-bold tracking-tight text-slate-900">
              Availability &amp; AI Input
            </h1>
            {submittedAt ? (
              <span
                id="availability-status-badge"
                className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-800"
              >
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                <span>Saved — {submittedAt}</span>
              </span>
            ) : (
              <span
                id="availability-status-badge"
                className="inline-flex items-center gap-1.5 rounded-full border border-amber-200 bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-800"
              >
                <Clock className="h-3.5 w-3.5 text-amber-600" />
                <span>Not Submitted</span>
              </span>
            )}
          </div>
          <p className="mt-1 text-sm text-slate-500">
            Mark which shifts you are available for, prefer, or need off for{' '}
            {currentWeek.meta.label} ({currentWeek.meta.dateRange}).
          </p>
        </div>

        <WeekSelector
          selectedWeekId={selectedWeekId}
          onChange={setSelectedWeekId}
          weeksMeta={weeksMeta}
          idPrefix="employee-avail"
        />
      </div>

      {/* Feedback Banner */}
      {banner && (
        <div
          role="status"
          id="availability-banner"
          className={`flex items-center justify-between gap-3 rounded-xl border px-4 py-3 text-sm font-medium ${
            banner.type === 'success'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
              : 'border-blue-200 bg-blue-50 text-blue-800'
          }`}
        >
          <div className="flex items-center gap-2.5">
            <CheckCircle2
              className={`h-4 w-4 shrink-0 ${
                banner.type === 'success'
                  ? 'text-emerald-600'
                  : 'text-blue-600'
              }`}
            />
            <span>{banner.message}</span>
          </div>
          <button
            type="button"
            onClick={() => setBanner(null)}
            className="rounded p-1 opacity-70 hover:opacity-100"
            aria-label="Dismiss notification"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left: Interactive Weekly Availability Grid */}
        <section className="lg:col-span-7">
          <div className="card-surface overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-4">
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  Weekly Availability Grid
                </h2>
                <p className="text-xs text-slate-500">
                  {currentWeek.meta.label} · {currentWeek.meta.dateRange}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-[11px] font-medium">
                <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-slate-700">
                  <span className="h-2 w-2 rounded-full bg-slate-500" />
                  Available
                </span>
                <span className="inline-flex items-center gap-1 rounded-full bg-red-50 px-2 py-0.5 text-red-700">
                  <span className="h-2 w-2 rounded-full bg-red-500" />
                  Unavailable (Time-off)
                </span>
                <span className="inline-flex items-center gap-1 rounded-full bg-blue-50 px-2 py-0.5 text-blue-700">
                  <span className="h-2 w-2 rounded-full bg-blue-600" />
                  Preferred
                </span>
              </div>
            </div>

            <div className="divide-y divide-slate-100">
              {gridDays.map((day) => (
                <div
                  key={day}
                  className="grid grid-cols-1 gap-3 px-5 py-4 sm:grid-cols-12 sm:items-center"
                >
                  <div className="sm:col-span-3">
                    <div className="text-sm font-semibold text-slate-900">
                      {day}
                    </div>
                    <div className="text-xs text-slate-400">
                      {getShortDateForDay(currentWeek.meta, day)}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:col-span-9 sm:grid-cols-2">
                    {SHIFT_TYPES.map((shiftType) => {
                      const key = makeSlotKey(day, shiftType);
                      const status = draftSlots[key] ?? 'Available';
                      const wasJustApplied = recentlyAppliedKeys.has(key);
                      const configuredShift = currentWeek.shifts.find(
                        (s) => s.day === day && s.shiftType === shiftType
                      );

                      return (
                        <div
                          key={key}
                          className={`rounded-lg border p-2.5 transition-all ${
                            wasJustApplied
                              ? 'border-blue-400 bg-blue-50/40 ring-2 ring-blue-500/20'
                              : status === 'Unavailable'
                                ? 'border-red-200 bg-red-50/30'
                                : status === 'Preferred'
                                  ? 'border-blue-200 bg-blue-50/30'
                                  : 'border-slate-200 bg-slate-50/40'
                          }`}
                        >
                          <div className="mb-2 flex items-center justify-between gap-2">
                            <span className="text-xs font-semibold text-slate-700">
                              {shiftType}
                            </span>
                            {configuredShift ? (
                              <span className="font-mono text-[10px] text-slate-500">
                                {configuredShift.startTime}–{configuredShift.endTime}
                              </span>
                            ) : (
                              <span className="text-[10px] italic text-slate-400">
                                No shift configured
                              </span>
                            )}
                          </div>

                          <div
                            role="group"
                            aria-label={`${day} ${shiftType} availability`}
                            className="grid grid-cols-3 gap-1"
                          >
                            {(
                              [
                                {
                                  value: 'Available' as AvailabilityStatus,
                                  short: 'Available',
                                  activeClass:
                                    'bg-slate-800 text-white shadow-2xs',
                                },
                                {
                                  value: 'Unavailable' as AvailabilityStatus,
                                  short: 'Off',
                                  activeClass:
                                    'bg-red-600 text-white shadow-2xs',
                                },
                                {
                                  value: 'Preferred' as AvailabilityStatus,
                                  short: 'Preferred',
                                  activeClass:
                                    'bg-blue-600 text-white shadow-2xs',
                                },
                              ] as const
                            ).map((opt) => {
                              const active = status === opt.value;
                              return (
                                <button
                                  key={opt.value}
                                  id={`slot-${day.toLowerCase()}-${shiftType.toLowerCase()}-${opt.value.toLowerCase()}`}
                                  type="button"
                                  onClick={() =>
                                    handleSetSlot(day, shiftType, opt.value)
                                  }
                                  aria-pressed={active}
                                  title={formatStatusLabel(opt.value)}
                                  className={`rounded-md px-1.5 py-1.5 text-[11px] font-semibold transition-colors ${
                                    active
                                      ? opt.activeClass
                                      : 'bg-white text-slate-600 ring-1 ring-inset ring-slate-200 hover:bg-slate-100'
                                  }`}
                                >
                                  {opt.short}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>

            {/* Footer Save Availability Action */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-slate-50 px-5 py-3.5">
              <div className="text-xs text-slate-600">
                {isDirty ? (
                  <span className="inline-flex items-center gap-1.5 font-medium text-amber-700">
                    <span className="h-2 w-2 rounded-full bg-amber-500" />
                    You have unsaved availability changes
                  </span>
                ) : submittedAt ? (
                  <span className="text-slate-500">
                    Availability is up to date.
                  </span>
                ) : (
                  <span className="text-slate-600">
                    Review your default availability above and click &ldquo;Save Availability&rdquo; to submit.
                  </span>
                )}
              </div>

              <button
                id="btn-save-availability"
                type="button"
                disabled={!canSaveAvailability}
                onClick={handleSaveAvailability}
                className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white shadow-xs transition-colors hover:bg-blue-700 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-400"
              >
                <Save className="h-4 w-4" />
                <span>Save Availability</span>
              </button>
            </div>
          </div>
        </section>

        {/* Right: Employee AI Assistant */}
        <section className="lg:col-span-5">
          <div className="card-surface overflow-hidden">
            <div className="flex items-center justify-between gap-2 border-b border-slate-200 px-5 py-4">
              <div className="flex items-center gap-2">
                <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-blue-50 text-blue-600">
                  <Sparkles className="h-4 w-4" />
                </div>
                <div>
                  <h2 className="text-base font-semibold text-slate-900">
                    Employee AI Assistant
                  </h2>
                  <p className="text-[11px] text-slate-500">
                    Powered by Gemini 2.5 Flash · Reviews conflicts before applying
                  </p>
                </div>
              </div>
              <GeminiApiKeyControl />
            </div>

            <div className="space-y-4 p-5">
              <div>
                <label
                  htmlFor="employee-ai-prompt"
                  className="mb-1.5 block text-xs font-medium text-slate-600"
                >
                  Describe your availability or time-off request in plain English:
                </label>
                <textarea
                  ref={aiTextareaRef}
                  id="employee-ai-prompt"
                  rows={3}
                  value={aiPrompt}
                  onChange={(e) => {
                    setAiPrompt(e.target.value);
                    if (aiError) setAiError(null);
                  }}
                  placeholder="e.g., I cannot work Thursday morning because of an exam, and I prefer Wednesday evening"
                  className="w-full resize-none rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                />
                <div className="mt-2.5 flex justify-end">
                  <button
                    id="btn-employee-parse-ai"
                    type="button"
                    disabled={!aiPrompt.trim() || aiLoading}
                    onClick={handleParseWithAI}
                    className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-3.5 py-2 text-sm font-semibold text-white shadow-xs transition-colors hover:bg-blue-700 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-400"
                  >
                    {aiLoading ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        <span>Parsing...</span>
                      </>
                    ) : (
                      <>
                        <Sparkles className="h-4 w-4" />
                        <span>Parse with AI</span>
                      </>
                    )}
                  </button>
                </div>
              </div>

              {aiError && (
                <div
                  role="alert"
                  className="flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-700"
                >
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
                  <span>{aiError}</span>
                </div>
              )}

              {/* AI Confirmation Preview with Conflict Detection */}
              {aiPreview && (
                <div
                  id="employee-ai-preview"
                  className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-4"
                >
                  <div className="flex items-center justify-between">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700">
                      AI Confirmation Preview
                    </h3>
                    <span className="text-[11px] font-medium text-slate-500">
                      Review before applying
                    </span>
                  </div>

                  <p className="text-xs leading-relaxed text-slate-600">
                    {aiPreview.explanation}
                  </p>

                  {/* Ambiguous Warning */}
                  {(aiPreview.ambiguous || aiPreview.items.length === 0) && (
                    <div
                      role="alert"
                      className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900"
                    >
                      <div className="flex items-center gap-1.5 font-semibold text-amber-800">
                        <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />
                        <span>Clarification needed</span>
                      </div>
                      <p className="mt-1 text-amber-800">
                        Please specify exact days and shift times (Morning or Evening), or select your availability directly in the grid.
                      </p>
                    </div>
                  )}

                  {/* Explicit Amber Conflict Warning Banners */}
                  {previewConflicts.length > 0 && (
                    <div
                      id="employee-ai-conflict-warning"
                      role="alert"
                      className="space-y-1.5 rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs text-amber-950"
                    >
                      <div className="flex items-center gap-1.5 font-semibold text-amber-800">
                        <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />
                        <span>
                          Grid Conflict{previewConflicts.length > 1 ? 's' : ''}{' '}
                          Detected
                        </span>
                      </div>
                      <ul className="space-y-1 pl-5 text-amber-900 list-disc">
                        {previewConflicts.map((c) => (
                          <li key={c.key}>{c.message}</li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {/* Parsed Items List */}
                  {aiPreview.items.length > 0 && (
                    <div className="space-y-2">
                      {aiPreview.items.map((item) => {
                        const key = makeSlotKey(item.day, item.shiftType);
                        const currentStatus = draftSlots[key] ?? 'Available';
                        const isConflict = currentStatus !== item.status;
                        return (
                          <div
                            key={key}
                            className={`rounded-lg border bg-white p-3 text-xs ${
                              isConflict
                                ? 'border-amber-300'
                                : 'border-slate-200'
                            }`}
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="font-semibold text-slate-900">
                                {item.day} {item.shiftType}
                              </span>
                              <span
                                className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                                  item.status === 'Unavailable'
                                    ? 'bg-red-100 text-red-800'
                                    : item.status === 'Preferred'
                                      ? 'bg-blue-100 text-blue-800'
                                      : 'bg-slate-100 text-slate-700'
                                }`}
                              >
                                {formatStatusLabel(item.status)}
                              </span>
                            </div>
                            <div className="mt-1 flex flex-wrap items-center justify-between gap-1 text-[11px] text-slate-500">
                              <span>
                                Current: {formatStatusLabel(currentStatus)}
                              </span>
                              {item.reason && (
                                <span className="italic text-slate-600">
                                  Reason: {item.reason}
                                </span>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {/* Confirm & Apply / Cancel / Rephrase */}
                  <div className="flex items-center justify-end gap-2 pt-1">
                    <button
                      id="btn-employee-ai-cancel"
                      type="button"
                      onClick={handleCancelAI}
                      className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-100"
                    >
                      Cancel / Rephrase
                    </button>
                    <button
                      id="btn-employee-ai-confirm"
                      type="button"
                      disabled={!canConfirmAI}
                      onClick={handleConfirmAndApply}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-1.5 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-emerald-700 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-400"
                    >
                      <Check className="h-3.5 w-3.5" />
                      <span>Confirm &amp; Apply</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </section>
      </div>
    </main>
  );
};
