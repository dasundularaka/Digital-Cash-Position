import {
  collection,
  doc,
  setDoc,
  deleteDoc,
  onSnapshot,
  getDocs,
  query,
  orderBy,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db } from '../firebase/config';
import { ClaimRecord, LeaveBalanceItem, LeaveCategory, OvertimeRow, RoleRate } from '../types';
import { sanitizeFirestoreData } from '../utils/firestoreUtils';
import { getClaims } from '../utils/storage';
import { DEFAULT_ANNUAL_HOLIDAYS } from './holidayService';
import { getDayOfWeek, isWeekendDay } from '../utils/timeCalculations';

const LEAVE_CATEGORIES_COLLECTION = 'leaveCategories';
const LOCAL_CACHE_KEY = 'ot_claim_leave_categories_v1';
const INITIALIZED_MARKER_KEY = 'ot_claim_leave_categories_seeded_v1';
const PRIVILEGE_MIGRATION_MARKER_KEY = 'ot_claim_leave_privilege_added_v1';

const DEFAULT_HOLIDAY_DATE_SET = new Set<string>(
  DEFAULT_ANNUAL_HOLIDAYS.map((h) => h.date)
);

export const DEFAULT_LEAVE_CATEGORIES: LeaveCategory[] = [
  {
    id: 'annual_leave',
    name: 'Annual Leave',
    shortName: 'Annual',
    annualLimit: 14,
    isUnlimited: false,
    description: 'Paid annual vacation leave entitlement',
    order: 1,
    isDefault: true,
  },
  {
    id: 'privilege_leave',
    name: 'Privilege Leave',
    shortName: 'Privilege',
    annualLimit: 14,
    isUnlimited: false,
    description: 'Earned privilege leave eligible for full or 0.5 half-day deduction',
    order: 2,
    isDefault: true,
  },
  {
    id: 'casual_leave',
    name: 'Casual Leave',
    shortName: 'Casual',
    annualLimit: 7,
    isUnlimited: false,
    description: 'Short-notice personal or casual leave (full or 0.5 half-day)',
    order: 3,
    isDefault: true,
  },
  {
    id: 'medical_leave',
    name: 'Medical Leave',
    shortName: 'Medical',
    annualLimit: 7,
    isUnlimited: false,
    description: 'Sick or medical recovery leave',
    order: 4,
    isDefault: true,
  },
  {
    id: 'short_leave',
    name: 'Short Leave',
    shortName: 'Short',
    annualLimit: null,
    isUnlimited: true,
    description: 'Approved brief daytime absence',
    order: 5,
    isDefault: true,
  },
  {
    id: 'half_day',
    name: 'Half Day',
    shortName: 'Half Day',
    annualLimit: null,
    isUnlimited: true,
    description: 'Morning or afternoon half-day leave',
    order: 6,
    isDefault: true,
  },
  {
    id: 'full_day',
    name: 'Full Day',
    shortName: 'Full Day',
    annualLimit: null,
    isUnlimited: true,
    description: 'General full-day leave',
    order: 7,
    isDefault: true,
  },
];

export function sortLeaveCategories(list: LeaveCategory[]): LeaveCategory[] {
  return [...list].sort((a, b) =>
    a.name.localeCompare(b.name, undefined, { sensitivity: 'base' })
  );
}

function normalizeLeaveCategory(raw: Partial<LeaveCategory> & { id: string }): LeaveCategory {
  const isUnlimited =
    Boolean(raw.isUnlimited) ||
    raw.annualLimit === null ||
    raw.annualLimit === undefined;
  const parsedLimit =
    !isUnlimited && typeof raw.annualLimit === 'number' && Number.isFinite(raw.annualLimit)
      ? Math.round(Math.max(0, raw.annualLimit) * 100) / 100
      : null;

  return {
    id: raw.id,
    name: (raw.name || 'Leave').trim(),
    shortName: (raw.shortName || raw.name || 'Leave').trim(),
    annualLimit: isUnlimited ? null : parsedLimit,
    isUnlimited: isUnlimited || parsedLimit === null,
    description: (raw.description || '').trim(),
    order: typeof raw.order === 'number' ? raw.order : 50,
    isDefault: Boolean(raw.isDefault),
    createdAt: raw.createdAt || new Date().toISOString(),
    updatedAt: raw.updatedAt || new Date().toISOString(),
  };
}

