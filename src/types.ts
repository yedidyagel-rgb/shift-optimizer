export const DAYS_OF_WEEK = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
] as const;

export type DayOfWeek = (typeof DAYS_OF_WEEK)[number];

export const DEFAULT_GRID_DAYS: readonly DayOfWeek[] = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
] as const;

export const SHIFT_TYPES = ['Morning', 'Evening'] as const;
export type ShiftType = (typeof SHIFT_TYPES)[number];

export const AVAILABILITY_STATUSES = [
  'Available',
  'Unavailable',
  'Preferred',
] as const;
export type AvailabilityStatus = (typeof AVAILABILITY_STATUSES)[number];

export type UserRole = 'Manager' | 'Employee';
export type WeekId = 'current' | 'next';

export interface User {
  id: string;
  name: string;
  email: string;
  password: string;
  userRole: UserRole;
  employeeRole?: string;
}

export interface WeekMeta {
  id: WeekId;
  label: string;
  dateRange: string;
  /** Month name for displaying exact calendar dates on shift cards */
  monthLabel: string;
  /** Day of month corresponding to Sunday (index 0 in DAYS_OF_WEEK) */
  sundayDayOfMonth: number;
  year: number;
}

export interface ShiftConfig {
  id: string;
  day: DayOfWeek;
  shiftType: ShiftType;
  startTime: string; // HH:MM
  endTime: string;   // HH:MM
  requiredRoles: Record<string, number>;
}

export interface SeparationRule {
  id: string;
  employee1Id: string;
  employee2Id: string;
  constraintType: 'Hard';
}

export interface BusinessRules {
  noConsecutiveSameDay: boolean;        // Hard constraint
  maxShiftsPerWeek: number;             // Hard constraint
  preferFairFridayDistribution: boolean; // Soft constraint
  separationRules: SeparationRule[];    // Hard constraints
}

/** Key format: `${DayOfWeek}-${ShiftType}` */
export type SlotKey = `${DayOfWeek}-${ShiftType}`;

export interface EmployeeWeekAvailability {
  employeeId: string;
  submittedAt: string | null;
  slots: Record<SlotKey, AvailabilityStatus>;
}

export interface ShiftAssignment {
  employeeId: string;
  employeeName: string;
  role: string;
  matchedPreference: boolean;
}

export interface StaffingGap {
  shiftId: string;
  day: DayOfWeek;
  shiftType: ShiftType;
  role: string;
  missingCount: number;
  reason: string;
}

export interface SoftWarning {
  id: string;
  category: 'preference' | 'friday_fairness' | 'workload';
  message: string;
}

export interface HardViolation {
  rule: string;
  message: string;
}

export interface ScheduledShiftResult {
  shiftId: string;
  day: DayOfWeek;
  shiftType: ShiftType;
  startTime: string;
  endTime: string;
  requiredRoles: Record<string, number>;
  assignments: ShiftAssignment[];
}

export interface GeneratedSchedule {
  weekId: WeekId;
  generatedAt: string;
  forConfigVersion: number;
  shifts: ScheduledShiftResult[];
  gaps: StaffingGap[];
  softWarnings: SoftWarning[];
  hardViolations: HardViolation[];
}

export interface WeekData {
  meta: WeekMeta;
  shifts: ShiftConfig[];
  availability: Record<string, EmployeeWeekAvailability>; // keyed by employeeId
  schedule: GeneratedSchedule | null;
  configVersion: number;
  lastModifiedAt: string;
}

export interface AppState {
  roles: string[];
  users: User[];
  businessRules: BusinessRules;
  weeks: Record<WeekId, WeekData>;
}

// --- Gemini AI Response Types ---

export interface ManagerAIStaffingUpdate {
  day: DayOfWeek;
  shiftType: ShiftType;
  role: string;
  requiredCount: number;
}

export interface ManagerAISeparationRule {
  employee1: string;
  employee2: string;
  constraintType: 'Hard';
}

export interface ManagerAIMaxShiftsRule {
  maxShiftsPerWeek: number;
}

export interface ManagerAIParseResult {
  staffingUpdates: ManagerAIStaffingUpdate[];
  separationRules: ManagerAISeparationRule[];
  maxShiftsRule?: ManagerAIMaxShiftsRule | null;
  unrecognizedNames: string[];
  ambiguous: boolean;
  explanation: string;
}

export interface EmployeeAIItem {
  day: DayOfWeek;
  shiftType: ShiftType;
  status: AvailabilityStatus;
  reason: string;
}

export interface EmployeeAIParseResult {
  items: EmployeeAIItem[];
  ambiguous: boolean;
  explanation: string;
}

export function makeSlotKey(day: DayOfWeek, shiftType: ShiftType): SlotKey {
  return `${day}-${shiftType}`;
}

export function getTotalRequiredStaff(
  requiredRoles: Record<string, number>
): number {
  let total = 0;
  for (const val of Object.values(requiredRoles)) {
    const n = Number(val);
    if (!Number.isNaN(n) && n > 0) total += n;
  }
  return total;
}

export function getCalendarDateForDay(meta: WeekMeta, day: DayOfWeek): string {
  const dayIndex = DAYS_OF_WEEK.indexOf(day);
  const dateNum = meta.sundayDayOfMonth + dayIndex;
  return `${day}, ${meta.monthLabel} ${dateNum}`;
}

export function getShortDateForDay(meta: WeekMeta, day: DayOfWeek): string {
  const dayIndex = DAYS_OF_WEEK.indexOf(day);
  const dateNum = meta.sundayDayOfMonth + dayIndex;
  return `${meta.monthLabel} ${dateNum}`;
}
