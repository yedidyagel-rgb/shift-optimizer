import { generateDeterministicSchedule } from '../engine/scheduler';
import {
  type AppState,
  type AvailabilityStatus,
  type BusinessRules,
  DAYS_OF_WEEK,
  type DayOfWeek,
  type EmployeeWeekAvailability,
  SHIFT_TYPES,
  type ShiftConfig,
  type ShiftType,
  type SlotKey,
  type User,
  type WeekMeta,
  makeSlotKey,
} from '../types';

export const STORAGE_KEY = 'shiftoptimizer_state_v2';
export const AUTH_STORAGE_KEY = 'shiftoptimizer_auth_user_v1';
export const GEMINI_KEY_STORAGE_KEY = 'shiftoptimizer_gemini_api_key_v1';

/**
 * Demo roles and team are strictly isolated in demoData.ts so all 5 documented
 * user stories can be tested out of the box while keeping the app 100% generic.
 */
export const DEMO_ROLES: string[] = ['Barista', 'Waiter'];

export const DEMO_USERS: User[] = [
  {
    id: 'mgr-yaron',
    name: 'Yaron',
    email: 'yaron@cafe.com',
    password: '1234',
    userRole: 'Manager',
  },
  {
    id: 'emp-danny',
    name: 'Danny',
    email: 'danny@cafe.com',
    password: '1234',
    userRole: 'Employee',
    employeeRole: 'Waiter',
  },
  {
    id: 'emp-noa',
    name: 'Noa',
    email: 'noa@cafe.com',
    password: '1234',
    userRole: 'Employee',
    employeeRole: 'Waiter',
  },
  {
    id: 'emp-amit',
    name: 'Amit',
    email: 'amit@cafe.com',
    password: '1234',
    userRole: 'Employee',
    employeeRole: 'Barista',
  },
  {
    id: 'emp-eli',
    name: 'Eli',
    email: 'eli@cafe.com',
    password: '1234',
    userRole: 'Employee',
    employeeRole: 'Barista',
  },
];

export const WEEK_METAS: Record<'current' | 'next', WeekMeta> = {
  current: {
    id: 'current',
    label: 'Current Week',
    dateRange: 'Dec 7 – Dec 13, 2026',
    monthLabel: 'Dec',
    sundayDayOfMonth: 7,
    year: 2026,
  },
  next: {
    id: 'next',
    label: 'Next Week',
    dateRange: 'Dec 14 – Dec 20, 2026',
    monthLabel: 'Dec',
    sundayDayOfMonth: 14,
    year: 2026,
  },
};

function createEmptySlots(
  defaultStatus: AvailabilityStatus = 'Available'
): Record<SlotKey, AvailabilityStatus> {
  const slots = {} as Record<SlotKey, AvailabilityStatus>;
  for (const day of DAYS_OF_WEEK) {
    for (const shiftType of SHIFT_TYPES) {
      slots[makeSlotKey(day, shiftType)] = defaultStatus;
    }
  }
  return slots;
}

function buildSlots(
  overrides: Partial<Record<SlotKey, AvailabilityStatus>>,
  defaultStatus: AvailabilityStatus = 'Available'
): Record<SlotKey, AvailabilityStatus> {
  return {
    ...createEmptySlots(defaultStatus),
    ...overrides,
  };
}

function createStandardWeekShifts(prefix: string): ShiftConfig[] {
  const days: DayOfWeek[] = [
    'Sunday',
    'Monday',
    'Tuesday',
    'Wednesday',
    'Thursday',
    'Friday',
  ];

  const shifts: ShiftConfig[] = [];
  for (const day of days) {
    shifts.push({
      id: `${prefix}-${day.toLowerCase()}-morning`,
      day,
      shiftType: 'Morning',
      startTime: '08:00',
      endTime: '16:00',
      requiredRoles: {
        Barista: 1,
        Waiter: day === 'Friday' ? 2 : 1,
      },
    });

    shifts.push({
      id: `${prefix}-${day.toLowerCase()}-evening`,
      day,
      shiftType: 'Evening',
      startTime: '16:00',
      endTime: '23:00',
      requiredRoles: {
        Barista: 1,
        Waiter: day === 'Thursday' ? 2 : 1,
      },
    });
  }

  return shifts;
}

export function createInitialBusinessRules(): BusinessRules {
  return {
    noConsecutiveSameDay: true,
    maxShiftsPerWeek: 5,
    preferFairFridayDistribution: true,
    separationRules: [],
  };
}

function createCurrentWeekAvailability(): Record<
  string,
  EmployeeWeekAvailability
