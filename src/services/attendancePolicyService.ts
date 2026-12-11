import { doc, onSnapshot, setDoc } from 'firebase/firestore';
import { db } from '../firebase/config';
import { AttendancePolicySettings, ClaimRecord, OvertimeRow } from '../types';
import { sanitizeFirestoreData } from '../utils/firestoreUtils';
import {
  DEFAULT_ANNUAL_HOLIDAYS,
} from './holidayService';
import {
  buildAuthoritativeDateMap,
} from './leaveService';
import {
  GENERAL_SHIFT_END,
  GENERAL_SHIFT_START,
  detectHalfDaySession,
  getDayOfWeek,
  isTimeInEarlyDepartureWindow,
  isTimeInLateWindow,
  isWeekendDay,
} from '../utils/timeCalculations';

const SYSTEM_CONFIG_COLLECTION = 'systemConfig';
const ATTENDANCE_POLICY_DOC_ID = 'attendancePolicy';
const LOCAL_CACHE_KEY = 'ot_claim_attendance_policy_v1';

const DEFAULT_HOLIDAY_DATE_SET = new Set<string>(
  DEFAULT_ANNUAL_HOLIDAYS.map((h) => h.date)
);

export const DEFAULT_ATTENDANCE_POLICY_SETTINGS: AttendancePolicySettings = {
  id: 'attendancePolicy',
  monthlyLateEarlyMaxTotal: 3,
  isUnlimited: false,
  updatedAt: new Date(0).toISOString(),
};

function normalizeAttendancePolicy(
  raw?: Partial<AttendancePolicySettings> | null
): AttendancePolicySettings {
  const rawMax = Number(raw?.monthlyLateEarlyMaxTotal);
  const clampedMax =
    Number.isFinite(rawMax) && rawMax >= 0
      ? Math.min(31, Math.floor(rawMax))
      : DEFAULT_ATTENDANCE_POLICY_SETTINGS.monthlyLateEarlyMaxTotal;

  return {
    id: 'attendancePolicy',
    monthlyLateEarlyMaxTotal: clampedMax,
    isUnlimited: Boolean(raw?.isUnlimited),
    updatedAt:
      typeof raw?.updatedAt === 'string' && raw.updatedAt.trim()
        ? raw.updatedAt
        : new Date().toISOString(),
    ...(typeof raw?.updatedBy === 'string' && raw.updatedBy.trim()
      ? { updatedBy: raw.updatedBy.trim() }
      : {}),
  };
}

export function getCachedAttendancePolicySettings(): AttendancePolicySettings {
  try {
    const raw = localStorage.getItem(LOCAL_CACHE_KEY);
    if (raw) {
      return normalizeAttendancePolicy(JSON.parse(raw));
    }
  } catch {
    // ignore cache errors
  }
  return DEFAULT_ATTENDANCE_POLICY_SETTINGS;
}

function writeCachedAttendancePolicySettings(
  cfg: AttendancePolicySettings
): void {
  try {
    localStorage.setItem(LOCAL_CACHE_KEY, JSON.stringify(cfg));
  } catch {
    // ignore cache errors
  }
}

export function subscribeToAttendancePolicySettings(
  onUpdate: (settings: AttendancePolicySettings) => void
): () => void {
  onUpdate(getCachedAttendancePolicySettings());

  try {
    const ref = doc(db, SYSTEM_CONFIG_COLLECTION, ATTENDANCE_POLICY_DOC_ID);
    return onSnapshot(
      ref,
      (snap) => {
        if (!snap.exists()) {
          const def = { ...DEFAULT_ATTENDANCE_POLICY_SETTINGS };
          writeCachedAttendancePolicySettings(def);
          onUpdate(def);
          return;
        }
        const normalized = normalizeAttendancePolicy(
          snap.data() as Partial<AttendancePolicySettings>
        );
        writeCachedAttendancePolicySettings(normalized);
        onUpdate(normalized);
      },
      (error) => {
        console.warn('Could not subscribe to attendancePolicy settings:', error);
        onUpdate(getCachedAttendancePolicySettings());
      }
    );
  } catch (err) {
    console.warn('Attendance policy subscription fallback:', err);
    onUpdate(getCachedAttendancePolicySettings());
    return () => {};
  }
}

