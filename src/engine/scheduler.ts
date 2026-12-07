import {
  type AvailabilityStatus,
  type BusinessRules,
  DAYS_OF_WEEK,
  type DayOfWeek,
  type EmployeeWeekAvailability,
  type GeneratedSchedule,
  type HardViolation,
  SHIFT_TYPES,
  type ScheduledShiftResult,
  type ShiftAssignment,
  type ShiftConfig,
  type ShiftType,
  type SoftWarning,
  type StaffingGap,
  type User,
  type WeekId,
  makeSlotKey,
} from '../types';

export interface SolverInput {
  weekId: WeekId;
  shifts: ShiftConfig[];
  users: User[];
  roles?: string[];
  availability: Record<string, EmployeeWeekAvailability>;
  rules: BusinessRules;
  generatedAt?: string;
  forConfigVersion?: number;
}

export function shiftsOverlapOnSameDay(a: ShiftConfig, b: ShiftConfig): boolean {
  if (a.day !== b.day) return false;
  return a.startTime < b.endTime && b.startTime < a.endTime;
}

export function sortShiftsChronologically(shifts: ShiftConfig[]): ShiftConfig[] {
  return [...shifts].sort((a, b) => {
    const dayDiff = DAYS_OF_WEEK.indexOf(a.day) - DAYS_OF_WEEK.indexOf(b.day);
    if (dayDiff !== 0) return dayDiff;
    const typeDiff =
      SHIFT_TYPES.indexOf(a.shiftType) - SHIFT_TYPES.indexOf(b.shiftType);
    if (typeDiff !== 0) return typeDiff;
    return a.startTime.localeCompare(b.startTime);
  });
}

function collectActiveRoles(
  shifts: ShiftConfig[],
  users: User[],
  configuredRoles?: string[]
): string[] {
  const ordered: string[] = [];
  const seen = new Set<string>();

  const addRole = (role?: string) => {
    const trimmed = role?.trim();
    if (!trimmed) return;
    if (!seen.has(trimmed)) {
      seen.add(trimmed);
      ordered.push(trimmed);
    }
  };

  if (configuredRoles) {
    for (const r of configuredRoles) addRole(r);
  }
  for (const s of shifts) {
    for (const r of Object.keys(s.requiredRoles)) addRole(r);
  }
  for (const u of users) {
    if (u.userRole === 'Employee' && u.employeeRole) {
      addRole(u.employeeRole);
    }
  }
  return ordered;
}

function getRequiredCount(shift: ShiftConfig, role: string): number {
  const val = shift.requiredRoles[role];
  if (typeof val !== 'number' || !Number.isFinite(val) || val < 0) return 0;
  return Math.floor(val);
}

function getAvailabilityStatus(
  availability: Record<string, EmployeeWeekAvailability>,
  employeeId: string,
  day: DayOfWeek,
  shiftType: ShiftType
): AvailabilityStatus {
  const empAvail = availability[employeeId];
  if (!empAvail) return 'Available';
  const key = makeSlotKey(day, shiftType);
  return empAvail.slots[key] ?? 'Available';
}

function getSeparatedPartners(rules: BusinessRules, employeeId: string): string[] {
  const partners: string[] = [];
  for (const rule of rules.separationRules) {
    if (rule.employee1Id === employeeId) {
      partners.push(rule.employee2Id);
    } else if (rule.employee2Id === employeeId) {
      partners.push(rule.employee1Id);
    }
  }
  return partners;
}

interface CandidateBlocker {
  code:
    | 'already_on_shift'
    | 'unavailable'
    | 'overlap'
    | 'same_day'
    | 'max_shifts'
    | 'separation';
  detail: string;
}

/**
 * Evaluates whether `employee` can legally be added to `shift` under ALL hard constraints.
 * Returns empty array if legally assignable, or list of hard constraint blockers.
 */
