import { createContext, useContext } from 'react';
import type {
  AppState,
  AvailabilityStatus,
  BusinessRules,
  GeneratedSchedule,
  ManagerAIParseResult,
  ShiftConfig,
  SlotKey,
  User,
  WeekId,
} from '../types';

export interface AppContextValue {
  state: AppState;
  currentUser: User | null;
  employees: User[];
  selectedWeekId: WeekId;
  setSelectedWeekId: (weekId: WeekId) => void;
  login: (email: string, password: string) => { ok: boolean; error?: string };
  quickLogin: (userId: string) => void;
  logout: () => void;
  resetDemoData: () => void;
  saveWeekConfiguration: (
    weekId: WeekId,
    shifts: ShiftConfig[],
    rules: BusinessRules,
    roles?: string[]
  ) => void;
  applyManagerAIParsedChanges: (
    weekId: WeekId,
    parsed: ManagerAIParseResult,
    baseDraft?: {
      shifts: ShiftConfig[];
      rules: BusinessRules;
      roles?: string[];
    }
  ) => {
    ok: boolean;
    error?: string;
    summary: string;
    nextShifts: ShiftConfig[];
    nextRules: BusinessRules;
    nextRoles: string[];
  };
  saveEmployeeAvailability: (
    weekId: WeekId,
    employeeId: string,
    slots: Record<SlotKey, AvailabilityStatus>
  ) => string;
  generateWeekSchedule: (weekId: WeekId) => GeneratedSchedule | null;
  resetCounter: number;
}

export const AppContext = createContext<AppContextValue | null>(null);

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) {
    throw new Error('useApp must be used within an AppProvider');
  }
  return ctx;
}
