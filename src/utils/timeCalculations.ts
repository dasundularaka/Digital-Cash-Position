export const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December'
];

export const DAYS_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export const DAYS_FULL = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

// Company Standard Shift
export const GENERAL_SHIFT_START = '08:00'; // 8:00 AM
export const GENERAL_SHIFT_END = '16:45';   // 4:45 PM (1005 minutes)
export const SHIFT_END_MINUTES = 16 * 60 + 45; // 1005 minutes
export const OT_INCREMENT_STEP = 15; // 15-minute block increment

/**
 * Returns short day of week (e.g. 'Mon') for a YYYY-MM-DD date string.
 */
export function getDayOfWeek(dateStr: string): string {
  if (!dateStr) return '';
  const [year, month, day] = dateStr.split('-').map(Number);
  if (!year || !month || !day) return '';
  const date = new Date(year, month - 1, day);
  if (isNaN(date.getTime())) return '';
  return DAYS_SHORT[date.getDay()];
}

/**
 * Checks if a date falls on a weekend (Saturday or Sunday)
 */
export function isWeekendDay(dateStr: string): boolean {
  const dow = getDayOfWeek(dateStr);
  return dow === 'Sat' || dow === 'Sun';
}

/**
 * Parses "HH:mm" into total minutes from midnight.
 */
export function timeStringToMinutes(timeStr: string): number {
  if (!timeStr) return 0;
  const parts = timeStr.trim().split(':');
  if (parts.length < 2) return 0;
  const hours = parseInt(parts[0], 10) || 0;
  const minutes = parseInt(parts[1], 10) || 0;
  return hours * 60 + minutes;
}

// Attendance condition bounds (in minutes from midnight)
export const LATE_WINDOW_START_MINUTES = 8 * 60 + 16; // 08:16 AM (496)
export const LATE_WINDOW_END_MINUTES = 8 * 60 + 30;   // 08:30 AM (510)
export const HALF_DAY_FIRST_START_MINUTES = 8 * 60 + 31;  // 08:31 AM (511)
export const HALF_DAY_FIRST_END_MINUTES = 12 * 60 + 30;   // 12:30 PM (750)
export const HALF_DAY_SECOND_START_MINUTES = 12 * 60 + 30; // 12:30 PM (750)
export const HALF_DAY_SECOND_END_MINUTES = 15 * 60 + 15;   // 03:15 PM (915)
export const EARLY_DEP_WINDOW_START_MINUTES = 15 * 60 + 16; // 03:16 PM (916)
export const EARLY_DEP_WINDOW_END_MINUTES = 16 * 60 + 44;   // 04:44 PM (1004)

/**
 * Checks whether an entered Time In ("HH:mm") falls strictly between 08:15 AM and 08:31 AM (08:16 AM - 08:30 AM).
 */
export function isTimeInLateWindow(startTime?: string): boolean {
  if (!startTime || !startTime.trim()) return false;
  const min = timeStringToMinutes(startTime);
  return min >= LATE_WINDOW_START_MINUTES && min <= LATE_WINDOW_END_MINUTES;
}

/**
 * Checks whether an entered Time Out ("HH:mm") falls strictly between 03:14 PM and 04:45 PM (03:16 PM - 04:44 PM).
 */
export function isTimeInEarlyDepartureWindow(endTime?: string): boolean {
  if (!endTime || !endTime.trim()) return false;
  const min = timeStringToMinutes(endTime);
  return min >= EARLY_DEP_WINDOW_START_MINUTES && min <= EARLY_DEP_WINDOW_END_MINUTES;
}

export interface HalfDayDetectionResult {
  session: 'first' | 'second' | null;
  isFirstSessionTriggered: boolean;
  isSecondSessionTriggered: boolean;
  isConflictBothSessions: boolean;
  isOutBeforeShiftEndError: boolean;
  isInAfterCutoffError: boolean;
  label: string | null;
}

/**
 * Detects Half Day (01st Session) and Half Day (02nd Session) on regular weekday working days:
 * - 01st Session: In time between 08:31 AM and 12:30 PM -> Out time MUST be on or after shiftEndStr (default 16:45).
 * - 02nd Session: Out time between 12:30 PM and 03:15 PM -> In time MUST be on or before 08:30 AM.
 */