function readCachedLeaveCategories(): LeaveCategory[] {
  try {
    const raw = localStorage.getItem(LOCAL_CACHE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return sortLeaveCategories(
          parsed
            .filter((item) => item && typeof item.id === 'string' && typeof item.name === 'string')
            .map((item) => normalizeLeaveCategory(item))
        );
      }
    }
  } catch {
    // ignore storage errors
  }
  return sortLeaveCategories(DEFAULT_LEAVE_CATEGORIES);
}

function writeCachedLeaveCategories(categories: LeaveCategory[]): void {
  try {
    localStorage.setItem(LOCAL_CACHE_KEY, JSON.stringify(categories));
  } catch {
    // ignore storage errors
  }
}

export function slugifyLeaveCategoryId(name: string): string {
  const base = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return base || `leave_${Date.now()}`;
}

/**
 * Ensure initial defaults exist in Firestore once when collection is empty
 * so Admins can edit or delete any category persistently across sessions.
 */
async function ensureInitialSeededIfNeeded(): Promise<void> {
  try {
    if (localStorage.getItem(INITIALIZED_MARKER_KEY) === 'true') return;
    const snap = await getDocs(collection(db, LEAVE_CATEGORIES_COLLECTION));
    if (!snap.empty) {
      localStorage.setItem(INITIALIZED_MARKER_KEY, 'true');
      return;
    }
    const batch = writeBatch(db);
    const nowIso = new Date().toISOString();
    DEFAULT_LEAVE_CATEGORIES.forEach((cat) => {
      const fullCat = normalizeLeaveCategory({
        ...cat,
        createdAt: nowIso,
        updatedAt: nowIso,
      });
      batch.set(doc(db, LEAVE_CATEGORIES_COLLECTION, fullCat.id), sanitizeFirestoreData(fullCat));
    });
    await batch.commit();
    localStorage.setItem(INITIALIZED_MARKER_KEY, 'true');
    writeCachedLeaveCategories(DEFAULT_LEAVE_CATEGORIES);
  } catch (err) {
    console.warn('Could not auto-seed default leave categories:', err);
  }
}

/**
 * Subscribe to real-time Leave Categories from Firestore.
 */
export function subscribeToLeaveCategories(
  onUpdate: (categories: LeaveCategory[]) => void
): () => void {
  onUpdate(readCachedLeaveCategories());

  let unsubscribed = false;
  try {
    const q = query(collection(db, LEAVE_CATEGORIES_COLLECTION), orderBy('order', 'asc'));
    const unsub = onSnapshot(
      q,
      (snapshot) => {
        if (unsubscribed) return;
        if (snapshot.empty) {
          const wasSeededBefore = localStorage.getItem(INITIALIZED_MARKER_KEY) === 'true';
          if (!wasSeededBefore) {
            void ensureInitialSeededIfNeeded();
            onUpdate(sortLeaveCategories(DEFAULT_LEAVE_CATEGORIES));
          } else {
            writeCachedLeaveCategories([]);
            onUpdate([]);
          }
          return;
        }
        localStorage.setItem(INITIALIZED_MARKER_KEY, 'true');
        const list: LeaveCategory[] = [];
        snapshot.forEach((docSnap) => {
          list.push(normalizeLeaveCategory({ ...(docSnap.data() as LeaveCategory), id: docSnap.id }));
        });
        // One-time seed of Privilege Leave if collection existed before Privilege Leave was added
        const hasPrivilege = list.some(
          (c) => c.id === 'privilege_leave' || c.name.toLowerCase().includes('privilege')
        );
        if (!hasPrivilege && localStorage.getItem(PRIVILEGE_MIGRATION_MARKER_KEY) !== 'true') {
          localStorage.setItem(PRIVILEGE_MIGRATION_MARKER_KEY, 'true');
          const privDef = DEFAULT_LEAVE_CATEGORIES.find((c) => c.id === 'privilege_leave');
          if (privDef) {
            const nowIso = new Date().toISOString();
            const fullPriv = normalizeLeaveCategory({ ...privDef, createdAt: nowIso, updatedAt: nowIso });
            setDoc(doc(db, LEAVE_CATEGORIES_COLLECTION, fullPriv.id), sanitizeFirestoreData(fullPriv)).catch(() => {});
            list.push(fullPriv);
          }
        } else {
          localStorage.setItem(PRIVILEGE_MIGRATION_MARKER_KEY, 'true');
        }
        const sorted = sortLeaveCategories(list);
        writeCachedLeaveCategories(sorted);
        onUpdate(sorted);
      },
      (error) => {
        console.warn('Could not subscribe to leaveCategories, using cached list:', error);
        onUpdate(readCachedLeaveCategories());
      }
    );
    return () => {
      unsubscribed = true;
      unsub();
    };
  } catch (err) {
    console.warn('Leave categories subscription fallback:', err);
    onUpdate(readCachedLeaveCategories());
    return () => {};
  }
}

