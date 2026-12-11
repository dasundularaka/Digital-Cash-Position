import { OvertimeRow } from '../types';
import {
  GENERAL_SHIFT_START,
  HALF_DAY_FIRST_END_MINUTES,
  HALF_DAY_FIRST_START_MINUTES,
  HALF_DAY_SECOND_END_MINUTES,
  HALF_DAY_SECOND_START_MINUTES,
  formatMinutesToTime,
  getDayOfWeek,
  timeStringToMinutes,
} from './timeCalculations';

/** OP starts 1 hour (60 mins) after an assigned shift end time on working weekdays. */
export const OP_SHIFT_GRACE_MINUTES = 60;
/** OP is calculated in completed 15-minute increments. */
export const OP_INCREMENT_STEP = 15;
/** Weekday OP strictly exceeding 2 hours (120 mins) requires Manager Approval; weekends & holidays do not. */
export const OP_MANAGER_APPROVAL_THRESHOLD_MINUTES = 120;
/** Weekend & holiday OP rate multiplier. */
export const OP_WEEKEND_HOLIDAY_MULTIPLIER = 1.5;

export interface OutOfPocketDurationResult {
  durationMinutes: number;
  durationFormatted: string;
  isOvernight: boolean;
}

export interface OutOfPocketRowCalculationInput {
  startTime: string;
  endTime: string;
  /** True for Saturdays, Sundays, and Holidays (when worked via override). */
  isOtherDay: boolean;
  /** Shift start time ("HH:MM") used for weekday morning attendance deductions (defaults to 08:00). */
  shiftStartTime?: string;
  /** Assigned shift end time ("HH:MM"). When omitted/blank on weekdays, full worked duration counts before deductions. */
  shiftEndTime?: string;
  /** Shift end time ("HH:MM") used for Half Day (01st Session) minimum out-time check (defaults to shiftEndTime or 16:45). */
  halfDayShiftEndTime?: string;
  /** True when Late Arrival exceeds the monthly combined Late/Early Dep. limit and auto-applies 01st-session Half Day. */
  forceHalfDayFirstSession?: boolean;
  /** True when Early Departure exceeds the monthly combined Late/Early Dep. limit and auto-applies 02nd-session Half Day. */
  forceHalfDaySecondSession?: boolean;
  /** Role OP hourly rate in Rs. */
  opRate?: number;
  displayFormat?: 'hhmm' | 'decimal';
}

export interface OutOfPocketRowCalculationResult {
  totalWorkMinutes: number;
  rawOpMinutes: number;
  opMinutes: number;
  opFormatted: string;
  isOvernight: boolean;
  hasAssignedShift: boolean;
  opStartCutoffFormatted: string | null;
  multiplier: 1 | 1.5;
  opAmount: number;
  requiresManagerApproval: boolean;
  lateDeductionMinutes: number;
  isLateDisqualified: boolean;
  lateNote: string;
}

function roundCurrency(value: number): number {
  return Math.round((Number.isFinite(value) ? value : 0) * 100) / 100;
}

/**
 * Computes the weekday OP start cutoff ("HH:MM") given an assigned shift end time ("HH:MM"),
 * which is strictly +1 hour (60 minutes) after shift end (e.g. 16:45 -> 17:45).
 */
export function getOpShiftCutoffTime(shiftEndTime?: string): string | null {
  const clean = (shiftEndTime || '').trim();
  if (!clean || !/^\d{1,2}:\d{2}$/.test(clean)) return null;
  const shiftEndMin = timeStringToMinutes(clean);
  if (!Number.isFinite(shiftEndMin)) return null;
  const cutoffWrapped = (shiftEndMin + OP_SHIFT_GRACE_MINUTES) % 1440;
  const hh = String(Math.floor(cutoffWrapped / 60)).padStart(2, '0');
  const mm = String(cutoffWrapped % 60).padStart(2, '0');
  return `${hh}:${mm}`;
}

/**
 * Formats a 24h "HH:MM" time string into concise 12h display (e.g. "17:45" -> "5:45 PM").
 */