function getHardBlockers(
  employee: User,
  shift: ShiftConfig,
  allShifts: ShiftConfig[],
  assignmentsByShift: Map<string, ShiftAssignment[]>,
  availability: Record<string, EmployeeWeekAvailability>,
  rules: BusinessRules,
  usersById: Map<string, User>,
  ignoreShiftIdForCounts?: string
): CandidateBlocker[] {
  const blockers: CandidateBlocker[] = [];
  const currentShiftAssignments = assignmentsByShift.get(shift.id) ?? [];

  // 1. Already assigned to this shift
  if (currentShiftAssignments.some((a) => a.employeeId === employee.id)) {
    blockers.push({
      code: 'already_on_shift',
      detail: 'already assigned to this shift',
    });
  }

  // 2. Availability must not be Unavailable
  const status = getAvailabilityStatus(
    availability,
    employee.id,
    shift.day,
    shift.shiftType
  );
  if (status === 'Unavailable') {
    blockers.push({
      code: 'unavailable',
      detail: 'unavailable',
    });
  }

  // 3a. UNCONDITIONAL hard constraint: overlapping shift times on the same day
  // (enforced even if rules.noConsecutiveSameDay is toggled off)
  let hasOverlapBlocker = false;
  for (const otherShift of allShifts) {
    if (otherShift.id === shift.id) continue;
    if (otherShift.id === ignoreShiftIdForCounts) continue;
    if (!shiftsOverlapOnSameDay(shift, otherShift)) continue;
    const otherAssignments = assignmentsByShift.get(otherShift.id) ?? [];
    if (otherAssignments.some((a) => a.employeeId === employee.id)) {
      blockers.push({
        code: 'overlap',
        detail: `overlaps with assigned ${otherShift.day} ${otherShift.shiftType} (${otherShift.startTime}–${otherShift.endTime})`,
      });
      hasOverlapBlocker = true;
      break;
    }
  }

  // 3b. No consecutive shifts on the same day (both Morning & Evening on same day)
  if (rules.noConsecutiveSameDay && !hasOverlapBlocker) {
    for (const otherShift of allShifts) {
      if (otherShift.id === shift.id) continue;
      if (otherShift.id === ignoreShiftIdForCounts) continue;
      if (otherShift.day !== shift.day) continue;
      const otherAssignments = assignmentsByShift.get(otherShift.id) ?? [];
      if (otherAssignments.some((a) => a.employeeId === employee.id)) {
        blockers.push({
          code: 'same_day',
          detail: `already assigned to ${otherShift.day} ${otherShift.shiftType}`,
        });
        break;
      }
    }
  }

  // 4. Max shifts per week
  let weeklyCount = 0;
  for (const [sid, list] of assignmentsByShift.entries()) {
    if (sid === ignoreShiftIdForCounts) continue;
    if (list.some((a) => a.employeeId === employee.id)) {
      weeklyCount += 1;
    }
  }
  if (weeklyCount >= rules.maxShiftsPerWeek) {
    blockers.push({
      code: 'max_shifts',
      detail: `reached max ${rules.maxShiftsPerWeek} shifts/week`,
    });
  }

  // 5. Separation rules on the same (day, shiftType) or overlapping same-day shifts
  const partners = getSeparatedPartners(rules, employee.id);
  if (partners.length > 0) {
    for (const sameSlotShift of allShifts) {
      const sameSlot =
        sameSlotShift.day === shift.day &&
        sameSlotShift.shiftType === shift.shiftType;
      if (sameSlot || shiftsOverlapOnSameDay(shift, sameSlotShift)) {
        const slotAssignments = assignmentsByShift.get(sameSlotShift.id) ?? [];
        for (const a of slotAssignments) {
          if (partners.includes(a.employeeId)) {
            const partnerName =
              usersById.get(a.employeeId)?.name ?? a.employeeName;
            blockers.push({
              code: 'separation',
              detail: `separation rule with ${partnerName}`,
            });
          }
        }
      }
    }
  }

  return blockers;
}

function getEmployeeShiftCount(
  employeeId: string,
  assignmentsByShift: Map<string, ShiftAssignment[]>
): number {
  let count = 0;
  for (const list of assignmentsByShift.values()) {
    if (list.some((a) => a.employeeId === employeeId)) count += 1;
  }
  return count;
}

function getEmployeeFridayCount(
  employeeId: string,
  shifts: ShiftConfig[],
  assignmentsByShift: Map<string, ShiftAssignment[]>
): number {
  let count = 0;
  for (const s of shifts) {
    if (s.day !== 'Friday') continue;
    const list = assignmentsByShift.get(s.id) ?? [];
    if (list.some((a) => a.employeeId === employeeId)) count += 1;
  }
  return count;
}

function computeSoftScore(
  shifts: ShiftConfig[],
  employees: User[],
  assignmentsByShift: Map<string, ShiftAssignment[]>,
  availability: Record<string, EmployeeWeekAvailability>,
  rules: BusinessRules
): number {
  let score = 0;

  const totalCounts = new Map<string, number>();
  const fridayCounts = new Map<string, number>();
  for (const emp of employees) {
    totalCounts.set(emp.id, 0);
    fridayCounts.set(emp.id, 0);
  }

  for (const shift of shifts) {
    const list = assignmentsByShift.get(shift.id) ?? [];
    for (const a of list) {
      score += 1000; // Filling a slot always beats any soft trade-off
      const status = getAvailabilityStatus(
        availability,
        a.employeeId,
        shift.day,
        shift.shiftType
      );
      if (status === 'Preferred') {
        score += 60;
      }
      totalCounts.set(a.employeeId, (totalCounts.get(a.employeeId) ?? 0) + 1);
      if (shift.day === 'Friday') {
        fridayCounts.set(a.employeeId, (fridayCounts.get(a.employeeId) ?? 0) + 1);
      }
    }
  }

  for (const emp of employees) {
    const c = totalCounts.get(emp.id) ?? 0;
    score -= 12 * c * c;
    if (rules.preferFairFridayDistribution) {
      const fc = fridayCounts.get(emp.id) ?? 0;
      score -= 35 * fc * fc;
    }
  }

  return score;
}