export async function saveLeaveCategory(
  input: Omit<LeaveCategory, 'id'> & { id?: string }
): Promise<LeaveCategory> {
  await ensureInitialSeededIfNeeded();

  const cleanName = input.name.trim();
  const id = input.id || slugifyLeaveCategoryId(cleanName);
  const nowIso = new Date().toISOString();

  const fullCategory = normalizeLeaveCategory({
    ...input,
    id,
    name: cleanName,
    shortName: input.shortName?.trim() || cleanName,
    createdAt: input.createdAt || nowIso,
    updatedAt: nowIso,
  });

  const current = readCachedLeaveCategories();
  const exists = current.some((c) => c.id === id);
  const next = exists
    ? current.map((c) => (c.id === id ? fullCategory : c))
    : [...current, fullCategory];
  writeCachedLeaveCategories(sortLeaveCategories(next));
  localStorage.setItem(INITIALIZED_MARKER_KEY, 'true');

  await setDoc(
    doc(db, LEAVE_CATEGORIES_COLLECTION, id),
    sanitizeFirestoreData(fullCategory)
  );
  return fullCategory;
}

export async function deleteLeaveCategory(id: string): Promise<void> {
  await ensureInitialSeededIfNeeded();
  const current = readCachedLeaveCategories().filter((c) => c.id !== id);
  writeCachedLeaveCategories(current);
  localStorage.setItem(INITIALIZED_MARKER_KEY, 'true');
  await deleteDoc(doc(db, LEAVE_CATEGORIES_COLLECTION, id));
}

/**
 * Subscribe to all past & draft claims belonging to a user across Firestore + localStorage.
 */
export function subscribeToUserClaims(
  uid: string | undefined,
  employeeNumber: string | undefined,
  onUpdate: (claims: ClaimRecord[]) => void
): () => void {
  const cleanUid = (uid || '').trim();
  const cleanPf = (employeeNumber || '').trim();
  const upperPf = cleanPf.toUpperCase();

  const uidClaims = new Map<string, ClaimRecord>();
  const pfClaims = new Map<string, ClaimRecord>();

  const emitMerged = () => {
    const merged = new Map<string, ClaimRecord>();
    const localList = getClaims(cleanUid || undefined);
    localList.forEach((c) => {
      if (
        c?.id &&
        ((cleanUid && c.userId === cleanUid) ||
          (upperPf && (c.employeeNumber || '').toUpperCase().trim() === upperPf))
      ) {
        merged.set(c.id, c);
      }
    });
    uidClaims.forEach((c, id) => merged.set(id, c));
    pfClaims.forEach((c, id) => {
      if (!merged.has(id)) merged.set(id, c);
    });
    const list = Array.from(merged.values()).sort(
      (a, b) => new Date(b.updatedAt || b.createdAt || 0).getTime() - new Date(a.updatedAt || a.createdAt || 0).getTime()
    );
    onUpdate(list);
  };

  emitMerged();

  const unsubs: Array<() => void> = [];

  if (cleanUid) {
    try {
      const qUid = query(collection(db, 'claims'), where('userId', '==', cleanUid));
      unsubs.push(
        onSnapshot(
          qUid,
          (snap) => {
            uidClaims.clear();
            snap.forEach((d) => {
              uidClaims.set(d.id, { ...(d.data() as ClaimRecord), id: d.id });
            });
            emitMerged();
          },
          (err) => {
            console.warn('Could not subscribe to user claims by uid:', err);
          }
        )
      );
    } catch (err) {
      console.warn('User claims subscription fallback:', err);
    }
  }

  if (upperPf) {
    try {
      const qPf = query(collection(db, 'claims'), where('employeeNumber', '==', upperPf));
      unsubs.push(
        onSnapshot(
          qPf,
          (snap) => {
            pfClaims.clear();
            snap.forEach((d) => {
              pfClaims.set(d.id, { ...(d.data() as ClaimRecord), id: d.id });
            });
            emitMerged();
          },
          (err) => {
            console.warn('Could not subscribe to user claims by PF:', err);
          }
        )
      );
    } catch (err) {
      console.warn('PF claims subscription fallback:', err);
    }
  }

  return () => {
    unsubs.forEach((fn) => fn());
  };
}