export function detectHalfDaySession(
  startTime?: string,
  endTime?: string,
  shiftEndStr: string = GENERAL_SHIFT_END
): HalfDayDetectionResult {
  const safeStart = (startTime || '').trim();
  const safeEnd = (endTime || '').trim();
  const hasStart = Boolean(safeStart);
  const hasEnd = Boolean(safeEnd);

  const startMin = hasStart ? timeStringToMinutes(safeStart) : -1;
  const endMin = hasEnd ? timeStringToMinutes(safeEnd) : -1;
  const shiftEndMin = timeStringToMinutes(shiftEndStr || GENERAL_SHIFT_END);

  const isFirstSessionTriggered =
    hasStart && startMin >= HALF_DAY_FIRST_START_MINUTES && startMin <= HALF_DAY_FIRST_END_MINUTES;
  const isSecondSessionTriggered =
    hasEnd && endMin >= HALF_DAY_SECOND_START_MINUTES && endMin <= HALF_DAY_SECOND_END_MINUTES;

  const isConflictBothSessions = isFirstSessionTriggered && isSecondSessionTriggered;

  // For 01st session: Out time (when provided) must be on or after shift end (or overnight next-day early morning where endMin < startMin)
  const isOutBeforeShiftEndError =
    isFirstSessionTriggered &&
    hasEnd &&
    endMin >= startMin &&
    endMin < shiftEndMin;

  // For 02nd session: In time must be entered and <= 08:30 AM
  const isInAfterCutoffError =
    isSecondSessionTriggered &&
    (!hasStart || startMin > LATE_WINDOW_END_MINUTES);

  let session: 'first' | 'second' | null = null;
  let label: string | null = null;
  if (isFirstSessionTriggered) {
    session = 'first';
    label = 'Half Day (01ˢᵗ Session)';
  } else if (isSecondSessionTriggered) {
    session = 'second';
    label = 'Half Day (02ⁿᵈ Session)';
  }

  return {
    session,
    isFirstSessionTriggered,
    isSecondSessionTriggered,
    isConflictBothSessions,
    isOutBeforeShiftEndError,
    isInAfterCutoffError,
    label,
  };
}

/**
 * Formats minutes into HH:MM or decimal.
 */
export function formatMinutesToTime(totalMinutes: number, format: 'hhmm' | 'decimal' = 'hhmm'): string {
  if (totalMinutes <= 0 || isNaN(totalMinutes)) {
    return format === 'hhmm' ? '00:00' : '0.00';
  }

  if (format === 'decimal') {
    return (totalMinutes / 60).toFixed(2);
  }

  const hours = Math.floor(totalMinutes / 60);
  const minutes = Math.floor(totalMinutes % 60);
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
}

export interface ShiftOvertimeResult {
  totalWorkMinutes: number; // working time difference of starting and ending
  rawOtMinutes: number;     // unstepped minutes after 16:45
  totalMinutes: number;     // final generated OT in 15-min blocks and capped by limit
  totalFormatted: string;   // e.g. "02:00"
  isOvernight: boolean;
  isCapped: boolean;
  uncappedMinutes: number;
  lateDeductionMinutes: number;
  isLateDisqualified: boolean;
  lateNote: string;
  isDaysPayment?: boolean;
}

/**
 * Calculates working time difference and Overtime according to organizational policy:
 * - General shift: 8:00 AM to 4:45 PM (08:00 - 16:45)
 * - Only after 4:45 PM is overtime generated
 * - Late Attendance Rules (08:00 to 08:30):
 *     - Arrived 08:01 to 08:15: Deduct 15 mins from OT
 *     - Arrived 08:16 to 08:30: Deduct 30 mins from OT
 *     - Arrived after 08:30: Strictly 0 OT minutes allocated for that day
 * - Generated in 15-minute increments (15 mins to 15 mins)
 * - Capped to user's assigned maximum overtime limit (e.g. 2.0 hours)
 */