/**
 * Independent verifier that checks EVERY hard constraint on the generated schedule.
 * Guarantees the compliance badge is computed dynamically from actual assignments.
 */
export function verifyHardConstraints(
  shifts: ShiftConfig[],
  assignmentsByShift: Map<string, ShiftAssignment[]>,
  users: User[],
  availability: Record<string, EmployeeWeekAvailability>,
  rules: BusinessRules
): HardViolation[] {
  const violations: HardViolation[] = [];
  const usersById = new Map(users.map((u) => [u.id, u]));
  const shiftsById = new Map(shifts.map((s) => [s.id, s]));

  const weeklyCounts = new Map<string, number>();
  const employeeDayShifts = new Map<string, Map<DayOfWeek, ShiftConfig[]>>();

  for (const shift of shifts) {
    const list = assignmentsByShift.get(shift.id) ?? [];
    const seenOnShift = new Set<string>();

    for (const a of list) {
      const user = usersById.get(a.employeeId);
      if (!user || user.userRole !== 'Employee') {
        violations.push({
          rule: 'Valid Employee',
          message: `Unknown employee ${a.employeeName} assigned to ${shift.day} ${shift.shiftType}.`,
        });
        continue;
      }

      if (seenOnShift.has(a.employeeId)) {
        violations.push({
          rule: 'No Duplicate Shift Assignment',
          message: `${user.name} assigned twice on ${shift.day} ${shift.shiftType}.`,
        });
      }
      seenOnShift.add(a.employeeId);

      // 1. Exact role match
      if (user.employeeRole !== a.role) {
        violations.push({
          rule: 'Role Match',
          message: `${user.name} (${user.employeeRole ?? 'Unassigned'}) assigned to ${a.role} slot on ${shift.day} ${shift.shiftType}.`,
        });
      }

      // 2. Unavailability respected
      const status = getAvailabilityStatus(
        availability,
        user.id,
        shift.day,
        shift.shiftType
      );
      if (status === 'Unavailable') {
        violations.push({
          rule: 'Respect Unavailability',
          message: `${user.name} is Unavailable on ${shift.day} ${shift.shiftType}.`,
        });
      }

      weeklyCounts.set(user.id, (weeklyCounts.get(user.id) ?? 0) + 1);
      if (!employeeDayShifts.has(user.id)) {
        employeeDayShifts.set(user.id, new Map());
      }
      const dayMap = employeeDayShifts.get(user.id)!;
      const dayShifts = dayMap.get(shift.day) ?? [];
      dayShifts.push(shift);
      dayMap.set(shift.day, dayShifts);
    }

    // 5. Separation rules on same shift
    for (const sep of rules.separationRules) {
      const has1 = list.some((a) => a.employeeId === sep.employee1Id);
      const has2 = list.some((a) => a.employeeId === sep.employee2Id);
      if (has1 && has2) {
        const n1 = usersById.get(sep.employee1Id)?.name ?? sep.employee1Id;
        const n2 = usersById.get(sep.employee2Id)?.name ?? sep.employee2Id;
        violations.push({
          rule: 'Separation Rule',
          message: `${n1} and ${n2} cannot work the same shift (${shift.day} ${shift.shiftType}).`,
        });
      }
    }
  }

  // Separation rules across distinct shifts sharing the same (day, shiftType) or overlapping in time
  for (let i = 0; i < shifts.length; i++) {
    for (let j = i + 1; j < shifts.length; j++) {
      const sA = shifts[i];
      const sB = shifts[j];
      const sameSlot = sA.day === sB.day && sA.shiftType === sB.shiftType;
      if (!sameSlot && !shiftsOverlapOnSameDay(sA, sB)) continue;
      const combined = [
        ...(assignmentsByShift.get(sA.id) ?? []),
        ...(assignmentsByShift.get(sB.id) ?? []),
      ];
      for (const sep of rules.separationRules) {
        const has1 = combined.some((a) => a.employeeId === sep.employee1Id);
        const has2 = combined.some((a) => a.employeeId === sep.employee2Id);
        if (has1 && has2) {
          const n1 = usersById.get(sep.employee1Id)?.name ?? sep.employee1Id;
          const n2 = usersById.get(sep.employee2Id)?.name ?? sep.employee2Id;
          const label = `${sA.day} ${sA.shiftType} / ${sB.shiftType}`;
          const alreadyReported = violations.some(
            (v) =>
              v.rule === 'Separation Rule' &&
              v.message.includes(n1) &&
              v.message.includes(n2) &&
              v.message.includes(sA.day)
          );
          if (!alreadyReported) {
            violations.push({
              rule: 'Separation Rule',
              message: `${n1} and ${n2} cannot work overlapping shifts (${label}).`,
            });
          }
        }
      }
    }
  }

  // 3a. UNCONDITIONAL hard constraint: overlapping shift times on the same day
  for (const [empId, dayMap] of employeeDayShifts.entries()) {
    const name = usersById.get(empId)?.name ?? empId;
    for (const [day, dayShifts] of dayMap.entries()) {
      for (let i = 0; i < dayShifts.length; i++) {
        for (let j = i + 1; j < dayShifts.length; j++) {
          const s1 = dayShifts[i];
          const s2 = dayShifts[j];
          if (shiftsOverlapOnSameDay(s1, s2)) {
            violations.push({
              rule: 'No Overlapping Shifts',
              message: `${name} assigned to overlapping shifts on ${day} (${s1.shiftType} ${s1.startTime}–${s1.endTime} & ${s2.shiftType} ${s2.startTime}–${s2.endTime}).`,
            });
          }
        }
      }
    }
  }

  // 3b. No consecutive same-day shifts (when enabled)
  if (rules.noConsecutiveSameDay) {
    for (const [empId, dayMap] of employeeDayShifts.entries()) {
      const name = usersById.get(empId)?.name ?? empId;
      for (const [day, dayShifts] of dayMap.entries()) {
        if (dayShifts.length > 1) {
          violations.push({
            rule: 'No Consecutive Shifts Same Day',
            message: `${name} assigned to multiple shifts on ${day} (${dayShifts.map((s) => s.shiftType).join(', ')}).`,
          });
        }
      }
    }
  }

  // 4. Max shifts per week
  for (const [empId, count] of weeklyCounts.entries()) {
    if (count > rules.maxShiftsPerWeek) {
      const name = usersById.get(empId)?.name ?? empId;
      violations.push({
        rule: 'Max Shifts Per Week',
        message: `${name} assigned ${count} shifts (limit is ${rules.maxShiftsPerWeek}).`,
      });
    }
  }

  // Dynamic role capacity verification
  for (const [shiftId, list] of assignmentsByShift.entries()) {
    const shift = shiftsById.get(shiftId);
    if (!shift) continue;
    const assignedPerRole = new Map<string, number>();
    for (const a of list) {
      assignedPerRole.set(a.role, (assignedPerRole.get(a.role) ?? 0) + 1);
    }
    for (const [role, count] of assignedPerRole.entries()) {
      if (count > getRequiredCount(shift, role)) {
        violations.push({
          rule: 'Shift Capacity',
          message: `Over-assigned ${role} staff on ${shift.day} ${shift.shiftType}.`,
        });
      }
    }
  }

  return violations;
}