/**
 * Matches a row's leaveType label against configured LeaveCategory definitions.
 */
export function matchLeaveCategory(
  leaveType: string | undefined,
  categories: LeaveCategory[]
): LeaveCategory | null {
  if (categories.length === 0) return null;
  const key = (leaveType || '').trim().toLowerCase();
  if (!key) {
    return (
      categories.find((c) => c.id === 'full_day') ||
      categories[0]
    );
  }
  const exact = categories.find(
    (c) =>
      c.name.toLowerCase() === key ||
      (c.shortName || '').toLowerCase() === key ||
      c.id.toLowerCase() === key
  );
  if (exact) return exact;

  // Partial / alias matching (e.g. 'Annual' -> 'Annual Leave')
  const fuzzy = categories.find(
    (c) =>
      c.name.toLowerCase().includes(key) ||
      key.includes(c.name.toLowerCase()) ||
      ((c.shortName || '').length > 2 && key.includes((c.shortName || '').toLowerCase()))
  );
  return fuzzy || null;
}

const CLAIM_STATUS_WEIGHT: Record<ClaimRecord['status'], number> = {
  completed: 5,
  approved: 4,
  submitted: 3,
  draft: 1,
  rejected: 0,
};

/**
 * Resolves the authoritative OvertimeRow per YYYY-MM-DD date across user's claims,
 * preferring submitted/approved claims over drafts, and newest updatedAt on ties.
 */
