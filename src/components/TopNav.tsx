import React, { useState } from 'react';
import {
  CalendarClock,
  CalendarDays,
  Check,
  ClipboardList,
  LogOut,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
} from 'lucide-react';
import { useApp } from '../context/useApp';
import { getRoleBadgeStyle } from '../utils/roleStyles';

export type ManagerTab = 'shifts-rules' | 'schedule-review';
export type EmployeeTab = 'availability' | 'my-shifts';

interface TopNavProps {
  activeManagerTab: ManagerTab;
  onSelectManagerTab: (tab: ManagerTab) => void;
  activeEmployeeTab: EmployeeTab;
  onSelectEmployeeTab: (tab: EmployeeTab) => void;
}

export const TopNav: React.FC<TopNavProps> = ({
  activeManagerTab,
  onSelectManagerTab,
  activeEmployeeTab,
  onSelectEmployeeTab,
}) => {
  const { state, currentUser, logout, resetDemoData } = useApp();
  const [justReset, setJustReset] = useState(false);

  if (!currentUser) return null;

  const isManager = currentUser.userRole === 'Manager';
  const roleBadgeClass = isManager
    ? 'bg-blue-100 text-blue-800'
    : getRoleBadgeStyle(currentUser.employeeRole ?? 'Employee', state.roles)
        .badge;

  const handleReset = () => {
    resetDemoData();
    setJustReset(true);
    window.setTimeout(() => setJustReset(false), 2400);
  };

  return (
    <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur-sm">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6 lg:px-8">
        {/* Left: Brand & Role-Scoped Navigation */}
        <div className="flex flex-wrap items-center gap-6">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-blue-600 text-white shadow-sm">
              <CalendarClock className="h-5 w-5" />
            </div>
            <div className="leading-tight">
              <span className="block text-base font-bold tracking-tight text-slate-900">
                ShiftOptimizer
              </span>
              <span className="block text-[11px] font-medium text-slate-500">
                Small Business Shift Scheduling
              </span>
            </div>
          </div>

          <nav aria-label="Primary navigation" className="flex items-center gap-1">
            {isManager ? (
              <>
                <button
                  type="button"
                  id="nav-tab-shifts-rules"
                  onClick={() => onSelectManagerTab('shifts-rules')}
                  className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-sm font-medium transition-colors ${
                    activeManagerTab === 'shifts-rules'
                      ? 'bg-blue-50 text-blue-700 ring-1 ring-inset ring-blue-200'
                      : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                  }`}
                >
                  <SlidersHorizontal className="h-4 w-4" />
                  <span>Shifts, Rules &amp; AI</span>
                </button>
                <button
                  type="button"
                  id="nav-tab-schedule-review"
                  onClick={() => onSelectManagerTab('schedule-review')}
                  className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-sm font-medium transition-colors ${
                    activeManagerTab === 'schedule-review'
                      ? 'bg-blue-50 text-blue-700 ring-1 ring-inset ring-blue-200'
                      : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                  }`}
                >
                  <Sparkles className="h-4 w-4" />
                  <span>Schedule Generation &amp; Review</span>
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  id="nav-tab-availability"
                  onClick={() => onSelectEmployeeTab('availability')}
                  className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-sm font-medium transition-colors ${
                    activeEmployeeTab === 'availability'
                      ? 'bg-blue-50 text-blue-700 ring-1 ring-inset ring-blue-200'
                      : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                  }`}
                >
                  <ClipboardList className="h-4 w-4" />
                  <span>Availability &amp; AI</span>
                </button>
                <button
                  type="button"
                  id="nav-tab-my-shifts"
                  onClick={() => onSelectEmployeeTab('my-shifts')}
                  className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-sm font-medium transition-colors ${
                    activeEmployeeTab === 'my-shifts'
                      ? 'bg-blue-50 text-blue-700 ring-1 ring-inset ring-blue-200'
                      : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                  }`}
                >
                  <CalendarDays className="h-4 w-4" />
                  <span>My Shifts</span>
                </button>
              </>
            )}
          </nav>
        </div>

        {/* Right: User badge + Reset Demo Data + Log Out */}
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5">
            <div className="flex h-6 w-6 items-center justify-center rounded-full bg-slate-800 text-xs font-semibold text-white">
              {currentUser.name.charAt(0)}
            </div>
            <span className="text-sm font-medium text-slate-800">
              {currentUser.name}
            </span>
            <span
              className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-semibold ${roleBadgeClass}`}
            >
              {isManager ? 'Manager' : currentUser.employeeRole}
            </span>
          </div>

          <button
            type="button"
            id="btn-reset-demo-data"
            onClick={handleReset}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
              justReset
                ? 'border-emerald-300 bg-emerald-50 text-emerald-700'
                : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:bg-slate-50 hover:text-slate-900'
            }`}
            title="Restore all weeks, rules, availability, and schedules to initial demo state"
          >
            {justReset ? (
              <>
                <Check className="h-3.5 w-3.5" />
                <span>Demo Data Reset</span>
              </>
            ) : (
              <>
                <RotateCcw className="h-3.5 w-3.5" />
                <span>Reset Demo Data</span>
              </>
            )}
          </button>

          <button
            type="button"
            id="btn-logout"
            onClick={logout}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-600 transition-colors hover:border-red-200 hover:bg-red-50 hover:text-red-700"
          >
            <LogOut className="h-3.5 w-3.5" />
            <span>Log Out</span>
          </button>
        </div>
      </div>
    </header>
  );
};