export async function saveAttendancePolicySettings(
  input: {
    monthlyLateEarlyMaxTotal: number;
    isUnlimited?: boolean;
  },
  updatedBy?: string
): Promise<AttendancePolicySettings> {
  const payload = normalizeAttendancePolicy({
    id: 'attendancePolicy',
    monthlyLateEarlyMaxTotal: input.monthlyLateEarlyMaxTotal,
    isUnlimited: Boolean(input.isUnlimited),
    updatedAt: new Date().toISOString(),
    updatedBy,
  });

  writeCachedAttendancePolicySettings(payload);

  const ref = doc(db, SYSTEM_CONFIG_COLLECTION, ATTENDANCE_POLICY_DOC_ID);
  await setDoc(ref, sanitizeFirestoreData(payload));
  return payload;
}

export interface MonthlyLateEarlyUsageSummary {
  year: number;
  monthIndex: number; // 0-11
  lateCount: number;
  earlyDepCount: number;
  combinedUsed: number;
  maxAllowed: number | null;
  isUnlimited: boolean;
  remaining: number | null;
  excessCount: number;
  isExceeded: boolean;
}

export interface RowLateEarlyStatus {
  isLate: boolean;
  isEarlyDep: boolean;
  occurrenceDelta: number;
  cumulativeBeforeRow: number;
  cumulativeAfterRow: number;
  lateOrder: number | null;
  earlyDepOrder: number | null;
  lateExceedsQuota: boolean;
  earlyDepExceedsQuota: boolean;
  exceedsMonthlyQuota: boolean;
  exceededHalfDaySession: 'first' | 'second' | null;
  exceededBothSessions: boolean;
}

/**
 * Evaluates a single working-day row for Late Arrival (08:16–08:30 AM) and
 * Early Departure (03:16–04:44 PM) eligibility against weekday/holiday rules.
 */
export function evaluateRowLateAndEarlyDep(
  row: OvertimeRow,
  options: {
    isOpClaim?: boolean;
    shiftStartTime?: string;
    shiftEndTime?: string;
    holidayDates?: Set<string>;
  } = {}
): { isLate: boolean; isEarlyDep: boolean } {
  if (!row || row.isLeave) return { isLate: false, isEarlyDep: false };
  const dateStr = (row.date || '').trim();
  const dow = (row.dayOfWeek || getDayOfWeek(dateStr)).trim();
  if (dow === 'Sat' || dow === 'Sun' || (dateStr && isWeekendDay(dateStr))) {
    return { isLate: false, isEarlyDep: false };
  }

  const effectiveHolidays =
    options.holidayDates && options.holidayDates.size > 0
      ? options.holidayDates
      : DEFAULT_HOLIDAY_DATE_SET;
  const isHol =
    !row.holidayUnmarkedByUser &&
    (Boolean(row.holidayMarkedByUser) ||
      row.isHoliday === true ||
      Boolean(dateStr && effectiveHolidays.has(dateStr)));
  if (isHol) {
    return { isLate: false, isEarlyDep: false };
  }

  const safeStart = (row.startTime || '').trim();
  const safeEnd = (row.endTime || '').trim();
  const defaultStart = options.shiftStartTime || GENERAL_SHIFT_START;
  const shiftEnd = options.shiftEndTime || GENERAL_SHIFT_END;

  const hasRelevantActivity = Boolean(
    safeEnd ||
      (options.isOpClaim && (safeStart || (row.opAmount || 0) > 0 || (row.daysPaymentAmount || 0) > 0)) ||
      (!options.isOpClaim && safeStart && safeStart !== defaultStart)
  );
  if (!hasRelevantActivity) {
    return { isLate: false, isEarlyDep: false };
  }

  const halfDayInfo = detectHalfDaySession(safeStart, safeEnd, shiftEnd);
  const isLate = isTimeInLateWindow(safeStart);
  const isEarlyDep =
    !halfDayInfo.isFirstSessionTriggered &&
    Boolean(safeEnd) &&
    isTimeInEarlyDepartureWindow(safeEnd);

  return { isLate, isEarlyDep };
}

/**
 * Computes combined monthly Late + Early Departure counts across saved claims + live rows
 * and produces a per-row quota map keyed by row.id.
 * Users can get at most `monthlyLateEarlyMaxTotal` combined (Late + Early Dep sum) per month.
 */