export function buildAuthoritativeDateMap(
  claims: ClaimRecord[],
  yearFilter?: number
): Map<string, { claim: ClaimRecord; row: OvertimeRow; isClaimedRow: boolean }> {
  const dateMap = new Map<
    string,
    { claim: ClaimRecord; row: OvertimeRow; isClaimedRow: boolean; weight: number; ts: number }
  >();

  for (const claim of claims) {
    if (!claim || claim.status === 'rejected') continue;
    const weight = CLAIM_STATUS_WEIGHT[claim.status] ?? 1;
    const ts = new Date(claim.updatedAt || claim.createdAt || 0).getTime() || 0;

    const isRowClaimable = (r: OvertimeRow): boolean => {
      if (!r || r.isLeave || r.halfDaySession) return false;
      const mins = r.totalMinutes || 0;
      if (claim.claimType === 'OP') {
        const isLegacyOp =
          r.opAmount === undefined &&
          mins === 0 &&
          (r.daysPaymentAmount || 0) > 0;
        return mins >= 15 || isLegacyOp;
      }
      const specialHoursStr = (r.specialAssignmentHours || '').trim();
      const hasSpecialHours =
        specialHoursStr !== '' &&
        specialHoursStr !== '0' &&
        specialHoursStr !== '00:00';
      const hasQualifiedDaysPay =
        Boolean(r.isDaysPayment && (r.totalWorkMinutes || 0) >= 360) ||
        (r.daysPaymentAmount || 0) > 0;
      const hasHolidayOverrideWork =
        Boolean(r.isHolidayOverride && (r.totalWorkMinutes || 0) >= 15);
      return mins >= 15 || hasSpecialHours || hasQualifiedDaysPay || hasHolidayOverrideWork;
    };

    const claimedDateSet = new Set<string>();
    if (Array.isArray(claim.rows)) {
      claim.rows.forEach((cr) => {
        const ds = (cr?.date || '').trim();
        if (!ds || cr.isLeave) return;
        if (isRowClaimable(cr)) claimedDateSet.add(ds);
      });
    }

    // Merge snapshot rows first, then claim.rows so primary claimed rows override snapshots on the same date
    const combinedRows: OvertimeRow[] = [
      ...(Array.isArray(claim.timesheetSnapshotRows) ? claim.timesheetSnapshotRows : []),
      ...(Array.isArray(claim.rows) ? claim.rows : []),
    ];

    for (const row of combinedRows) {
      const dateStr = (row?.date || '').trim();
      if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) continue;
      if (yearFilter !== undefined && Number(dateStr.slice(0, 4)) !== yearFilter) continue;

      const rowIsClaimed =
        !row.isLeave && (claimedDateSet.has(dateStr) || isRowClaimable(row));

      const incomingHasData =
        rowIsClaimed ||
        Boolean(row.isLeave) ||
        Boolean(row.halfDaySession) ||
        (row.totalMinutes || 0) > 0 ||
        (row.totalWorkMinutes || 0) > 0 ||
        (row.opAmount || 0) > 0 ||
        (row.daysPaymentAmount || 0) > 0 ||
        Boolean(row.endTime?.trim());

      // Ignore empty untouched rows so they don't overwrite blank/meaningful entries unnecessarily
      if (!incomingHasData) continue;

      const existing = dateMap.get(dateStr);
      if (!existing) {
        dateMap.set(dateStr, { claim, row, isClaimedRow: rowIsClaimed, weight, ts });
        continue;
      }

      if (weight > existing.weight) {
        dateMap.set(dateStr, { claim, row, isClaimedRow: rowIsClaimed, weight, ts });
      } else if (weight === existing.weight) {
        if (rowIsClaimed && !existing.isClaimedRow) {
          dateMap.set(dateStr, { claim, row, isClaimedRow: rowIsClaimed, weight, ts });
        } else if (rowIsClaimed === existing.isClaimedRow && ts >= existing.ts) {
          dateMap.set(dateStr, { claim, row, isClaimedRow: rowIsClaimed, weight, ts });
        }
      }
    }
  }

  const cleanMap = new Map<string, { claim: ClaimRecord; row: OvertimeRow; isClaimedRow: boolean }>();
  dateMap.forEach((v, k) => cleanMap.set(k, { claim: v.claim, row: v.row, isClaimedRow: v.isClaimedRow }));
  return cleanMap;
}

/**
 * Resolves the effective annual limit & unlimited flag for a category after applying
 * any RoleRate "Different than Usual" overrides.
 */
export function resolveEffectiveLeaveQuota(
  category: LeaveCategory,
  roleRate?: RoleRate | null
): { isUnlimited: boolean; totalAllowed: number | null; isRoleCustom: boolean } {
  if (roleRate?.isLeaveOverrideEnabled && roleRate.leaveOverrides && roleRate.leaveOverrides[category.id]) {
    const ov = roleRate.leaveOverrides[category.id];
    const isUnlimited = Boolean(ov.isUnlimited || ov.annualLimit === null || ov.annualLimit === undefined);
    const totalAllowed = isUnlimited
      ? null
      : Math.round(Math.max(0, Number(ov.annualLimit) || 0) * 100) / 100;
    return { isUnlimited, totalAllowed, isRoleCustom: true };
  }
  const isUnlimited = Boolean(category.isUnlimited || category.annualLimit === null);
  const totalAllowed = isUnlimited
    ? null
    : Math.round(Math.max(0, Number(category.annualLimit) || 0) * 100) / 100;
  return { isUnlimited, totalAllowed, isRoleCustom: false };
}

/**
 * Determines whether a date is a working day eligible for leave deduction
 * (Mon–Fri excluding weekends and public/bank holidays).
 */