export function calculateShiftOvertime(
  startTime: string,
  endTime: string,
  breakMinutes: number = 0,
  maxOtHoursLimit?: number, // e.g. 2.0 hrs
  isOtherDay: boolean = false, // Saturdays, Sundays, or Holidays
  shiftEndStr: string = GENERAL_SHIFT_END,
  shiftStartStr: string = GENERAL_SHIFT_START,
  isSpecialAssignment: boolean = false,
  isHolidayOverride: boolean = false,
  daysPayOnlyOnOtherDays: boolean = false,
  forceHalfDayFirstSession: boolean = false,
  forceHalfDaySecondSession: boolean = false
): ShiftOvertimeResult {
  if (!startTime || !endTime) {
    return {
      totalWorkMinutes: 0,
      rawOtMinutes: 0,
      totalMinutes: 0,
      totalFormatted: '00:00',
      isOvernight: false,
      isCapped: false,
      uncappedMinutes: 0,
      lateDeductionMinutes: 0,
      isLateDisqualified: false,
      lateNote: '',
      isDaysPayment: false,
    };
  }

  const startMin = timeStringToMinutes(startTime);
  const endMin = timeStringToMinutes(endTime);
  const shiftEndMin = timeStringToMinutes(shiftEndStr);

  let isOvernight = false;
  let totalWorkDiff = 0;

  if (endMin < startMin) {
    // Crosses midnight (e.g. 08:00 to 02:00 next day)
    totalWorkDiff = (1440 - startMin) + endMin;
    isOvernight = true;
  } else {
    totalWorkDiff = endMin - startMin;
  }

  // Deduct break from work diff
  const netWorkDuration = Math.max(0, totalWorkDiff - (breakMinutes || 0));

  // Policy: Non-working days (Saturdays, Sundays, or Holidays)
  // Locked-rate designations can ONLY claim Day's Pay (no OT hours) on non-working days including Saturdays.
  // Unlocked-rate designations calculate OT from 8:00 AM in 15-min blocks with no 2-hour cap.
  if (isOtherDay) {
    if (daysPayOnlyOnOtherDays) {
      return {
        totalWorkMinutes: netWorkDuration,
        rawOtMinutes: 0,
        totalMinutes: 0,
        totalFormatted: '00:00',
        isOvernight,
        isCapped: false,
        uncappedMinutes: 0,
        lateDeductionMinutes: 0,
        isLateDisqualified: false,
        lateNote: isHolidayOverride
          ? "Locked Designation: Day's Pay only (No Holiday OT hours)"
          : "Locked Designation: Day's Pay only (No Non-Working Day OT hours)",
        isDaysPayment: netWorkDuration > 0,
      };
    }

    // Overtime calculation starts from 8:00 AM (480 mins)
    const effectiveStartMin = Math.max(startMin, 480);
    let otDiff = 0;
    if (isOvernight) {
      otDiff = (1440 - effectiveStartMin) + endMin;
    } else {
      otDiff = Math.max(0, endMin - effectiveStartMin);
    }
    const rawOtMinutes = Math.max(0, otDiff - (breakMinutes || 0));
    const steppedOtMinutes = Math.floor(rawOtMinutes / OT_INCREMENT_STEP) * OT_INCREMENT_STEP;

    return {
      totalWorkMinutes: netWorkDuration,
      rawOtMinutes,
      totalMinutes: steppedOtMinutes,
      totalFormatted: formatMinutesToTime(steppedOtMinutes, 'hhmm'),
      isOvernight,
      isCapped: false,
      uncappedMinutes: steppedOtMinutes,
      lateDeductionMinutes: 0,
      isLateDisqualified: false,
      lateNote: isHolidayOverride
        ? "Holiday Overridden: Full Time OT from 8:00 AM (15-min blocks)"
        : "Non-Working Day: Full Time OT from 8:00 AM (15-min blocks)",
      isDaysPayment: netWorkDuration > 0,
    };
  }

  let rawOtMinutes = 0;
  // Normal Shift Day: Only time worked strictly AFTER shift end (16:45)
  if (isOvernight) {
    const eveningAfterShift = Math.max(0, 1440 - Math.max(startMin, shiftEndMin));
    const nextDayOt = endMin;
    rawOtMinutes = Math.max(0, eveningAfterShift + nextDayOt - (breakMinutes || 0));
  } else {
    if (endMin > shiftEndMin) {
      const effectiveStartForOt = Math.max(startMin, shiftEndMin);
      rawOtMinutes = Math.max(0, endMin - effectiveStartForOt - (breakMinutes || 0));
    } else {
      rawOtMinutes = 0;
    }
  }

  // Late attendance deduction policy (between 8:00 AM and 8:30 AM on regular weekdays)
  let lateDeductionMinutes = 0;
  let isLateDisqualified = false;
  let lateNote = '';

  const morningShiftStartMin = timeStringToMinutes(shiftStartStr || GENERAL_SHIFT_START);
  const isTimeFirstHalfDay =
    startMin >= HALF_DAY_FIRST_START_MINUTES && startMin <= HALF_DAY_FIRST_END_MINUTES;
  const isTimeSecondHalfDay =
    !isOvernight &&
    endMin >= HALF_DAY_SECOND_START_MINUTES &&
    endMin <= HALF_DAY_SECOND_END_MINUTES;
  const isHalfDayFirstSession = isTimeFirstHalfDay || forceHalfDayFirstSession;
  const isHalfDaySecondSession = isTimeSecondHalfDay || forceHalfDaySecondSession;

  if (isHalfDayFirstSession) {
    // Policy: Users cannot claim OT on a Half Day (01st Session — time- or quota-triggered)
    rawOtMinutes = 0;
    lateNote =
      forceHalfDayFirstSession && !isTimeFirstHalfDay
        ? 'Half Day (01ˢᵗ Session) — Late/Early limit exceeded (No OT allowed)'
        : 'Half Day (01ˢᵗ Session) — No OT allowed';
  } else if (isHalfDaySecondSession) {
    // Policy: Users cannot claim OT on a Half Day (02nd Session — time- or quota-triggered)
    rawOtMinutes = 0;
    lateNote =
      forceHalfDaySecondSession && !isTimeSecondHalfDay
        ? 'Half Day (02ⁿᵈ Session) — Late/Early limit exceeded (No OT allowed)'
        : 'Half Day (02ⁿᵈ Session) — No OT allowed';
  } else if (startMin > morningShiftStartMin + 30) {
    isLateDisqualified = true;
    rawOtMinutes = 0;
    lateNote = `Late arrival after ${formatMinutesToTime(morningShiftStartMin + 30, 'hhmm')} (No OT allocated)`;
  } else if (startMin > morningShiftStartMin + 15) {
    lateDeductionMinutes = 30;
    rawOtMinutes = Math.max(0, rawOtMinutes - 30);
    lateNote = 'Late arrival: -30 min OT';
  } else if (startMin > morningShiftStartMin) {
    lateDeductionMinutes = 15;
    rawOtMinutes = Math.max(0, rawOtMinutes - 15);
    lateNote = 'Late arrival: -15 min OT';
  }

  // Overtime generation in 15-minute stepped blocks
  const steppedOtMinutes = Math.floor(rawOtMinutes / OT_INCREMENT_STEP) * OT_INCREMENT_STEP;

  // Apply assigned User Overtime Limit (unless Special Assignment is ticked: Special OT has NO limit!)
  let finalOtMinutes = steppedOtMinutes;
  let isCapped = false;

  if (!isSpecialAssignment && maxOtHoursLimit !== undefined && maxOtHoursLimit !== null && maxOtHoursLimit > 0) {
    const maxAllowedMinutes = Math.round(maxOtHoursLimit * 60);
    if (steppedOtMinutes > maxAllowedMinutes) {
      finalOtMinutes = maxAllowedMinutes;
      isCapped = true;
    }
  }

  return {
    totalWorkMinutes: netWorkDuration,
    rawOtMinutes,
    totalMinutes: finalOtMinutes,
    totalFormatted: formatMinutesToTime(finalOtMinutes, 'hhmm'),
    isOvernight,
    isCapped,
    uncappedMinutes: steppedOtMinutes,
    lateDeductionMinutes,
    isLateDisqualified,
    lateNote,
  };
}

