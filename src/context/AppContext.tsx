import React, { useCallback, useEffect, useState } from 'react';
import {
  AUTH_STORAGE_KEY,
  createInitialDemoState,
  formatTimestampNow,
  getDefaultTimesForShiftType,
  loadPersistedState,
  savePersistedState,
} from '../data/demoData';
import {
  generateDeterministicSchedule,
  sortShiftsChronologically,
} from '../engine/scheduler';
import {
  type AppState,
  type AvailabilityStatus,
  type BusinessRules,
  type GeneratedSchedule,
  type ManagerAIParseResult,
  type ShiftConfig,
  type SlotKey,
  type WeekId,
  getTotalRequiredStaff,
} from '../types';
import { AppContext } from './useApp';

function loadPersistedUserId(): string | null {
  try {
    return localStorage.getItem(AUTH_STORAGE_KEY);
  } catch {
    return null;
  }
}

function savePersistedUserId(userId: string | null): void {
  try {
    if (userId) {
      localStorage.setItem(AUTH_STORAGE_KEY, userId);
    } else {
      localStorage.removeItem(AUTH_STORAGE_KEY);
    }
  } catch {
    // ignore
  }
}

function normalizeRoleList(roles: string[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const r of roles) {
    const trimmed = r.trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      out.push(trimmed);
    }
  }
  return out;
}