export function isWorkingDayForLeave(
  dateStr: string,
  row?: Partial<OvertimeRow> | null,
  holidayDates?: Set<string>
): boolean {
  const cleanDate = (dateStr || '').trim();
  if (!cleanDate) return true;
  const dow = (row?.dayOfWeek || getDayOfWeek(cleanDate)).trim();
  if (dow === 'Sat' || dow === 'Sun' || isWeekendDay(cleanDate)) {
    return false;
  }
  if (row?.holidayUnmarkedByUser) {
    return true;
  }
  const effectiveHolidays =
    holidayDates && holidayDates.size > 0 ? holidayDates : DEFAULT_HOLIDAY_DATE_SET;
  if (effectiveHolidays.has(cleanDate)) {
    return false;
  }
  if (!row?.isLeave && (row?.isHoliday || row?.holidayMarkedByUser)) {
    return false;
  }
  return true;
}

/**
 * Computes Total, Used, and Balance leaves per category for a user in a given year.
 * Accepts optional liveRowsOverlay (from an open ClaimEditor draft), matched RoleRate
 * ("Different than Usual" overrides), and holidayDates Set.
 * Leaves on weekends or holidays are ignored (never deducted).
 * Deducts 1.0 for full leaves and 0.5 for Half Day sessions, clamped to >= 0.
 */
export function computeUserLeaveBalances(
  claims: ClaimRecord[],
  categories: LeaveCategory[],
  year: number,
  liveRowsOverlay?: OvertimeRow[],
  roleRate?: RoleRate | null,
  holidayDates?: Set<string>
): LeaveBalanceItem[] {
  const dateMap = buildAuthoritativeDateMap(claims, year);

  // If currently editing rows for the same year, reflect latest in-progress edits on top
  if (Array.isArray(liveRowsOverlay)) {
    for (const row of liveRowsOverlay) {
      const dateStr = (row?.date || '').trim();
      if (!dateStr || Number(dateStr.slice(0, 4)) !== year) continue;
      const existing = dateMap.get(dateStr);
      if (existing) {
        dateMap.set(dateStr, { claim: existing.claim, row, isClaimedRow: existing.isClaimedRow });
      } else if (row.isLeave || row.halfDaySession) {
        dateMap.set(dateStr, {
          claim: {
            id: 'live',
            userId: '',
            claimNumber: 'Current Draft',
            employeeName: '',
            employeeNumber: '',
            designation: '',
            branch: '',
            department: '',
            claimType: 'OT',
            month: '',
            year,
            claimDate: '',
            rows: [],
            totalMinutes: 0,
            totalHoursFormatted: '00:00',
            totalDecimalHours: 0,
            otDaysCount: 0,
            status: 'draft',
            createdAt: '',
            updatedAt: '',
          },
          row,
          isClaimedRow: false,
        });
      }
    }
  }

  const usedByCatId = new Map<string, number>();
  dateMap.forEach(({ row }, dateStr) => {
    if (!row) return;
    // Leaves apply strictly to working days — never deduct on weekends or holidays
    if (!isWorkingDayForLeave(dateStr, row, holidayDates)) return;

    if (row.isLeave) {
      if (!(row.leaveType || '').trim()) return;
      const matched = matchLeaveCategory(row.leaveType, categories);
      if (!matched) return;
      const deduction = matched.id === 'half_day' || (row.leaveType || '').toLowerCase().includes('half') ? 0.5 : 1;
      usedByCatId.set(matched.id, Math.round(((usedByCatId.get(matched.id) || 0) + deduction) * 100) / 100);
      return;
    }
    if (row.halfDaySession && row.halfDayLeaveType) {
      const matched = matchLeaveCategory(row.halfDayLeaveType, categories);
      if (!matched) return;
      usedByCatId.set(matched.id, Math.round(((usedByCatId.get(matched.id) || 0) + 0.5) * 100) / 100);
    }
  });

  return sortLeaveCategories(categories).map((cat) => {
    const used = Math.round((usedByCatId.get(cat.id) || 0) * 100) / 100;
    const { isUnlimited, totalAllowed, isRoleCustom } = resolveEffectiveLeaveQuota(cat, roleRate);
    const balance =
      isUnlimited || totalAllowed === null
        ? null
        : Math.max(0, Math.round((totalAllowed - used) * 100) / 100);

    return {
      categoryId: cat.id,
      categoryName: cat.name,
      isUnlimited,
      totalAllowed,
      used,
      balance,
      year,
      isRoleCustom,
    };
  });
}