/**
 * Backwards compatibility helper
 */
export function calculateRowOvertime(
  startTime: string,
  endTime: string,
  breakMinutes: number = 0,
  forceOvernight?: boolean,
  maxOtHoursLimit?: number,
  isOtherDay?: boolean,
  daysPayOnlyOnOtherDays: boolean = false
): { totalMinutes: number; totalFormatted: string; isOvernight: boolean; isCapped: boolean; isDaysPayment?: boolean } {
  const res = calculateShiftOvertime(
    startTime,
    endTime,
    breakMinutes,
    maxOtHoursLimit,
    isOtherDay,
    undefined,
    undefined,
    false,
    false,
    daysPayOnlyOnOtherDays
  );
  return {
    totalMinutes: res.totalMinutes,
    totalFormatted: res.totalFormatted,
    isOvernight: res.isOvernight || !!forceOvernight,
    isCapped: res.isCapped,
    isDaysPayment: res.isDaysPayment,
  };
}

export function getDaysInMonth(year: number, monthIndex: number): number {
  return new Date(year, monthIndex + 1, 0).getDate();
}

export function generateMonthDates(
  year: number,
  monthIndex: number,
  holidayDatesSet?: Set<string>,
  excludeHolidaysAndSundays: boolean = false
): { date: string; day: string; isHoliday?: boolean }[] {
  const totalDays = getDaysInMonth(year, monthIndex);
  const result: { date: string; day: string; isHoliday?: boolean }[] = [];

  for (let d = 1; d <= totalDays; d++) {
    const monthStr = String(monthIndex + 1).padStart(2, '0');
    const dayStr = String(d).padStart(2, '0');
    const date = `${year}-${monthStr}-${dayStr}`;
    const day = getDayOfWeek(date);
    const isSun = day === 'Sun';
    const isHol = isSun || (holidayDatesSet ? holidayDatesSet.has(date) : false);

    if (excludeHolidaysAndSundays && isHol) {
      // Auto fill month automatically removes holidays and Sundays
      continue;
    }

    result.push({
      date,
      day,
      isHoliday: isHol,
    });
  }

  return result;
}

export function formatDisplayDate(dateStr: string): string {
  if (!dateStr) return '';
  const [year, month, day] = dateStr.split('-').map(Number);
  if (!year || !month || !day) return dateStr;
  const monthName = MONTH_NAMES[month - 1] ? MONTH_NAMES[month - 1].slice(0, 3) : '';
  return `${day} ${monthName} ${year}`;
}
