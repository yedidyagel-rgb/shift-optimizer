import React, { useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Check,
  CheckCircle2,
  Loader2,
  Pencil,
  Plus,
  Save,
  ShieldAlert,
  Sparkles,
  Trash2,
  Undo2,
  Users,
  X,
} from 'lucide-react';
import { GeminiApiKeyControl } from '../components/GeminiApiKeyControl';
import { WeekSelector } from '../components/WeekSelector';
import { useApp } from '../context/useApp';
import { getDefaultTimesForShiftType } from '../data/demoData';
import {
  shiftsOverlapOnSameDay,
  sortShiftsChronologically,
} from '../engine/scheduler';
import { parseManagerPromptWithGemini } from '../services/geminiService';
import {
  type BusinessRules,
  DAYS_OF_WEEK,
  type DayOfWeek,
  type ManagerAIParseResult,
  SHIFT_TYPES,
  type ShiftConfig,
  type ShiftType,
  getShortDateForDay,
  getTotalRequiredStaff,
} from '../types';
import { getRoleBadgeStyle } from '../utils/roleStyles';

interface ShiftValidationErrors {
  day?: string;
  shiftType?: string;
  startTime?: string;
  endTime?: string;
  staffing?: string;
}

function validateShift(
  shift: ShiftConfig,
  allShifts: ShiftConfig[]
): ShiftValidationErrors {
  const errors: ShiftValidationErrors = {};
  if (!shift.day) errors.day = 'Required';
  if (!shift.shiftType) errors.shiftType = 'Required';
  if (!shift.startTime.trim()) errors.startTime = 'Start time required';
  if (!shift.endTime.trim()) errors.endTime = 'End time required';
  if (shift.startTime && shift.endTime && shift.endTime <= shift.startTime) {
    errors.endTime = 'End time must be after start time';
  }

  // Flag duplicate (day, shiftType) slots in the same week
  const duplicateSlot = allShifts.find(
    (other) =>
      other.id !== shift.id &&
      other.day === shift.day &&
      other.shiftType === shift.shiftType
  );
  if (duplicateSlot) {
    errors.shiftType = `Duplicate ${shift.day} ${shift.shiftType} shift`;
  }

  // Flag overlapping time ranges on the same day
  if (!errors.startTime && !errors.endTime) {
    const overlapping = allShifts.find(
      (other) =>
        other.id !== shift.id &&
        other.startTime &&
        other.endTime &&
        other.endTime > other.startTime &&
        shiftsOverlapOnSameDay(shift, other)
    );
    if (overlapping) {
      errors.endTime = `Overlaps with ${overlapping.day} ${overlapping.shiftType} (${overlapping.startTime}–${overlapping.endTime})`;
    }
  }

  const values = Object.values(shift.requiredRoles);
  let hasInvalidCount = false;
  let totalStaff = 0;
  for (const raw of values) {
    const n = Number(raw);
    if (Number.isNaN(n) || n < 0 || !Number.isInteger(n)) {
      hasInvalidCount = true;
    } else {
      totalStaff += n;
    }
  }

  if (hasInvalidCount) {
    errors.staffing = 'Role counts must be non-negative whole numbers';
  } else if (totalStaff < 1) {
    errors.staffing = 'Total required staff must be at least 1';
  }

  return errors;
}

function hasErrors(errs: ShiftValidationErrors): boolean {
  return Object.keys(errs).length > 0;
}

function cloneShifts(shifts: ShiftConfig[]): ShiftConfig[] {
  return shifts.map((s) => ({
    ...s,
    requiredRoles: { ...s.requiredRoles },
  }));
}

