import React from 'react';
import { Calendar } from 'lucide-react';
import type { WeekId, WeekMeta } from '../types';

interface WeekSelectorProps {
  selectedWeekId: WeekId;
  onChange: (weekId: WeekId) => void;
  weeksMeta: Record<WeekId, WeekMeta>;
  idPrefix?: string;
}

export const WeekSelector: React.FC<WeekSelectorProps> = ({
  selectedWeekId,
  onChange,
  weeksMeta,
  idPrefix = 'week',
}) => {
  const activeMeta = weeksMeta[selectedWeekId];

  return (
    <div className="flex flex-wrap items-center gap-3">
      <div
        role="tablist"
        aria-label="Select scheduling week"
        className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-1"
      >
        {(['current', 'next'] as WeekId[]).map((wId) => {
          const meta = weeksMeta[wId];
          const active = selectedWeekId === wId;
          return (
            <button
              key={wId}
              id={`${idPrefix}-select-${wId}`}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => onChange(wId)}
              className={`rounded-md px-3.5 py-1.5 text-sm font-medium transition-all ${
                active
                  ? 'bg-white text-slate-900 shadow-xs ring-1 ring-slate-200/80'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {meta.label}
            </button>
          );
        })}
      </div>

      <div className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm font-medium text-slate-700">
        <Calendar className="h-4 w-4 text-blue-600" />
        <span data-testid="selected-week-date-range">{activeMeta.dateRange}</span>
      </div>
    </div>
  );
};
