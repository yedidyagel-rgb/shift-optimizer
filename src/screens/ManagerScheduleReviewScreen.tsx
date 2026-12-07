import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CalendarCheck2,
  CheckCircle2,
  Clock,
  Info,
  ShieldCheck,
  Sparkles,
  Star,
  Users,
} from 'lucide-react';
import { WeekSelector } from '../components/WeekSelector';
import { useApp } from '../context/useApp';
import {
  DAYS_OF_WEEK,
  DEFAULT_GRID_DAYS,
  type DayOfWeek,
  SHIFT_TYPES,
  type ScheduledShiftResult,
  getShortDateForDay,
  getTotalRequiredStaff,
} from '../types';
import { getRoleBadgeStyle } from '../utils/roleStyles';

export const ManagerScheduleReviewScreen: React.FC = () => {
  const {
    state,
    employees,
    selectedWeekId,
    setSelectedWeekId,
    generateWeekSchedule,
  } = useApp();

  const [justGenerated, setJustGenerated] = useState(false);

  const currentWeek = state.weeks[selectedWeekId];
  const schedule = currentWeek.schedule;
  const weeksMeta = {
    current: state.weeks.current.meta,
    next: state.weeks.next.meta,
  };

  const configuredShiftCount = currentWeek.shifts.length;
  const submittedEmployees = employees.filter((emp) =>
    Boolean(currentWeek.availability[emp.id]?.submittedAt)
  );
  const canGenerate = configuredShiftCount > 0;

  const isScheduleStale = Boolean(
    schedule && currentWeek.configVersion > schedule.forConfigVersion
  );

  const handleGenerate = () => {
    if (!canGenerate) return;
    generateWeekSchedule(selectedWeekId);
    setJustGenerated(true);
    window.setTimeout(() => setJustGenerated(false), 3000);
  };

  // Collect all active roles dynamically across state.roles and scheduled shifts
  const activeRoles = useMemo(() => {
    const ordered: string[] = [];
    const seen = new Set<string>();
    const add = (r?: string) => {
      const trimmed = r?.trim();
      if (!trimmed || seen.has(trimmed)) return;
      seen.add(trimmed);
      ordered.push(trimmed);
    };
    for (const r of state.roles) add(r);
    if (schedule) {
      for (const s of schedule.shifts) {
        for (const r of Object.keys(s.requiredRoles)) add(r);
        for (const a of s.assignments) add(a.role);
      }
    }
    return ordered;
  }, [state.roles, schedule]);

  // Determine which days to render in the weekly grid (Sun-Fri + Saturday if configured/scheduled)
  const gridDays: DayOfWeek[] = useMemo(() => {
    const hasSaturday =
      currentWeek.shifts.some((s) => s.day === 'Saturday') ||
      Boolean(schedule?.shifts.some((s) => s.day === 'Saturday'));
    return hasSaturday ? [...DAYS_OF_WEEK] : [...DEFAULT_GRID_DAYS];
  }, [currentWeek.shifts, schedule]);

  // Compute coverage stats & per-employee workload dynamically from the generated schedule
  const stats = useMemo(() => {
    if (!schedule) return null;
    let totalRequired = 0;
    let totalFilled = 0;
    let matchedPrefs = 0;
    const empCounts = new Map<string, number>();
    for (const e of employees) {
      empCounts.set(e.id, 0);
    }

    for (const s of schedule.shifts) {
      totalRequired += getTotalRequiredStaff(s.requiredRoles);
      totalFilled += s.assignments.length;
      for (const a of s.assignments) {
        if (a.matchedPreference) matchedPrefs += 1;
        empCounts.set(a.employeeId, (empCounts.get(a.employeeId) ?? 0) + 1);
      }
    }

    return {
      totalRequired,
      totalFilled,
      matchedPrefs,
      empCounts,
    };
  }, [schedule, employees]);

  const getScheduledShiftsForCell = (
    day: DayOfWeek,
    shiftType: 'Morning' | 'Evening'
  ): ScheduledShiftResult[] => {
    if (!schedule) return [];
    return schedule.shifts.filter(
      (s) => s.day === day && s.shiftType === shiftType
    );
  };

  return (
    <main className="mx-auto max-w-7xl space-y-6 px-4 py-6 sm:px-6 lg:px-8">
      {/* Header Row */}
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Schedule Generation &amp; Review
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Run the constraint solver to generate a compliant weekly schedule and review staffing coverage.
          </p>
        </div>

        <WeekSelector
          selectedWeekId={selectedWeekId}
          onChange={(wId) => {
            setSelectedWeekId(wId);
            setJustGenerated(false);
          }}
          weeksMeta={weeksMeta}
          idPrefix="manager-schedule"
        />
      </div>

      {/* Readiness Summary + Generate Action Card */}
      <section className="card-surface p-5">
        <div className="flex flex-col justify-between gap-5 lg:flex-row lg:items-center">
          <div className="grid flex-1 grid-cols-1 gap-4 sm:grid-cols-2">
            {/* Configured Shifts Readiness */}
            <div className="flex items-start gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
              <div
                className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${
                  configuredShiftCount > 0
                    ? 'bg-blue-100 text-blue-700'
                    : 'bg-red-100 text-red-600'
                }`}
              >
                <CalendarCheck2 className="h-5 w-5" />
              </div>
              <div>
                <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
                  Configured Shifts
                </p>
                <p className="mt-0.5 text-lg font-bold text-slate-900">
                  {configuredShiftCount}{' '}
                  <span className="text-sm font-normal text-slate-500">
                    shift{configuredShiftCount === 1 ? '' : 's'}
                  </span>
                </p>
                <p className="mt-0.5 text-xs text-slate-500">
                  {currentWeek.meta.label} ({currentWeek.meta.dateRange})
                </p>
              </div>
            </div>

            {/* Availability Submission Readiness */}
            <div className="flex items-start gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-emerald-100 text-emerald-700">
                <Users className="h-5 w-5" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
                  Availability Submitted
                </p>
                <p className="mt-0.5 text-lg font-bold text-slate-900">
                  {submittedEmployees.length} / {employees.length}{' '}
                  <span className="text-sm font-normal text-slate-500">
                    employees
                  </span>
                </p>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {employees.map((emp) => {
                    const submitted = Boolean(
                      currentWeek.availability[emp.id]?.submittedAt
                    );
                    return (
                      <span
                        key={emp.id}
                        className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium ${
                          submitted
                            ? 'bg-emerald-100 text-emerald-800'
                            : 'bg-slate-200 text-slate-600'
                        }`}
                        title={
                          submitted
                            ? `${emp.name} submitted availability`
                            : `${emp.name} has not submitted availability yet`
                        }
                      >
                        <span
                          className={`h-1.5 w-1.5 rounded-full ${
                            submitted ? 'bg-emerald-500' : 'bg-slate-400'
                          }`}
                        />
                        {emp.name}
                      </span>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>

          {/* Generate Schedule CTA */}
          <div className="flex flex-col items-stretch gap-2 sm:items-end lg:min-w-[230px]">
            <button
              id="btn-generate-schedule"
              type="button"
              disabled={!canGenerate}
              onClick={handleGenerate}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-blue-600 px-5 py-3 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-400"
            >
              <Sparkles className="h-4 w-4" />
              <span>Generate Schedule</span>
            </button>

            {!canGenerate && (
              <p
                id="generate-disabled-note"
                className="flex items-center gap-1.5 text-xs font-medium text-red-600"
              >
                <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                <span>
                  No shifts configured for this week. Add shifts first.
                </span>
              </p>
            )}

            {schedule && canGenerate && (
              <span className="inline-flex items-center gap-1 text-xs text-slate-500">
                <Clock className="h-3.5 w-3.5" />
                Last generated: {schedule.generatedAt}
              </span>
            )}
          </div>
        </div>

        {/* Stale notice based strictly on numeric configVersion */}
        {isScheduleStale && canGenerate && !justGenerated && (
          <div className="mt-4 flex items-center gap-2.5 rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs font-medium text-amber-900">
            <Info className="h-4 w-4 shrink-0 text-amber-600" />
            <span>
              Shifts, business rules, or employee availability have been updated since this schedule was generated. Click{' '}
              <strong>Generate Schedule</strong> to re-optimize with the latest data.
            </span>
          </div>
        )}

        {justGenerated && (
          <div
            role="status"
            className="mt-4 flex items-center gap-2.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-medium text-emerald-800"
          >
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
            <span>
              Schedule freshly generated for {currentWeek.meta.label} and immediately published to employees&rsquo; &ldquo;My Shifts&rdquo; view.
            </span>
          </div>
        )}
      </section>

      {/* Output Display */}
      {!schedule ? (
        <section className="card-surface px-6 py-16 text-center">
          <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-xl bg-slate-100 text-slate-400">
            <CalendarCheck2 className="h-6 w-6" />
          </div>
          <h2 className="text-base font-semibold text-slate-900">
            No schedule generated for {currentWeek.meta.label} yet
          </h2>
          <p className="mx-auto mt-1.5 max-w-md text-sm text-slate-500">
            {canGenerate
              ? 'Click "Generate Schedule" above to run the deterministic constraint solver using the configured shifts, business rules, and employee availability.'
              : 'Configure at least one shift for this week in "Shifts, Rules & AI" before generating a schedule.'}
          </p>
        </section>
      ) : (
        <>
          {/* Compliance Badge & Coverage Strip */}
          <section className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 bg-white px-5 py-4 shadow-2xs">
            <div className="flex flex-wrap items-center gap-3">
              {schedule.hardViolations.length === 0 ? (
                <div
                  id="compliance-badge"
                  className="inline-flex items-center gap-2 rounded-full border border-emerald-200 bg-emerald-50 px-4 py-1.5 text-sm font-bold text-emerald-800"
                >
                  <ShieldCheck className="h-4 w-4 text-emerald-600" />
                  <span>0 Hard-Constraint Violations</span>
                </div>
              ) : (
                <div
                  id="compliance-badge"
                  className="inline-flex items-center gap-2 rounded-full border border-red-200 bg-red-50 px-4 py-1.5 text-sm font-bold text-red-800"
                >
                  <AlertCircle className="h-4 w-4 text-red-600" />
                  <span>
                    {schedule.hardViolations.length} Hard-Constraint Violation
                    {schedule.hardViolations.length === 1 ? '' : 's'}
                  </span>
                </div>
              )}

              {stats && (
                <>
                  <span className="inline-flex items-center rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-700">
                    Coverage: {stats.totalFilled} / {stats.totalRequired} slots
                    filled
                  </span>
                  {schedule.gaps.length > 0 ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-red-100 px-3 py-1 text-xs font-semibold text-red-700">
                      <AlertCircle className="h-3.5 w-3.5" />
                      {schedule.gaps.reduce(
                        (sum, g) => sum + g.missingCount,
                        0
                      )}{' '}
                      unfilled slot
                      {schedule.gaps.reduce(
                        (sum, g) => sum + g.missingCount,
                        0
                      ) === 1
                        ? ''
                        : 's'}
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-3 py-1 text-xs font-semibold text-emerald-700">
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      100% staffed
                    </span>
                  )}
                </>
              )}
            </div>

            {/* Per-employee weekly workload summary */}
            {stats && (
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-medium text-slate-500">
                  Weekly load:
                </span>
                {employees.map((emp) => {
                  const cnt = stats.empCounts.get(emp.id) ?? 0;
                  return (
                    <span
                      key={emp.id}
                      className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-xs font-medium text-slate-700"
                    >
                      <span>{emp.name}</span>
                      <span className="font-semibold text-slate-900">
                        {cnt}/{state.businessRules.maxShiftsPerWeek}
                      </span>
                    </span>
                  );
                })}
              </div>
            )}
          </section>

          {/* Weekly Schedule Grid (Days × Morning / Evening) */}
          <section className="card-surface overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-5 py-4">
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  Weekly Schedule Grid — {currentWeek.meta.label}
                </h2>
                <p className="text-xs text-slate-500">
                  {currentWeek.meta.dateRange}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-3 text-xs text-slate-500">
                {activeRoles.map((role) => {
                  const style = getRoleBadgeStyle(role, activeRoles);
                  return (
                    <span key={role} className="inline-flex items-center gap-1">
                      <span
                        className={`h-2.5 w-2.5 rounded-full ${style.dot}`}
                      />
                      {role}
                    </span>
                  );
                })}
                <span className="inline-flex items-center gap-1">
                  <Star className="h-3 w-3 fill-blue-500 text-blue-500" />
                  Preferred match
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="h-2.5 w-2.5 rounded-full bg-red-500" />
                  Unfilled slot
                </span>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full min-w-[780px] border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/80 text-xs font-semibold uppercase tracking-wider text-slate-500">
                    <th className="w-36 px-4 py-3">Day</th>
                    <th className="px-4 py-3">Morning Shift</th>
                    <th className="px-4 py-3">Evening Shift</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {gridDays.map((day) => (
                    <tr key={day} className="align-top hover:bg-slate-50/40">
                      <td className="px-4 py-3.5">
                        <div className="font-semibold text-slate-900">{day}</div>
                        <div className="text-xs text-slate-400">
                          {getShortDateForDay(currentWeek.meta, day)}
                        </div>
                      </td>

                      {SHIFT_TYPES.map((shiftType) => {
                        const cellShifts = getScheduledShiftsForCell(
                          day,
                          shiftType
                        );
                        if (cellShifts.length === 0) {
                          return (
                            <td
                              key={shiftType}
                              className="px-4 py-3.5 text-xs italic text-slate-400"
                            >
                              No {shiftType.toLowerCase()} shift
                            </td>
                          );
                        }

                        return (
                          <td key={shiftType} className="px-4 py-3.5">
                            <div className="space-y-2.5">
                              {cellShifts.map((s) => {
                                const roleDemands = Object.entries(
                                  s.requiredRoles
                                ).filter(([, count]) => count > 0);

                                const missingByRole = roleDemands
                                  .map(([role, reqCount]) => {
                                    const assignedCount = s.assignments.filter(
                                      (a) => a.role === role
                                    ).length;
                                    const missing = Math.max(
                                      0,
                                      reqCount - assignedCount
                                    );
                                    return { role, missing };
                                  })
                                  .filter((item) => item.missing > 0);

                                const hasGap = missingByRole.length > 0;

                                return (
                                  <div
                                    key={s.shiftId}
                                    className={`rounded-lg border p-3 ${
                                      hasGap
                                        ? 'border-red-200 bg-red-50/40'
                                        : 'border-slate-200 bg-white'
                                    }`}
                                  >
                                    <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
                                      <span className="font-mono font-medium text-slate-600">
                                        {s.startTime}–{s.endTime}
                                      </span>
                                      <span>
                                        Need{' '}
                                        {roleDemands
                                          .map(([r, c]) => `${c} ${r}`)
                                          .join(' · ')}
                                      </span>
                                    </div>

                                    <div className="flex flex-wrap gap-1.5">
                                      {s.assignments.map((a) => {
                                        const chipStyle = getRoleBadgeStyle(
                                          a.role,
                                          activeRoles
                                        ).chip;
                                        return (
                                          <span
                                            key={`${s.shiftId}-${a.employeeId}`}
                                            className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-xs font-medium ${chipStyle}`}
                                          >
                                            <span className="font-semibold">
                                              {a.employeeName}
                                            </span>
                                            <span className="rounded bg-white/80 px-1 py-0.5 text-[10px] font-semibold uppercase tracking-wide opacity-80">
                                              {a.role}
                                            </span>
                                            {a.matchedPreference && (
                                              <Star
                                                className="h-3 w-3 fill-blue-500 text-blue-500"
                                                aria-label="Matched preferred shift"
                                              />
                                            )}
                                          </span>
                                        );
                                      })}

                                      {missingByRole.map(({ role, missing }) => (
                                        <span
                                          key={`${s.shiftId}-missing-${role}`}
                                          className="inline-flex items-center gap-1 rounded-md border border-red-300 bg-red-100 px-2 py-1 text-xs font-semibold text-red-800"
                                        >
                                          <AlertCircle className="h-3.5 w-3.5 text-red-600" />
                                          Missing {missing} {role}
                                          {missing > 1 ? 's' : ''}
                                        </span>
                                      ))}
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {/* Staffing Gaps & Alerts Panel */}
          <section className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            {/* Hard Staffing Gaps */}
            <div className="card-surface overflow-hidden">
              <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
                <div className="flex items-center gap-2">
                  <AlertCircle
                    className={`h-4 w-4 ${
                      schedule.gaps.length > 0
                        ? 'text-red-600'
                        : 'text-emerald-600'
                    }`}
                  />
                  <h2 className="text-sm font-semibold text-slate-900">
                    Staffing Gaps &amp; Hard-Constraint Alerts
                  </h2>
                </div>
                <span
                  className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                    schedule.gaps.length > 0
                      ? 'bg-red-100 text-red-800'
                      : 'bg-emerald-100 text-emerald-800'
                  }`}
                >
                  {schedule.gaps.length} gap
                  {schedule.gaps.length === 1 ? '' : 's'}
                </span>
              </div>

              <div className="p-5">
                {schedule.gaps.length === 0 ? (
                  <div className="flex items-center gap-2.5 rounded-lg border border-emerald-200 bg-emerald-50 p-3.5 text-sm text-emerald-800">
                    <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                    <span>
                      All configured shift slots are fully staffed with zero hard-constraint violations.
                    </span>
                  </div>
                ) : (
                  <ul id="staffing-gaps-list" className="space-y-2.5">
                    {schedule.gaps.map((gap, idx) => (
                      <li
                        key={`${gap.shiftId}-${gap.role}-${idx}`}
                        className="flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50/70 p-3 text-xs leading-relaxed text-red-900"
                      >
                        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
                        <span>{gap.reason}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>

            {/* Soft Optimization & Unmet Preferences */}
            <div className="card-surface overflow-hidden">
              <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
                <div className="flex items-center gap-2">
                  <AlertTriangle className="h-4 w-4 text-amber-500" />
                  <h2 className="text-sm font-semibold text-slate-900">
                    Soft Preferences &amp; Fairness Notes
                  </h2>
                </div>
                <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-semibold text-amber-800">
                  {schedule.softWarnings.length} note
                  {schedule.softWarnings.length === 1 ? '' : 's'}
                </span>
              </div>

              <div className="p-5">
                {schedule.softWarnings.length === 0 ? (
                  <div className="flex items-center gap-2.5 rounded-lg border border-emerald-200 bg-emerald-50 p-3.5 text-sm text-emerald-800">
                    <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                    <span>
                      All employee shift preferences and Friday fairness goals were satisfied.
                    </span>
                  </div>
                ) : (
                  <ul className="space-y-2.5">
                    {schedule.softWarnings.map((w) => (
                      <li
                        key={w.id}
                        className="flex items-start gap-2.5 rounded-lg border border-amber-200 bg-amber-50/70 p-3 text-xs leading-relaxed text-amber-900"
                      >
                        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                        <span>{w.message}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          </section>
        </>
      )}
    </main>
  );
};