export function formatTimeShort12h(timeStr?: string | null): string {
  const clean = (timeStr || '').trim();
  if (!clean || !/^\d{1,2}:\d{2}$/.test(clean)) return '';
  const [hStr, mStr] = clean.split(':');
  const h = Number(hStr);
  const m = Number(mStr);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return clean;
  const suffix = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${String(m).padStart(2, '0')} ${suffix}`;
}

/**
 * Raw worked duration calculator (overnight-safe) kept for general OP duration display.
 */
export function calculateOutOfPocketDuration(
  startTime: string,
  endTime: string
): OutOfPocketDurationResult {
  if (!startTime || !endTime) {
    return {
      durationMinutes: 0,
      durationFormatted: '00:00',
      isOvernight: false,
    };
  }

  const startMin = timeStringToMinutes(startTime);
  const endMin = timeStringToMinutes(endTime);

  let isOvernight = false;
  let durationMinutes = 0;

  if (endMin < startMin) {
    durationMinutes = 1440 - startMin + endMin;
    isOvernight = true;
  } else {
    durationMinutes = Math.max(0, endMin - startMin);
  }

  return {
    durationMinutes,
    durationFormatted: formatMinutesToTime(durationMinutes, 'hhmm'),
    isOvernight,
  };
}

/**
 * Full Out of Pocket (Form 10610) row calculator:
 * - Weekday with assigned shift: OP begins +1 hour after shift end (e.g. 16:45 -> 17:45).
 * - Weekday without assigned shift: Full worked duration counts toward OP.
 * - Weekday morning attendance deductions (matching OT):
 *   - 01–15 mins after shift start: -15 min OP
 *   - 16–30 mins after shift start (Late window): -30 min OP (unless converted to 01st-session Half Day by monthly quota)
 *   - Half Day (01st or 02nd Session, time- or quota-triggered): Strictly 0 OP (users cannot claim OP on half days)
 *   - > 30 mins after shift start outside Half Day 01st Session window: disqualified (0 OP)
 * - Weekend / Holiday: Full worked duration counts toward OP at 1.5x OP rate (no morning deduction).
 * - Always stepped in completed 15-minute blocks (`Math.floor(raw / 15) * 15`) after deductions.
 * - No daily maximum hour cap.
 * - Strictly > 02:00 hours (> 120 mins) on working weekdays requires Manager Approval (weekends & holidays do not).
 * - Day's Pay is NEVER allocated for OP claims.
 */
export function calculateOutOfPocketRow({
  startTime,
  endTime,
  isOtherDay,
  shiftStartTime,
  shiftEndTime,
  forceHalfDayFirstSession = false,
  forceHalfDaySecondSession = false,
  opRate = 0,
  displayFormat = 'hhmm',
}: OutOfPocketRowCalculationInput): OutOfPocketRowCalculationResult {
  const cleanShiftEnd = (shiftEndTime || '').trim();
  const hasAssignedShift = Boolean(cleanShiftEnd && /^\d{1,2}:\d{2}$/.test(cleanShiftEnd));
  const opStartCutoffFormatted = hasAssignedShift ? getOpShiftCutoffTime(cleanShiftEnd) : null;
  const multiplier: 1 | 1.5 = isOtherDay ? OP_WEEKEND_HOLIDAY_MULTIPLIER : 1;

  if (!startTime || !endTime) {
    return {
      totalWorkMinutes: 0,
      rawOpMinutes: 0,
      opMinutes: 0,
      opFormatted: formatMinutesToTime(0, displayFormat),
      isOvernight: false,
      hasAssignedShift,
      opStartCutoffFormatted,
      multiplier,
      opAmount: 0,
      requiresManagerApproval: false,
      lateDeductionMinutes: 0,
      isLateDisqualified: false,
      lateNote: '',
    };
  }

  const startMin = timeStringToMinutes(startTime);
  const endMin = timeStringToMinutes(endTime);
  const isOvernight = endMin < startMin;
  const effectiveEndMin = isOvernight ? endMin + 1440 : endMin;
  const totalWorkMinutes = Math.max(0, effectiveEndMin - startMin);

  let rawOpMinutes = 0;
  if (isOtherDay) {
    // Weekends & holidays: full worked duration at 1.5x
    rawOpMinutes = totalWorkMinutes;
  } else if (hasAssignedShift) {
    // Working weekday with an assigned shift: OP begins 1 hour after shift end
    const shiftEndMin = timeStringToMinutes(cleanShiftEnd);
    const cutoffMin = shiftEndMin + OP_SHIFT_GRACE_MINUTES;
    if (effectiveEndMin > cutoffMin) {
      rawOpMinutes = Math.max(0, effectiveEndMin - Math.max(startMin, cutoffMin));
    } else {
      rawOpMinutes = 0;
    }
  } else {
    // Working weekday without an assigned shift: full worked duration at 1x
    rawOpMinutes = totalWorkMinutes;
  }

  // Morning attendance deduction policy on regular working weekdays (matching OT Form 10756 rules)
  let lateDeductionMinutes = 0;
  let isLateDisqualified = false;
  let lateNote = '';

  if (!isOtherDay) {
    const cleanShiftStart = (shiftStartTime || '').trim();
    const morningShiftStartMin = timeStringToMinutes(
      cleanShiftStart && /^\d{1,2}:\d{2}$/.test(cleanShiftStart)
        ? cleanShiftStart
        : GENERAL_SHIFT_START
    );
    const isTimeTriggeredFirstHalfDay =
      startMin >= HALF_DAY_FIRST_START_MINUTES && startMin <= HALF_DAY_FIRST_END_MINUTES;
    const isTimeTriggeredSecondHalfDay =
      !isOvernight &&
      endMin >= HALF_DAY_SECOND_START_MINUTES &&
      endMin <= HALF_DAY_SECOND_END_MINUTES;
    const isHalfDayFirstSession = isTimeTriggeredFirstHalfDay || forceHalfDayFirstSession;
    const isHalfDaySecondSession = isTimeTriggeredSecondHalfDay || forceHalfDaySecondSession;

    if (isHalfDayFirstSession) {
      // Policy: Users cannot claim OP on a Half Day (01st Session — time- or quota-triggered)
      rawOpMinutes = 0;
      lateNote =
        forceHalfDayFirstSession && !isTimeTriggeredFirstHalfDay
          ? 'Half Day (01ˢᵗ Session) — Late/Early limit exceeded (No OP allowed)'
          : 'Half Day (01ˢᵗ Session) — No OP allowed';
    } else if (isHalfDaySecondSession) {
      // Policy: Users cannot claim OP on a Half Day (02nd Session — time- or quota-triggered)
      rawOpMinutes = 0;
      lateNote =
        forceHalfDaySecondSession && !isTimeTriggeredSecondHalfDay
          ? 'Half Day (02ⁿᵈ Session) — Late/Early limit exceeded (No OP allowed)'
          : 'Half Day (02ⁿᵈ Session) — No OP allowed';
    } else if (startMin > morningShiftStartMin + 30) {
      isLateDisqualified = true;
      rawOpMinutes = 0;
      lateNote = `Late arrival after ${formatMinutesToTime(morningShiftStartMin + 30, 'hhmm')} (No OP allocated)`;
    } else if (startMin > morningShiftStartMin + 15) {
      lateDeductionMinutes = 30;
      rawOpMinutes = Math.max(0, rawOpMinutes - 30);
      lateNote = 'Late arrival: -30 min OP';
    } else if (startMin > morningShiftStartMin) {
      lateDeductionMinutes = 15;
      rawOpMinutes = Math.max(0, rawOpMinutes - 15);
      lateNote = 'Late arrival: -15 min OP';
    }
  }

  const opMinutes = Math.floor(rawOpMinutes / OP_INCREMENT_STEP) * OP_INCREMENT_STEP;
  const safeRate = Math.max(0, Number(opRate) || 0);
  const opAmount = opMinutes > 0 && safeRate > 0
    ? roundCurrency((opMinutes / 60) * safeRate * multiplier)
    : 0;

  return {
    totalWorkMinutes,
    rawOpMinutes,
    opMinutes,
    opFormatted: formatMinutesToTime(opMinutes, displayFormat),
    isOvernight,
    hasAssignedShift,
    opStartCutoffFormatted,
    multiplier,
    opAmount,
    requiresManagerApproval: !isOtherDay && opMinutes > OP_MANAGER_APPROVAL_THRESHOLD_MINUTES,
    lateDeductionMinutes,
    isLateDisqualified,
    lateNote,
  };
}

export function isOpRowHolidayOrSunday(row: OvertimeRow): boolean {
  if (!row || row.holidayUnmarkedByUser) return false;
  const dow = row.dayOfWeek || (row.date ? getDayOfWeek(row.date) : '');
  return Boolean(row.holidayMarkedByUser || row.isHoliday || dow === 'Sun');
}

export function isOpRowNonWorkingDay(row: OvertimeRow): boolean {
  const dow = row.dayOfWeek || (row.date ? getDayOfWeek(row.date) : '');
  const isHol = !row.holidayUnmarkedByUser && Boolean(row.holidayMarkedByUser || row.isHoliday);
  return dow === 'Sat' || dow === 'Sun' || Boolean(row.isWeekend) || isHol;
}

export function getOpRowAmount(row: OvertimeRow): number {
  if (row.opAmount !== undefined && row.opAmount !== null) {
    return Math.max(0, Number(row.opAmount) || 0);
  }
  // Legacy fallback for previously saved OP claims before dedicated opAmount existed
  return Math.max(0, Number(row.daysPaymentAmount || 0));
}

export function isOpRowClaimable(row: OvertimeRow): boolean {
  if (!row || row.isLeave || row.halfDaySession) return false;
  if (isOpRowHolidayOrSunday(row) && !row.isHolidayOverride) return false;
  const isLegacy =
    row.opAmount === undefined &&
    (row.totalMinutes || 0) === 0 &&
    (row.daysPaymentAmount || 0) > 0;
  return (row.totalMinutes || 0) >= OP_INCREMENT_STEP || (row.opAmount || 0) > 0 || isLegacy;
}

export interface OutOfPocketSummary {
  loggedDaysCount: number;
  weekdayDaysCount: number;
  nonWorkingDaysCount: number;
  weekdayMinutes: number;
  nonWorkingMinutes: number;
  weekdayFormatted: string;
  nonWorkingFormatted: string;
  weekdayDecimalHours: number;
  nonWorkingDecimalHours: number;
  totalOpMinutes: number;
  totalWorkMinutes: number;
  totalHoursFormatted: string;
  totalDecimalHours: number;
  weekdayAmountRs: number;
  nonWorkingAmountRs: number;
  totalAmountRs: number;
  overTwoHourCount: number;
  unapprovedOverTwoHourCount: number;
}

/**
 * Computes summary totals strictly from Out of Pocket rows (Form 10610).
 * Never allocates Day's Pay or merges Form 10756 OT rules.
 */
export function summarizeOutOfPocketRows(
  rows: OvertimeRow[],
  displayFormat: 'hhmm' | 'decimal' = 'hhmm'
): OutOfPocketSummary {
  let loggedDaysCount = 0;
  let weekdayDaysCount = 0;
  let nonWorkingDaysCount = 0;
  let weekdayMinutes = 0;
  let nonWorkingMinutes = 0;
  let totalWorkMinutes = 0;
  let weekdayAmountRaw = 0;
  let nonWorkingAmountRaw = 0;
  let overTwoHourCount = 0;
  let unapprovedOverTwoHourCount = 0;

  for (const r of rows) {
    if (!r || r.isLeave) continue;
    if (isOpRowHolidayOrSunday(r) && !r.isHolidayOverride) continue;

    if ((r.totalWorkMinutes || 0) > 0) {
      totalWorkMinutes += Math.max(0, r.totalWorkMinutes || 0);
    }

    if (!isOpRowClaimable(r)) continue;

    const isLegacy =
      r.opAmount === undefined &&
      (r.totalMinutes || 0) === 0 &&
      (r.daysPaymentAmount || 0) > 0;
    const opMins = isLegacy
      ? Math.max(0, r.totalWorkMinutes || 0)
      : Math.max(0, r.totalMinutes || 0);
    const amt = getOpRowAmount(r);
    const nonWorking =
      r.opMultiplier !== undefined ? r.opMultiplier === 1.5 : isOpRowNonWorkingDay(r);

    loggedDaysCount += 1;
    if (nonWorking) {
      nonWorkingDaysCount += 1;
      nonWorkingMinutes += opMins;
      nonWorkingAmountRaw += amt;
    } else {
      weekdayDaysCount += 1;
      weekdayMinutes += opMins;
      weekdayAmountRaw += amt;
    }

    if (!isLegacy && !nonWorking && opMins > OP_MANAGER_APPROVAL_THRESHOLD_MINUTES) {
      overTwoHourCount += 1;
      if (!r.opApprovedByManager) {
        unapprovedOverTwoHourCount += 1;
      }
    }
  }

  const totalOpMinutes = weekdayMinutes + nonWorkingMinutes;
  const weekdayAmountRs = roundCurrency(weekdayAmountRaw);
  const nonWorkingAmountRs = roundCurrency(nonWorkingAmountRaw);
  const totalAmountRs = roundCurrency(weekdayAmountRaw + nonWorkingAmountRaw);

  return {
    loggedDaysCount,
    weekdayDaysCount,
    nonWorkingDaysCount,
    weekdayMinutes,
    nonWorkingMinutes,
    weekdayFormatted: formatMinutesToTime(weekdayMinutes, displayFormat),
    nonWorkingFormatted: formatMinutesToTime(nonWorkingMinutes, displayFormat),
    weekdayDecimalHours: parseFloat((weekdayMinutes / 60).toFixed(2)),
    nonWorkingDecimalHours: parseFloat((nonWorkingMinutes / 60).toFixed(2)),
    totalOpMinutes,
    totalWorkMinutes,
    totalHoursFormatted: formatMinutesToTime(totalOpMinutes, displayFormat),
    totalDecimalHours: parseFloat((totalOpMinutes / 60).toFixed(2)),
    weekdayAmountRs,
    nonWorkingAmountRs,
    totalAmountRs,
    overTwoHourCount,
    unapprovedOverTwoHourCount,
  };
}
