import React, { useMemo } from 'react';
import {
  Briefcase,
  CalendarDays,
  CalendarOff,
  Clock,
} from 'lucide-react';
import { WeekSelector } from '../components/WeekSelector';
import { useApp } from '../context/useApp';
import {
  DAYS_OF_WEEK,
  SHIFT_TYPES,
  getCalendarDateForDay,
} from '../types';
import { getRoleBadgeStyle } from '../utils/roleStyles';

export const EmployeeMyShiftsScreen: React.FC = () => {
  const { state, currentUser, selectedWeekId, setSelectedWeekId } = useApp();

  const currentWeek = state.weeks[selectedWeekId];
  const schedule = currentWeek.schedule;
  const weeksMeta = {
    current: state.weeks.current.meta,
    next: state.weeks.next.meta,
  };

  // Extract ONLY shifts assigned to the logged-in employee, sorted chronologically
  const myShifts = useMemo(() => {
    if (!schedule || !currentUser) return [];
    const matched = schedule.shifts
      .map((shift) => {
        const assignment = shift.assignments.find(
          (a) => a.employeeId === currentUser.id
        );
        if (!assignment) return null;
        return {
          shiftId: shift.shiftId,
          day: shift.day,
          dateLabel: getCalendarDateForDay(currentWeek.meta, shift.day),
          shiftType: shift.shiftType,
          startTime: shift.startTime,
          endTime: shift.endTime,
          role: assignment.role,
        };
      })
      .filter((item): item is NonNullable<typeof item> => item !== null);

    return matched.sort((a, b) => {
      const dayDiff = DAYS_OF_WEEK.indexOf(a.day) - DAYS_OF_WEEK.indexOf(b.day);
      if (dayDiff !== 0) return dayDiff;
      return SHIFT_TYPES.indexOf(a.shiftType) - SHIFT_TYPES.indexOf(b.shiftType);
    });
  }, [schedule, currentUser, currentWeek.meta]);

  if (!currentUser || currentUser.userRole !== 'Employee') return null;

  return (
    <main className="mx-auto max-w-5xl space-y-6 px-4 py-6 sm:px-6 lg:px-8">
      {/* Header Row */}
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-2xl font-bold tracking-tight text-slate-900">
              My Shifts
            </h1>
            <span className="rounded-full border border-slate-200 bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-600">
              Read-Only
            </span>
          </div>
          <p className="mt-1 text-sm text-slate-500">
            Your assigned weekly shifts for {currentWeek.meta.label} (
            {currentWeek.meta.dateRange}).
          </p>
        </div>

        <WeekSelector
          selectedWeekId={selectedWeekId}
          onChange={setSelectedWeekId}
          weeksMeta={weeksMeta}
          idPrefix="my-shifts"
        />
      </div>

      {/* Total Assigned Shifts Summary Strip */}
      <section className="card-surface flex flex-wrap items-center justify-between gap-4 px-5 py-4">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-50 text-blue-600">
            <CalendarDays className="h-5 w-5" />
          </div>
          <div>
            <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
              Total Assigned Shifts
            </p>
            <p
              id="my-shifts-total-count"
              className="text-xl font-bold text-slate-900"
            >
              {schedule ? myShifts.length : 0}{' '}
              <span className="text-sm font-normal text-slate-500">
                shift{myShifts.length === 1 && schedule ? '' : 's'} ·{' '}
                {currentWeek.meta.dateRange}
              </span>
            </p>
          </div>
        </div>

        {schedule && (
          <span className="inline-flex items-center gap-1.5 text-xs text-slate-500">
            <Clock className="h-3.5 w-3.5" />
            Schedule published: {schedule.generatedAt}
          </span>
        )}
      </section>

      {/* Shifts List or Empty State */}
      {!schedule ? (
        <section
          id="my-shifts-empty-no-schedule"
          className="card-surface px-6 py-16 text-center"
        >
          <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-xl bg-slate-100 text-slate-400">
            <CalendarOff className="h-6 w-6" />
          </div>
          <h2 className="text-base font-semibold text-slate-900">
            No schedule has been generated for this week yet.
          </h2>
          <p className="mx-auto mt-1.5 max-w-md text-sm text-slate-500">
            Once your manager generates the schedule for {currentWeek.meta.label}{' '}
            ({currentWeek.meta.dateRange}), your assigned shifts will appear here automatically.
          </p>
        </section>
      ) : myShifts.length === 0 ? (
        <section
          id="my-shifts-empty-zero-shifts"
          className="card-surface px-6 py-16 text-center"
        >
          <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-xl bg-slate-100 text-slate-400">
            <CalendarDays className="h-6 w-6" />
          </div>
          <h2 className="text-base font-semibold text-slate-900">
            You have no assigned shifts for this week.
          </h2>
          <p className="mx-auto mt-1.5 max-w-md text-sm text-slate-500">
            The schedule for {currentWeek.meta.label} ({currentWeek.meta.dateRange}) is published, and you are not scheduled to work any shifts.
          </p>
        </section>
      ) : (
        <section aria-label="Assigned shifts list" className="space-y-3">
          {myShifts.map((shift) => {
            const roleStyle = getRoleBadgeStyle(shift.role, state.roles);
            return (
              <article
                key={shift.shiftId}
                className="card-surface flex flex-col justify-between gap-3 px-5 py-4 transition-colors hover:border-slate-300 sm:flex-row sm:items-center"
              >
                <div className="flex items-start gap-4">
                  <div
                    className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${
                      shift.shiftType === 'Morning'
                        ? 'bg-sky-50 text-sky-700'
                        : 'bg-indigo-50 text-indigo-700'
                    }`}
                  >
                    <Briefcase className="h-5 w-5" />
                  </div>

                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-base font-semibold text-slate-900">
                        {shift.dateLabel}
                      </h2>
                      <span
                        className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                          shift.shiftType === 'Morning'
                            ? 'bg-sky-100 text-sky-800'
                            : 'bg-indigo-100 text-indigo-800'
                        }`}
                      >
                        {shift.shiftType}
                      </span>
                    </div>
                    <div className="mt-1 flex items-center gap-2 text-sm text-slate-600">
                      <Clock className="h-3.5 w-3.5 text-slate-400" />
                      <span className="font-mono font-medium">
                        {shift.startTime} – {shift.endTime}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="flex items-center sm:justify-end">
                  <span
                    className={`inline-flex items-center rounded-full px-3 py-1 text-xs font-semibold ${roleStyle.badge}`}
                  >
                    Role: {shift.role}
                  </span>
                </div>
              </article>
            );
          })}
        </section>
      )}
    </main>
  );
};