export function computeMonthlyLateEarlyUsage(
  claims: ClaimRecord[],
  year: number,
  monthIndex: number, // 0..11
  policy: AttendancePolicySettings,
  options: {
    liveRowsOverlay?: OvertimeRow[];
    isOpClaim?: boolean;
    shiftStartTime?: string;
    shiftEndTime?: string;
    holidayDates?: Set<string>;
  } = {}
): {
  summary: MonthlyLateEarlyUsageSummary;
  rowStatusById: Map<string, RowLateEarlyStatus>;
} {
  const monthPrefix = `${year}-${String(monthIndex + 1).padStart(2, '0')}-`;
  const authoritativeMap = buildAuthoritativeDateMap(claims, year);

  const entries: Array<{
    key: string;
    date: string;
    sortOrder: number;
    row: OvertimeRow;
    isOp: boolean;
  }> = [];

  let orderCounter = 0;
  authoritativeMap.forEach(({ claim, row }, dateKey) => {
    if (!dateKey.startsWith(monthPrefix)) return;
    entries.push({
      key: dateKey,
      date: dateKey,
      sortOrder: orderCounter++,
      row,
      isOp: claim.claimType === 'OP',
    });
  });

  if (Array.isArray(options.liveRowsOverlay)) {
    // Overlay live draft rows (replace matching date entries and keep undated live rows too)
    const liveDatedSet = new Set<string>();
    options.liveRowsOverlay.forEach((r) => {
      const ds = (r?.date || '').trim();
      if (ds.startsWith(monthPrefix)) liveDatedSet.add(ds);
    });

    for (let i = entries.length - 1; i >= 0; i--) {
      if (liveDatedSet.has(entries[i].date)) {
        entries.splice(i, 1);
      }
    }

    options.liveRowsOverlay.forEach((r, idx) => {
      if (!r) return;
      const ds = (r.date || '').trim();
      if (ds && !ds.startsWith(monthPrefix)) return;
      entries.push({
        key: r.id || `live_${idx}`,
        date: ds || `9999-99-${String(idx).padStart(2, '0')}`,
        sortOrder: idx,
        row: r,
        isOp: Boolean(options.isOpClaim),
      });
    });
  }

  entries.sort((a, b) => {
    if (a.date !== b.date) return a.date.localeCompare(b.date);
    return a.sortOrder - b.sortOrder;
  });

  let lateCount = 0;
  let earlyDepCount = 0;
  let cumulative = 0;
  const rowStatusById = new Map<string, RowLateEarlyStatus>();

  const maxAllowed = policy.isUnlimited ? null : Math.max(0, policy.monthlyLateEarlyMaxTotal);

  for (const entry of entries) {
    const { isLate, isEarlyDep } = evaluateRowLateAndEarlyDep(entry.row, {
      isOpClaim: entry.isOp,
      shiftStartTime: options.shiftStartTime,
      shiftEndTime: options.shiftEndTime,
      holidayDates: options.holidayDates,
    });
    const cumulativeBefore = cumulative;
    const delta = (isLate ? 1 : 0) + (isEarlyDep ? 1 : 0);
    let lateOrder: number | null = null;
    let earlyDepOrder: number | null = null;
    if (isLate) {
      lateCount += 1;
      cumulative += 1;
      lateOrder = cumulative;
    }
    if (isEarlyDep) {
      earlyDepCount += 1;
      cumulative += 1;
      earlyDepOrder = cumulative;
    }

    const lateExceedsQuota =
      !policy.isUnlimited &&
      maxAllowed !== null &&
      lateOrder !== null &&
      lateOrder > maxAllowed;
    const earlyDepExceedsQuota =
      !policy.isUnlimited &&
      maxAllowed !== null &&
      earlyDepOrder !== null &&
      earlyDepOrder > maxAllowed;
    const exceeds = lateExceedsQuota || earlyDepExceedsQuota;
    const exceededBothSessions = lateExceedsQuota && earlyDepExceedsQuota;
    const exceededHalfDaySession: 'first' | 'second' | null = lateExceedsQuota
      ? 'first'
      : earlyDepExceedsQuota
      ? 'second'
      : null;

    if (entry.row.id) {
      rowStatusById.set(entry.row.id, {
        isLate,
        isEarlyDep,
        occurrenceDelta: delta,
        cumulativeBeforeRow: cumulativeBefore,
        cumulativeAfterRow: cumulative,
        lateOrder,
        earlyDepOrder,
        lateExceedsQuota,
        earlyDepExceedsQuota,
        exceedsMonthlyQuota: exceeds,
        exceededHalfDaySession,
        exceededBothSessions,
      });
    }
  }

  const remaining =
    policy.isUnlimited || maxAllowed === null
      ? null
      : Math.max(0, maxAllowed - cumulative);
  const excessCount =
    policy.isUnlimited || maxAllowed === null
      ? 0
      : Math.max(0, cumulative - maxAllowed);

  return {
    summary: {
      year,
      monthIndex,
      lateCount,
      earlyDepCount,
      combinedUsed: cumulative,
      maxAllowed,
      isUnlimited: policy.isUnlimited,
      remaining,
      excessCount,
      isExceeded:
        !policy.isUnlimited && maxAllowed !== null && cumulative > maxAllowed,
    },
    rowStatusById,
  };
}
