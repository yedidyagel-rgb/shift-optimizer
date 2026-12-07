import { describe, expect, it } from 'vitest';
import { createInitialDemoState } from '../data/demoData';
import {
  generateDeterministicSchedule,
  verifyHardConstraints,
} from './scheduler';
import type {
  BusinessRules,
  EmployeeWeekAvailability,
  ShiftAssignment,
  ShiftConfig,
  SlotKey,
  User,
} from '../types';

describe('ShiftOptimizer deterministic scheduling engine', () => {
  it('generates a 0-violation schedule on initial Current Week demo data and flags Thursday Evening Barista gap', () => {
    const state = createInitialDemoState();
    const current = state.weeks.current;

    expect(current.schedule).not.toBeNull();
    expect(state.weeks.next.schedule).toBeNull();

    const sched = current.schedule!;
    expect(sched.hardViolations).toHaveLength(0);

    const thuEveBaristaGap = sched.gaps.find(
      (g) =>
        g.day === 'Thursday' &&
        g.shiftType === 'Evening' &&
        g.role === 'Barista'
    );
    expect(thuEveBaristaGap).toBeDefined();
    expect(thuEveBaristaGap!.missingCount).toBe(1);
    expect(thuEveBaristaGap!.reason.toLowerCase()).toContain('amit');
    expect(thuEveBaristaGap!.reason.toLowerCase()).toContain('eli');
    expect(thuEveBaristaGap!.reason.toLowerCase()).toContain('unavailable');
  });

  it('strictly enforces cross-role separation rules (Danny & Amit cannot work the same shift)', () => {
    const state = createInitialDemoState();
    const rules: BusinessRules = {
      ...state.businessRules,
      separationRules: [
        {
          id: 'sep-danny-amit',
          employee1Id: 'emp-danny',
          employee2Id: 'emp-amit',
          constraintType: 'Hard',
        },
      ],
    };

    const sched = generateDeterministicSchedule({
      weekId: 'current',
      shifts: state.weeks.current.shifts,
      users: state.users,
      roles: state.roles,
      availability: state.weeks.current.availability,
      rules,
    });

    expect(sched.hardViolations).toHaveLength(0);

    for (const shift of sched.shifts) {
      const ids = shift.assignments.map((a) => a.employeeId);
      expect(ids.includes('emp-danny') && ids.includes('emp-amit')).toBe(false);
    }
  });

  it('never assigns an employee marked Unavailable even when they are the only one left', () => {
    const state = createInitialDemoState();
    const avail = structuredClone(state.weeks.current.availability);
    avail['emp-danny'].slots['Thursday-Morning'] = 'Unavailable';

    const sched = generateDeterministicSchedule({
      weekId: 'current',
      shifts: state.weeks.current.shifts,
      users: state.users,
      roles: state.roles,
      availability: avail,
      rules: state.businessRules,
    });

    expect(sched.hardViolations).toHaveLength(0);
    const thuMorn = sched.shifts.find(
      (s) => s.day === 'Thursday' && s.shiftType === 'Morning'
    );
    expect(thuMorn).toBeDefined();
    expect(
      thuMorn!.assignments.some((a) => a.employeeId === 'emp-danny')
    ).toBe(false);
  });

  it('enforces maxShiftsPerWeek strictly and reports exact max-shift gap reasons', () => {
    const state = createInitialDemoState();
    const rules: BusinessRules = {
      ...state.businessRules,
      maxShiftsPerWeek: 2,
    };

    const sched = generateDeterministicSchedule({
      weekId: 'current',
      shifts: state.weeks.current.shifts,
      users: state.users,
      roles: state.roles,
      availability: state.weeks.current.availability,
      rules,
    });

    expect(sched.hardViolations).toHaveLength(0);

    const counts = new Map<string, number>();
    for (const s of sched.shifts) {
      for (const a of s.assignments) {
        counts.set(a.employeeId, (counts.get(a.employeeId) ?? 0) + 1);
      }
    }
    for (const count of counts.values()) {
      expect(count).toBeLessThanOrEqual(2);
    }

    const hasMaxReason = sched.gaps.some((g) =>
      g.reason.includes('reached max 2 shifts/week')
    );
    expect(hasMaxReason).toBe(true);
  });

  it('prioritizes Preferred shifts over Available shifts', () => {
    const state = createInitialDemoState();
    const singleShift: ShiftConfig[] = [
      {
        id: 'wed-eve-only',
        day: 'Wednesday',
        shiftType: 'Evening',
        startTime: '16:00',
        endTime: '23:00',
        requiredRoles: { Waiter: 1 },
      },
    ];

    const avail = structuredClone(state.weeks.current.availability);
    avail['emp-danny'].slots['Wednesday-Evening'] = 'Preferred';
    avail['emp-noa'].slots['Wednesday-Evening'] = 'Available';

    const sched = generateDeterministicSchedule({
      weekId: 'current',
      shifts: singleShift,
      users: state.users,
      roles: state.roles,
      availability: avail,
      rules: state.businessRules,
    });

    expect(sched.hardViolations).toHaveLength(0);
    expect(sched.shifts[0].assignments).toHaveLength(1);
    expect(sched.shifts[0].assignments[0].employeeId).toBe('emp-danny');
    expect(sched.shifts[0].assignments[0].matchedPreference).toBe(true);
  });

  it('is 100% deterministic across repeated runs', () => {
    const state = createInitialDemoState();
    const run1 = generateDeterministicSchedule({
      weekId: 'current',
      shifts: state.weeks.current.shifts,
      users: state.users,
      roles: state.roles,
      availability: state.weeks.current.availability,
      rules: state.businessRules,
      generatedAt: 'fixed',
    });
    const run2 = generateDeterministicSchedule({
      weekId: 'current',
      shifts: state.weeks.current.shifts,
      users: state.users,
      roles: state.roles,
      availability: state.weeks.current.availability,
      rules: state.businessRules,
      generatedAt: 'fixed',
    });

    expect(run1).toEqual(run2);
  });

  it('unconditionally blocks overlapping shift times on the same day even when noConsecutiveSameDay is false', () => {
    const state = createInitialDemoState();
    const overlappingShifts: ShiftConfig[] = [
      {
        id: 'sun-morn-overlap',
        day: 'Sunday',
        shiftType: 'Morning',
        startTime: '08:00',
        endTime: '17:00',
        requiredRoles: { Barista: 2 },
      },
      {
        id: 'sun-eve-overlap',
        day: 'Sunday',
        shiftType: 'Evening',
        startTime: '15:00',
        endTime: '22:00',
        requiredRoles: { Barista: 1 },
      },
    ];

    const rules: BusinessRules = {
      ...state.businessRules,
      noConsecutiveSameDay: false,
    };

    const sched = generateDeterministicSchedule({
      weekId: 'current',
      shifts: overlappingShifts,
      users: state.users,
      roles: state.roles,
      availability: state.weeks.current.availability,
      rules,
      forConfigVersion: 7,
    });

    expect(sched.forConfigVersion).toBe(7);
    expect(sched.hardViolations).toHaveLength(0);

    const mornIds = new Set(
      sched.shifts
        .find((s) => s.shiftId === 'sun-morn-overlap')!
        .assignments.map((a) => a.employeeId)
    );
    const eveIds = new Set(
      sched.shifts
        .find((s) => s.shiftId === 'sun-eve-overlap')!
        .assignments.map((a) => a.employeeId)
    );
    for (const id of mornIds) {
      expect(eveIds.has(id)).toBe(false);
    }

    expect(sched.gaps.length).toBeGreaterThanOrEqual(1);
    expect(
      sched.gaps.some((g) => g.reason.toLowerCase().includes('overlaps'))
    ).toBe(true);

    const forced = new Map<string, ShiftAssignment[]>([
      [
        'sun-morn-overlap',
        [
          {
            employeeId: 'emp-amit',
            employeeName: 'Amit',
            role: 'Barista',
            matchedPreference: false,
          },
        ],
      ],
      [
        'sun-eve-overlap',
        [
          {
            employeeId: 'emp-amit',
            employeeName: 'Amit',
            role: 'Barista',
            matchedPreference: false,
          },
        ],
      ],
    ]);
    const forcedViolations = verifyHardConstraints(
      overlappingShifts,
      forced,
      state.users,
      state.weeks.current.availability,
      rules
    );
    expect(
      forcedViolations.some((v) => v.rule === 'No Overlapping Shifts')
    ).toBe(true);
  });

  it('supports arbitrary non-café business roles (Cashier & Technician) end-to-end', () => {
    const customRoles = ['Cashier', 'Technician'];
    const customUsers: User[] = [
      {
        id: 'emp-maya',
        name: 'Maya',
        email: 'maya@shop.com',
        password: '1234',
        userRole: 'Employee',
        employeeRole: 'Cashier',
      },
      {
        id: 'emp-liam',
        name: 'Liam',
        email: 'liam@shop.com',
        password: '1234',
        userRole: 'Employee',
        employeeRole: 'Cashier',
      },
      {
        id: 'emp-omar',
        name: 'Omar',
        email: 'omar@shop.com',
        password: '1234',
        userRole: 'Employee',
        employeeRole: 'Technician',
      },
    ];

    const customShifts: ShiftConfig[] = [
      {
        id: 'mon-morn',
        day: 'Monday',
        shiftType: 'Morning',
        startTime: '09:00',
        endTime: '17:00',
        requiredRoles: { Cashier: 1, Technician: 1 },
      },
      {
        id: 'mon-eve',
        day: 'Monday',
        shiftType: 'Evening',
        startTime: '17:00',
        endTime: '21:00',
        requiredRoles: { Cashier: 1, Technician: 1 },
      },
    ];

    const customAvailability: Record<string, EmployeeWeekAvailability> = {
      'emp-maya': {
        employeeId: 'emp-maya',
        submittedAt: 'Dec 6, 2026',
        slots: {
          'Monday-Morning': 'Preferred',
          'Monday-Evening': 'Available',
        } as Record<SlotKey, 'Available' | 'Unavailable' | 'Preferred'>,
      },
      'emp-liam': {
        employeeId: 'emp-liam',
        submittedAt: 'Dec 6, 2026',
        slots: {
          'Monday-Morning': 'Available',
          'Monday-Evening': 'Preferred',
        } as Record<SlotKey, 'Available' | 'Unavailable' | 'Preferred'>,
      },
      'emp-omar': {
        employeeId: 'emp-omar',
        submittedAt: 'Dec 6, 2026',
        slots: {
          'Monday-Morning': 'Available',
          'Monday-Evening': 'Available',
        } as Record<SlotKey, 'Available' | 'Unavailable' | 'Preferred'>,
      },
    };

    const rules: BusinessRules = {
      noConsecutiveSameDay: true,
      maxShiftsPerWeek: 5,
      preferFairFridayDistribution: true,
      separationRules: [
        {
          id: 'sep-maya-omar',
          employee1Id: 'emp-maya',
          employee2Id: 'emp-omar',
          constraintType: 'Hard',
        },
      ],
    };

    const sched = generateDeterministicSchedule({
      weekId: 'current',
      shifts: customShifts,
      users: customUsers,
      roles: customRoles,
      availability: customAvailability,
      rules,
    });

    expect(sched.hardViolations).toHaveLength(0);

    // Both Cashiers should be scheduled across Morning & Evening without violating separation with Omar
    const monMorn = sched.shifts.find((s) => s.shiftId === 'mon-morn')!;
    const monEve = sched.shifts.find((s) => s.shiftId === 'mon-eve')!;
    const allAssignedCashiers = [...monMorn.assignments, ...monEve.assignments]
      .filter((a) => a.role === 'Cashier')
      .map((a) => a.employeeId);
    expect(allAssignedCashiers).toHaveLength(2);
    expect(new Set(allAssignedCashiers).size).toBe(2);

    // Maya and Omar must NEVER share a shift
    for (const s of [monMorn, monEve]) {
      const ids = s.assignments.map((a) => a.employeeId);
      expect(ids.includes('emp-maya') && ids.includes('emp-omar')).toBe(false);
    }

    // Because there is only 1 Technician (Omar) and noConsecutiveSameDay is true, exactly 1 Technician gap must exist
    const techGaps = sched.gaps.filter((g) => g.role === 'Technician');
    expect(techGaps).toHaveLength(1);
    expect(techGaps[0].reason).toContain('Omar');
  });
});