function cloneShift(shift: ShiftConfig): ShiftConfig {
  return {
    ...shift,
    requiredRoles: { ...shift.requiredRoles },
  };
}

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const [state, setState] = useState<AppState>(() => loadPersistedState());
  const [currentUserId, setCurrentUserId] = useState<string | null>(() =>
    loadPersistedUserId()
  );
  const [selectedWeekId, setSelectedWeekId] = useState<WeekId>('current');
  const [resetCounter, setResetCounter] = useState<number>(0);

  useEffect(() => {
    savePersistedState(state);
  }, [state]);

  useEffect(() => {
    savePersistedUserId(currentUserId);
  }, [currentUserId]);

  const currentUser =
    state.users.find((u) => u.id === currentUserId) ?? null;

  const employees = state.users.filter((u) => u.userRole === 'Employee');

  const login = useCallback(
    (email: string, password: string): { ok: boolean; error?: string } => {
      const normalizedEmail = email.trim().toLowerCase();
      const user = state.users.find(
        (u) => u.email.toLowerCase() === normalizedEmail
      );
      if (!user || user.password !== password) {
        return {
          ok: false,
          error:
            'Invalid email or password. Please check your credentials and try again.',
        };
      }
      setCurrentUserId(user.id);
      return { ok: true };
    },
    [state.users]
  );

  const quickLogin = useCallback(
    (userId: string) => {
      const user = state.users.find((u) => u.id === userId);
      if (user) {
        setCurrentUserId(user.id);
      }
    },
    [state.users]
  );

  const logout = useCallback(() => {
    setCurrentUserId(null);
  }, []);

  const resetDemoData = useCallback(() => {
    const fresh = createInitialDemoState();
    setState(fresh);
    savePersistedState(fresh);
    setSelectedWeekId('current');
    setResetCounter((c) => c + 1);
  }, []);

  const saveWeekConfiguration = useCallback(
    (
      weekId: WeekId,
      shifts: ShiftConfig[],
      rules: BusinessRules,
      roles?: string[]
    ) => {
      const now = formatTimestampNow();
      setState((prev) => {
        const sortedShifts = sortShiftsChronologically(shifts.map(cloneShift));
        const nextRoles = roles ? normalizeRoleList(roles) : prev.roles;
        const rulesChanged =
          JSON.stringify(prev.businessRules) !== JSON.stringify(rules);
        const rolesChanged =
          JSON.stringify(prev.roles) !== JSON.stringify(nextRoles);
        const currentChanged =
          weekId === 'current' || rulesChanged || rolesChanged;
        const nextChanged = weekId === 'next' || rulesChanged || rolesChanged;

        return {
          ...prev,
          roles: nextRoles,
          businessRules: {
            ...rules,
            separationRules: [...rules.separationRules],
          },
          weeks: {
            ...prev.weeks,
            current: {
              ...prev.weeks.current,
              shifts:
                weekId === 'current' ? sortedShifts : prev.weeks.current.shifts,
              configVersion: currentChanged
                ? prev.weeks.current.configVersion + 1
                : prev.weeks.current.configVersion,
              lastModifiedAt: currentChanged
                ? now
                : prev.weeks.current.lastModifiedAt,
            },
            next: {
              ...prev.weeks.next,
              shifts: weekId === 'next' ? sortedShifts : prev.weeks.next.shifts,
              configVersion: nextChanged
                ? prev.weeks.next.configVersion + 1
                : prev.weeks.next.configVersion,
              lastModifiedAt: nextChanged ? now : prev.weeks.next.lastModifiedAt,
            },
          },
        };
      });
    },
    []
  );

  const applyManagerAIParsedChanges = useCallback(
    (
      weekId: WeekId,
      parsed: ManagerAIParseResult,
      baseDraft?: {
        shifts: ShiftConfig[];
        rules: BusinessRules;
        roles?: string[];
      }
    ): {
      ok: boolean;
      error?: string;
      summary: string;
      nextShifts: ShiftConfig[];
      nextRules: BusinessRules;
      nextRoles: string[];
    } => {
      const now = formatTimestampNow();
      const summaryParts: string[] = [];

      if (parsed.staffingUpdates.length > 0) {
        summaryParts.push(
          `${parsed.staffingUpdates.length} shift staffing update${parsed.staffingUpdates.length > 1 ? 's' : ''}`
        );
      }
      if (parsed.separationRules.length > 0) {
        summaryParts.push(
          `${parsed.separationRules.length} separation rule${parsed.separationRules.length > 1 ? 's' : ''}`
        );
      }
      if (parsed.maxShiftsRule) {
        summaryParts.push(
          `max shifts/week set to ${parsed.maxShiftsRule.maxShiftsPerWeek}`
        );
      }

      const week = state.weeks[weekId];
      const baseRoles = normalizeRoleList(baseDraft?.roles ?? state.roles);
      const baseShifts = (baseDraft?.shifts ?? week.shifts).map(cloneShift);
      const baseRules: BusinessRules = baseDraft?.rules
        ? {
            ...baseDraft.rules,
            separationRules: [...baseDraft.rules.separationRules],
          }
        : {
            ...state.businessRules,
            separationRules: [...state.businessRules.separationRules],
          };

      const workingShifts = baseShifts.map(cloneShift);
      const workingRoles = [...baseRoles];

      for (const upd of parsed.staffingUpdates) {
        if (
          !workingRoles.some(
            (r) => r.toLowerCase() === upd.role.toLowerCase()
          )
        ) {
          workingRoles.push(upd.role);
        }

        const existingIdx = workingShifts.findIndex(
          (s) => s.day === upd.day && s.shiftType === upd.shiftType
        );
        if (existingIdx !== -1) {
          workingShifts[existingIdx].requiredRoles = {
            ...workingShifts[existingIdx].requiredRoles,
            [upd.role]: upd.requiredCount,
          };
        } else {
          const times = getDefaultTimesForShiftType(upd.shiftType);
          const requiredRoles: Record<string, number> = {};
          for (const r of workingRoles) {
            requiredRoles[r] = r === upd.role ? upd.requiredCount : 0;
          }
          workingShifts.push({
            id: `${weekId}-${upd.day.toLowerCase()}-${upd.shiftType.toLowerCase()}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            day: upd.day,
            shiftType: upd.shiftType,
            startTime: times.startTime,
            endTime: times.endTime,
            requiredRoles,
          });
        }
      }

      // Guard: AI staffingUpdates must never create or leave a shift with < 1 total required staff
      const zeroStaffShift = workingShifts.find(
        (s) => getTotalRequiredStaff(s.requiredRoles) < 1
      );
      if (zeroStaffShift) {
        return {
          ok: false,
          error: `Cannot apply AI update: ${zeroStaffShift.day} ${zeroStaffShift.shiftType} would have 0 total required staff (minimum is 1).`,
          summary: '',
          nextShifts: baseShifts,
          nextRules: baseRules,
          nextRoles: baseRoles,
        };
      }

      const nextSeparationRules = [...baseRules.separationRules];
      for (const sep of parsed.separationRules) {
        const e1 = state.users.find(
          (u) =>
            u.userRole === 'Employee' &&
            u.name.toLowerCase() === sep.employee1.toLowerCase()
        );
        const e2 = state.users.find(
          (u) =>
            u.userRole === 'Employee' &&
            u.name.toLowerCase() === sep.employee2.toLowerCase()
        );
        if (!e1 || !e2 || e1.id === e2.id) continue;

        const exists = nextSeparationRules.some(
          (r) =>
            (r.employee1Id === e1.id && r.employee2Id === e2.id) ||
            (r.employee1Id === e2.id && r.employee2Id === e1.id)
        );
        if (!exists) {
          nextSeparationRules.push({
            id: `sep-${e1.id}-${e2.id}-${Date.now()}`,
            employee1Id: e1.id,
            employee2Id: e2.id,
            constraintType: 'Hard',
          });
        }
      }

      const nextRules: BusinessRules = {
        ...baseRules,
        maxShiftsPerWeek: parsed.maxShiftsRule
          ? parsed.maxShiftsRule.maxShiftsPerWeek
          : baseRules.maxShiftsPerWeek,
        separationRules: nextSeparationRules,
      };

      const nextShifts = sortShiftsChronologically(workingShifts);
      const nextRoles = normalizeRoleList(workingRoles);
      const rulesChanged =
        JSON.stringify(state.businessRules) !== JSON.stringify(nextRules);
      const rolesChanged =
        JSON.stringify(state.roles) !== JSON.stringify(nextRoles);
      const currentChanged =
        weekId === 'current' || rulesChanged || rolesChanged;
      const nextChanged = weekId === 'next' || rulesChanged || rolesChanged;

      setState((prev) => ({
        ...prev,
        roles: nextRoles,
        businessRules: nextRules,
        weeks: {
          ...prev.weeks,
          current: {
            ...prev.weeks.current,
            shifts:
              weekId === 'current' ? nextShifts : prev.weeks.current.shifts,
            configVersion: currentChanged
              ? prev.weeks.current.configVersion + 1
              : prev.weeks.current.configVersion,
            lastModifiedAt: currentChanged
              ? now
              : prev.weeks.current.lastModifiedAt,
          },
          next: {
            ...prev.weeks.next,
            shifts: weekId === 'next' ? nextShifts : prev.weeks.next.shifts,
            configVersion: nextChanged
              ? prev.weeks.next.configVersion + 1
              : prev.weeks.next.configVersion,
            lastModifiedAt: nextChanged ? now : prev.weeks.next.lastModifiedAt,
          },
        },
      }));

      return {
        ok: true,
        summary:
          summaryParts.length > 0
            ? `Saved AI changes: ${summaryParts.join(', ')}.`
            : 'Saved AI changes.',
        nextShifts,
        nextRules,
        nextRoles,
      };
    },
    [state]
  );

  const saveEmployeeAvailability = useCallback(
    (
      weekId: WeekId,
      employeeId: string,
      slots: Record<SlotKey, AvailabilityStatus>
    ): string => {
      const timestamp = formatTimestampNow();
      setState((prev) => {
        const week = prev.weeks[weekId];
        return {
          ...prev,
          weeks: {
            ...prev.weeks,
            [weekId]: {
              ...week,
              configVersion: week.configVersion + 1,
              lastModifiedAt: timestamp,
              availability: {
                ...week.availability,
                [employeeId]: {
                  employeeId,
                  submittedAt: timestamp,
                  slots: { ...slots },
                },
              },
            },
          },
        };
      });
      return timestamp;
    },
    []
  );

  const generateWeekSchedule = useCallback(
    (weekId: WeekId): GeneratedSchedule | null => {
      const week = state.weeks[weekId];
      if (!week || week.shifts.length === 0) {
        return null;
      }

      const generated = generateDeterministicSchedule({
        weekId,
        shifts: week.shifts,
        users: state.users,
        roles: state.roles,
        availability: week.availability,
        rules: state.businessRules,
        forConfigVersion: week.configVersion,
      });

      setState((prev) => ({
        ...prev,
        weeks: {
          ...prev.weeks,
          [weekId]: {
            ...prev.weeks[weekId],
            schedule: generated,
          },
        },
      }));

      return generated;
    },
    [state]
  );

  return (
    <AppContext.Provider
      value={{
        state,
        currentUser,
        employees,
        selectedWeekId,
        setSelectedWeekId,
        login,
        quickLogin,
        logout,
        resetDemoData,
        saveWeekConfiguration,
        applyManagerAIParsedChanges,
        saveEmployeeAvailability,
        generateWeekSchedule,
        resetCounter,
      }}
    >
      {children}
    </AppContext.Provider>
  );
};