> {
  return {
    'emp-danny': {
      employeeId: 'emp-danny',
      submittedAt: null, // Starts as "Not Submitted" so Story 3 can be tested cleanly
      slots: buildSlots({
        'Sunday-Morning': 'Available',
        'Sunday-Evening': 'Unavailable',
        'Monday-Morning': 'Available',
        'Monday-Evening': 'Unavailable',
        'Tuesday-Morning': 'Available',
        'Tuesday-Evening': 'Available',
        'Wednesday-Morning': 'Available',
        'Wednesday-Evening': 'Available',
        'Thursday-Morning': 'Available',
        'Thursday-Evening': 'Available',
        'Friday-Morning': 'Available',
        'Friday-Evening': 'Unavailable',
      }),
    },
    'emp-noa': {
      employeeId: 'emp-noa',
      submittedAt: 'Dec 6, 2026, 09:15 AM',
      slots: buildSlots({
        'Sunday-Morning': 'Preferred',
        'Sunday-Evening': 'Available',
        'Monday-Morning': 'Available',
        'Monday-Evening': 'Preferred',
        'Tuesday-Morning': 'Available',
        'Tuesday-Evening': 'Available',
        'Wednesday-Morning': 'Unavailable',
        'Wednesday-Evening': 'Available',
        'Thursday-Morning': 'Available',
        'Thursday-Evening': 'Preferred',
        'Friday-Morning': 'Preferred',
        'Friday-Evening': 'Available',
      }),
    },
    'emp-amit': {
      employeeId: 'emp-amit',
      submittedAt: 'Dec 6, 2026, 10:30 AM',
      slots: buildSlots({
        'Sunday-Morning': 'Preferred',
        'Sunday-Evening': 'Available',
        'Monday-Morning': 'Available',
        'Monday-Evening': 'Unavailable',
        'Tuesday-Morning': 'Preferred',
        'Tuesday-Evening': 'Available',
        'Wednesday-Morning': 'Available',
        'Wednesday-Evening': 'Available',
        'Thursday-Morning': 'Available',
        'Thursday-Evening': 'Unavailable',
        'Friday-Morning': 'Preferred',
        'Friday-Evening': 'Available',
      }),
    },
    'emp-eli': {
      employeeId: 'emp-eli',
      submittedAt: 'Dec 6, 2026, 11:05 AM',
      slots: buildSlots({
        'Sunday-Morning': 'Available',
        'Sunday-Evening': 'Preferred',
        'Monday-Morning': 'Unavailable',
        'Monday-Evening': 'Preferred',
        'Tuesday-Morning': 'Available',
        'Tuesday-Evening': 'Preferred',
        'Wednesday-Morning': 'Preferred',
        'Wednesday-Evening': 'Available',
        'Thursday-Morning': 'Available',
        'Thursday-Evening': 'Unavailable',
        'Friday-Morning': 'Available',
        'Friday-Evening': 'Preferred',
      }),
    },
  };
}

function createNextWeekAvailability(): Record<
  string,
  EmployeeWeekAvailability
> {
  return {
    'emp-danny': {
      employeeId: 'emp-danny',
      submittedAt: null,
      slots: createEmptySlots('Available'),
    },
    'emp-noa': {
      employeeId: 'emp-noa',
      submittedAt: null,
      slots: createEmptySlots('Available'),
    },
    'emp-amit': {
      employeeId: 'emp-amit',
      submittedAt: null,
      slots: createEmptySlots('Available'),
    },
    'emp-eli': {
      employeeId: 'emp-eli',
      submittedAt: null,
      slots: createEmptySlots('Available'),
    },
  };
}

export function createInitialDemoState(): AppState {
  const roles = [...DEMO_ROLES];
  const users = DEMO_USERS.map((u) => ({ ...u }));
  const businessRules = createInitialBusinessRules();
  const currentShifts = createStandardWeekShifts('cur');
  const nextShifts = createStandardWeekShifts('nxt');
  const currentAvailability = createCurrentWeekAvailability();
  const nextAvailability = createNextWeekAvailability();

  const seedTimestamp = 'Dec 6, 2026, 12:00 PM';

  const initialCurrentSchedule = generateDeterministicSchedule({
    weekId: 'current',
    shifts: currentShifts,
    users,
    roles,
    availability: currentAvailability,
    rules: businessRules,
    generatedAt: seedTimestamp,
    forConfigVersion: 1,
  });

  return {
    roles,
    users,
    businessRules,
    weeks: {
      current: {
        meta: WEEK_METAS.current,
        shifts: currentShifts,
        availability: currentAvailability,
        schedule: initialCurrentSchedule,
        configVersion: 1,
        lastModifiedAt: seedTimestamp,
      },
      next: {
        meta: WEEK_METAS.next,
        shifts: nextShifts,
        availability: nextAvailability,
        schedule: null,
        configVersion: 1,
        lastModifiedAt: seedTimestamp,
      },
    },
  };
}

export function loadPersistedState(): AppState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return createInitialDemoState();
    const parsed = JSON.parse(raw) as AppState;
    if (
      !parsed ||
      !Array.isArray(parsed.roles) ||
      !Array.isArray(parsed.users) ||
      !parsed.businessRules ||
      !parsed.weeks?.current ||
      !parsed.weeks?.next
    ) {
      return createInitialDemoState();
    }

    for (const weekId of ['current', 'next'] as const) {
      const w = parsed.weeks[weekId];
      if (!Array.isArray(w.shifts)) return createInitialDemoState();
      for (const s of w.shifts) {
        if (!s.requiredRoles || typeof s.requiredRoles !== 'object') {
          return createInitialDemoState();
        }
      }
      if (
        typeof w.configVersion !== 'number' ||
        !Number.isFinite(w.configVersion)
      ) {
        w.configVersion = 1;
      }
      if (w.schedule) {
        if (
          typeof w.schedule.forConfigVersion !== 'number' ||
          !Number.isFinite(w.schedule.forConfigVersion)
        ) {
          w.schedule.forConfigVersion = w.configVersion;
        }
        for (const sr of w.schedule.shifts) {
          if (!sr.requiredRoles || typeof sr.requiredRoles !== 'object') {
            w.schedule = null;
            break;
          }
        }
      }
    }
    return parsed;
  } catch {
    return createInitialDemoState();
  }
}

export function savePersistedState(state: AppState): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota issues gracefully
  }
}

export function formatTimestampNow(): string {
  return new Date().toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function getDefaultTimesForShiftType(shiftType: ShiftType): {
  startTime: string;
  endTime: string;
} {
  return shiftType === 'Morning'
    ? { startTime: '08:00', endTime: '16:00' }
    : { startTime: '16:00', endTime: '23:00' };
}