export interface UsedLeaveDetailEntry {
  date: string;
  dayOfWeek: string;
  categoryId: string;
  categoryName: string;
  rawLeaveType: string;
  kind: 'full' | 'half_day_category' | 'half_first' | 'half_second';
  kindLabel: string;
  deduction: number;
  halfDayTrigger?: 'time' | 'quota_exceeded';
  startTime: string;
  endTime: string;
  note: string;
  claimId: string;
  claimNumber: string;
  claimMonth: string;
  claimYear: number;
  claimStatus: ClaimRecord['status'];
  claimType: ClaimRecord['claimType'];
  updatedAt: string;
}

/**
 * Returns every working-day used leave record for a user in a given year,
 * using the exact same authoritative date resolution and category matching
 * rules as computeUserLeaveBalances so detail totals always equal balance.used.
 */
export function getUserUsedLeaveEntries(
  claims: ClaimRecord[],
  categories: LeaveCategory[],
  year: number,
  holidayDates?: Set<string>
): UsedLeaveDetailEntry[] {
  const dateMap = buildAuthoritativeDateMap(claims, year);
  const entries: UsedLeaveDetailEntry[] = [];

  dateMap.forEach(({ claim, row }, dateStr) => {
    if (!row) return;
    if (!isWorkingDayForLeave(dateStr, row, holidayDates)) return;

    const dow = (row.dayOfWeek || getDayOfWeek(dateStr)).trim();

    if (row.isLeave) {
      const rawType = (row.leaveType || '').trim();
      if (!rawType) return;
      const matched = matchLeaveCategory(rawType, categories);
      if (!matched) return;
      const isHalfCat = matched.id === 'half_day' || rawType.toLowerCase().includes('half');
      entries.push({
        date: dateStr,
        dayOfWeek: dow,
        categoryId: matched.id,
        categoryName: matched.name,
        rawLeaveType: rawType,
        kind: isHalfCat ? 'half_day_category' : 'full',
        kindLabel: isHalfCat ? 'Half Day' : 'Full Day',
        deduction: isHalfCat ? 0.5 : 1,
        startTime: '',
        endTime: '',
        note: (row.reason || '').trim(),
        claimId: claim.id,
        claimNumber: claim.claimNumber || '',
        claimMonth: claim.month || '',
        claimYear: claim.year || year,
        claimStatus: claim.status,
        claimType: claim.claimType || 'OT',
        updatedAt: claim.updatedAt || claim.createdAt || '',
      });
      return;
    }

    if (row.halfDaySession && row.halfDayLeaveType) {
      const rawType = row.halfDayLeaveType.trim();
      if (!rawType) return;
      const matched = matchLeaveCategory(rawType, categories);
      if (!matched) return;
      const isFirst = row.halfDaySession === 'first';
      entries.push({
        date: dateStr,
        dayOfWeek: dow,
        categoryId: matched.id,
        categoryName: matched.name,
        rawLeaveType: rawType,
        kind: isFirst ? 'half_first' : 'half_second',
        kindLabel: isFirst ? '1st Half Day' : '2nd Half Day',
        deduction: 0.5,
        halfDayTrigger: row.halfDayReason,
        startTime: (row.startTime || '').trim(),
        endTime: (row.endTime || '').trim(),
        note: (row.reason || '').trim(),
        claimId: claim.id,
        claimNumber: claim.claimNumber || '',
        claimMonth: claim.month || '',
        claimYear: claim.year || year,
        claimStatus: claim.status,
        claimType: claim.claimType || 'OT',
        updatedAt: claim.updatedAt || claim.createdAt || '',
      });
    }
  });

  return entries.sort((a, b) => b.date.localeCompare(a.date));
}