/**
 * Real deterministic constraint-based scheduling engine (100% role-agnostic).
 * - Iterates dynamically over all active business roles.
 * - Strictly enforces ALL hard constraints (0 violations guaranteed).
 * - Maximizes coverage via MRV + lookahead greedy + deterministic swap optimization.
 * - Optimizes soft constraints: Preferred shifts, workload balance, Friday fairness.
 * - Computes exact staffing gap reasons and unmet soft preferences.
 */
export function generateDeterministicSchedule(
  input: SolverInput
): GeneratedSchedule {
  const { weekId, users, availability, rules } = input;
  const sortedShifts = sortShiftsChronologically(input.shifts);
  const activeRoles = collectActiveRoles(sortedShifts, users, input.roles);
  const roleOrderMap = new Map(activeRoles.map((r, idx) => [r, idx]));
  const employees = users
    .filter((u) => u.userRole === 'Employee' && Boolean(u.employeeRole))
    .sort((a, b) => a.id.localeCompare(b.id));
  const usersById = new Map(users.map((u) => [u.id, u]));

  const assignmentsByShift = new Map<string, ShiftAssignment[]>();
  for (const s of sortedShifts) {
    assignmentsByShift.set(s.id, []);
  }

  interface OpenSlot {
    shift: ShiftConfig;
    role: string;
  }

  const getMissingForShiftRole = (shift: ShiftConfig, role: string): number => {
    const req = getRequiredCount(shift, role);
    const cur = (assignmentsByShift.get(shift.id) ?? []).filter(
      (a) => a.role === role
    ).length;
    return Math.max(0, req - cur);
  };

  const getEligibleCandidates = (shift: ShiftConfig, role: string): User[] => {
    return employees.filter((emp) => {
      if (emp.employeeRole !== role) return false;
      const blockers = getHardBlockers(
        emp,
        shift,
        sortedShifts,
        assignmentsByShift,
        availability,
        rules,
        usersById
      );
      return blockers.length === 0;
    });
  };

  // Phase 1: Deterministic MRV Greedy Assignment with 1-step Lookahead
  const maxAssignmentsPossible = sortedShifts.reduce((sum, s) => {
    let shiftTotal = 0;
    for (const r of activeRoles) {
      shiftTotal += getRequiredCount(s, r);
    }
    return sum + shiftTotal;
  }, 0);

  for (let step = 0; step < maxAssignmentsPossible; step++) {
    const openSlots: Array<{ slot: OpenSlot; candidates: User[] }> = [];

    for (const shift of sortedShifts) {
      for (const role of activeRoles) {
        if (getMissingForShiftRole(shift, role) > 0) {
          const candidates = getEligibleCandidates(shift, role);
          if (candidates.length > 0) {
            openSlots.push({ slot: { shift, role }, candidates });
          }
        }
      }
    }

    if (openSlots.length === 0) break;

    openSlots.sort((a, b) => {
      if (a.candidates.length !== b.candidates.length) {
        return a.candidates.length - b.candidates.length;
      }
      const aHasPref = a.candidates.some(
        (c) =>
          getAvailabilityStatus(
            availability,
            c.id,
            a.slot.shift.day,
            a.slot.shift.shiftType
          ) === 'Preferred'
      );
      const bHasPref = b.candidates.some(
        (c) =>
          getAvailabilityStatus(
            availability,
            c.id,
            b.slot.shift.day,
            b.slot.shift.shiftType
          ) === 'Preferred'
      );
      if (aHasPref !== bHasPref) return aHasPref ? -1 : 1;

      const dayDiff =
        DAYS_OF_WEEK.indexOf(a.slot.shift.day) -
        DAYS_OF_WEEK.indexOf(b.slot.shift.day);
      if (dayDiff !== 0) return dayDiff;
      const typeDiff =
        SHIFT_TYPES.indexOf(a.slot.shift.shiftType) -
        SHIFT_TYPES.indexOf(b.slot.shift.shiftType);
      if (typeDiff !== 0) return typeDiff;
      return a.slot.role.localeCompare(b.slot.role);
    });

    const chosen = openSlots[0];
    const { shift, role } = chosen.slot;

    let bestCandidate: User | null = null;
    let bestScore = -Infinity;

    for (const candidate of chosen.candidates) {
      let score = 0;
      const status = getAvailabilityStatus(
        availability,
        candidate.id,
        shift.day,
        shift.shiftType
      );
      if (status === 'Preferred') {
        score += 65;
      }

      const currentCount = getEmployeeShiftCount(
        candidate.id,
        assignmentsByShift
      );
      score -= 24 * currentCount;

      if (shift.day === 'Friday' && rules.preferFairFridayDistribution) {
        const friCount = getEmployeeFridayCount(
          candidate.id,
          sortedShifts,
          assignmentsByShift
        );
        score -= 55 * friCount;
      }

      // Lookahead 1: Separation rule impact across ALL other roles required on the same shift
      const partners = getSeparatedPartners(rules, candidate.id);
      if (partners.length > 0) {
        for (const otherRole of activeRoles) {
          if (otherRole === role) continue;
          const missingOther = getMissingForShiftRole(shift, otherRole);
          if (missingOther > 0) {
            const otherEligible = getEligibleCandidates(shift, otherRole);
            const remainingAfter = otherEligible.filter(
              (e) => !partners.includes(e.id)
            );
            if (remainingAfter.length < missingOther) {
              score -= 200;
            }
          }
        }
      }

      // Lookahead 2: Same-day impact on sibling shifts on the same day
      if (rules.noConsecutiveSameDay) {
        for (const sibling of sortedShifts) {
          if (sibling.id === shift.id || sibling.day !== shift.day) continue;
          const missingSibling = getMissingForShiftRole(sibling, role);
          if (missingSibling > 0) {
            const siblingEligible = getEligibleCandidates(sibling, role);
            if (
              siblingEligible.some((e) => e.id === candidate.id) &&
              siblingEligible.length <= missingSibling
            ) {
              score -= 120;
            }
          }
        }
      }

      if (
        score > bestScore ||
        (score === bestScore &&
          bestCandidate &&
          candidate.id.localeCompare(bestCandidate.id) < 0)
      ) {
        bestScore = score;
        bestCandidate = candidate;
      }
    }

    if (bestCandidate) {
      const status = getAvailabilityStatus(
        availability,
        bestCandidate.id,
        shift.day,
        shift.shiftType
      );
      const list = assignmentsByShift.get(shift.id)!;
      list.push({
        employeeId: bestCandidate.id,
        employeeName: bestCandidate.name,
        role,
        matchedPreference: status === 'Preferred',
      });
    }
  }

  // Phase 2: Deterministic Local Search (gap-filling 1-swap + soft-score improvements)
  let improved = true;
  let iterations = 0;
  const MAX_LOCAL_ITERS = 60;

  while (improved && iterations < MAX_LOCAL_ITERS) {
    improved = false;
    iterations++;

    // 2a. Gap-filling 1-swap
    for (const s1 of sortedShifts) {
      for (const role of activeRoles) {
        if (getMissingForShiftRole(s1, role) <= 0) continue;

        const roleEmployees = employees.filter((e) => e.employeeRole === role);
        for (const empToMove of roleEmployees) {
          const st1 = getAvailabilityStatus(
            availability,
            empToMove.id,
            s1.day,
            s1.shiftType
          );
          if (st1 === 'Unavailable') continue;
          if (
            (assignmentsByShift.get(s1.id) ?? []).some(
              (a) => a.employeeId === empToMove.id
            )
          ) {
            continue;
          }

          for (const s2 of sortedShifts) {
            if (s2.id === s1.id) continue;
            const s2List = assignmentsByShift.get(s2.id) ?? [];
            const idx = s2List.findIndex(
              (a) => a.employeeId === empToMove.id && a.role === role
            );
            if (idx === -1) continue;

            const [removed] = s2List.splice(idx, 1);

            const s1Blockers = getHardBlockers(
              empToMove,
              s1,
              sortedShifts,
              assignmentsByShift,
              availability,
              rules,
              usersById
            );

            let swapped = false;
            if (s1Blockers.length === 0) {
              const s1List = assignmentsByShift.get(s1.id)!;
              s1List.push({
                employeeId: empToMove.id,
                employeeName: empToMove.name,
                role,
                matchedPreference: st1 === 'Preferred',
              });

              const replacements = getEligibleCandidates(s2, role);
              if (replacements.length > 0) {
                let bestRep = replacements[0];
                let bestRepScore = -Infinity;
                for (const rep of replacements) {
                  const repStatus = getAvailabilityStatus(
                    availability,
                    rep.id,
                    s2.day,
                    s2.shiftType
                  );
                  s2List.push({
                    employeeId: rep.id,
                    employeeName: rep.name,
                    role,
                    matchedPreference: repStatus === 'Preferred',
                  });
                  const sc = computeSoftScore(
                    sortedShifts,
                    employees,
                    assignmentsByShift,
                    availability,
                    rules
                  );
                  s2List.pop();
                  if (sc > bestRepScore) {
                    bestRepScore = sc;
                    bestRep = rep;
                  }
                }
                const repStatus = getAvailabilityStatus(
                  availability,
                  bestRep.id,
                  s2.day,
                  s2.shiftType
                );
                s2List.push({
                  employeeId: bestRep.id,
                  employeeName: bestRep.name,
                  role,
                  matchedPreference: repStatus === 'Preferred',
                });
                swapped = true;
                improved = true;
              } else {
                s1List.pop();
              }
            }

            if (!swapped) {
              s2List.splice(idx, 0, removed);
            } else {
              break;
            }
          }
          if (improved) break;
        }
        if (improved) break;
      }
      if (improved) break;
    }

    if (improved) continue;

    // 2b. Single replacement improvement
    const baseScore = computeSoftScore(
      sortedShifts,
      employees,
      assignmentsByShift,
      availability,
      rules
    );

    for (const shift of sortedShifts) {
      const list = assignmentsByShift.get(shift.id)!;
      for (let i = 0; i < list.length; i++) {
        const current = list[i];
        const [removed] = list.splice(i, 1);

        const candidates = getEligibleCandidates(shift, current.role).filter(
          (c) => c.id !== current.employeeId
        );

        let bestReplacement: User | null = null;
        let bestNewScore = baseScore;

        for (const cand of candidates) {
          const st = getAvailabilityStatus(
            availability,
            cand.id,
            shift.day,
            shift.shiftType
          );
          list.splice(i, 0, {
            employeeId: cand.id,
            employeeName: cand.name,
            role: current.role,
            matchedPreference: st === 'Preferred',
          });
          const newScore = computeSoftScore(
            sortedShifts,
            employees,
            assignmentsByShift,
            availability,
            rules
          );
          list.splice(i, 1);

          if (newScore > bestNewScore) {
            bestNewScore = newScore;
            bestReplacement = cand;
          }
        }

        if (bestReplacement) {
          const st = getAvailabilityStatus(
            availability,
            bestReplacement.id,
            shift.day,
            shift.shiftType
          );
          list.splice(i, 0, {
            employeeId: bestReplacement.id,
            employeeName: bestReplacement.name,
            role: current.role,
            matchedPreference: st === 'Preferred',
          });
          improved = true;
          break;
        } else {
          list.splice(i, 0, removed);
        }
      }
      if (improved) break;
    }

    if (improved) continue;

    // 2c. Pairwise swap between two employees of the same role across two shifts
    const currentScoreForPair = computeSoftScore(
      sortedShifts,
      employees,
      assignmentsByShift,
      availability,
      rules
    );

    outerPair: for (let i = 0; i < sortedShifts.length; i++) {
      for (let j = i + 1; j < sortedShifts.length; j++) {
        const sA = sortedShifts[i];
        const sB = sortedShifts[j];
        const listA = assignmentsByShift.get(sA.id)!;
        const listB = assignmentsByShift.get(sB.id)!;

        for (let idxA = 0; idxA < listA.length; idxA++) {
          for (let idxB = 0; idxB < listB.length; idxB++) {
            const a1 = listA[idxA];
            const a2 = listB[idxB];
            if (a1.role !== a2.role || a1.employeeId === a2.employeeId) continue;

            const u1 = usersById.get(a1.employeeId);
            const u2 = usersById.get(a2.employeeId);
            if (!u1 || !u2) continue;

            const [remA] = listA.splice(idxA, 1);
            const [remB] = listB.splice(idxB, 1);

            const b2OnA = getHardBlockers(
              u2,
              sA,
              sortedShifts,
              assignmentsByShift,
              availability,
              rules,
              usersById
            );
            const b1OnB = getHardBlockers(
              u1,
              sB,
              sortedShifts,
              assignmentsByShift,
              availability,
              rules,
              usersById
            );

            if (b2OnA.length === 0 && b1OnB.length === 0) {
              const st2A = getAvailabilityStatus(
                availability,
                u2.id,
                sA.day,
                sA.shiftType
              );
              const st1B = getAvailabilityStatus(
                availability,
                u1.id,
                sB.day,
                sB.shiftType
              );
              listA.splice(idxA, 0, {
                employeeId: u2.id,
                employeeName: u2.name,
                role: a1.role,
                matchedPreference: st2A === 'Preferred',
              });
              listB.splice(idxB, 0, {
                employeeId: u1.id,
                employeeName: u1.name,
                role: a2.role,
                matchedPreference: st1B === 'Preferred',
              });

              const swappedScore = computeSoftScore(
                sortedShifts,
                employees,
                assignmentsByShift,
                availability,
                rules
              );

              if (swappedScore > currentScoreForPair) {
                const checkViolations = verifyHardConstraints(
                  sortedShifts,
                  assignmentsByShift,
                  users,
                  availability,
                  rules
                );
                if (checkViolations.length === 0) {
                  improved = true;
                  break outerPair;
                }
              }

              listA.splice(idxA, 1);
              listB.splice(idxB, 1);
            }

            listA.splice(idxA, 0, remA);
            listB.splice(idxB, 0, remB);
          }
        }
      }
    }
  }

  // Sort assignments within each shift cleanly by active role order, then alphabetically
  const shiftResults: ScheduledShiftResult[] = sortedShifts.map((shift) => {
    const list = [...(assignmentsByShift.get(shift.id) ?? [])].sort((a, b) => {
      if (a.role !== b.role) {
        const orderA = roleOrderMap.get(a.role) ?? 999;
        const orderB = roleOrderMap.get(b.role) ?? 999;
        if (orderA !== orderB) return orderA - orderB;
        return a.role.localeCompare(b.role);
      }
      return a.employeeName.localeCompare(b.employeeName);
    });
    assignmentsByShift.set(shift.id, list);
    return {
      shiftId: shift.id,
      day: shift.day,
      shiftType: shift.shiftType,
      startTime: shift.startTime,
      endTime: shift.endTime,
      requiredRoles: { ...shift.requiredRoles },
      assignments: list,
    };
  });

  // Compute exact staffing gap reasons dynamically for every active role
  const gaps: StaffingGap[] = [];
  for (const shift of sortedShifts) {
    for (const role of activeRoles) {
      const missingCount = getMissingForShiftRole(shift, role);
      if (missingCount <= 0) continue;

      const roleEmployees = employees.filter((e) => e.employeeRole === role);
      const assignedIds = new Set(
        (assignmentsByShift.get(shift.id) ?? [])
          .filter((a) => a.role === role)
          .map((a) => a.employeeId)
      );
      const unassignedRoleEmployees = roleEmployees.filter(
        (e) => !assignedIds.has(e.id)
      );

      let reason: string;
      if (roleEmployees.length === 0) {
        reason = `${shift.day} ${shift.shiftType} — Missing ${missingCount} ${role}${missingCount > 1 ? 's' : ''}: no employees with role ${role} exist`;
      } else if (unassignedRoleEmployees.length === 0) {
        const names = roleEmployees.map((e) => e.name).join(', ');
        reason = `${shift.day} ${shift.shiftType} — Missing ${missingCount} ${role}${missingCount > 1 ? 's' : ''}: all ${role}s (${names}) are already assigned to this shift`;
      } else {
        const details = unassignedRoleEmployees.map((emp) => {
          const blockers = getHardBlockers(
            emp,
            shift,
            sortedShifts,
            assignmentsByShift,
            availability,
            rules,
            usersById
          );
          const uniqueDetails = Array.from(
            new Set(blockers.map((b) => b.detail))
          );
          return {
            name: emp.name,
            allUnavailable:
              blockers.length === 1 && blockers[0].code === 'unavailable',
            summary: `${emp.name} (${uniqueDetails.join('; ')})`,
          };
        });

        const allUnavail =
          unassignedRoleEmployees.length === roleEmployees.length &&
          details.every((d) => d.allUnavailable);

        if (allUnavail) {
          const names = details.map((d) => d.name).join(', ');
          reason = `${shift.day} ${shift.shiftType} — Missing ${missingCount} ${role}${missingCount > 1 ? 's' : ''}: all ${role}s (${names}) are unavailable`;
        } else {
          const breakdown = details.map((d) => d.summary).join('; ');
          reason = `${shift.day} ${shift.shiftType} — Missing ${missingCount} ${role}${missingCount > 1 ? 's' : ''}: ${breakdown}`;
        }
      }

      gaps.push({
        shiftId: shift.id,
        day: shift.day,
        shiftType: shift.shiftType,
        role,
        missingCount,
        reason,
      });
    }
  }

  // Compute unmet soft preferences & Friday fairness notes
  const softWarnings: SoftWarning[] = [];
  for (const shift of sortedShifts) {
    const list = assignmentsByShift.get(shift.id) ?? [];
    for (const emp of employees) {
      if (!emp.employeeRole) continue;
      const requiredForRole = getRequiredCount(shift, emp.employeeRole);
      if (requiredForRole <= 0) continue;

      const status = getAvailabilityStatus(
        availability,
        emp.id,
        shift.day,
        shift.shiftType
      );
      if (
        status === 'Preferred' &&
        !list.some((a) => a.employeeId === emp.id)
      ) {
        const blockers = getHardBlockers(
          emp,
          shift,
          sortedShifts,
          assignmentsByShift,
          availability,
          rules,
          usersById
        );
        const why =
          blockers.length > 0
            ? blockers.map((b) => b.detail).join(', ')
            : `slot filled by ${list
                .filter((a) => a.role === emp.employeeRole)
                .map((a) => a.employeeName)
                .join(', ')}`;
        softWarnings.push({
          id: `pref-${shift.id}-${emp.id}`,
          category: 'preference',
          message: `Unmet preference: ${emp.name} preferred ${shift.day} ${shift.shiftType} (${emp.employeeRole}), not assigned (${why}).`,
        });
      }
    }
  }

  if (rules.preferFairFridayDistribution) {
    for (const role of activeRoles) {
      const roleEmps = employees.filter((e) => e.employeeRole === role);
      const counts = roleEmps.map((e) => ({
        emp: e,
        count: getEmployeeFridayCount(e.id, sortedShifts, assignmentsByShift),
      }));
      const maxFri = Math.max(0, ...counts.map((c) => c.count));
      const minFri = Math.min(...counts.map((c) => c.count));
      if (roleEmps.length > 1 && maxFri - minFri >= 2) {
        const high = counts
          .filter((c) => c.count === maxFri)
          .map((c) => `${c.emp.name} (${c.count})`)
          .join(', ');
        const low = counts
          .filter((c) => c.count === minFri)
          .map((c) => `${c.emp.name} (${c.count})`)
          .join(', ');
        softWarnings.push({
          id: `fri-fair-${role}`,
          category: 'friday_fairness',
          message: `Friday fairness (${role}s): uneven Friday distribution — ${high} vs ${low} due to availability or hard constraints.`,
        });
      }
    }
  }

  // Dynamically verify EVERY hard constraint on the final schedule
  const hardViolations = verifyHardConstraints(
    sortedShifts,
    assignmentsByShift,
    users,
    availability,
    rules
  );

  return {
    weekId,
    generatedAt:
      input.generatedAt ??
      new Date().toLocaleString('en-US', {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      }),
    forConfigVersion: input.forConfigVersion ?? 1,
    shifts: shiftResults,
    gaps,
    softWarnings,
    hardViolations,
  };
}