export const ManagerShiftsRulesScreen: React.FC = () => {
  const {
    state,
    employees,
    selectedWeekId,
    setSelectedWeekId,
    saveWeekConfiguration,
    applyManagerAIParsedChanges,
  } = useApp();

  const currentWeek = state.weeks[selectedWeekId];
  const weeksMeta = {
    current: state.weeks.current.meta,
    next: state.weeks.next.meta,
  };

  // Draft state for dirty-state Save Configuration flow (component remounts on week/reset key change)
  const [draftShifts, setDraftShifts] = useState<ShiftConfig[]>(() =>
    sortShiftsChronologically(cloneShifts(currentWeek.shifts))
  );
  const [draftRules, setDraftRules] = useState<BusinessRules>(() => ({
    ...state.businessRules,
    separationRules: [...state.businessRules.separationRules],
  }));
  const [draftRoles, setDraftRoles] = useState<string[]>(() => [
    ...state.roles,
  ]);
  const [customRoleInputs, setCustomRoleInputs] = useState<
    Record<string, string>
  >({});
  const [editingShiftIds, setEditingShiftIds] = useState<Set<string>>(
    new Set()
  );
  const [showValidationErrors, setShowValidationErrors] = useState(false);
  const [saveBanner, setSaveBanner] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  // Separation rule adder form
  const [sepEmp1, setSepEmp1] = useState<string>(employees[0]?.id ?? '');
  const [sepEmp2, setSepEmp2] = useState<string>(employees[1]?.id ?? '');
  const [sepError, setSepError] = useState<string | null>(null);

  // Manager AI Assistant state
  const [aiPrompt, setAiPrompt] = useState('');
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiPreview, setAiPreview] = useState<ManagerAIParseResult | null>(null);
  const aiTextareaRef = useRef<HTMLTextAreaElement | null>(null);

  // Active roles union: draftRoles + any role keys present on draftShifts
  const visibleRoles = useMemo(() => {
    const out: string[] = [];
    const seen = new Set<string>();
    const add = (r: string) => {
      const trimmed = r.trim();
      if (!trimmed) return;
      const k = trimmed.toLowerCase();
      if (!seen.has(k)) {
        seen.add(k);
        out.push(trimmed);
      }
    };
    for (const r of draftRoles) add(r);
    for (const s of draftShifts) {
      for (const r of Object.keys(s.requiredRoles)) add(r);
    }
    return out;
  }, [draftRoles, draftShifts]);

  const isDirty = useMemo(() => {
    const savedShiftsStr = JSON.stringify(
      sortShiftsChronologically(currentWeek.shifts)
    );
    const draftShiftsStr = JSON.stringify(sortShiftsChronologically(draftShifts));
    const savedRulesStr = JSON.stringify(state.businessRules);
    const draftRulesStr = JSON.stringify(draftRules);
    const savedRolesStr = JSON.stringify(state.roles);
    const draftRolesStr = JSON.stringify(draftRoles);
    return (
      savedShiftsStr !== draftShiftsStr ||
      savedRulesStr !== draftRulesStr ||
      savedRolesStr !== draftRolesStr
    );
  }, [
    currentWeek.shifts,
    draftShifts,
    state.businessRules,
    draftRules,
    state.roles,
    draftRoles,
  ]);

  const shiftErrorsMap = useMemo(() => {
    const map = new Map<string, ShiftValidationErrors>();
    for (const s of draftShifts) {
      map.set(s.id, validateShift(s, draftShifts));
    }
    return map;
  }, [draftShifts]);

  const maxShiftsError =
    !Number.isInteger(draftRules.maxShiftsPerWeek) ||
    draftRules.maxShiftsPerWeek < 1
      ? 'Max shifts per week must be at least 1'
      : null;

  const totalInvalidShifts = useMemo(() => {
    let count = 0;
    for (const errs of shiftErrorsMap.values()) {
      if (hasErrors(errs)) count++;
    }
    return count;
  }, [shiftErrorsMap]);

  // Dynamic placeholder derived from actual roles and employees (zero hardcoded domain terms)
  const aiPlaceholder = useMemo(() => {
    const sampleRole = visibleRoles[0] ?? 'Staff';
    const e1 = employees[0]?.name ?? 'Employee A';
    const e2 = employees[2]?.name ?? employees[1]?.name ?? 'Employee B';
    return `e.g., I need 2 ${sampleRole}s on Thursday evening, and ${e1} and ${e2} cannot work the same shift`;
  }, [visibleRoles, employees]);

  const handleAddShift = () => {
    let chosenDay: DayOfWeek = 'Saturday';
    let chosenType: ShiftType = 'Morning';
    outer: for (const day of DAYS_OF_WEEK) {
      for (const st of SHIFT_TYPES) {
        if (!draftShifts.some((s) => s.day === day && s.shiftType === st)) {
          chosenDay = day;
          chosenType = st;
          break outer;
        }
      }
    }
    const times = getDefaultTimesForShiftType(chosenType);
    const newId = `${selectedWeekId}-shift-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const requiredRoles: Record<string, number> = {};
    for (const role of visibleRoles) {
      requiredRoles[role] = 1;
    }

    const newShift: ShiftConfig = {
      id: newId,
      day: chosenDay,
      shiftType: chosenType,
      startTime: times.startTime,
      endTime: times.endTime,
      requiredRoles,
    };

    setDraftShifts((prev) => [...prev, newShift]);
    setEditingShiftIds((prev) => {
      const next = new Set(prev);
      next.add(newId);
      return next;
    });
    setSaveBanner(null);
  };

  const handleUpdateShiftField = <K extends keyof ShiftConfig>(
    shiftId: string,
    field: K,
    value: ShiftConfig[K]
  ) => {
    setDraftShifts((prev) =>
      prev.map((s) => {
        if (s.id !== shiftId) return s;
        const updated = { ...s, [field]: value };
        if (field === 'shiftType') {
          const newType = value as ShiftType;
          const oldDefaults = getDefaultTimesForShiftType(s.shiftType);
          if (
            s.startTime === oldDefaults.startTime &&
            s.endTime === oldDefaults.endTime
          ) {
            const newDefaults = getDefaultTimesForShiftType(newType);
            updated.startTime = newDefaults.startTime;
            updated.endTime = newDefaults.endTime;
          }
        }
        return updated;
      })
    );
    setSaveBanner(null);
  };

  const handleUpdateRoleCount = (
    shiftId: string,
    role: string,
    rawValue: string
  ) => {
    const parsed =
      rawValue === '' ? (NaN as unknown as number) : Number(rawValue);
    setDraftShifts((prev) =>
      prev.map((s) => {
        if (s.id !== shiftId) return s;
        return {
          ...s,
          requiredRoles: {
            ...s.requiredRoles,
            [role]: parsed,
          },
        };
      })
    );
    setSaveBanner(null);
  };

  const handleAddCustomRoleToShift = (shiftId: string) => {
    const raw = (customRoleInputs[shiftId] ?? '').trim();
    if (!raw) return;

    const existing = visibleRoles.find(
      (r) => r.toLowerCase() === raw.toLowerCase()
    );
    const canonicalRole = existing ?? raw;

    if (!existing) {
      setDraftRoles((prev) => [...prev, canonicalRole]);
    }

    setDraftShifts((prev) =>
      prev.map((s) => {
        if (s.id !== shiftId) return s;
        const currentVal = s.requiredRoles[canonicalRole];
        return {
          ...s,
          requiredRoles: {
            ...s.requiredRoles,
            [canonicalRole]:
              typeof currentVal === 'number' && !Number.isNaN(currentVal)
                ? currentVal
                : 1,
          },
        };
      })
    );

    setCustomRoleInputs((prev) => ({ ...prev, [shiftId]: '' }));
    setSaveBanner(null);
  };

  const handleDeleteShift = (shiftId: string) => {
    setDraftShifts((prev) => prev.filter((s) => s.id !== shiftId));
    setEditingShiftIds((prev) => {
      const next = new Set(prev);
      next.delete(shiftId);
      return next;
    });
    setSaveBanner(null);
  };

  const toggleEditShift = (shiftId: string) => {
    setEditingShiftIds((prev) => {
      const next = new Set(prev);
      if (next.has(shiftId)) {
        next.delete(shiftId);
      } else {
        next.add(shiftId);
      }
      return next;
    });
  };

  const handleAddSeparationRule = () => {
    setSepError(null);
    if (!sepEmp1 || !sepEmp2) {
      setSepError('Please select two employees.');
      return;
    }
    if (sepEmp1 === sepEmp2) {
      setSepError('Please choose two different employees.');
      return;
    }
    const alreadyExists = draftRules.separationRules.some(
      (r) =>
        (r.employee1Id === sepEmp1 && r.employee2Id === sepEmp2) ||
        (r.employee1Id === sepEmp2 && r.employee2Id === sepEmp1)
    );
    if (alreadyExists) {
      setSepError('This separation rule already exists.');
      return;
    }
    setDraftRules((prev) => ({
      ...prev,
      separationRules: [
        ...prev.separationRules,
        {
          id: `sep-${sepEmp1}-${sepEmp2}-${Date.now()}`,
          employee1Id: sepEmp1,
          employee2Id: sepEmp2,
          constraintType: 'Hard',
        },
      ],
    }));
    setSaveBanner(null);
  };

  const handleDeleteSeparationRule = (ruleId: string) => {
    setDraftRules((prev) => ({
      ...prev,
      separationRules: prev.separationRules.filter((r) => r.id !== ruleId),
    }));
    setSaveBanner(null);
  };

  const handleDiscardDraft = () => {
    setDraftShifts(sortShiftsChronologically(cloneShifts(currentWeek.shifts)));
    setDraftRules({
      ...state.businessRules,
      separationRules: [...state.businessRules.separationRules],
    });
    setDraftRoles([...state.roles]);
    setCustomRoleInputs({});
    setEditingShiftIds(new Set());
    setShowValidationErrors(false);
    setSaveBanner(null);
    setSepError(null);
  };

  const handleSaveConfiguration = () => {
    setShowValidationErrors(true);

    if (totalInvalidShifts > 0 || maxShiftsError) {
      const invalidIds = new Set(editingShiftIds);
      for (const [id, errs] of shiftErrorsMap.entries()) {
        if (hasErrors(errs)) invalidIds.add(id);
      }
      setEditingShiftIds(invalidIds);
      setSaveBanner({
        type: 'error',
        message:
          'Cannot save configuration. Please fix the highlighted validation errors before saving.',
      });
      return;
    }

    saveWeekConfiguration(selectedWeekId, draftShifts, draftRules, draftRoles);
    setEditingShiftIds(new Set());
    setShowValidationErrors(false);
    setSaveBanner({
      type: 'success',
      message: `Configuration saved for ${currentWeek.meta.label} (${currentWeek.meta.dateRange}). Changes will be used on the next schedule generation.`,
    });
  };

  // Manager AI Assistant handlers
  const handleParseWithAI = async () => {
    if (!aiPrompt.trim() || aiLoading) return;
    setAiLoading(true);
    setAiError(null);
    setAiPreview(null);
    setSaveBanner(null);

    try {
      const validNames = employees.map((e) => e.name);
      const parsed = await parseManagerPromptWithGemini(
        aiPrompt,
        validNames,
        visibleRoles
      );
      setAiPreview(parsed);
    } catch (err) {
      setAiError(
        err instanceof Error
          ? err.message
          : 'Failed to parse instructions with Gemini API.'
      );
    } finally {
      setAiLoading(false);
    }
  };

  const aiHasValidRules = Boolean(
    aiPreview &&
      (aiPreview.staffingUpdates.length > 0 ||
        aiPreview.separationRules.length > 0 ||
        aiPreview.maxShiftsRule)
  );

  // Check if any AI staffingUpdate would create or leave a shift with < 1 total required staff
  const aiZeroStaffErrors = useMemo(() => {
    if (!aiPreview || aiPreview.staffingUpdates.length === 0) return [];
    const simulated = cloneShifts(draftShifts);
    const touchedKeys = new Set<string>();

    for (const upd of aiPreview.staffingUpdates) {
      const key = `${upd.day}-${upd.shiftType}`;
      touchedKeys.add(key);
      const idx = simulated.findIndex(
        (s) => s.day === upd.day && s.shiftType === upd.shiftType
      );
      if (idx !== -1) {
        simulated[idx].requiredRoles = {
          ...simulated[idx].requiredRoles,
          [upd.role]: upd.requiredCount,
        };
      } else {
        const times = getDefaultTimesForShiftType(upd.shiftType);
        simulated.push({
          id: `sim-${key}`,
          day: upd.day,
          shiftType: upd.shiftType,
          startTime: times.startTime,
          endTime: times.endTime,
          requiredRoles: { [upd.role]: upd.requiredCount },
        });
      }
    }

    const errors: string[] = [];
    for (const s of simulated) {
      const key = `${s.day}-${s.shiftType}`;
      if (!touchedKeys.has(key)) continue;
      if (getTotalRequiredStaff(s.requiredRoles) < 1) {
        errors.push(
          `${s.day} ${s.shiftType} would have 0 total required staff (minimum is 1).`
        );
      }
    }
    return errors;
  }, [aiPreview, draftShifts]);

  const canConfirmAI = Boolean(
    aiPreview &&
      !aiPreview.ambiguous &&
      aiPreview.unrecognizedNames.length === 0 &&
      aiZeroStaffErrors.length === 0 &&
      aiHasValidRules
  );

  const handleConfirmAndSaveAI = () => {
    if (!aiPreview || !canConfirmAI) return;

    if (totalInvalidShifts > 0 || maxShiftsError) {
      setShowValidationErrors(true);
      const invalidIds = new Set(editingShiftIds);
      for (const [id, errs] of shiftErrorsMap.entries()) {
        if (hasErrors(errs)) invalidIds.add(id);
      }
      setEditingShiftIds(invalidIds);
      setSaveBanner({
        type: 'error',
        message:
          'Fix the highlighted validation errors in your unsaved edits before confirming AI changes (your manual edits have been preserved).',
      });
      return;
    }

    const res = applyManagerAIParsedChanges(selectedWeekId, aiPreview, {
      shifts: draftShifts,
      rules: draftRules,
      roles: draftRoles,
    });
    if (!res.ok) {
      setAiError(
        res.error ??
          'Unable to apply AI changes because they would result in an invalid shift.'
      );
      return;
    }

    setDraftShifts(res.nextShifts);
    setDraftRules({
      ...res.nextRules,
      separationRules: [...res.nextRules.separationRules],
    });
    setDraftRoles([...res.nextRoles]);
    setEditingShiftIds(new Set());
    setShowValidationErrors(false);
    setAiPreview(null);
    setAiPrompt('');
    setSaveBanner({
      type: 'success',
      message: res.summary,
    });
  };

  const handleCancelAI = () => {
    setAiPreview(null);
    setAiError(null);
    aiTextareaRef.current?.focus();
  };

  const getEmployeeName = (empId: string): string =>
    employees.find((e) => e.id === empId)?.name ?? empId;

  return (
    <main className="mx-auto max-w-7xl space-y-6 px-4 py-6 sm:px-6 lg:px-8">
      {/* Header Row */}
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Shifts, Rules &amp; AI Input
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Configure weekly shift demand, business constraints, or describe updates in natural language.
          </p>
        </div>

        <WeekSelector
          selectedWeekId={selectedWeekId}
          onChange={setSelectedWeekId}
          weeksMeta={weeksMeta}
          idPrefix="manager-shifts"
        />
      </div>

      {/* Save Feedback Banner */}
      {saveBanner && (
        <div
          role={saveBanner.type === 'error' ? 'alert' : 'status'}
          id="config-save-banner"
          className={`flex items-center justify-between gap-3 rounded-xl border px-4 py-3 text-sm font-medium ${
            saveBanner.type === 'success'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
              : 'border-red-200 bg-red-50 text-red-800'
          }`}
        >
          <div className="flex items-center gap-2.5">
            {saveBanner.type === 'success' ? (
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
            ) : (
              <AlertCircle className="h-4 w-4 shrink-0 text-red-600" />
            )}
            <span>{saveBanner.message}</span>
          </div>
          <button
            type="button"
            onClick={() => setSaveBanner(null)}
            className="rounded p-1 opacity-70 hover:opacity-100"
            aria-label="Dismiss notification"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Main Layout Grid */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left / Primary Column: Weekly Shifts Table */}
        <section className="space-y-4 lg:col-span-7">
          <div className="card-surface overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-4">
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  Weekly Shifts — {currentWeek.meta.label}
                </h2>
                <p className="text-xs text-slate-500">
                  {currentWeek.meta.dateRange} · {draftShifts.length} shift
                  {draftShifts.length === 1 ? '' : 's'} configured
                </p>
              </div>
              <button
                id="btn-add-shift"
                type="button"
                onClick={handleAddShift}
                className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3 py-1.5 text-sm font-semibold text-blue-700 transition-colors hover:bg-blue-100"
              >
                <Plus className="h-4 w-4" />
                <span>Add Shift</span>
              </button>
            </div>

            {draftShifts.length === 0 ? (
              <div className="px-6 py-12 text-center">
                <p className="text-sm font-medium text-slate-700">
                  No shifts configured for {currentWeek.meta.label}.
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  Click &ldquo;Add Shift&rdquo; to add shifts, or save this empty state to test schedule generation validation.
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-slate-200 bg-slate-50/80 text-xs font-semibold uppercase tracking-wider text-slate-500">
                    <tr>
                      <th className="px-4 py-3">Day &amp; Shift</th>
                      <th className="px-4 py-3">Hours</th>
                      <th className="px-4 py-3">Required Roles</th>
                      <th className="px-4 py-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {draftShifts.map((shift) => {
                      const isEditing = editingShiftIds.has(shift.id);
                      const errs = shiftErrorsMap.get(shift.id) ?? {};
                      const rowInvalid =
                        hasErrors(errs) && (showValidationErrors || isEditing);

                      return (
                        <tr
                          key={shift.id}
                          className={`transition-colors ${
                            rowInvalid
                              ? 'bg-red-50/50'
                              : isEditing
                                ? 'bg-blue-50/30'
                                : 'hover:bg-slate-50/70'
                          }`}
                        >
                          {/* Day & Shift Type */}
                          <td className="px-4 py-3 align-top">
                            {isEditing ? (
                              <div>
                                <div className="flex flex-col gap-1.5 sm:flex-row">
                                  <select
                                    aria-label="Shift day"
                                    value={shift.day}
                                    onChange={(e) =>
                                      handleUpdateShiftField(
                                        shift.id,
                                        'day',
                                        e.target.value as DayOfWeek
                                      )
                                    }
                                    className={`rounded-md border px-2 py-1 text-xs font-medium focus:outline-none ${
                                      errs.day || errs.shiftType
                                        ? 'border-red-500 bg-red-50 text-red-900'
                                        : 'border-slate-300 bg-white text-slate-800 focus:border-blue-500'
                                    }`}
                                  >
                                    {DAYS_OF_WEEK.map((d) => (
                                      <option key={d} value={d}>
                                        {d}
                                      </option>
                                    ))}
                                  </select>
                                  <select
                                    aria-label="Shift type"
                                    value={shift.shiftType}
                                    onChange={(e) =>
                                      handleUpdateShiftField(
                                        shift.id,
                                        'shiftType',
                                        e.target.value as ShiftType
                                      )
                                    }
                                    className={`rounded-md border px-2 py-1 text-xs font-medium focus:outline-none ${
                                      errs.shiftType
                                        ? 'border-red-500 bg-red-50 text-red-900'
                                        : 'border-slate-300 bg-white text-slate-800 focus:border-blue-500'
                                    }`}
                                  >
                                    {SHIFT_TYPES.map((st) => (
                                      <option key={st} value={st}>
                                        {st}
                                      </option>
                                    ))}
                                  </select>
                                </div>
                                {(errs.day || errs.shiftType) && (
                                  <p className="mt-1 text-[11px] font-medium text-red-600">
                                    {errs.day || errs.shiftType}
                                  </p>
                                )}
                              </div>
                            ) : (
                              <div>
                                <div className="font-medium text-slate-900">
                                  {shift.day}{' '}
                                  <span className="text-xs font-normal text-slate-400">
                                    (
                                    {getShortDateForDay(
                                      currentWeek.meta,
                                      shift.day
                                    )}
                                    )
                                  </span>
                                </div>
                                <span
                                  className={`mt-0.5 inline-flex rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                                    shift.shiftType === 'Morning'
                                      ? 'bg-sky-100 text-sky-800'
                                      : 'bg-indigo-100 text-indigo-800'
                                  }`}
                                >
                                  {shift.shiftType}
                                </span>
                                {showValidationErrors &&
                                  (errs.day || errs.shiftType) && (
                                    <p className="mt-1 text-[11px] font-medium text-red-600">
                                      {errs.day || errs.shiftType}
                                    </p>
                                  )}
                              </div>
                            )}
                          </td>

                          {/* Start - End Hours */}
                          <td className="px-4 py-3 align-top">
                            {isEditing ? (
                              <div>
                                <div className="flex items-center gap-1.5">
                                  <input
                                    type="time"
                                    aria-label="Start time"
                                    value={shift.startTime}
                                    onChange={(e) =>
                                      handleUpdateShiftField(
                                        shift.id,
                                        'startTime',
                                        e.target.value
                                      )
                                    }
                                    className={`w-26 rounded-md border px-2 py-1 text-xs focus:outline-none ${
                                      errs.startTime
                                        ? 'border-red-500 bg-red-50 text-red-900'
                                        : 'border-slate-300 bg-white text-slate-800 focus:border-blue-500'
                                    }`}
                                  />
                                  <span className="text-slate-400">–</span>
                                  <input
                                    type="time"
                                    aria-label="End time"
                                    value={shift.endTime}
                                    onChange={(e) =>
                                      handleUpdateShiftField(
                                        shift.id,
                                        'endTime',
                                        e.target.value
                                      )
                                    }
                                    className={`w-26 rounded-md border px-2 py-1 text-xs focus:outline-none ${
                                      errs.endTime
                                        ? 'border-red-500 bg-red-50 text-red-900'
                                        : 'border-slate-300 bg-white text-slate-800 focus:border-blue-500'
                                    }`}
                                  />
                                </div>
                                {(errs.startTime || errs.endTime) && (
                                  <p className="mt-1 text-[11px] font-medium text-red-600">
                                    {errs.startTime || errs.endTime}
                                  </p>
                                )}
                              </div>
                            ) : (
                              <div>
                                <span className="font-mono text-xs font-medium text-slate-700">
                                  {shift.startTime} – {shift.endTime}
                                </span>
                                {showValidationErrors &&
                                  (errs.startTime || errs.endTime) && (
                                    <p className="mt-1 text-[11px] font-medium text-red-600">
                                      {errs.startTime || errs.endTime}
                                    </p>
                                  )}
                              </div>
                            )}
                          </td>

                          {/* Dynamic Required Roles */}
                          <td className="px-4 py-3 align-top">
                            {isEditing ? (
                              <div className="space-y-2">
                                <div className="flex flex-wrap gap-2">
                                  {visibleRoles.map((role) => {
                                    const rawVal = shift.requiredRoles[role] ?? 0;
                                    const displayVal = Number.isNaN(rawVal)
                                      ? ''
                                      : rawVal;
                                    return (
                                      <label
                                        key={role}
                                        className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2 py-1 text-xs"
                                      >
                                        <span className="font-medium text-slate-700">
                                          {role}
                                        </span>
                                        <input
                                          type="number"
                                          min={0}
                                          max={20}
                                          aria-label={`Required ${role}`}
                                          value={displayVal}
                                          onChange={(e) =>
                                            handleUpdateRoleCount(
                                              shift.id,
                                              role,
                                              e.target.value
                                            )
                                          }
                                          className={`w-14 rounded border px-1.5 py-0.5 text-center text-xs font-semibold focus:outline-none ${
                                            errs.staffing
                                              ? 'border-red-500 bg-red-50 text-red-900'
                                              : 'border-slate-300 bg-slate-50 text-slate-900 focus:border-blue-500'
                                          }`}
                                        />
                                      </label>
                                    );
                                  })}
                                </div>

                                {/* Inline custom role adder right inside the shift editor */}
                                <div className="flex items-center gap-1.5">
                                  <input
                                    type="text"
                                    aria-label="Add custom role"
                                    placeholder="+ Custom role..."
                                    value={customRoleInputs[shift.id] ?? ''}
                                    onChange={(e) =>
                                      setCustomRoleInputs((prev) => ({
                                        ...prev,
                                        [shift.id]: e.target.value,
                                      }))
                                    }
                                    onKeyDown={(e) => {
                                      if (e.key === 'Enter') {
                                        e.preventDefault();
                                        handleAddCustomRoleToShift(shift.id);
                                      }
                                    }}
                                    className="w-32 rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] text-slate-800 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none"
                                  />
                                  <button
                                    type="button"
                                    onClick={() =>
                                      handleAddCustomRoleToShift(shift.id)
                                    }
                                    disabled={
                                      !(customRoleInputs[shift.id] ?? '').trim()
                                    }
                                    className="inline-flex items-center gap-0.5 rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-40"
                                  >
                                    <Plus className="h-3 w-3" />
                                    <span>Role</span>
                                  </button>
                                </div>

                                {errs.staffing && (
                                  <p className="text-[11px] font-medium text-red-600">
                                    {errs.staffing}
                                  </p>
                                )}
                              </div>
                            ) : (
                              <div>
                                <div className="flex flex-wrap gap-1.5">
                                  {visibleRoles.map((role) => {
                                    const count = shift.requiredRoles[role] ?? 0;
                                    if (count === 0) return null;
                                    const style = getRoleBadgeStyle(
                                      role,
                                      visibleRoles
                                    );
                                    return (
                                      <span
                                        key={role}
                                        className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-xs font-semibold ring-1 ring-inset ${style.count}`}
                                      >
                                        <span>
                                          {Number.isNaN(count) ? '—' : count}
                                        </span>
                                        <span className="font-medium">
                                          {role}
                                        </span>
                                      </span>
                                    );
                                  })}
                                  {getTotalRequiredStaff(shift.requiredRoles) ===
                                    0 && (
                                    <span className="text-xs italic text-red-600">
                                      0 staff
                                    </span>
                                  )}
                                </div>
                                {showValidationErrors && errs.staffing && (
                                  <p className="mt-1 text-[11px] font-medium text-red-600">
                                    {errs.staffing}
                                  </p>
                                )}
                              </div>
                            )}
                          </td>

                          {/* Row Actions */}
                          <td className="px-4 py-3 text-right align-top">
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => toggleEditShift(shift.id)}
                                className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium transition-colors ${
                                  isEditing
                                    ? 'bg-blue-600 text-white hover:bg-blue-700'
                                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                                }`}
                                title={
                                  isEditing
                                    ? 'Finish editing row'
                                    : 'Edit shift'
                                }
                              >
                                {isEditing ? (
                                  <>
                                    <Check className="h-3.5 w-3.5" />
                                    <span>Done</span>
                                  </>
                                ) : (
                                  <>
                                    <Pencil className="h-3.5 w-3.5" />
                                    <span>Edit</span>
                                  </>
                                )}
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteShift(shift.id)}
                                className="rounded-md p-1.5 text-slate-400 transition-colors hover:bg-red-50 hover:text-red-600"
                                title="Delete shift"
                                aria-label={`Delete ${shift.day} ${shift.shiftType} shift`}
                              >
                                <Trash2 className="h-4 w-4" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}

            {/* Footer Bar for Dirty-State Save Configuration */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-slate-50 px-5 py-3.5">
              <div className="text-xs text-slate-600">
                {isDirty ? (
                  <span className="inline-flex items-center gap-1.5 font-medium text-amber-700">
                    <span className="h-2 w-2 rounded-full bg-amber-500" />
                    Unsaved changes in shifts or business rules
                  </span>
                ) : (
                  <span className="text-slate-500">
                    All configuration changes are saved.
                  </span>
                )}
              </div>

              <div className="flex items-center gap-2">
                {isDirty && (
                  <button
                    type="button"
                    onClick={handleDiscardDraft}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-100"
                  >
                    <Undo2 className="h-3.5 w-3.5" />
                    <span>Discard</span>
                  </button>
                )}
                <button
                  id="btn-save-configuration"
                  type="button"
                  disabled={!isDirty}
                  onClick={handleSaveConfiguration}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white shadow-xs transition-colors hover:bg-blue-700 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-400"
                >
                  <Save className="h-4 w-4" />
                  <span>Save Configuration</span>
                </button>
              </div>
            </div>
          </div>
        </section>

        {/* Right Column: Manager AI Assistant + Business Rules */}
        <section className="space-y-6 lg:col-span-5">
          {/* Manager AI Assistant (Live Gemini API) */}
          <div className="card-surface overflow-hidden">
            <div className="flex items-center justify-between gap-2 border-b border-slate-200 px-5 py-4">
              <div className="flex items-center gap-2">
                <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-blue-50 text-blue-600">
                  <Sparkles className="h-4 w-4" />
                </div>
                <div>
                  <h2 className="text-base font-semibold text-slate-900">
                    Manager AI Assistant
                  </h2>
                  <p className="text-[11px] text-slate-500">
                    Powered by Gemini 2.5 Flash · Human-in-the-loop review
                  </p>
                </div>
              </div>
              <GeminiApiKeyControl />
            </div>

            <div className="space-y-4 p-5">
              <div>
                <label
                  htmlFor="manager-ai-prompt"
                  className="mb-1.5 block text-xs font-medium text-slate-600"
                >
                  Describe staffing updates or scheduling constraints for{' '}
                  <span className="font-semibold text-slate-800">
                    {currentWeek.meta.label}
                  </span>
                  :
                </label>
                <textarea
                  ref={aiTextareaRef}
                  id="manager-ai-prompt"
                  rows={3}
                  value={aiPrompt}
                  onChange={(e) => {
                    setAiPrompt(e.target.value);
                    if (aiError) setAiError(null);
                  }}
                  placeholder={aiPlaceholder}
                  className="w-full resize-none rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                />
                <div className="mt-2 flex items-center justify-between gap-2">
                  <span className="text-[11px] text-slate-400">
                    Team: {employees.map((e) => e.name).join(', ')} · Roles:{' '}
                    {visibleRoles.join(', ')}
                  </span>
                  <button
                    id="btn-manager-parse-ai"
                    type="button"
                    disabled={!aiPrompt.trim() || aiLoading}
                    onClick={handleParseWithAI}
                    className="inline-flex shrink-0 items-center gap-2 rounded-lg bg-blue-600 px-3.5 py-2 text-sm font-semibold text-white shadow-xs transition-colors hover:bg-blue-700 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-400"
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

              {/* AI API Error */}
              {aiError && (
                <div
                  role="alert"
                  className="flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-700"
                >
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
                  <span>{aiError}</span>
                </div>
              )}

              {/* AI Confirmation Preview (Mandatory Human-in-the-Loop) */}
              {aiPreview && (
                <div
                  id="manager-ai-preview"
                  className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-4"
                >
                  <div className="flex items-center justify-between">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700">
                      AI Confirmation Preview
                    </h3>
                    <span className="text-[11px] font-medium text-slate-500">
                      Not saved until confirmed
                    </span>
                  </div>

                  <p className="text-xs leading-relaxed text-slate-600">
                    {aiPreview.explanation}
                  </p>

                  {/* Unrecognized Names/Roles Red Warning */}
                  {aiPreview.unrecognizedNames.length > 0 && (
                    <div
                      role="alert"
                      className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800"
                    >
                      <div className="flex items-center gap-1.5 font-semibold text-red-700">
                        <ShieldAlert className="h-4 w-4 shrink-0" />
                        <span>Unrecognized employee or role names detected</span>
                      </div>
                      <p className="mt-1 text-red-700">
                        The following names/roles do not exist in your active
                        roster. Please rephrase with valid names (
                        {employees.map((e) => e.name).join(', ')}) or roles (
                        {visibleRoles.join(', ')}):
                      </p>
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {aiPreview.unrecognizedNames.map((name) => (
                          <span
                            key={name}
                            className="inline-flex rounded-full bg-red-100 px-2.5 py-0.5 text-xs font-semibold text-red-800 ring-1 ring-inset ring-red-300"
                          >
                            {name}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Zero-Staffing AI Shift Guard */}
                  {aiZeroStaffErrors.length > 0 && (
                    <div
                      role="alert"
                      className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800"
                    >
                      <div className="flex items-center gap-1.5 font-semibold text-red-700">
                        <AlertCircle className="h-4 w-4 shrink-0" />
                        <span>Invalid staffing count detected</span>
                      </div>
                      <ul className="mt-1 list-disc space-y-0.5 pl-4 text-red-700">
                        {aiZeroStaffErrors.map((msg) => (
                          <li key={msg}>{msg}</li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {/* Ambiguous / Zero-Rule Warning */}
                  {(aiPreview.ambiguous || !aiHasValidRules) && (
                    <div
                      role="alert"
                      className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900"
                    >
                      <div className="flex items-center gap-1.5 font-semibold text-amber-800">
                        <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />
                        <span>Clarification needed before saving</span>
                      </div>
                      <p className="mt-1 text-amber-800">
                        No unambiguous scheduling rules could be safely
                        extracted. Please rephrase your request with specific
                        days, shifts (Morning/Evening), and roles, or use direct
                        input on the left.
                      </p>
                    </div>
                  )}

                  {/* Extracted Rule Cards */}
                  {aiHasValidRules && (
                    <div className="space-y-2">
                      {aiPreview.staffingUpdates.map((upd, idx) => (
                        <div
                          key={`staff-${idx}`}
                          className="flex items-center justify-between rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs"
                        >
                          <div>
                            <span className="font-semibold text-slate-900">
                              {upd.day} {upd.shiftType}
                            </span>
                            <span className="mx-1.5 text-slate-400">·</span>
                            <span className="text-slate-600">
                              Require{' '}
                              <strong className="text-slate-900">
                                {upd.requiredCount} {upd.role}
                                {upd.requiredCount === 1 ? '' : 's'}
                              </strong>
                            </span>
                          </div>
                          <span className="rounded-full bg-blue-50 px-2 py-0.5 text-[11px] font-semibold text-blue-700">
                            Staffing
                          </span>
                        </div>
                      ))}

                      {aiPreview.separationRules.map((rule, idx) => (
                        <div
                          key={`sep-${idx}`}
                          className="flex items-center justify-between rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs"
                        >
                          <span className="text-slate-700">
                            <strong className="text-slate-900">
                              {rule.employee1}
                            </strong>{' '}
                            &amp;{' '}
                            <strong className="text-slate-900">
                              {rule.employee2}
                            </strong>{' '}
                            cannot work the same shift
                          </span>
                          <span className="rounded-full bg-red-50 px-2 py-0.5 text-[11px] font-semibold text-red-700">
                            Hard Rule
                          </span>
                        </div>
                      ))}

                      {aiPreview.maxShiftsRule && (
                        <div className="flex items-center justify-between rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs">
                          <span className="text-slate-700">
                            Max shifts per employee per week ={' '}
                            <strong className="text-slate-900">
                              {aiPreview.maxShiftsRule.maxShiftsPerWeek}
                            </strong>
                          </span>
                          <span className="rounded-full bg-red-50 px-2 py-0.5 text-[11px] font-semibold text-red-700">
                            Hard Rule
                          </span>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Confirm & Save / Cancel / Rephrase */}
                  <div className="flex items-center justify-end gap-2 pt-1">
                    <button
                      id="btn-manager-ai-cancel"
                      type="button"
                      onClick={handleCancelAI}
                      className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-100"
                    >
                      Cancel / Rephrase
                    </button>
                    <button
                      id="btn-manager-ai-confirm"
                      type="button"
                      disabled={!canConfirmAI}
                      onClick={handleConfirmAndSaveAI}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-1.5 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-emerald-700 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-400"
                    >
                      <Check className="h-3.5 w-3.5" />
                      <span>Confirm &amp; Save</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Business Rules Panel */}
          <div className="card-surface overflow-hidden">
            <div className="border-b border-slate-200 px-5 py-4">
              <h2 className="text-base font-semibold text-slate-900">
                Business Rules &amp; Constraints
              </h2>
              <p className="text-xs text-slate-500">
                Hard rules are strictly enforced (0 violations). Soft rules guide optimization.
              </p>
            </div>

            <div className="divide-y divide-slate-100">
              {/* Hard Rule 1: No consecutive same-day shifts */}
              <div className="flex items-center justify-between gap-4 px-5 py-3.5">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="rounded-full bg-red-100 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-red-700">
                      Hard
                    </span>
                    <span className="text-sm font-medium text-slate-800">
                      No consecutive shifts on the same day
                    </span>
                  </div>
                  <p className="mt-0.5 text-xs text-slate-500">
                    Prevents assigning an employee to both Morning and Evening on the same day.
                  </p>
                </div>
                <label className="relative inline-flex cursor-pointer items-center">
                  <input
                    id="rule-no-consecutive"
                    type="checkbox"
                    checked={draftRules.noConsecutiveSameDay}
                    onChange={(e) => {
                      setDraftRules((prev) => ({
                        ...prev,
                        noConsecutiveSameDay: e.target.checked,
                      }));
                      setSaveBanner(null);
                    }}
                    className="peer sr-only"
                  />
                  <div className="h-6 w-11 rounded-full bg-slate-200 transition-colors after:absolute after:left-[2px] after:top-[2px] after:h-5 after:w-5 after:rounded-full after:bg-white after:shadow-xs after:transition-all peer-checked:bg-blue-600 peer-checked:after:translate-x-5" />
                </label>
              </div>

              {/* Hard Rule 2: Max shifts per employee per week */}
              <div className="px-5 py-3.5">
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="rounded-full bg-red-100 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-red-700">
                        Hard
                      </span>
                      <label
                        htmlFor="rule-max-shifts"
                        className="text-sm font-medium text-slate-800"
                      >
                        Max shifts per employee per week
                      </label>
                    </div>
                    <p className="mt-0.5 text-xs text-slate-500">
                      Weekly shift cap enforced for every employee.
                    </p>
                  </div>
                  <input
                    id="rule-max-shifts"
                    type="number"
                    min={1}
                    max={14}
                    value={
                      Number.isNaN(draftRules.maxShiftsPerWeek)
                        ? ''
                        : draftRules.maxShiftsPerWeek
                    }
                    onChange={(e) => {
                      const val =
                        e.target.value === ''
                          ? (NaN as unknown as number)
                          : Number(e.target.value);
                      setDraftRules((prev) => ({
                        ...prev,
                        maxShiftsPerWeek: val,
                      }));
                      setSaveBanner(null);
                    }}
                    className={`w-20 rounded-lg border px-2.5 py-1.5 text-center text-sm font-semibold focus:outline-none ${
                      maxShiftsError
                        ? 'border-red-500 bg-red-50 text-red-900'
                        : 'border-slate-300 bg-white text-slate-900 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20'
                    }`}
                  />
                </div>
                {maxShiftsError && (
                  <p className="mt-1.5 text-xs font-medium text-red-600">
                    {maxShiftsError}
                  </p>
                )}
              </div>

              {/* Soft Rule: Fair Friday distribution */}
              <div className="flex items-center justify-between gap-4 px-5 py-3.5">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-amber-800">
                      Soft
                    </span>
                    <span className="text-sm font-medium text-slate-800">
                      Prefer fair distribution of Friday shifts
                    </span>
                  </div>
                  <p className="mt-0.5 text-xs text-slate-500">
                    Balances Friday coverage across eligible team members.
                  </p>
                </div>
                <label className="relative inline-flex cursor-pointer items-center">
                  <input
                    id="rule-fair-friday"
                    type="checkbox"
                    checked={draftRules.preferFairFridayDistribution}
                    onChange={(e) => {
                      setDraftRules((prev) => ({
                        ...prev,
                        preferFairFridayDistribution: e.target.checked,
                      }));
                      setSaveBanner(null);
                    }}
                    className="peer sr-only"
                  />
                  <div className="h-6 w-11 rounded-full bg-slate-200 transition-colors after:absolute after:left-[2px] after:top-[2px] after:h-5 after:w-5 after:rounded-full after:bg-white after:shadow-xs after:transition-all peer-checked:bg-blue-600 peer-checked:after:translate-x-5" />
                </label>
              </div>

              {/* Hard Separation Rules */}
              <div className="space-y-3 px-5 py-4">
                <div className="flex items-center gap-2">
                  <Users className="h-4 w-4 text-slate-500" />
                  <span className="text-sm font-semibold text-slate-800">
                    Employee Separation Rules
                  </span>
                  <span className="rounded-full bg-red-100 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-red-700">
                    Hard
                  </span>
                </div>

                {draftRules.separationRules.length === 0 ? (
                  <p className="text-xs text-slate-500">
                    No active separation rules. Add one below or via the Manager AI Assistant.
                  </p>
                ) : (
                  <ul className="space-y-2">
                    {draftRules.separationRules.map((rule) => (
                      <li
                        key={rule.id}
                        className="flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs"
                      >
                        <span className="font-medium text-slate-800">
                          {getEmployeeName(rule.employee1Id)} &amp;{' '}
                          {getEmployeeName(rule.employee2Id)} cannot work the
                          same shift
                        </span>
                        <button
                          type="button"
                          onClick={() => handleDeleteSeparationRule(rule.id)}
                          className="rounded p-1 text-slate-400 transition-colors hover:bg-red-50 hover:text-red-600"
                          aria-label={`Delete separation rule for ${getEmployeeName(rule.employee1Id)} and ${getEmployeeName(rule.employee2Id)}`}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </li>
                    ))}
                  </ul>
                )}

                {/* Add Separation Rule inline control */}
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <select
                    aria-label="First employee for separation rule"
                    value={sepEmp1}
                    onChange={(e) => {
                      setSepEmp1(e.target.value);
                      setSepError(null);
                    }}
                    className="flex-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-800 focus:border-blue-500 focus:outline-none"
                  >
                    {employees.map((e) => (
                      <option key={e.id} value={e.id}>
                        {e.name} ({e.employeeRole})
                      </option>
                    ))}
                  </select>
                  <span className="text-xs font-medium text-slate-400">
                    &amp;
                  </span>
                  <select
                    aria-label="Second employee for separation rule"
                    value={sepEmp2}
                    onChange={(e) => {
                      setSepEmp2(e.target.value);
                      setSepError(null);
                    }}
                    className="flex-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-800 focus:border-blue-500 focus:outline-none"
                  >
                    {employees.map((e) => (
                      <option key={e.id} value={e.id}>
                        {e.name} ({e.employeeRole})
                      </option>
                    ))}
                  </select>
                  <button
                    id="btn-add-separation-rule"
                    type="button"
                    onClick={handleAddSeparationRule}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-100"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>Add Rule</span>
                  </button>
                </div>
                {sepError && (
                  <p className="text-xs font-medium text-red-600">{sepError}</p>
                )}
              </div>
            </div>
          </div>
        </section>
      </div>
    </main>
  );
};
