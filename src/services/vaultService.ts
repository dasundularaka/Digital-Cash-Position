import { initializeApp, deleteApp } from 'firebase/app';
import {
  getAuth,
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signOut,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import { auth, db, firebaseConfig, getProjectFirestore } from '../firebase/config';
import { handleFirestoreError, OperationType } from '../firebase/errors';
import {
  BranchPeriodReportData,
  DailyBalanceRecord,
  DenominationCounts,
  ExtensionBranchBalance,
  FourBookCounts,
  MovementDirection,
  ReportBranchScope,
  TellerCashBag,
  TransactionCategory,
  TransactionCategoryDirection,
  VaultAuditLog,
  VaultBookType,
  VaultBranch,
  VaultMovement,
  VaultMovementBookType,
  VaultOpeningBalance,
  VaultRole,
  VaultUserProfile,
} from '../types/vault';
import {
  calculateBookTotalLkr,
  calculateFourBooksTotalLkr,
  createEmptyFourBookCounts,
  DEFAULT_TRANSACTION_CATEGORIES,
  generateVerificationHash,
  getBookMeta,
  getMovementBookShortLabel,
  getRoleLabel,
  getTodayDateStr,
  normalizeDenominationCounts,
  normalizeFourBookCounts,
  normalizeTellerNumber,
  VAULT_BOOKS,
} from '../utils/vaultMath';
import { sanitizeFirestoreData } from '../utils/firestoreUtils';
import { showIslandError, showIslandSuccess, showIslandWarning } from '../utils/dynamicIslandBus';

export const SYSTEM_OWNER_EMAIL = 'dasundularaka@gmail.com';

export function isActorSuperAdmin(actor: VaultUserProfile): boolean {
  return (
    (actor.actualRole || actor.role) === 'SUPER_ADMIN' ||
    actor.email.toLowerCase().trim() === SYSTEM_OWNER_EMAIL
  );
}

export function formatFirebaseActionError(
  error: unknown,
  fallback: string,
  contextLabel?: string
): string {
  const raw = error instanceof Error ? error.message : String(error || '');
  const lower = raw.toLowerCase();
  if (lower.includes('operation-not-allowed')) {
    return 'Email/Password sign-in is disabled in Firebase Console. Enable Email/Password under Authentication -> Sign-in method.';
  }
  if (lower.includes('email-already-in-use')) {
    return 'This email already exists in Firebase Authentication (shared across databases in this project). Enter their existing password, paste their Auth UID, or use "Link Existing Auth User (No Password)".';
  }
  if (lower.includes('wrong-password') || lower.includes('invalid-credential')) {
    return 'Password did not match the existing Firebase Auth account for this email. Use "Link Existing Auth User" to grant access without resetting their password, or sync from the other database.';
  }
  if (lower.includes('weak-password')) {
    return 'Password must be at least 6 characters long.';
  }
  if (lower.includes('permission-denied') || lower.includes('missing or insufficient permissions')) {
    const prefix = contextLabel ? `${contextLabel}: ` : '';
    return `${prefix}Security Rule Rejection: Your role, branch assignment, or day-lock status does not permit this operation.`;
  }
  if (lower.includes('unavailable') || lower.includes('offline') || lower.includes('network')) {
    return 'Network unavailable. Please verify your internet connection and retry.';
  }
  if (lower.includes('quota') || lower.includes('resource-exhausted')) {
    return 'Database daily quota reached. Please try again later.';
  }
  return raw || fallback;
}

export function extractReadableFirebaseError(
  error: unknown,
  fallback: string,
  contextLabel?: string
): string {
  const raw = error instanceof Error ? error.message : String(error || '');
  if (raw.startsWith('{')) {
    try {
      const parsed = JSON.parse(raw) as { error?: string; path?: string };
      if (parsed && typeof parsed.error === 'string') {
        const formatted = formatFirebaseActionError(parsed.error, fallback, contextLabel);
        return parsed.path && formatted.includes('Security Rule Rejection')
          ? `${formatted} (Path: ${parsed.path})`
          : formatted;
      }
    } catch {
      // fall through
    }
  }
  return formatFirebaseActionError(error, fallback, contextLabel);
}

export function sanitizeVaultRole(role?: string | null): VaultRole {
  const r = String(role || '').trim();
  const rl = r.toLowerCase();
  if (
    r === 'SUPER_ADMIN' ||
    rl === 'super_admin' ||
    rl === 'super admin' ||
    rl === 'superadmin'
  ) {
    return 'SUPER_ADMIN';
  }
  if (r === 'ADMIN' || rl === 'admin') {
    return 'ADMIN';
  }
  if (
    r === 'MANAGER' ||
    rl === 'manager' ||
    r === 'BRANCH_MANAGER' ||
    rl === 'branch_manager' ||
    rl === 'branch manager' ||
    r === 'CHECKER' ||
    rl === 'checker'
  ) {
    return 'MANAGER';
  }
  if (r === 'SUPERVISOR' || rl === 'supervisor') {
    return 'SUPERVISOR';
  }
  return 'USER';
}

export function makePreProvisionedUserDocId(email: string): string {
  const clean = email.trim().toLowerCase().replace(/[^a-z0-9]/g, '_');
  return `pre_${clean}`;
}

function makeDocId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${Date.now()}_${rand}`;
}

export function normalizeBranchCode(raw?: string | null): string {
  return String(raw || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '-');
}

export function mapRawUserToVaultProfile(
  docId: string,
  raw: Record<string, any>,
  branches: VaultBranch[] = []
): VaultUserProfile {
  const email = String(raw.email || '').trim().toLowerCase();
  const fullName = String(raw.fullName || raw.name || email || 'Staff Member').trim();
  const employeeId = String(raw.employeeId || raw.employeeNumber || raw.pfNumber || '').trim();
  const rawBranchName = String(raw.branchName || raw.branch || '').trim();

  let branchCode = raw.branchCode ? normalizeBranchCode(raw.branchCode) : '';
  let branchName = rawBranchName;

  if (!branchCode && branches.length > 0) {
    const rawLower = rawBranchName.toLowerCase().trim();
    const matched = branches.find((b) => {
      const bNameLower = b.name.toLowerCase().trim();
      const bCodeLower = b.branchCode.toLowerCase().trim();
      return (
        (rawLower && (bNameLower === rawLower || bCodeLower === rawLower || rawLower.startsWith(`${bCodeLower} `))) ||
        (raw.branchId && b.id === String(raw.branchId))
      );
    });
    if (matched?.branchCode) {
      branchCode = normalizeBranchCode(matched.branchCode);
      branchName = matched.name;
    }
  }

  if (branchCode && !branchName && branches.length > 0) {
    const matchedByCode = branches.find((b) => b.branchCode === branchCode);
    if (matchedByCode) {
      branchName = matchedByCode.name;
    }
  }

  let role: VaultRole = 'USER';
  const rawRole = String(raw.role || '').trim();
  const rawRoleLower = rawRole.toLowerCase();

  if (
    email === SYSTEM_OWNER_EMAIL ||
    rawRole === 'SUPER_ADMIN' ||
    rawRoleLower === 'super_admin' ||
    rawRoleLower === 'super admin' ||
    rawRoleLower === 'superadmin'
  ) {
    role = 'SUPER_ADMIN';
  } else if (rawRole === 'ADMIN' || rawRoleLower === 'admin') {
    role = 'ADMIN';
  } else if (
    rawRole === 'MANAGER' ||
    rawRoleLower === 'manager' ||
    rawRole === 'BRANCH_MANAGER' ||
    rawRoleLower === 'branch_manager' ||
    rawRoleLower === 'branch manager' ||
    rawRole === 'CHECKER' ||
    rawRoleLower === 'checker'
  ) {
    role = 'MANAGER';
  } else if (rawRole === 'SUPERVISOR' || rawRoleLower === 'supervisor') {
    role = 'SUPERVISOR';
  } else if (
    rawRole === 'USER' ||
    rawRole === 'MAKER' ||
    rawRole === 'CHIEF_TELLER' ||
    rawRole === 'TELLER' ||
    rawRoleLower === 'user' ||
    rawRoleLower === 'maker' ||
    rawRoleLower === 'employee' ||
    rawRoleLower === 'staff' ||
    rawRoleLower === 'chief_teller' ||
    rawRoleLower === 'chief teller' ||
    rawRoleLower === 'teller'
  ) {
    role = 'USER';
  }

  return {
    uid: String(raw.uid || docId),
    docId,
    employeeId: employeeId || docId.slice(0, 12),
    fullName,
    email,
    branchCode,
    branchName: branchName || branchCode,
    role,
    active: raw.active !== false,
    themePreference: raw.themePreference,
    createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : undefined,
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : undefined,
    legacyRole: rawRole !== role ? rawRole : undefined,
    pendingLink: docId.startsWith('pre_'),
  };
}

export async function appendVaultAuditLog(params: {
  branchCode: string;
  date: string;
  action: string;
  actor: VaultUserProfile;
  targetType: string;
  targetId: string;
  summary: string;
  amountLkr?: number | null;
}): Promise<void> {
  const safeBranch = normalizeBranchCode(params.branchCode) || 'SYSTEM';
  const id = makeDocId('aud');
  const actualRole = sanitizeVaultRole(params.actor.actualRole || params.actor.role);
  const actedAsRole = sanitizeVaultRole(params.actor.role);

  const payload = sanitizeFirestoreData({
    id,
    branchCode: safeBranch.slice(0, 24),
    date: params.date || getTodayDateStr(),
    action: (params.action.trim() || 'ACTION').slice(0, 64),
    actorUid: params.actor.uid.slice(0, 128),
    actorName: ((params.actor.fullName || '').trim() || 'Staff Member').slice(0, 120),
    actorEmployeeId: ((params.actor.employeeId || '').trim() || 'STAFF').slice(0, 40),
    actorEmail: (params.actor.email || '').trim().slice(0, 160),
    actorRole: actualRole,
    actedAsRole,
    targetType: (params.targetType.trim() || 'record').slice(0, 40),
    targetId: (params.targetId.trim() || id).slice(0, 128),
    summary: (params.summary.trim() || 'Vault operation recorded').slice(0, 500),
    amountLkr: typeof params.amountLkr === 'number' ? params.amountLkr : null,
    createdAt: serverTimestamp(),
  });

  try {
    await setDoc(doc(db, 'audit_logs', id), payload);
  } catch (error) {
    console.warn('Audit log write note:', error);
  }
}

export async function fetchBranchesOnce(): Promise<VaultBranch[]> {
  try {
    const snap = await getDocs(query(collection(db, 'branches'), limit(200)));
    return snap.docs
      .map((d) => {
        const data = d.data() as Record<string, any>;
        const isExtension = Boolean(data.isExtension && data.parentBranchCode);
        return {
          id: d.id,
          docId: d.id,
          branchCode: normalizeBranchCode(data.branchCode || d.id),
          name: String(data.name || 'Unnamed Branch'),
          address: data.address ? String(data.address) : undefined,
          telephone: data.telephone ? String(data.telephone) : undefined,
          email: data.email ? String(data.email) : undefined,
          notes: data.notes ? String(data.notes) : undefined,
          active: data.active !== false,
          isExtension,
          parentBranchCode: isExtension ? normalizeBranchCode(data.parentBranchCode) : null,
          createdAt: typeof data.createdAt === 'string' ? data.createdAt : undefined,
          updatedAt: typeof data.updatedAt === 'string' ? data.updatedAt : undefined,
        } as VaultBranch;
      })
      .sort((a, b) => a.branchCode.localeCompare(b.branchCode, undefined, { numeric: true }));
  } catch {
    return [];
  }
}

export function subscribeToBranches(
  onData: (branches: VaultBranch[]) => void,
  onError?: (message: string) => void
): Unsubscribe {
  const q = query(collection(db, 'branches'), limit(200));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => {
          const data = d.data() as Record<string, any>;
          const isExtension = Boolean(data.isExtension && data.parentBranchCode);
          return {
            id: d.id,
            docId: d.id,
            branchCode: normalizeBranchCode(data.branchCode || d.id),
            name: String(data.name || 'Unnamed Branch'),
            address: data.address ? String(data.address) : undefined,
            telephone: data.telephone ? String(data.telephone) : undefined,
            email: data.email ? String(data.email) : undefined,
            notes: data.notes ? String(data.notes) : undefined,
            active: data.active !== false,
            isExtension,
            parentBranchCode: isExtension ? normalizeBranchCode(data.parentBranchCode) : null,
            createdAt: typeof data.createdAt === 'string' ? data.createdAt : undefined,
            updatedAt: typeof data.updatedAt === 'string' ? data.updatedAt : undefined,
          } as VaultBranch;
        })
        .sort((a, b) => a.branchCode.localeCompare(b.branchCode, undefined, { numeric: true }));
      onData(list);
    },
    (err) => {
      const msg = formatFirebaseActionError(err, 'Failed to sync branches.', 'Branch Directory');
      showIslandError(msg, 'Branch Sync Error');
      onError?.(msg);
    }
  );
}

export function subscribeToVaultUsers(
  branches: VaultBranch[],
  onData: (users: VaultUserProfile[]) => void,
  onError?: (message: string) => void
): Unsubscribe {
  const q = query(collection(db, 'users'), limit(300));
  return onSnapshot(
    q,
    (snap) => {
      const mapped = snap.docs.map((d) =>
        mapRawUserToVaultProfile(d.id, d.data() as Record<string, any>, branches)
      );
      // If both a pre-provisioned doc (`pre_...`) and a real Auth UID doc exist for the same email, prefer the linked UID doc
      const byEmail = new Map<string, VaultUserProfile>();
      const noEmail: VaultUserProfile[] = [];
      for (const u of mapped) {
        const key = u.email.trim().toLowerCase();
        if (!key) {
          noEmail.push(u);
          continue;
        }
        const existing = byEmail.get(key);
        if (!existing || (existing.pendingLink && !u.pendingLink)) {
          byEmail.set(key, u);
        }
      }
      const list = [...byEmail.values(), ...noEmail].sort((a, b) =>
        a.fullName.localeCompare(b.fullName)
      );
      onData(list);
    },
    (err) => {
      const msg = formatFirebaseActionError(err, 'Failed to load staff directory.', 'Staff Directory');
      onError?.(msg);
    }
  );
}

export function subscribeToBranchMovements(
  branchCode: string,
  date: string,
  onData: (movements: VaultMovement[]) => void,
  onError?: (message: string) => void
): Unsubscribe {
  if (!branchCode) {
    onData([]);
    return () => {};
  }
  const q = query(
    collection(db, 'vault_movements'),
    where('branchCode', '==', branchCode),
    where('date', '==', date),
    limit(250)
  );

  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs.map((d) => d.data() as VaultMovement);
      items.sort((a, b) => {
        const ta = (a.createdAt as any)?.seconds || 0;
        const tb = (b.createdAt as any)?.seconds || 0;
        return tb - ta;
      });
      onData(items);
    },
    (err) => {
      const msg = formatFirebaseActionError(err, 'Real-time movement listener failed.', 'Vault Movements');
      showIslandError(msg, 'Vault Sync Error');
      onError?.(msg);
    }
  );
}

export function subscribeToDailyBalance(
  branchCode: string,
  date: string,
  onData: (balance: DailyBalanceRecord | null) => void,
  onError?: (message: string) => void
): Unsubscribe {
  if (!branchCode) {
    onData(null);
    return () => {};
  }
  const balanceId = `${branchCode}_${date}`;
  return onSnapshot(
    doc(db, 'daily_balances', balanceId),
    (snap) => {
      if (!snap.exists()) {
        onData(null);
        return;
      }
      onData(snap.data() as DailyBalanceRecord);
    },
    (err) => {
      const msg = formatFirebaseActionError(err, 'Failed to sync daily balance record.', 'Daily EOD Balance');
      showIslandError(msg, 'EOD Sync Error');
      onError?.(msg);
    }
  );
}

export function subscribeToOpeningBalance(
  branchCode: string,
  onChange: () => void
): Unsubscribe {
  if (!branchCode) return () => {};
  return onSnapshot(
    doc(db, 'vault_openings', branchCode),
    () => {
      onChange();
    },
    () => {}
  );
}

export function subscribeToTellerCashBags(
  branchCode: string,
  onData: (bags: TellerCashBag[]) => void,
  onError?: (message: string) => void
): Unsubscribe {
  if (!branchCode) {
    onData([]);
    return () => {};
  }
  const q = query(
    collection(db, 'teller_cash_bags'),
    where('branchCode', '==', branchCode),
    limit(300)
  );
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs.map((d) => d.data() as TellerCashBag);
      onData(list);
    },
    (err) => {
      const msg = formatFirebaseActionError(
        err,
        'Failed to sync teller cash bags.',
        'Teller Cash Bags'
      );
      onError?.(msg);
    }
  );
}

export function subscribeToTransactionCategories(
  onData: (categories: TransactionCategory[]) => void,
  onError?: (message: string) => void
): Unsubscribe {
  const q = query(collection(db, 'transaction_categories'), limit(200));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => {
          const data = d.data() as Record<string, any>;
          return {
            id: String(data.id || d.id),
            name: String(data.name || ''),
            direction: (data.direction === 'ISSUED' || data.direction === 'LODGED' || data.direction === 'BOTH'
              ? data.direction
              : 'BOTH') as TransactionCategoryDirection,
            defaultRemark: String(data.defaultRemark || ''),
            active: data.active !== false,
            sortOrder: typeof data.sortOrder === 'number' ? data.sortOrder : null,
            createdByUid: data.createdByUid || null,
            createdByName: data.createdByName || null,
            createdAt: data.createdAt,
            updatedAt: data.updatedAt,
          } as TransactionCategory;
        })
        .sort((a, b) => {
          const ao = typeof a.sortOrder === 'number' ? a.sortOrder : 9999;
          const bo = typeof b.sortOrder === 'number' ? b.sortOrder : 9999;
          if (ao !== bo) return ao - bo;
          return a.name.localeCompare(b.name);
        });
      onData(list);
    },
    (err) => {
      const msg = formatFirebaseActionError(
        err,
        'Failed to load transaction categories.',
        'Transaction Categories'
      );
      onError?.(msg);
    }
  );
}

export function subscribeToBranchAuditLogs(
  branchCode: string,
  dateFilter: string | null,
  onData: (logs: VaultAuditLog[]) => void,
  onError?: (message: string) => void
): Unsubscribe {
  if (!branchCode) {
    onData([]);
    return () => {};
  }

  let q;
  if (branchCode === 'ALL') {
    q = dateFilter
      ? query(collection(db, 'audit_logs'), where('date', '==', dateFilter), limit(250))
      : query(collection(db, 'audit_logs'), limit(250));
  } else {
    const constraints = dateFilter
      ? [where('branchCode', '==', branchCode), where('date', '==', dateFilter), limit(200)]
      : [where('branchCode', '==', branchCode), limit(200)];
    q = query(collection(db, 'audit_logs'), ...constraints);
  }

  return onSnapshot(
    q,
    (snap) => {
      const logs = snap.docs.map((d) => d.data() as VaultAuditLog);
      logs.sort((a, b) => {
        const ta = (a.createdAt as any)?.seconds || 0;
        const tb = (b.createdAt as any)?.seconds || 0;
        return tb - ta;
      });
      onData(logs);
    },
    (err) => {
      const msg = formatFirebaseActionError(err, 'Failed to stream audit trail.', 'Audit Trail');
      onError?.(msg);
    }
  );
}

export async function fetchEffectiveOpeningBalance(
  branchCode: string,
  targetDate: string
): Promise<{
  books: FourBookCounts;
  sourceLabel: string;
  sourceDate?: string;
}> {
  if (!branchCode) {
    return {
      books: createEmptyFourBookCounts(),
      sourceLabel: 'Select or create a branch to view opening vault stock',
    };
  }

  try {
    const closedSnap = await getDocs(
      query(
        collection(db, 'daily_balances'),
        where('branchCode', '==', branchCode),
        where('status', '==', 'CLOSED'),
        where('date', '<', targetDate),
        orderBy('date', 'desc'),
        limit(1)
      )
    );

    if (!closedSnap.empty) {
      const prev = closedSnap.docs[0].data() as DailyBalanceRecord;
      return {
        books: normalizeFourBookCounts(prev.physicalCountBooks),
        sourceLabel: `Carried forward from closed EOD register (${prev.date})`,
        sourceDate: prev.date,
      };
    }
  } catch (err) {
    try {
      const branchClosed = await getDocs(
        query(
          collection(db, 'daily_balances'),
          where('branchCode', '==', branchCode),
          limit(100)
        )
      );
      const candidates = branchClosed.docs
        .map((d) => d.data() as DailyBalanceRecord)
        .filter((r) => r.status === 'CLOSED' && r.date < targetDate)
        .sort((a, b) => b.date.localeCompare(a.date));

      if (candidates.length > 0) {
        const prev = candidates[0];
        return {
          books: normalizeFourBookCounts(prev.physicalCountBooks),
          sourceLabel: `Carried forward from closed EOD register (${prev.date})`,
          sourceDate: prev.date,
        };
      }
    } catch {
      console.warn('Opening balance fallback query note:', err);
    }
  }

  try {
    const openingSnap = await getDoc(doc(db, 'vault_openings', branchCode));
    if (openingSnap.exists()) {
      const data = openingSnap.data() as VaultOpeningBalance;
      return {
        books: normalizeFourBookCounts(data.books),
        sourceLabel: `Baseline vault opening stock (effective ${data.effectiveDate})`,
        sourceDate: data.effectiveDate,
      };
    }
  } catch {
    // ignore
  }

  return {
    books: createEmptyFourBookCounts(),
    sourceLabel: 'No opening stock initialized yet for this branch',
  };
}

export async function saveBranchOpeningBalance(params: {
  branchCode: string;
  branchName: string;
  effectiveDate: string;
  books: FourBookCounts;
  actor: VaultUserProfile;
}): Promise<void> {
  const cleanBranchCode = normalizeBranchCode(params.branchCode).slice(0, 24);
  if (!cleanBranchCode || !/^[a-zA-Z0-9_-]{1,24}$/.test(cleanBranchCode)) {
    throw new Error('Select a valid branch before saving opening stock.');
  }
  const normalized = normalizeFourBookCounts(params.books);
  const totalLkr = calculateFourBooksTotalLkr(normalized);
  const path = `vault_openings/${cleanBranchCode}`;

  try {
    await setDoc(doc(db, 'vault_openings', cleanBranchCode), {
      branchCode: cleanBranchCode,
      branchName: ((params.branchName || '').trim() || cleanBranchCode).slice(0, 120),
      effectiveDate: params.effectiveDate,
      books: normalized,
      totalLkr,
      updatedByUid: params.actor.uid.slice(0, 128),
      updatedByName: ((params.actor.fullName || '').trim() || 'Staff Member').slice(0, 120),
      updatedAt: serverTimestamp(),
    });

    await appendVaultAuditLog({
      branchCode: cleanBranchCode,
      date: params.effectiveDate,
      action: 'OPENING_INITIALIZED',
      actor: params.actor,
      targetType: 'vault_opening',
      targetId: cleanBranchCode,
      summary: `Set baseline opening vault stock for ${cleanBranchCode} (as ${getRoleLabel(params.actor.role)})`,
      amountLkr: totalLkr,
    });

    showIslandSuccess('Opening vault stock saved successfully.', 'Opening Stock Updated');
  } catch (error) {
    showIslandError(formatFirebaseActionError(error, 'Failed to save opening stock.', 'Opening Stock'), 'Save Rejected');
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function saveTransactionCategory(params: {
  actor: VaultUserProfile;
  category: {
    id?: string;
    name: string;
    direction: TransactionCategoryDirection;
    defaultRemark: string;
    active?: boolean;
    sortOrder?: number | null;
  };
}): Promise<TransactionCategory> {
  if (!isActorSuperAdmin(params.actor)) {
    throw new Error('Only Super Admins can add or edit transaction categories.');
  }
  const cleanName = params.category.name.trim().slice(0, 80);
  if (!cleanName) {
    throw new Error('Category name is required.');
  }
  const cleanRemark = (params.category.defaultRemark || '').trim().slice(0, 500);
  const isEdit = Boolean(params.category.id);
  const id = params.category.id || makeDocId('cat');
  const sortOrder =
    typeof params.category.sortOrder === 'number' && Number.isFinite(params.category.sortOrder)
      ? Math.max(0, Math.min(10000, Math.floor(params.category.sortOrder)))
      : 100;

  try {
    if (isEdit) {
      await updateDoc(doc(db, 'transaction_categories', id), {
        name: cleanName,
        direction: params.category.direction,
        defaultRemark: cleanRemark,
        active: params.category.active !== false,
        sortOrder,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(doc(db, 'transaction_categories', id), {
        id,
        name: cleanName,
        direction: params.category.direction,
        defaultRemark: cleanRemark,
        active: params.category.active !== false,
        sortOrder,
        createdByUid: params.actor.uid.slice(0, 128),
        createdByName: ((params.actor.fullName || '').trim() || 'Super Admin').slice(0, 120),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    await appendVaultAuditLog({
      branchCode: params.actor.branchCode || 'SYSTEM',
      date: getTodayDateStr(),
      action: isEdit ? 'CATEGORY_UPDATED' : 'CATEGORY_CREATED',
      actor: params.actor,
      targetType: 'transaction_category',
      targetId: id,
      summary: `${isEdit ? 'Updated' : 'Added'} transaction category "${cleanName}" (${params.category.direction})`,
    });

    showIslandSuccess(
      `Transaction category "${cleanName}" ${isEdit ? 'updated' : 'added'}.`,
      isEdit ? 'Category Updated' : 'Category Added'
    );

    return {
      id,
      name: cleanName,
      direction: params.category.direction,
      defaultRemark: cleanRemark,
      active: params.category.active !== false,
      sortOrder,
    };
  } catch (error) {
    const msg = formatFirebaseActionError(
      error,
      'Failed to save transaction category.',
      'Transaction Category'
    );
    showIslandError(msg, 'Category Save Failed');
    throw new Error(msg);
  }
}

export async function deleteTransactionCategory(params: {
  actor: VaultUserProfile;
  category: TransactionCategory;
}): Promise<void> {
  if (!isActorSuperAdmin(params.actor)) {
    throw new Error('Only Super Admins can delete transaction categories.');
  }
  try {
    await deleteDoc(doc(db, 'transaction_categories', params.category.id));
    await appendVaultAuditLog({
      branchCode: params.actor.branchCode || 'SYSTEM',
      date: getTodayDateStr(),
      action: 'CATEGORY_DELETED',
      actor: params.actor,
      targetType: 'transaction_category',
      targetId: params.category.id,
      summary: `Deleted transaction category "${params.category.name}"`,
    });
    showIslandWarning(`Deleted category "${params.category.name}".`, 'Category Deleted');
  } catch (error) {
    const msg = formatFirebaseActionError(
      error,
      'Failed to delete transaction category.',
      'Delete Category'
    );
    showIslandError(msg, 'Delete Failed');
    throw new Error(msg);
  }
}

export async function seedDefaultTransactionCategories(params: {
  actor: VaultUserProfile;
  existingCategories: TransactionCategory[];
}): Promise<number> {
  if (!isActorSuperAdmin(params.actor)) {
    throw new Error('Only Super Admins can load default transaction categories.');
  }
  const existingNames = new Set(
    params.existingCategories.map((c) => c.name.trim().toLowerCase())
  );
  const missing = DEFAULT_TRANSACTION_CATEGORIES.filter(
    (c) => !existingNames.has(c.name.trim().toLowerCase())
  );
  if (missing.length === 0) return 0;

  try {
    const batch = writeBatch(db);
    for (const cat of missing) {
      batch.set(doc(db, 'transaction_categories', cat.id), {
        id: cat.id,
        name: cat.name,
        direction: cat.direction,
        defaultRemark: cat.defaultRemark,
        active: true,
        sortOrder: cat.sortOrder ?? 100,
        createdByUid: params.actor.uid.slice(0, 128),
        createdByName: ((params.actor.fullName || '').trim() || 'Super Admin').slice(0, 120),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
    showIslandSuccess(
      `Loaded ${missing.length} default transaction categor${missing.length === 1 ? 'y' : 'ies'}.`,
      'Default Categories Loaded'
    );
    return missing.length;
  } catch (error) {
    const msg = formatFirebaseActionError(
      error,
      'Failed to load default transaction categories.',
      'Load Defaults'
    );
    showIslandError(msg, 'Load Failed');
    throw new Error(msg);
  }
}

export async function createVaultMovement(params: {
  actor: VaultUserProfile;
  date: string;
  bookType?: VaultMovementBookType;
  books?: FourBookCounts;
  direction: MovementDirection;
  category: string;
  referenceNo: string;
  counterparty: string;
  remarks?: string;
  denominations?: DenominationCounts;
  onErrorDetail?: (message: string) => void;
}): Promise<VaultMovement> {
  const currentAuthUser = auth.currentUser;
  if (!currentAuthUser) {
    throw new Error('Your sign-in session expired. Please sign in again before submitting.');
  }
  if (currentAuthUser.uid !== params.actor.uid) {
    throw new Error('Active staff profile does not match your signed-in account. Please refresh and sign in again.');
  }

  const cleanDate = (params.date || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(cleanDate)) {
    throw new Error('Select a valid business date (YYYY-MM-DD) before submitting.');
  }

  let resolvedBookType: VaultMovementBookType = params.bookType || 'RUNNING_CASH';
  let resolvedBooks: FourBookCounts | undefined;
  let normalizedDenoms: DenominationCounts = {};
  let totalAmount = 0;

  if (params.books) {
    resolvedBooks = normalizeFourBookCounts(params.books);
    totalAmount = calculateFourBooksTotalLkr(resolvedBooks);
    const activeBooks = VAULT_BOOKS.filter(
      (b) => calculateBookTotalLkr(b.type, resolvedBooks![b.type]) > 0
    ).map((b) => b.type);
    if (activeBooks.length === 1) {
      resolvedBookType = activeBooks[0];
      normalizedDenoms = resolvedBooks[activeBooks[0]];
    } else {
      resolvedBookType = 'ALL';
      normalizedDenoms = {};
    }
  } else {
    const singleBook = (resolvedBookType === 'ALL' ? 'RUNNING_CASH' : resolvedBookType) as VaultBookType;
    resolvedBookType = singleBook;
    normalizedDenoms = normalizeDenominationCounts(singleBook, params.denominations);
    totalAmount = calculateBookTotalLkr(singleBook, normalizedDenoms);
  }

  const cleanBranchCode = normalizeBranchCode(params.actor.branchCode).slice(0, 24);
  if (!cleanBranchCode || !/^[a-zA-Z0-9_-]{1,24}$/.test(cleanBranchCode)) {
    throw new Error('Select a valid branch before submitting a vault cash movement.');
  }

  const cleanCategory = (params.category || '').trim().slice(0, 80);
  if (!cleanCategory) {
    throw new Error('Transaction Category is required.');
  }
  const cleanReferenceNo = (params.referenceNo || '').trim().slice(0, 64);
  if (!cleanReferenceNo) {
    throw new Error('Voucher / Reference No is required.');
  }
  const cleanCounterparty = (params.counterparty || '').trim().slice(0, 120);
  if (!cleanCounterparty) {
    throw new Error('Teller Number is required.');
  }

  if (totalAmount <= 0 || !Number.isFinite(totalAmount)) {
    throw new Error('Total movement amount must be greater than LKR 0.00.');
  }

  const id = makeDocId('mov');
  const cleanMakerRole = sanitizeVaultRole(params.actor.actualRole || params.actor.role);
  const cleanActedAsRole = sanitizeVaultRole(params.actor.role);

  const movement: VaultMovement = {
    id,
    branchCode: cleanBranchCode,
    branchName: ((params.actor.branchName || '').trim() || cleanBranchCode).slice(0, 120),
    date: cleanDate,
    bookType: resolvedBookType,
    ...(resolvedBooks ? { books: resolvedBooks } : {}),
    direction: params.direction,
    category: cleanCategory,
    referenceNo: cleanReferenceNo,
    counterparty: cleanCounterparty,
    remarks: (params.remarks || '').trim().slice(0, 500),
    denominations: normalizedDenoms,
    totalAmount,
    status: 'PENDING',
    makerUid: currentAuthUser.uid.slice(0, 128),
    makerName: ((params.actor.fullName || '').trim() || 'Staff Member').slice(0, 120),
    makerEmployeeId: ((params.actor.employeeId || '').trim() || 'STAFF').slice(0, 40),
    makerEmail: (currentAuthUser.email || params.actor.email || '').trim().slice(0, 160),
    makerRole: cleanMakerRole,
    actedAsRole: cleanActedAsRole,
    supervisorUid: null,
    supervisorName: null,
    supervisorEmployeeId: null,
    recommendedAt: null,
    checkerUid: null,
    checkerName: null,
    checkerEmployeeId: null,
    rejectedByRole: null,
    rejectionReason: null,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    reviewedAt: null,
  };

  const booksLabel = getMovementBookShortLabel(movement);

  try {
    await setDoc(doc(db, 'vault_movements', id), sanitizeFirestoreData(movement));
    await appendVaultAuditLog({
      branchCode: cleanBranchCode,
      date: cleanDate,
      action: 'MOVEMENT_SUBMITTED',
      actor: params.actor,
      targetType: 'vault_movement',
      targetId: id,
      summary: `${params.direction} ${booksLabel} (${cleanReferenceNo}) submitted`,
      amountLkr: totalAmount,
    });
    showIslandSuccess(
      `${params.direction} movement (${cleanReferenceNo}) submitted.`,
      'Movement Submitted'
    );
    return movement;
  } catch (error) {
    const baseMsg = formatFirebaseActionError(error, 'Failed to submit vault movement.', 'Record Movement');
    const isPerm = baseMsg.includes('Security Rule Rejection');
    let fullMsg = baseMsg;

    if (isPerm) {
      let userDocDiag = 'unknown';
      let dayDocDiag = 'unknown';
      let plainHint = '';
      try {
        const userSnap = await getDoc(doc(db, 'users', currentAuthUser.uid));
        if (!userSnap.exists()) {
          userDocDiag = 'MISSING';
        } else {
          const ud = userSnap.data() as Record<string, any>;
          userDocDiag = `role=${String(ud.role ?? 'MISSING')},active=${String(ud.active ?? 'MISSING')},branch=${String(ud.branchCode ?? 'NONE')}`;
          if (ud.active === false) {
            plainHint = ' Your staff profile is inactive (active: false) in the database.';
          }
        }
      } catch {
        userDocDiag = 'READ_DENIED';
      }

      try {
        const daySnap = await getDoc(doc(db, 'daily_balances', `${cleanBranchCode}_${cleanDate}`));
        if (!daySnap.exists()) {
          dayDocDiag = 'NONE';
        } else {
          const dd = daySnap.data() as Record<string, any>;
          const st = dd.status === undefined ? 'NO_STATUS_FIELD' : String(dd.status);
          dayDocDiag = st;
          if (st === 'CLOSED') {
            plainHint = ` Business date ${cleanDate} is already CLOSED for branch ${cleanBranchCode}.`;
          }
        }
      } catch {
        dayDocDiag = 'READ_DENIED';
      }

      const authEmail = (currentAuthUser.email || '').trim().toLowerCase();
      const verified = Boolean(currentAuthUser.emailVerified);
      if (!plainHint && !verified && authEmail === SYSTEM_OWNER_EMAIL) {
        plainHint = ' Your Email/Password session is unverified; sign in with Google if your user record is not yet set to SUPER_ADMIN.';
      }

      const payloadObj = sanitizeFirestoreData(movement) as Record<string, any>;
      const payloadKeys = Object.keys(payloadObj);
      const requiredKeys = [
        'id', 'branchCode', 'branchName', 'date', 'bookType', 'direction',
        'category', 'referenceNo', 'counterparty', 'denominations', 'totalAmount',
        'status', 'makerUid', 'makerName', 'makerEmployeeId', 'createdAt', 'updatedAt',
      ];
      const allowedKeys = new Set([
        'id', 'branchCode', 'branchName', 'date', 'bookType', 'books', 'direction',
        'category', 'referenceNo', 'counterparty', 'remarks', 'denominations', 'totalAmount',
        'status', 'makerUid', 'makerName', 'makerEmployeeId', 'makerEmail', 'makerRole', 'actedAsRole',
        'supervisorUid', 'supervisorName', 'supervisorEmployeeId', 'recommendedAt',
        'checkerUid', 'checkerName', 'checkerEmployeeId', 'rejectedByRole', 'rejectionReason',
        'createdAt', 'updatedAt', 'reviewedAt',
      ]);
      const validRoles = new Set(['USER', 'SUPERVISOR', 'MANAGER', 'ADMIN', 'SUPER_ADMIN']);
      const noteKeys = ['5000', '2000', '1000', '500', '100', '50', '20'];
      const coinKeys = ['20', '10', '5', '2', '1'];
      const sundryKeys = ['5000', '2000', '1000', '500', '100', '50', '20', '10', '5', '2', '1'];
      const bookKeySpec: Record<string, string[]> = {
        RUNNING_CASH: noteKeys,
        NEW_NOTES: noteKeys,
        COINS: coinKeys,
        SUNDRIES: sundryKeys,
      };
      const checkDenomMap = (label: string, m: unknown, allowed: string[], failures: string[]) => {
        if (!m || typeof m !== 'object' || Array.isArray(m)) {
          failures.push(`${label}:not_map`);
          return;
        }
        const rec = m as Record<string, unknown>;
        const extra = Object.keys(rec).filter((k) => !allowed.includes(k));
        if (extra.length > 0) failures.push(`${label}:extra(${extra.join(',')})`);
        for (const k of allowed) {
          const v = rec[k] ?? 0;
          if (typeof v !== 'number' || !Number.isInteger(v) || v < 0) {
            failures.push(`${label}.${k}:bad_int(${String(v)})`);
          }
        }
      };

      const ruleFailures: string[] = [];
      const missingReq = requiredKeys.filter((k) => !(k in payloadObj));
      const extraKeys = payloadKeys.filter((k) => !allowedKeys.has(k));
      if (missingReq.length > 0) ruleFailures.push(`missing(${missingReq.join(',')})`);
      if (extraKeys.length > 0) ruleFailures.push(`extra(${extraKeys.join(',')})`);
      if (typeof payloadObj.id !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(payloadObj.id)) ruleFailures.push('id');
      if (typeof payloadObj.branchCode !== 'string' || !/^[a-zA-Z0-9_-]{1,24}$/.test(payloadObj.branchCode)) ruleFailures.push('branchCode');
      if (typeof payloadObj.branchName !== 'string' || payloadObj.branchName.length < 1 || payloadObj.branchName.length > 120) ruleFailures.push('branchName');
      if (typeof payloadObj.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(payloadObj.date)) ruleFailures.push('date');
      if (!['RUNNING_CASH', 'NEW_NOTES', 'COINS', 'SUNDRIES', 'ALL'].includes(payloadObj.bookType)) ruleFailures.push('bookType');
      if (!['ISSUED', 'LODGED'].includes(payloadObj.direction)) ruleFailures.push('direction');
      if (typeof payloadObj.category !== 'string' || payloadObj.category.length < 1 || payloadObj.category.length > 80) ruleFailures.push('category');
      if (typeof payloadObj.referenceNo !== 'string' || payloadObj.referenceNo.length < 1 || payloadObj.referenceNo.length > 64) ruleFailures.push('referenceNo');
      if (typeof payloadObj.counterparty !== 'string' || payloadObj.counterparty.length < 1 || payloadObj.counterparty.length > 120) ruleFailures.push('counterparty');
      if (payloadObj.remarks !== null && payloadObj.remarks !== undefined && (typeof payloadObj.remarks !== 'string' || payloadObj.remarks.length > 500)) ruleFailures.push('remarks');
      if (payloadObj.bookType === 'ALL') {
        if (!payloadObj.books || typeof payloadObj.books !== 'object') {
          ruleFailures.push('books:missing');
        } else {
          const bKeys = Object.keys(payloadObj.books);
          const reqB = ['RUNNING_CASH', 'NEW_NOTES', 'COINS', 'SUNDRIES'];
          if (bKeys.length !== 4 || reqB.some((k) => !bKeys.includes(k))) {
            ruleFailures.push(`books:keys(${bKeys.join(',')})`);
          } else {
            for (const bk of reqB) {
              checkDenomMap(`books.${bk}`, payloadObj.books[bk], bookKeySpec[bk], ruleFailures);
            }
          }
        }
        if (!payloadObj.denominations || typeof payloadObj.denominations !== 'object' || Object.keys(payloadObj.denominations).length !== 0) {
          ruleFailures.push(`denominations:expected_empty(${Object.keys(payloadObj.denominations || {}).join(',')})`);
        }
      } else {
        checkDenomMap(`denominations`, payloadObj.denominations, bookKeySpec[payloadObj.bookType] || [], ruleFailures);
        if (payloadObj.books !== undefined && payloadObj.books !== null) {
          for (const bk of ['RUNNING_CASH', 'NEW_NOTES', 'COINS', 'SUNDRIES']) {
            checkDenomMap(`books.${bk}`, payloadObj.books[bk], bookKeySpec[bk], ruleFailures);
          }
        }
      }
      if (typeof payloadObj.totalAmount !== 'number' || !Number.isFinite(payloadObj.totalAmount) || payloadObj.totalAmount <= 0) ruleFailures.push('totalAmount');
      if (payloadObj.status !== 'PENDING') ruleFailures.push('status');
      if (payloadObj.makerUid !== currentAuthUser.uid || typeof payloadObj.makerUid !== 'string' || payloadObj.makerUid.length < 1 || payloadObj.makerUid.length > 128) ruleFailures.push('makerUid');
      if (typeof payloadObj.makerName !== 'string' || payloadObj.makerName.length < 1 || payloadObj.makerName.length > 120) ruleFailures.push('makerName');
      if (typeof payloadObj.makerEmployeeId !== 'string' || payloadObj.makerEmployeeId.length < 1 || payloadObj.makerEmployeeId.length > 40) ruleFailures.push('makerEmployeeId');
      if (payloadObj.makerEmail !== null && payloadObj.makerEmail !== undefined && (typeof payloadObj.makerEmail !== 'string' || payloadObj.makerEmail.length > 160)) ruleFailures.push('makerEmail');
      if (payloadObj.makerRole !== null && payloadObj.makerRole !== undefined && !validRoles.has(payloadObj.makerRole)) ruleFailures.push(`makerRole(${String(payloadObj.makerRole)})`);
      if (payloadObj.actedAsRole !== null && payloadObj.actedAsRole !== undefined && !validRoles.has(payloadObj.actedAsRole)) ruleFailures.push(`actedAsRole(${String(payloadObj.actedAsRole)})`);
      for (const nk of ['supervisorUid', 'supervisorName', 'supervisorEmployeeId', 'recommendedAt', 'checkerUid', 'checkerName', 'checkerEmployeeId', 'rejectedByRole', 'rejectionReason', 'reviewedAt']) {
        if (payloadObj[nk] !== null) ruleFailures.push(`${nk}:not_null`);
      }
      const hasValidTs = (v: unknown) => Boolean(v && typeof v === 'object' && ('_methodName' in (v as any) || typeof (v as any).isEqual === 'function'));
      if (!hasValidTs(payloadObj.createdAt)) ruleFailures.push('createdAt:not_serverTimestamp');
      if (!hasValidTs(payloadObj.updatedAt)) ruleFailures.push('updatedAt:not_serverTimestamp');

      const ruleCheckStr = ruleFailures.length === 0 ? 'PASS' : `FAIL(${ruleFailures.join(';')})`;
      if (!plainHint && ruleCheckStr === 'PASS') {
        plainHint = ` Your payload passed all local rule checks, which indicates the published firestore.rules on project "${firebaseConfig.projectId}" (database "${firebaseConfig.firestoreDatabaseId}") is outdated or out of sync.`;
      }
      const errCode = String((error as any)?.code || 'unknown');
      const rawErrShort = (error instanceof Error ? error.message : String(error || '')).slice(0, 120);
      const denomKeys = payloadObj.denominations && typeof payloadObj.denominations === 'object' ? Object.keys(payloadObj.denominations).length : -1;
      const booksKeys = payloadObj.books && typeof payloadObj.books === 'object' ? Object.keys(payloadObj.books).join(',') : 'NONE';

      const diag = ` [DB: ${firebaseConfig.firestoreDatabaseId}, Project: ${firebaseConfig.projectId}, AuthEmail: ${authEmail || 'NONE'}, Verified: ${verified}, UserDoc: (${userDocDiag}), Day: ${dayDocDiag}, Book: ${resolvedBookType}, Total: ${totalAmount}, Role: ${cleanMakerRole}, Branch: ${cleanBranchCode}, Date: ${cleanDate}, DenomKeys: ${denomKeys}, BooksKeys: ${booksKeys}, RuleChecks: ${ruleCheckStr}, ErrCode: ${errCode}, RawError: ${rawErrShort}]`;
      fullMsg = `${baseMsg}${plainHint}${diag}`;
      console.error('RecordMovement Permission Diagnostic:', fullMsg);
    }

    params.onErrorDetail?.(fullMsg);
    showIslandError(fullMsg, 'Submission Blocked');
    handleFirestoreError(error, OperationType.CREATE, `vault_movements/${id}`);
  }
}

export async function recommendVaultMovement(params: {
  movement: VaultMovement;
  supervisor: VaultUserProfile;
}): Promise<void> {
  const { movement, supervisor } = params;
  const superAdminOverride = isActorSuperAdmin(supervisor);

  if (movement.status !== 'PENDING') {
    throw new Error('Only PENDING movements can be recommended.');
  }
  if (!superAdminOverride && movement.makerUid === supervisor.uid) {
    const msg = 'Dual Control Violation: You cannot recommend your own submitted movement.';
    showIslandWarning(msg, 'Dual Control');
    throw new Error(msg);
  }

  const path = `vault_movements/${movement.id}`;
  try {
    await updateDoc(doc(db, 'vault_movements', movement.id), {
      status: 'RECOMMENDED',
      supervisorUid: supervisor.uid.slice(0, 128),
      supervisorName: ((supervisor.fullName || '').trim() || 'Supervisor').slice(0, 120),
      supervisorEmployeeId: ((supervisor.employeeId || '').trim() || 'SUP').slice(0, 40),
      recommendedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    await appendVaultAuditLog({
      branchCode: movement.branchCode,
      date: movement.date,
      action: 'MOVEMENT_RECOMMENDED',
      actor: supervisor,
      targetType: 'vault_movement',
      targetId: movement.id,
      summary: `Recommended ${movement.direction} ${getMovementBookShortLabel(movement)} (${movement.referenceNo}) for Manager approval`,
      amountLkr: movement.totalAmount,
    });

    showIslandSuccess(
      `Recommended ${movement.referenceNo} for Manager approval.`,
      'Movement Recommended'
    );
  } catch (error) {
    const rawMsg = error instanceof Error ? error.message.toLowerCase() : '';
    const detail =
      rawMsg.includes('permission-denied') || rawMsg.includes('missing or insufficient permissions')
        ? `Recommend Movement: Security Rule Rejection for branch "${movement.branchCode}" (${movement.date}) as ${getRoleLabel(supervisor.actualRole || supervisor.role)} (${supervisor.branchCode || 'no branch'}).`
        : formatFirebaseActionError(error, 'Failed to recommend movement.', 'Recommend Movement');
    showIslandError(detail, 'Recommendation Rejected');
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function approveVaultMovement(params: {
  movement: VaultMovement;
  checker: VaultUserProfile;
}): Promise<void> {
  const { movement, checker } = params;
  const superAdminOverride = isActorSuperAdmin(checker);

  if (movement.status !== 'RECOMMENDED') {
    throw new Error('Movements must be RECOMMENDED by a Supervisor before Manager approval.');
  }
  if (!superAdminOverride && (movement.makerUid === checker.uid || movement.supervisorUid === checker.uid)) {
    const msg = 'Dual Control Violation: Approving Manager must differ from the submitting User and recommending Supervisor.';
    showIslandWarning(msg, 'Dual Control');
    throw new Error(msg);
  }

  const path = `vault_movements/${movement.id}`;
  try {
    await updateDoc(doc(db, 'vault_movements', movement.id), {
      status: 'APPROVED',
      checkerUid: checker.uid.slice(0, 128),
      checkerName: ((checker.fullName || '').trim() || 'Manager').slice(0, 120),
      checkerEmployeeId: ((checker.employeeId || '').trim() || 'MGR').slice(0, 40),
      rejectedByRole: null,
      rejectionReason: null,
      reviewedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    await appendVaultAuditLog({
      branchCode: movement.branchCode,
      date: movement.date,
      action: 'MOVEMENT_APPROVED',
      actor: checker,
      targetType: 'vault_movement',
      targetId: movement.id,
      summary: `Approved ${movement.direction} ${getMovementBookShortLabel(movement)} (${movement.referenceNo})`,
      amountLkr: movement.totalAmount,
    });

    showIslandSuccess(`Approved movement ${movement.referenceNo}.`, 'Movement Approved');
  } catch (error) {
    const msg = formatFirebaseActionError(error, 'Failed to approve movement.', 'Approve Movement');
    showIslandError(msg, 'Approval Rejected');
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function rejectVaultMovement(params: {
  movement: VaultMovement;
  checker: VaultUserProfile;
  rejectionReason: string;
}): Promise<void> {
  const { movement, checker, rejectionReason } = params;
  const cleanReason = rejectionReason.trim().slice(0, 500);
  const superAdminOverride = isActorSuperAdmin(checker);

  if (cleanReason.length < 3) {
    throw new Error('A clear rejection reason (at least 3 characters) is required.');
  }
  if (
    !superAdminOverride &&
    (movement.makerUid === checker.uid || movement.supervisorUid === checker.uid)
  ) {
    const msg = 'Dual Control Violation: You cannot reject your own submission or recommendation.';
    showIslandWarning(msg, 'Dual Control');
    throw new Error(msg);
  }

  const path = `vault_movements/${movement.id}`;
  try {
    await updateDoc(doc(db, 'vault_movements', movement.id), {
      status: 'REJECTED',
      checkerUid: checker.uid.slice(0, 128),
      checkerName: ((checker.fullName || '').trim() || 'Reviewer').slice(0, 120),
      checkerEmployeeId: ((checker.employeeId || '').trim() || 'REV').slice(0, 40),
      rejectedByRole: sanitizeVaultRole(checker.role),
      rejectionReason: cleanReason,
      reviewedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    await appendVaultAuditLog({
      branchCode: movement.branchCode,
      date: movement.date,
      action: 'MOVEMENT_REJECTED',
      actor: checker,
      targetType: 'vault_movement',
      targetId: movement.id,
      summary: `Rejected ${movement.referenceNo} (${getRoleLabel(checker.role)}): ${cleanReason}`,
      amountLkr: movement.totalAmount,
    });

    showIslandWarning(`Movement ${movement.referenceNo} rejected.`, 'Movement Rejected');
  } catch (error) {
    const msg = formatFirebaseActionError(error, 'Failed to reject movement.', 'Reject Movement');
    showIslandError(msg, 'Rejection Failed');
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function finalizeAndLockEodRegister(params: {
  checker: VaultUserProfile;
  date: string;
  openingBooks: FourBookCounts;
  approvedIssuedBooks: FourBookCounts;
  approvedLodgedBooks: FourBookCounts;
  expectedClosingBooks: FourBookCounts;
  pendingCount: number;
  remarks?: string;
  onErrorDetail?: (message: string) => void;
}): Promise<void> {
  const { checker, pendingCount } = params;
  const currentAuthUser = auth.currentUser;
  if (!currentAuthUser) {
    throw new Error('Your sign-in session expired. Please sign in again before locking the EOD register.');
  }
  if (currentAuthUser.uid !== checker.uid) {
    throw new Error('Active staff profile does not match your signed-in account. Please refresh and sign in again.');
  }

  const cleanDate = (params.date || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(cleanDate)) {
    throw new Error('Select a valid business date (YYYY-MM-DD) before locking the EOD register.');
  }

  const cleanBranchCode = normalizeBranchCode(checker.branchCode).slice(0, 24);
  if (!cleanBranchCode || !/^[a-zA-Z0-9_-]{1,24}$/.test(cleanBranchCode)) {
    throw new Error('Select a valid branch before locking the EOD register.');
  }
  if (pendingCount > 0) {
    throw new Error(
      `Cannot lock EOD register while ${pendingCount} movement(s) are still awaiting approval.`
    );
  }

  const normalizedOpening = normalizeFourBookCounts(params.openingBooks);
  const normalizedIssued = normalizeFourBookCounts(params.approvedIssuedBooks);
  const normalizedLodged = normalizeFourBookCounts(params.approvedLodgedBooks);
  const normalizedClosing = normalizeFourBookCounts(params.expectedClosingBooks);

  const openingTotalLkr = calculateFourBooksTotalLkr(normalizedOpening);
  const expectedClosingTotalLkr = calculateFourBooksTotalLkr(normalizedClosing);
  const balanceId = `${cleanBranchCode}_${cleanDate}`;
  const path = `daily_balances/${balanceId}`;
  const docRef = doc(db, 'daily_balances', balanceId);

  const verificationHash = await generateVerificationHash({
    branchCode: cleanBranchCode,
    date: cleanDate,
    expectedClosingTotalLkr,
    physicalCountTotalLkr: expectedClosingTotalLkr,
    varianceTotalLkr: 0,
    countedByUid: currentAuthUser.uid,
    checkerUid: currentAuthUser.uid,
  });

  let failedOp: 'getDoc' | 'updateDoc' | 'setDoc' = 'getDoc';
  let existingDataForDiag: Record<string, any> | null = null;
  let writtenPayloadForDiag: Record<string, any> | null = null;
  const cleanRole = sanitizeVaultRole(checker.actualRole || checker.role);

  try {
    failedOp = 'getDoc';
    const existingSnap = await getDoc(docRef);
    const existingData = existingSnap.exists() ? (existingSnap.data() as Record<string, any>) : null;
    existingDataForDiag = existingData;
    if (existingData?.status === 'CLOSED') {
      throw new Error(`EOD Register for ${cleanDate} is already CLOSED and locked.`);
    }

    const cleanRemarks = params.remarks?.trim().slice(0, 500) || null;
    const mutableFields: Record<string, any> = {
      branchName: (checker.branchName?.trim() || cleanBranchCode || 'Branch').slice(0, 120),
      status: 'CLOSED',
      openingBooks: normalizedOpening,
      approvedIssuedBooks: normalizedIssued,
      approvedLodgedBooks: normalizedLodged,
      expectedClosingBooks: normalizedClosing,
      physicalCountBooks: normalizedClosing,
      openingTotalLkr,
      expectedClosingTotalLkr,
      physicalCountTotalLkr: expectedClosingTotalLkr,
      varianceTotalLkr: 0,
      varianceRemarks: cleanRemarks,
      checkerUid: currentAuthUser.uid.slice(0, 128),
      checkerName: ((checker.fullName || '').trim() || 'Manager').slice(0, 120),
      checkerEmployeeId: ((checker.employeeId || '').trim() || 'MGR').slice(0, 40),
      closedAt: serverTimestamp(),
      verificationHash: verificationHash.slice(0, 128),
      updatedAt: serverTimestamp(),
    };

    if (existingData) {
      if (!existingData.id) mutableFields.id = balanceId;
      if (!existingData.branchCode) mutableFields.branchCode = cleanBranchCode;
      if (!existingData.date) mutableFields.date = cleanDate;
      const existingCreated = existingData.createdAt;
      const hasValidCreatedAt =
        (typeof existingCreated === 'string' && existingCreated.length > 0 && existingCreated.length <= 64) ||
        typeof existingCreated === 'number' ||
        (existingCreated && typeof existingCreated === 'object' && typeof existingCreated.seconds === 'number');
      if (!hasValidCreatedAt) {
        mutableFields.createdAt = serverTimestamp();
      }
      const updatePayload = sanitizeFirestoreData(mutableFields);
      writtenPayloadForDiag = updatePayload;
      failedOp = 'updateDoc';
      await updateDoc(docRef, updatePayload);
    } else {
      const createPayload = sanitizeFirestoreData({
        id: balanceId,
        branchCode: cleanBranchCode,
        date: cleanDate,
        ...mutableFields,
        countedByUid: null,
        countedByName: null,
        countedByEmployeeId: null,
        countedAt: null,
        supervisorUid: null,
        supervisorName: null,
        supervisorEmployeeId: null,
        recommendedAt: null,
        createdAt: serverTimestamp(),
      });
      writtenPayloadForDiag = createPayload;
      failedOp = 'setDoc';
      await setDoc(docRef, createPayload);
    }

    await appendVaultAuditLog({
      branchCode: cleanBranchCode,
      date: cleanDate,
      action: 'EOD_APPROVED_LOCKED',
      actor: checker,
      targetType: 'daily_balance',
      targetId: balanceId,
      summary: `Finalized & Locked Official EOD Vault Register (${verificationHash})`,
      amountLkr: expectedClosingTotalLkr,
    });

    showIslandSuccess(
      `EOD Register locked for ${cleanDate}. Hash: ${verificationHash}`,
      'EOD Register Locked'
    );
  } catch (error) {
    const baseMsg = formatFirebaseActionError(error, 'Could not lock EOD register.', 'Lock EOD Register');
    const isPermErr = baseMsg.includes('Security Rule Rejection');
    let fullMsg = baseMsg;

    if (isPermErr) {
      let userDocDiag = 'unknown';
      let plainHint = '';
      try {
        const userSnap = await getDoc(doc(db, 'users', currentAuthUser.uid));
        if (!userSnap.exists()) {
          userDocDiag = 'MISSING';
        } else {
          const ud = userSnap.data() as Record<string, any>;
          userDocDiag = `role=${String(ud.role ?? 'MISSING')},active=${String(ud.active ?? 'MISSING')},branch=${String(ud.branchCode ?? 'NONE')}`;
          if (ud.active === false) {
            plainHint = ' Your staff profile is inactive (active: false) in the database.';
          }
        }
      } catch {
        userDocDiag = 'READ_DENIED';
      }

      const authEmail = (currentAuthUser.email || '').trim().toLowerCase();
      const verified = Boolean(currentAuthUser.emailVerified);
      if (!plainHint && !verified && authEmail === SYSTEM_OWNER_EMAIL) {
        plainHint = ' Your Email/Password session is unverified; sign in with Google if your user record is not yet set to SUPER_ADMIN.';
      }

      const existingDiag = existingDataForDiag
        ? `EXISTS(status=${String(existingDataForDiag.status ?? 'NONE')},branch=${String(existingDataForDiag.branchCode ?? 'NONE')},date=${String(existingDataForDiag.date ?? 'NONE')},id=${String(existingDataForDiag.id ?? 'NONE')},createdType=${existingDataForDiag.createdAt === null ? 'null' : typeof existingDataForDiag.createdAt})`
        : failedOp === 'getDoc'
        ? 'READ_DENIED'
        : 'NONE';

      const ruleFailures: string[] = [];
      const payloadObj = writtenPayloadForDiag || {};
      const mergedObj: Record<string, any> = existingDataForDiag
        ? { ...existingDataForDiag, ...payloadObj }
        : payloadObj;
      if (failedOp === 'setDoc' || failedOp === 'updateDoc') {
        const reqKeys = [
          'id', 'branchCode', 'branchName', 'date', 'status',
          'openingBooks', 'approvedIssuedBooks', 'approvedLodgedBooks',
          'expectedClosingBooks', 'physicalCountBooks',
          'openingTotalLkr', 'expectedClosingTotalLkr', 'physicalCountTotalLkr',
          'varianceTotalLkr', 'createdAt', 'updatedAt',
        ];
        const allowedCreateKeys = new Set([
          ...reqKeys,
          'varianceRemarks',
          'countedByUid', 'countedByName', 'countedByEmployeeId', 'countedAt',
          'supervisorUid', 'supervisorName', 'supervisorEmployeeId', 'recommendedAt',
          'checkerUid', 'checkerName', 'checkerEmployeeId', 'closedAt',
          'verificationHash',
        ]);
        const allowedUpdateAffected = new Set([
          'id', 'branchCode', 'date', 'branchName', 'status',
          'openingBooks', 'approvedIssuedBooks', 'approvedLodgedBooks',
          'expectedClosingBooks', 'physicalCountBooks', 'openingTotalLkr',
          'expectedClosingTotalLkr', 'physicalCountTotalLkr', 'varianceTotalLkr',
          'varianceRemarks', 'checkerUid', 'checkerName', 'checkerEmployeeId',
          'closedAt', 'verificationHash', 'createdAt', 'updatedAt',
        ]);
        const missingReq = reqKeys.filter((k) => !(k in mergedObj));
        if (missingReq.length > 0) ruleFailures.push(`missing(${missingReq.join(',')})`);
        if (failedOp === 'setDoc') {
          const extra = Object.keys(payloadObj).filter((k) => !allowedCreateKeys.has(k));
          if (extra.length > 0) ruleFailures.push(`extraCreate(${extra.join(',')})`);
        } else {
          const extraAff = Object.keys(payloadObj).filter((k) => !allowedUpdateAffected.has(k));
          if (extraAff.length > 0) ruleFailures.push(`extraUpdate(${extraAff.join(',')})`);
          if (existingDataForDiag?.id && existingDataForDiag.id !== mergedObj.id) ruleFailures.push('id_mismatch');
          if (existingDataForDiag?.branchCode && existingDataForDiag.branchCode !== mergedObj.branchCode) ruleFailures.push('branch_mismatch');
          if (existingDataForDiag?.date && existingDataForDiag.date !== mergedObj.date) ruleFailures.push('date_mismatch');
        }
        if (mergedObj.id !== balanceId) ruleFailures.push('docId_mismatch');
        if (mergedObj.status !== 'CLOSED') ruleFailures.push('status');
        if (mergedObj.varianceTotalLkr !== 0) ruleFailures.push('varianceTotalLkr');
        if (mergedObj.physicalCountTotalLkr !== mergedObj.expectedClosingTotalLkr) ruleFailures.push('closing_mismatch');
        if (typeof mergedObj.openingTotalLkr !== 'number' || mergedObj.openingTotalLkr < 0) ruleFailures.push('openingTotalLkr');
        if (typeof mergedObj.physicalCountTotalLkr !== 'number' || mergedObj.physicalCountTotalLkr < 0) ruleFailures.push('physicalCountTotalLkr');
        if (mergedObj.checkerUid !== currentAuthUser.uid) ruleFailures.push('checkerUid');
        if (typeof mergedObj.checkerName !== 'string' || mergedObj.checkerName.length < 1 || mergedObj.checkerName.length > 120) ruleFailures.push('checkerName');
        if (typeof mergedObj.checkerEmployeeId !== 'string' || mergedObj.checkerEmployeeId.length < 1 || mergedObj.checkerEmployeeId.length > 40) ruleFailures.push('checkerEmployeeId');
        if (typeof mergedObj.verificationHash !== 'string' || mergedObj.verificationHash.length < 8 || mergedObj.verificationHash.length > 128) ruleFailures.push('verificationHash');
        const hasValidTs = (v: unknown) => Boolean(v && typeof v === 'object' && ('_methodName' in (v as any) || typeof (v as any).isEqual === 'function'));
        if (!hasValidTs(payloadObj.closedAt)) ruleFailures.push('closedAt:not_serverTimestamp');
        if (!hasValidTs(payloadObj.updatedAt)) ruleFailures.push('updatedAt:not_serverTimestamp');
        if (failedOp === 'setDoc' && !hasValidTs(payloadObj.createdAt)) ruleFailures.push('createdAt:not_serverTimestamp');
      }

      const ruleCheckStr = failedOp === 'getDoc' ? 'N/A(getDoc)' : ruleFailures.length === 0 ? 'PASS' : `FAIL(${ruleFailures.join(';')})`;
      if (!plainHint && ruleCheckStr === 'PASS') {
        plainHint = ` Your payload passed all local rule checks, which indicates the published firestore.rules on project "${firebaseConfig.projectId}" (database "${firebaseConfig.firestoreDatabaseId}") is outdated or out of sync.`;
      }
      const errCode = String((error as any)?.code || 'unknown');
      const rawErrShort = (error instanceof Error ? error.message : String(error || '')).slice(0, 120);

      fullMsg = `${baseMsg}${plainHint} [DB: ${firebaseConfig.firestoreDatabaseId}, Project: ${firebaseConfig.projectId}, Op: ${failedOp}, AuthEmail: ${authEmail || 'NONE'}, Verified: ${verified}, UserDoc: (${userDocDiag}), Existing: ${existingDiag}, Role: ${cleanRole}, Branch: ${cleanBranchCode}, Target: ${balanceId}, RuleChecks: ${ruleCheckStr}, ErrCode: ${errCode}, RawError: ${rawErrShort}]`;
      console.error('FinalizeEod Permission Diagnostic:', fullMsg);
    }

    params.onErrorDetail?.(fullMsg);
    showIslandError(fullMsg, 'EOD Lock Rejected');
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export function subscribeToExtensionBalancesForParent(
  parentBranchCode: string,
  date: string,
  onData: (balances: ExtensionBranchBalance[]) => void,
  onError?: (message: string) => void
): Unsubscribe {
  if (!parentBranchCode) {
    onData([]);
    return () => {};
  }
  const q = query(
    collection(db, 'extension_balances'),
    where('parentBranchCode', '==', parentBranchCode),
    where('date', '==', date),
    limit(100)
  );
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => d.data() as ExtensionBranchBalance)
        .sort((a, b) => a.branchCode.localeCompare(b.branchCode, undefined, { numeric: true }));
      onData(list);
    },
    (err) => {
      const msg = formatFirebaseActionError(
        err,
        'Failed to sync extension branch balances.',
        'Extension Balances'
      );
      onError?.(msg);
    }
  );
}

export function subscribeToExtensionBalance(
  branchCode: string,
  date: string,
  onData: (balance: ExtensionBranchBalance | null) => void,
  onError?: (message: string) => void
): Unsubscribe {
  if (!branchCode) {
    onData(null);
    return () => {};
  }
  const id = `${branchCode}_${date}`;
  return onSnapshot(
    doc(db, 'extension_balances', id),
    (snap) => {
      onData(snap.exists() ? (snap.data() as ExtensionBranchBalance) : null);
    },
    (err) => {
      const msg = formatFirebaseActionError(
        err,
        'Failed to sync extension branch balance.',
        'Extension Balance'
      );
      onError?.(msg);
    }
  );
}

export async function submitExtensionBranchBalance(params: {
  actor: VaultUserProfile;
  extensionBranch: VaultBranch;
  parentBranchCode: string;
  date: string;
  books: FourBookCounts;
  remarks?: string;
}): Promise<void> {
  const { actor, extensionBranch, parentBranchCode, date } = params;
  const superAdminOverride = isActorSuperAdmin(actor);
  if (actor.role !== 'USER' && !superAdminOverride) {
    throw new Error('Only a Chief Teller (User) can add or update an extension branch balance.');
  }

  const extCode = normalizeBranchCode(extensionBranch.branchCode).slice(0, 24);
  const cleanParent = normalizeBranchCode(parentBranchCode).slice(0, 24);
  if (!extCode || !cleanParent || extCode === cleanParent) {
    throw new Error('Extension branch must be assigned to a valid parent main branch.');
  }

  const normalizedBooks = normalizeFourBookCounts(params.books);
  const totalLkr = calculateFourBooksTotalLkr(normalizedBooks);
  const balanceId = `${extCode}_${date}`;
  const path = `extension_balances/${balanceId}`;
  const docRef = doc(db, 'extension_balances', balanceId);

  try {
    const existingSnap = await getDoc(docRef);
    const mutableFields = {
      branchName: ((extensionBranch.name || '').trim() || extCode).slice(0, 120),
      books: normalizedBooks,
      totalLkr,
      remarks: params.remarks?.trim().slice(0, 500) || null,
      status: 'PENDING' as const,
      submittedByUid: actor.uid.slice(0, 128),
      submittedByName: ((actor.fullName || '').trim() || 'Chief Teller').slice(0, 120),
      submittedByEmployeeId: ((actor.employeeId || '').trim() || 'STAFF').slice(0, 40),
      submittedByEmail: (actor.email || '').trim().slice(0, 160) || null,
      submittedAt: serverTimestamp(),
      supervisorUid: null,
      supervisorName: null,
      supervisorEmployeeId: null,
      recommendedAt: null,
      checkerUid: null,
      checkerName: null,
      checkerEmployeeId: null,
      rejectedByRole: null,
      rejectionReason: null,
      reviewedAt: null,
      updatedAt: serverTimestamp(),
    };

    if (existingSnap.exists()) {
      await updateDoc(docRef, mutableFields);
    } else {
      await setDoc(docRef, {
        id: balanceId,
        branchCode: extCode,
        parentBranchCode: cleanParent,
        date,
        ...mutableFields,
        createdAt: serverTimestamp(),
      });
    }

    await appendVaultAuditLog({
      branchCode: extCode,
      date,
      action: existingSnap.exists() ? 'EXT_BALANCE_UPDATED' : 'EXT_BALANCE_SUBMITTED',
      actor,
      targetType: 'extension_balance',
      targetId: balanceId,
      summary: `${existingSnap.exists() ? 'Updated' : 'Added'} extension branch ${extCode} (${extensionBranch.name}) balance for Supervisor & Manager authorization`,
      amountLkr: totalLkr,
    });

    showIslandSuccess(
      `Extension branch ${extCode} balance (${formatLkrSimple(totalLkr)}) submitted for authorization.`,
      'Extension Balance Submitted'
    );
  } catch (error) {
    const msg = formatFirebaseActionError(
      error,
      'Could not submit extension branch balance.',
      'Extension Balance'
    );
    showIslandError(msg, 'Submission Rejected');
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

function formatLkrSimple(val: number): string {
  return `LKR ${Math.round(val).toLocaleString('en-LK')}`;
}

export async function recommendExtensionBranchBalance(params: {
  balance: ExtensionBranchBalance;
  supervisor: VaultUserProfile;
}): Promise<void> {
  const { balance, supervisor } = params;
  const superAdminOverride = isActorSuperAdmin(supervisor);

  if (balance.status !== 'PENDING') {
    throw new Error('Only PENDING extension balances can be recommended.');
  }
  if (!superAdminOverride && balance.submittedByUid === supervisor.uid) {
    const msg = 'Dual Control Violation: You cannot recommend your own submitted extension balance.';
    showIslandWarning(msg, 'Dual Control');
    throw new Error(msg);
  }

  const path = `extension_balances/${balance.id}`;
  try {
    await updateDoc(doc(db, 'extension_balances', balance.id), {
      status: 'RECOMMENDED',
      supervisorUid: supervisor.uid.slice(0, 128),
      supervisorName: ((supervisor.fullName || '').trim() || 'Supervisor').slice(0, 120),
      supervisorEmployeeId: ((supervisor.employeeId || '').trim() || 'SUP').slice(0, 40),
      recommendedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    await appendVaultAuditLog({
      branchCode: balance.branchCode,
      date: balance.date,
      action: 'EXT_BALANCE_RECOMMENDED',
      actor: supervisor,
      targetType: 'extension_balance',
      targetId: balance.id,
      summary: `Recommended extension branch ${balance.branchCode} (${balance.branchName}) balance for Manager approval`,
      amountLkr: balance.totalLkr,
    });

    showIslandSuccess(
      `Recommended extension ${balance.branchCode} balance for Manager approval.`,
      'Extension Balance Recommended'
    );
  } catch (error) {
    const msg = formatFirebaseActionError(
      error,
      'Failed to recommend extension branch balance.',
      'Recommend Extension Balance'
    );
    showIslandError(msg, 'Recommendation Rejected');
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function approveExtensionBranchBalance(params: {
  balance: ExtensionBranchBalance;
  checker: VaultUserProfile;
}): Promise<void> {
  const { balance, checker } = params;
  const superAdminOverride = isActorSuperAdmin(checker);

  if (balance.status !== 'RECOMMENDED') {
    throw new Error('Extension balance must be RECOMMENDED by a Supervisor before Manager approval.');
  }
  if (
    !superAdminOverride &&
    (balance.submittedByUid === checker.uid || balance.supervisorUid === checker.uid)
  ) {
    const msg =
      'Dual Control Violation: Approving Manager must differ from submitting Chief Teller and recommending Supervisor.';
    showIslandWarning(msg, 'Dual Control');
    throw new Error(msg);
  }

  const path = `extension_balances/${balance.id}`;
  try {
    await updateDoc(doc(db, 'extension_balances', balance.id), {
      status: 'APPROVED',
      checkerUid: checker.uid.slice(0, 128),
      checkerName: ((checker.fullName || '').trim() || 'Manager').slice(0, 120),
      checkerEmployeeId: ((checker.employeeId || '').trim() || 'MGR').slice(0, 40),
      rejectedByRole: null,
      rejectionReason: null,
      reviewedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    await appendVaultAuditLog({
      branchCode: balance.branchCode,
      date: balance.date,
      action: 'EXT_BALANCE_APPROVED',
      actor: checker,
      targetType: 'extension_balance',
      targetId: balance.id,
      summary: `Authorized extension branch ${balance.branchCode} (${balance.branchName}) balance`,
      amountLkr: balance.totalLkr,
    });

    showIslandSuccess(
      `Authorized extension branch ${balance.branchCode} balance.`,
      'Extension Balance Authorized'
    );
  } catch (error) {
    const msg = formatFirebaseActionError(
      error,
      'Failed to authorize extension branch balance.',
      'Authorize Extension Balance'
    );
    showIslandError(msg, 'Authorization Rejected');
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function rejectExtensionBranchBalance(params: {
  balance: ExtensionBranchBalance;
  checker: VaultUserProfile;
  rejectionReason: string;
}): Promise<void> {
  const { balance, checker, rejectionReason } = params;
  const cleanReason = rejectionReason.trim();
  const superAdminOverride = isActorSuperAdmin(checker);

  if (cleanReason.length < 3) {
    throw new Error('A clear rejection reason (at least 3 characters) is required.');
  }
  if (
    !superAdminOverride &&
    (balance.submittedByUid === checker.uid || balance.supervisorUid === checker.uid)
  ) {
    const msg = 'Dual Control Violation: You cannot reject your own submission or recommendation.';
    showIslandWarning(msg, 'Dual Control');
    throw new Error(msg);
  }

  const path = `extension_balances/${balance.id}`;
  try {
    await updateDoc(doc(db, 'extension_balances', balance.id), {
      status: 'REJECTED',
      checkerUid: checker.uid.slice(0, 128),
      checkerName: ((checker.fullName || '').trim() || 'Reviewer').slice(0, 120),
      checkerEmployeeId: ((checker.employeeId || '').trim() || 'REV').slice(0, 40),
      rejectedByRole: sanitizeVaultRole(checker.role),
      rejectionReason: cleanReason.slice(0, 500),
      reviewedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    await appendVaultAuditLog({
      branchCode: balance.branchCode,
      date: balance.date,
      action: 'EXT_BALANCE_REJECTED',
      actor: checker,
      targetType: 'extension_balance',
      targetId: balance.id,
      summary: `Rejected extension branch ${balance.branchCode} balance (${getRoleLabel(checker.role)}): ${cleanReason}`,
      amountLkr: balance.totalLkr,
    });

    showIslandWarning(
      `Extension branch ${balance.branchCode} balance rejected.`,
      'Extension Balance Rejected'
    );
  } catch (error) {
    const msg = formatFirebaseActionError(
      error,
      'Failed to reject extension branch balance.',
      'Reject Extension Balance'
    );
    showIslandError(msg, 'Rejection Failed');
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function lodgeTellerCashBag(params: {
  actor: VaultUserProfile;
  branchCode: string;
  branchName: string;
  tellerNumber: string;
  amountLkr: number;
  lodgeDate: string;
  remarks?: string;
}): Promise<TellerCashBag> {
  const cleanBranchCode = normalizeBranchCode(params.branchCode).slice(0, 24);
  if (!cleanBranchCode) {
    throw new Error('Select a valid branch before adding a teller cash bag.');
  }

  const cleanTeller = normalizeTellerNumber(params.tellerNumber);
  if (!cleanTeller) {
    throw new Error('Teller Number is required.');
  }

  const amount = Math.round(Number(params.amountLkr) * 100) / 100;
  if (!Number.isFinite(amount) || amount <= 0) {
    throw new Error('Cash bag amount must be greater than LKR 0.00.');
  }

  const id = makeDocId('bag');
  const bag: TellerCashBag = {
    id,
    branchCode: cleanBranchCode,
    branchName: ((params.branchName || '').trim() || cleanBranchCode).slice(0, 120),
    tellerNumber: cleanTeller,
    amountLkr: amount,
    lodgeDate: params.lodgeDate,
    remarks: params.remarks?.trim().slice(0, 300) || null,
    status: 'HELD',
    issuedDate: null,
    lodgedByUid: params.actor.uid.slice(0, 128),
    lodgedByName: ((params.actor.fullName || '').trim() || 'Vault Officer').slice(0, 120),
    lodgedByEmployeeId: ((params.actor.employeeId || '').trim() || 'STAFF').slice(0, 40),
    issuedByUid: null,
    issuedByName: null,
    issuedByEmployeeId: null,
    issuedAt: null,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'teller_cash_bags', id), sanitizeFirestoreData(bag));
    await appendVaultAuditLog({
      branchCode: cleanBranchCode,
      date: params.lodgeDate,
      action: 'TELLER_BAG_LODGED',
      actor: params.actor,
      targetType: 'teller_cash_bag',
      targetId: id,
      summary: `Lodged cash bag for Teller ${cleanTeller} (${formatLkrSimple(amount)}) into vault`,
      amountLkr: amount,
    });
    showIslandSuccess(
      `Teller ${cleanTeller} cash bag (${formatLkrSimple(amount)}) added to vault.`,
      'Teller Cash Bag Lodged'
    );
    return bag;
  } catch (error) {
    const msg = formatFirebaseActionError(
      error,
      'Could not lodge teller cash bag.',
      'Teller Cash Bag'
    );
    showIslandError(msg, 'Cash Bag Save Failed');
    console.error(`Firestore Error on teller_cash_bags/${id}:`, error);
    throw new Error(msg);
  }
}

export async function issueTellerCashBags(params: {
  actor: VaultUserProfile;
  branchCode: string;
  tellerNumber: string;
  bags: TellerCashBag[];
  issuedDate: string;
}): Promise<void> {
  const cleanBranchCode = normalizeBranchCode(params.branchCode).slice(0, 24);
  const activeBags = params.bags.filter((b) => b.status === 'HELD');
  if (!cleanBranchCode || activeBags.length === 0) {
    throw new Error('No held cash bags found to issue for this teller.');
  }
  const earlierIssueBag = activeBags.find((b) => params.issuedDate < b.lodgeDate);
  if (earlierIssueBag) {
    throw new Error(
      `Issue date (${params.issuedDate}) cannot be earlier than cash bag lodge date (${earlierIssueBag.lodgeDate}).`
    );
  }

  const totalIssued = activeBags.reduce((sum, b) => sum + Number(b.amountLkr || 0), 0);

  try {
    const batch = writeBatch(db);
    for (const bag of activeBags) {
      batch.update(doc(db, 'teller_cash_bags', bag.id), {
        status: 'ISSUED',
        issuedDate: params.issuedDate,
        issuedByUid: params.actor.uid.slice(0, 128),
        issuedByName: ((params.actor.fullName || '').trim() || 'Vault Officer').slice(0, 120),
        issuedByEmployeeId: ((params.actor.employeeId || '').trim() || 'STAFF').slice(0, 40),
        issuedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();

    await appendVaultAuditLog({
      branchCode: cleanBranchCode,
      date: params.issuedDate,
      action: 'TELLER_BAG_ISSUED',
      actor: params.actor,
      targetType: 'teller_cash_bag',
      targetId: activeBags[0].id,
      summary: `Issued Teller ${params.tellerNumber} cash bag(s) (${formatLkrSimple(totalIssued)}) out from vault`,
      amountLkr: totalIssued,
    });

    showIslandSuccess(
      `Issued Teller ${params.tellerNumber} cash bag (${formatLkrSimple(totalIssued)}) out from vault.`,
      'Teller Cash Bag Issued'
    );
  } catch (error) {
    const msg = formatFirebaseActionError(
      error,
      'Could not issue teller cash bag.',
      'Issue Cash Bag'
    );
    showIslandError(msg, 'Issue Failed');
    console.error(`Firestore Error issuing teller_cash_bags for ${params.tellerNumber}:`, error);
    throw new Error(msg);
  }
}

export async function deleteSameDayTellerCashBag(params: {
  actor: VaultUserProfile;
  bag: TellerCashBag;
}): Promise<void> {
  try {
    await deleteDoc(doc(db, 'teller_cash_bags', params.bag.id));
    await appendVaultAuditLog({
      branchCode: params.bag.branchCode,
      date: params.bag.lodgeDate,
      action: 'TELLER_BAG_REMOVED',
      actor: params.actor,
      targetType: 'teller_cash_bag',
      targetId: params.bag.id,
      summary: `Removed same-day cash bag entry for Teller ${params.bag.tellerNumber} (${formatLkrSimple(params.bag.amountLkr)})`,
      amountLkr: params.bag.amountLkr,
    });
    showIslandWarning(
      `Removed cash bag entry for Teller ${params.bag.tellerNumber}.`,
      'Cash Bag Removed'
    );
  } catch (error) {
    const msg = formatFirebaseActionError(
      error,
      'Could not remove cash bag entry.',
      'Remove Cash Bag'
    );
    showIslandError(msg, 'Remove Failed');
    throw new Error(msg);
  }
}

export async function saveVaultBranch(params: {
  branch: VaultBranch;
  actor: VaultUserProfile;
  previousBranchCode?: string;
}): Promise<void> {
  const cleanCode = normalizeBranchCode(params.branch.branchCode).slice(0, 24);
  if (!cleanCode || !/^[a-zA-Z0-9_-]{1,24}$/.test(cleanCode)) {
    throw new Error('Branch Code is required (letters, numbers, hyphen, or underscore).');
  }

  const cleanName = params.branch.name.trim().slice(0, 120);
  if (!cleanName) {
    throw new Error('Branch Name is required.');
  }

  const isExtension = Boolean(params.branch.isExtension);
  const cleanParent = isExtension
    ? normalizeBranchCode(params.branch.parentBranchCode).slice(0, 24)
    : '';

  if (isExtension && (!cleanParent || !/^[a-zA-Z0-9_-]{1,24}$/.test(cleanParent) || cleanParent === cleanCode)) {
    throw new Error('Extension branches must be assigned to a different Main Branch.');
  }

  const requestedId = (params.branch.docId || params.branch.id || '').trim();
  const hasValidRequestedId = /^[a-zA-Z0-9_-]{1,128}$/.test(requestedId);
  const id = hasValidRequestedId ? requestedId : `br_${cleanCode.toLowerCase()}`.slice(0, 128);
  const path = `branches/${id}`;
  const nowIso = new Date().toISOString();

  try {
    const batch = writeBatch(db);
    batch.set(
      doc(db, 'branches', id),
      sanitizeFirestoreData({
        id,
        branchCode: cleanCode,
        name: cleanName,
        address: (params.branch.address?.trim() || '').slice(0, 240),
        telephone: (params.branch.telephone?.trim() || '').slice(0, 40),
        email: (params.branch.email?.trim() || '').slice(0, 160),
        active: params.branch.active !== false,
        isExtension,
        parentBranchCode: isExtension ? cleanParent : null,
        createdAt: params.branch.createdAt || nowIso,
        updatedAt: nowIso,
      }),
      { merge: true }
    );

    if (requestedId && !hasValidRequestedId && requestedId !== id) {
      batch.delete(doc(db, 'branches', requestedId));
    }

    const prevCode = params.previousBranchCode
      ? normalizeBranchCode(params.previousBranchCode).slice(0, 24)
      : '';
    if (prevCode && prevCode !== cleanCode) {
      batch.delete(doc(db, 'branch_links', prevCode));
    }

    const linkRef = doc(db, 'branch_links', cleanCode);
    if (isExtension && cleanParent) {
      batch.set(linkRef, {
        branchCode: cleanCode,
        branchName: cleanName,
        parentBranchCode: cleanParent,
        active: params.branch.active !== false,
        updatedAt: nowIso,
      });
    } else {
      batch.delete(linkRef);
    }

    await batch.commit();

    await appendVaultAuditLog({
      branchCode: cleanCode,
      date: getTodayDateStr(),
      action: 'BRANCH_UPDATED',
      actor: params.actor,
      targetType: 'branch',
      targetId: id,
      summary: isExtension
        ? `Saved extension branch ${cleanCode} — ${cleanName} (assigned to Main Branch ${cleanParent})`
        : `Saved main branch ${cleanCode} — ${cleanName}`,
    });

    showIslandSuccess(
      isExtension
        ? `Extension branch ${cleanCode} assigned to Main Branch ${cleanParent}.`
        : `Branch ${cleanCode} saved.`,
      'Branch Directory Updated'
    );
  } catch (error) {
    const msg = formatFirebaseActionError(error, 'Could not save branch.', 'Save Branch');
    showIslandError(msg, 'Branch Save Failed');
    console.error(`Firestore Error on ${path}:`, error);
    throw new Error(msg);
  }
}

export async function syncMissingBranchLinks(branches: VaultBranch[]): Promise<void> {
  const nowIso = new Date().toISOString();
  await Promise.all(
    branches.map(async (b) => {
      const code = normalizeBranchCode(b.branchCode).slice(0, 24);
      if (!code || !/^[a-zA-Z0-9_-]{1,24}$/.test(code)) return;
      const isExt = Boolean(b.isExtension && b.parentBranchCode);
      const parent = isExt ? normalizeBranchCode(b.parentBranchCode).slice(0, 24) : '';
      try {
        const linkRef = doc(db, 'branch_links', code);
        const snap = await getDoc(linkRef);
        if (isExt && parent && code !== parent) {
          const existing = snap.exists() ? (snap.data() as Record<string, any>) : null;
          if (
            !existing ||
            existing.parentBranchCode !== parent ||
            existing.active !== (b.active !== false)
          ) {
            await setDoc(linkRef, {
              branchCode: code,
              branchName: ((b.name || '').trim() || code).slice(0, 120),
              parentBranchCode: parent,
              active: b.active !== false,
              updatedAt: nowIso,
            });
          }
        } else if (snap.exists()) {
          await deleteDoc(linkRef);
        }
      } catch {
        // Non-admin callers may not write branch_links; fail silently
      }
    })
  );
}

export async function adminCreateVaultUser(params: {
  actor: VaultUserProfile;
  email: string;
  password?: string;
  fullName: string;
  employeeId: string;
  branchCode: string;
  branchName: string;
  role: VaultRole;
  linkMode?: 'auto' | 'existing_uid' | 'pre_provision';
  existingUid?: string;
}): Promise<VaultUserProfile> {
  const actorIsOwner = isActorSuperAdmin(params.actor);
  const cleanEmail = params.email.trim().toLowerCase();
  const mode = params.linkMode || 'auto';

  if (!actorIsOwner && (params.role === 'SUPER_ADMIN' || cleanEmail === SYSTEM_OWNER_EMAIL)) {
    throw new Error('Access Denied: Only the Super Admin can provision or assign Super Admin accounts.');
  }

  const nowIso = new Date().toISOString();
  const cleanBranchCode = normalizeBranchCode(params.branchCode).slice(0, 24);
  const cleanBranchName = params.branchName.trim().slice(0, 120);
  const cleanName = params.fullName.trim().slice(0, 120);
  const cleanEmpId = params.employeeId.trim().slice(0, 40);

  // Mode 1: Link directly by known Firebase Auth UID (no password or Auth API call needed)
  if (mode === 'existing_uid') {
    const cleanUid = (params.existingUid || '').trim();
    if (!/^[a-zA-Z0-9_-]{4,128}$/.test(cleanUid)) {
      throw new Error('Please enter a valid Firebase Auth UID (4–128 alphanumeric, hyphen, or underscore characters).');
    }
    const profile: VaultUserProfile = {
      uid: cleanUid,
      docId: cleanUid,
      employeeId: cleanEmpId,
      fullName: cleanName,
      email: cleanEmail,
      branchCode: cleanBranchCode,
      branchName: cleanBranchName,
      role: params.role,
      active: true,
      createdAt: nowIso,
      updatedAt: nowIso,
      pendingLink: false,
    };
    try {
      await setDoc(doc(db, 'users', cleanUid), {
        ...profile,
        id: cleanUid,
        name: profile.fullName,
        employeeNumber: profile.employeeId,
        branch: profile.branchName,
      });
      await appendVaultAuditLog({
        branchCode: profile.branchCode || 'SYSTEM',
        date: getTodayDateStr(),
        action: 'USER_LINKED_BY_UID',
        actor: params.actor,
        targetType: 'user',
        targetId: cleanUid,
        summary: `Linked existing Firebase Auth user ${profile.fullName} (${profile.employeeId}, ${profile.email}) as ${getRoleLabel(profile.role)} @ ${profile.branchCode}`,
      });
      showIslandSuccess(
        `Added ${profile.fullName} (${getRoleLabel(profile.role)}) using their existing Firebase Auth UID.`,
        'Existing User Added'
      );
      return profile;
    } catch (error) {
      const msg = formatFirebaseActionError(error, 'Could not save user profile.', 'Link Existing User');
      showIslandError(msg, 'Add User Failed');
      throw new Error(msg);
    }
  }

  // Mode 2: Pre-provision by email (user claims their profile automatically on verified/Google sign-in)
  if (mode === 'pre_provision') {
    if (cleanEmail.length > 120) {
      throw new Error('Email must be 120 characters or fewer for email-based linking.');
    }
    const preDocId = makePreProvisionedUserDocId(cleanEmail);
    const profile: VaultUserProfile = {
      uid: preDocId,
      docId: preDocId,
      employeeId: cleanEmpId,
      fullName: cleanName,
      email: cleanEmail,
      branchCode: cleanBranchCode,
      branchName: cleanBranchName,
      role: params.role,
      active: true,
      createdAt: nowIso,
      updatedAt: nowIso,
      pendingLink: true,
    };
    try {
      await setDoc(doc(db, 'users', preDocId), {
        ...profile,
        id: preDocId,
        name: profile.fullName,
        employeeNumber: profile.employeeId,
        branch: profile.branchName,
      });
      await appendVaultAuditLog({
        branchCode: profile.branchCode || 'SYSTEM',
        date: getTodayDateStr(),
        action: 'USER_PRE_PROVISIONED',
        actor: params.actor,
        targetType: 'user',
        targetId: preDocId,
        summary: `Pre-provisioned ${getRoleLabel(profile.role)} access for existing Auth email ${profile.email} (${profile.fullName}, ${profile.employeeId}) @ ${profile.branchCode}`,
      });
      showIslandSuccess(
        `Granted ${getRoleLabel(profile.role)} access for ${profile.email}. They can now sign in with Google or verified email.`,
        'Access Granted'
      );
      return profile;
    } catch (error) {
      const msg = formatFirebaseActionError(error, 'Could not pre-provision user.', 'Pre-Provision User');
      showIslandError(msg, 'Add User Failed');
      throw new Error(msg);
    }
  }

  // Mode 3 ('auto'): Create new Firebase Auth account, or if email already exists in the project's Auth, sign in with that password to link their real UID
  const rawPassword = params.password || '';
  if (rawPassword.length < 6) {
    throw new Error('Password must be at least 6 characters long.');
  }

  const secondaryAppName = `vault-admin-user-${Date.now()}`;
  const secondaryApp = initializeApp(firebaseConfig, secondaryAppName);
  const secondaryAuth = getAuth(secondaryApp);

  try {
    let uid: string;
    let linkedExistingAuth = false;

    try {
      const cred = await createUserWithEmailAndPassword(secondaryAuth, cleanEmail, rawPassword);
      uid = cred.user.uid;
    } catch (authErr: any) {
      const code = String(authErr?.code || authErr?.message || '').toLowerCase();
      if (code.includes('email-already-in-use')) {
        const existingCred = await signInWithEmailAndPassword(secondaryAuth, cleanEmail, rawPassword);
        uid = existingCred.user.uid;
        linkedExistingAuth = true;
      } else {
        throw authErr;
      }
    } finally {
      await signOut(secondaryAuth).catch(() => {});
    }

    const profile: VaultUserProfile = {
      uid,
      docId: uid,
      employeeId: cleanEmpId,
      fullName: cleanName,
      email: cleanEmail,
      branchCode: cleanBranchCode,
      branchName: cleanBranchName,
      role: params.role,
      active: true,
      createdAt: nowIso,
      updatedAt: nowIso,
      pendingLink: false,
    };

    await setDoc(doc(db, 'users', uid), {
      ...profile,
      id: uid,
      name: profile.fullName,
      employeeNumber: profile.employeeId,
      branch: profile.branchName,
    });

    await appendVaultAuditLog({
      branchCode: profile.branchCode || 'SYSTEM',
      date: getTodayDateStr(),
      action: linkedExistingAuth ? 'USER_LINKED_EXISTING_AUTH' : 'USER_CREATED',
      actor: params.actor,
      targetType: 'user',
      targetId: uid,
      summary: `${linkedExistingAuth ? 'Linked existing Firebase Auth' : 'Provisioned'} ${getRoleLabel(profile.role)} user ${profile.fullName} (${profile.employeeId}, ${profile.email}) @ ${profile.branchCode}`,
    });

    showIslandSuccess(
      linkedExistingAuth
        ? `Linked existing Firebase Auth account for ${profile.fullName} (${getRoleLabel(profile.role)}) to this database.`
        : `Created ${getRoleLabel(profile.role)} account for ${profile.fullName}.`,
      linkedExistingAuth ? 'Existing Account Linked' : 'Staff Provisioned'
    );
    return profile;
  } catch (error) {
    const msg = formatFirebaseActionError(error, 'Could not create user account.', 'Create Staff Account');
    showIslandError(msg, 'Provisioning Failed');
    throw new Error(msg);
  } finally {
    await deleteApp(secondaryApp).catch(() => {});
  }
}

export interface ProjectDbSyncResult {
  sourceDatabaseId: string;
  importedUsers: number;
  skippedExisting: number;
  skippedProtected: number;
  importedBranches: number;
}

export async function syncUsersFromProjectDatabase(params: {
  actor: VaultUserProfile;
  sourceDatabaseId: string;
  defaultBranchCode: string;
  defaultBranchName: string;
  defaultRole: VaultRole;
  syncMissingBranches: boolean;
  existingUsers: VaultUserProfile[];
  existingBranches: VaultBranch[];
}): Promise<ProjectDbSyncResult> {
  const sourceDbId = params.sourceDatabaseId.trim() || '(default)';
  if (sourceDbId === firebaseConfig.firestoreDatabaseId) {
    throw new Error('Source database must be different from the active database.');
  }

  const actorIsOwner = isActorSuperAdmin(params.actor);
  if (!actorIsOwner && params.defaultRole === 'SUPER_ADMIN') {
    throw new Error('Only the Super Admin can assign the Super Admin role during sync.');
  }

  const sourceDb = getProjectFirestore(sourceDbId);
  const nowIso = new Date().toISOString();

  // Build branch list (optionally syncing missing branches from the source database)
  const knownBranches = [...params.existingBranches];
  let importedBranches = 0;

  if (params.syncMissingBranches) {
    try {
      const sourceBranchSnap = await getDocs(query(collection(sourceDb, 'branches'), limit(200)));
      const existingCodes = new Set(knownBranches.map((b) => b.branchCode));

      for (const bDoc of sourceBranchSnap.docs) {
        const raw = bDoc.data() as Record<string, any>;
        const code = normalizeBranchCode(raw.branchCode || bDoc.id);
        const name = String(raw.name || '').trim();
        if (!code || !name || existingCodes.has(code)) continue;

        const branchId = String(raw.id || bDoc.id).replace(/[^a-zA-Z0-9_-]/g, '_') || `br_${code.toLowerCase()}`;
        const isExt = Boolean(raw.isExtension && raw.parentBranchCode);
        const parentCode = isExt ? normalizeBranchCode(raw.parentBranchCode).slice(0, 24) : null;
        const branchBatch = writeBatch(db);
        branchBatch.set(
          doc(db, 'branches', branchId),
          sanitizeFirestoreData({
            id: branchId,
            branchCode: code,
            name: name.slice(0, 120),
            address: raw.address ? String(raw.address).slice(0, 240) : '',
            telephone: raw.telephone ? String(raw.telephone).slice(0, 40) : '',
            email: raw.email ? String(raw.email).slice(0, 160) : '',
            active: raw.active !== false,
            isExtension: isExt,
            parentBranchCode: parentCode,
            createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : nowIso,
            updatedAt: nowIso,
          }),
          { merge: true }
        );
        if (isExt && parentCode) {
          branchBatch.set(doc(db, 'branch_links', code), {
            branchCode: code,
            branchName: name.slice(0, 120),
            parentBranchCode: parentCode,
            active: raw.active !== false,
            updatedAt: nowIso,
          });
        }
        await branchBatch.commit();
        const added: VaultBranch = {
          id: branchId,
          branchCode: code,
          name,
          active: raw.active !== false,
          isExtension: isExt,
          parentBranchCode: parentCode,
        };
        knownBranches.push(added);
        existingCodes.add(code);
        importedBranches++;
      }
    } catch {
      // Source database may not have a branches collection or may restrict reading branches; continue with user sync
    }
  }

  let sourceUserSnap;
  try {
    sourceUserSnap = await getDocs(query(collection(sourceDb, 'users'), limit(300)));
  } catch (err) {
    const rawMsg = err instanceof Error ? err.message.toLowerCase() : '';
    if (rawMsg.includes('permission-denied') || rawMsg.includes('missing or insufficient permissions')) {
      throw new Error(
        `Access denied reading "users" from database "${sourceDbId}". Ensure your account has admin read access on "${sourceDbId}", or add existing users directly via Add Staff -> Link Existing Auth User.`
      );
    }
    throw new Error(formatFirebaseActionError(err, `Failed to read users from "${sourceDbId}".`, 'Database Sync'));
  }

  const existingUids = new Set(params.existingUsers.map((u) => u.uid));
  const existingEmails = new Set(
    params.existingUsers.map((u) => u.email.trim().toLowerCase()).filter(Boolean)
  );

  let importedUsers = 0;
  let skippedExisting = 0;
  let skippedProtected = 0;

  for (const uDoc of sourceUserSnap.docs) {
    const raw = uDoc.data() as Record<string, any>;
    const mapped = mapRawUserToVaultProfile(uDoc.id, raw, knownBranches);
    const targetUid = String(raw.uid || uDoc.id).trim();
    const targetEmail = mapped.email.trim().toLowerCase();

    if (!targetEmail || !/^[a-zA-Z0-9_-]{1,128}$/.test(targetUid)) {
      skippedExisting++;
      continue;
    }

    if (existingUids.has(targetUid) || existingEmails.has(targetEmail)) {
      skippedExisting++;
      continue;
    }

    const isSourceSuperAdmin =
      mapped.role === 'SUPER_ADMIN' || targetEmail === SYSTEM_OWNER_EMAIL;

    if (!actorIsOwner && isSourceSuperAdmin) {
      skippedProtected++;
      continue;
    }

    const isSystemOwner = targetEmail === SYSTEM_OWNER_EMAIL;
    const assignedRole: VaultRole = isSystemOwner ? 'SUPER_ADMIN' : params.defaultRole;

    const resolvedBranchCode = mapped.branchCode || normalizeBranchCode(params.defaultBranchCode);
    const resolvedBranchName =
      mapped.branchName ||
      knownBranches.find((b) => b.branchCode === resolvedBranchCode)?.name ||
      params.defaultBranchName ||
      resolvedBranchCode;

    // All newly synced accounts start Suspended (active: false) so Admins manually review & grant access
    const payload = sanitizeFirestoreData({
      uid: targetUid,
      id: targetUid,
      email: targetEmail,
      fullName: mapped.fullName,
      name: mapped.fullName,
      employeeId: mapped.employeeId,
      employeeNumber: mapped.employeeId,
      role: assignedRole,
      branchCode: resolvedBranchCode || '',
      branchName: resolvedBranchName || '',
      branch: resolvedBranchName || '',
      active: isSystemOwner,
      createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : nowIso,
      updatedAt: nowIso,
    });

    const targetRef = doc(db, 'users', targetUid);
    const existingTargetSnap = await getDoc(targetRef);
    if (existingTargetSnap.exists()) {
      existingUids.add(targetUid);
      existingEmails.add(targetEmail);
      skippedExisting++;
      continue;
    }

    await setDoc(targetRef, payload);
    existingUids.add(targetUid);
    existingEmails.add(targetEmail);
    importedUsers++;
  }

  if (importedUsers > 0 || importedBranches > 0) {
    await appendVaultAuditLog({
      branchCode: params.defaultBranchCode || 'SYSTEM',
      date: getTodayDateStr(),
      action: 'USERS_SYNCED_FROM_DB',
      actor: params.actor,
      targetType: 'database',
      targetId: sourceDbId,
      summary: `Synced ${importedUsers} suspended user(s) and ${importedBranches} branch(es) from "${sourceDbId}" database into ${firebaseConfig.firestoreDatabaseId}`,
    });
  }

  showIslandSuccess(
    `Synced ${importedUsers} user(s) as Suspended${importedBranches > 0 ? ` and ${importedBranches} branch(es)` : ''} from "${sourceDbId}". Grant access manually in Branch & Users.`,
    'Database Sync Complete'
  );

  return {
    sourceDatabaseId: sourceDbId,
    importedUsers,
    skippedExisting,
    skippedProtected,
    importedBranches,
  };
}

export async function adminUpdateVaultUser(params: {
  actor: VaultUserProfile;
  target: VaultUserProfile;
  previousRole?: VaultRole;
}): Promise<void> {
  const actorIsOwner = isActorSuperAdmin(params.actor);
  const targetEmail = (params.target.email || '').toLowerCase().trim();
  const targetWasSuperAdmin =
    params.previousRole === 'SUPER_ADMIN' || targetEmail === SYSTEM_OWNER_EMAIL;

  if (!actorIsOwner && (targetWasSuperAdmin || params.target.role === 'SUPER_ADMIN')) {
    throw new Error('Access Denied: Admins cannot modify Super Admin accounts or assign the Super Admin role.');
  }

  const targetDocId = (params.target.docId || params.target.uid).slice(0, 128);
  const cleanUid = params.target.uid.slice(0, 128);
  const cleanEmpId = ((params.target.employeeId || '').trim() || cleanUid.slice(0, 12)).slice(0, 40);
  const cleanFullName = ((params.target.fullName || '').trim() || targetEmail || 'Staff Member').slice(0, 120);
  const cleanBranchCode = normalizeBranchCode(params.target.branchCode).slice(0, 24);
  const cleanBranchName = ((params.target.branchName || '').trim() || cleanBranchCode).slice(0, 120);
  const cleanRole = sanitizeVaultRole(params.target.role);
  const path = `users/${targetDocId}`;
  try {
    await updateDoc(doc(db, 'users', targetDocId), {
      uid: cleanUid,
      employeeId: cleanEmpId,
      employeeNumber: cleanEmpId,
      fullName: cleanFullName,
      name: cleanFullName,
      branchCode: cleanBranchCode,
      branchName: cleanBranchName,
      branch: cleanBranchName,
      role: cleanRole,
      active: Boolean(params.target.active),
      updatedAt: new Date().toISOString(),
    });

    await appendVaultAuditLog({
      branchCode: params.target.branchCode || 'SYSTEM',
      date: getTodayDateStr(),
      action: 'USER_UPDATED',
      actor: params.actor,
      targetType: 'user',
      targetId: targetDocId,
      summary: `Updated ${params.target.fullName} (${params.target.employeeId}, ${params.target.email}): ${getRoleLabel(params.target.role)} @ ${params.target.branchCode || 'SYSTEM'} (${params.target.active ? 'Active' : 'Suspended'})`,
    });

    showIslandSuccess(`Updated ${params.target.fullName}.`, 'Staff Profile Saved');
  } catch (error) {
    const msg = formatFirebaseActionError(error, 'Could not update staff profile.', 'Update Staff Profile');
    showIslandError(msg, 'Update Failed');
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

function getTimestampSeconds(ts: unknown): number {
  if (!ts) return 0;
  if (typeof ts === 'object' && ts !== null && 'seconds' in ts) {
    return Number((ts as any).seconds || 0);
  }
  if (typeof ts === 'string') {
    const parsed = Date.parse(ts);
    return Number.isNaN(parsed) ? 0 : Math.floor(parsed / 1000);
  }
  return 0;
}

function inDateRange(dateStr: string | undefined | null, fromDate: string, toDate: string, isLifetime: boolean): boolean {
  if (!dateStr) return false;
  if (isLifetime) return true;
  return dateStr >= fromDate && dateStr <= toDate;
}

async function queryCollectionByBranchWithDateFallback<T extends { id?: string; date?: string }>(params: {
  collectionName: 'vault_movements' | 'daily_balances' | 'audit_logs' | 'extension_balances';
  branchField?: 'branchCode' | 'parentBranchCode';
  branchValue: string;
  fromDate: string;
  toDate: string;
  isLifetime: boolean;
  rangeLimit?: number;
  fallbackLimit?: number;
}): Promise<{ items: T[]; hitCap: boolean }> {
  const {
    collectionName,
    branchField = 'branchCode',
    branchValue,
    fromDate,
    toDate,
    isLifetime,
    rangeLimit = 2500,
    fallbackLimit = 3500,
  } = params;

  if (!isLifetime) {
    try {
      const snap = await getDocs(
        query(
          collection(db, collectionName),
          where(branchField, '==', branchValue),
          where('date', '>=', fromDate),
          where('date', '<=', toDate),
          limit(rangeLimit)
        )
      );
      return {
        items: snap.docs.map((d) => ({ ...(d.data() as T), id: (d.data() as any).id || d.id })),
        hitCap: snap.size >= rangeLimit,
      };
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      const msg = err instanceof Error ? err.message.toLowerCase() : '';
      if (
        code !== 'failed-precondition' &&
        !msg.includes('index') &&
        !msg.includes('failed-precondition')
      ) {
        throw err;
      }
    }
  }

  const snap = await getDocs(
    query(
      collection(db, collectionName),
      where(branchField, '==', branchValue),
      limit(fallbackLimit)
    )
  );
  const items = snap.docs
    .map((d) => ({ ...(d.data() as T), id: (d.data() as any).id || d.id }))
    .filter((item) => inDateRange(item.date, fromDate, toDate, isLifetime));
  return {
    items,
    hitCap: snap.size >= fallbackLimit,
  };
}

export async function fetchPeriodReportData(params: {
  branchCode: string;
  scope: ReportBranchScope;
  linkedExtensionCodes?: string[];
  fromDate: string;
  toDate: string;
  isLifetime?: boolean;
  canAccessAllBranches?: boolean;
}): Promise<BranchPeriodReportData> {
  const {
    branchCode,
    scope,
    linkedExtensionCodes = [],
    fromDate,
    toDate,
    isLifetime = false,
    canAccessAllBranches = false,
  } = params;

  const cleanFrom = fromDate <= toDate ? fromDate : toDate;
  const cleanTo = fromDate <= toDate ? toDate : fromDate;
  const truncatedWarnings: string[] = [];

  const movementsMap = new Map<string, VaultMovement>();
  const dailyMap = new Map<string, DailyBalanceRecord>();
  const extMap = new Map<string, ExtensionBranchBalance>();
  const bagMap = new Map<string, TellerCashBag>();
  const auditMap = new Map<string, VaultAuditLog>();

  try {
    if (scope === 'ALL' && canAccessAllBranches) {
      const queryCap = 3000;
      const [movSnap, balSnap, extSnap, bagSnap, audSnap] = await Promise.all([
        getDocs(
          isLifetime
            ? query(collection(db, 'vault_movements'), limit(queryCap))
            : query(
                collection(db, 'vault_movements'),
                where('date', '>=', cleanFrom),
                where('date', '<=', cleanTo),
                limit(queryCap)
              )
        ),
        getDocs(
          isLifetime
            ? query(collection(db, 'daily_balances'), limit(queryCap))
            : query(
                collection(db, 'daily_balances'),
                where('date', '>=', cleanFrom),
                where('date', '<=', cleanTo),
                limit(queryCap)
              )
        ),
        getDocs(
          isLifetime
            ? query(collection(db, 'extension_balances'), limit(2000))
            : query(
                collection(db, 'extension_balances'),
                where('date', '>=', cleanFrom),
                where('date', '<=', cleanTo),
                limit(2000)
              )
        ),
        getDocs(query(collection(db, 'teller_cash_bags'), limit(2500))),
        getDocs(
          isLifetime
            ? query(collection(db, 'audit_logs'), limit(1500))
            : query(
                collection(db, 'audit_logs'),
                where('date', '>=', cleanFrom),
                where('date', '<=', cleanTo),
                limit(1500)
              )
        ),
      ]);

      if (movSnap.size >= queryCap) truncatedWarnings.push(`Movements reached ${queryCap} record limit`);
      if (balSnap.size >= queryCap) truncatedWarnings.push(`Daily balances reached ${queryCap} record limit`);

      movSnap.docs.forEach((d) => {
        const m = d.data() as VaultMovement;
        movementsMap.set(m.id || d.id, { ...m, id: m.id || d.id });
      });
      balSnap.docs.forEach((d) => {
        const b = d.data() as DailyBalanceRecord;
        dailyMap.set(b.id || d.id, { ...b, id: b.id || d.id });
      });
      extSnap.docs.forEach((d) => {
        const e = d.data() as ExtensionBranchBalance;
        extMap.set(e.id || d.id, { ...e, id: e.id || d.id });
      });
      bagSnap.docs.forEach((d) => {
        const bag = d.data() as TellerCashBag;
        const id = bag.id || d.id;
        const lodgedInRange = inDateRange(bag.lodgeDate, cleanFrom, cleanTo, isLifetime);
        const issuedInRange = Boolean(bag.issuedDate && inDateRange(bag.issuedDate, cleanFrom, cleanTo, isLifetime));
        const heldDuringRange = bag.status === 'HELD' && bag.lodgeDate <= cleanTo;
        if (isLifetime || lodgedInRange || issuedInRange || heldDuringRange) {
          bagMap.set(id, { ...bag, id });
        }
      });
      audSnap.docs.forEach((d) => {
        const a = d.data() as VaultAuditLog;
        auditMap.set(a.id || d.id, { ...a, id: a.id || d.id });
      });
    } else {
      const targetCodes = Array.from(
        new Set(
          scope === 'CONSOLIDATED'
            ? [branchCode, ...linkedExtensionCodes].filter(Boolean)
            : [branchCode].filter(Boolean)
        )
      );

      for (const code of targetCodes) {
        const isPrimaryBranch = code === branchCode;
        const wrapSub = <R>(promise: Promise<R>, fallback: R): Promise<R> =>
          isPrimaryBranch
            ? promise
            : promise.catch(() => {
                truncatedWarnings.push(`Skipped extension ${code} (link/permission pending)`);
                return fallback;
              });

        const [movRes, balRes, bagItems, audRes] = await Promise.all([
          wrapSub(
            queryCollectionByBranchWithDateFallback<VaultMovement>({
              collectionName: 'vault_movements',
              branchValue: code,
              fromDate: cleanFrom,
              toDate: cleanTo,
              isLifetime,
            }),
            { items: [] as VaultMovement[], hitCap: false }
          ),
          wrapSub(
            queryCollectionByBranchWithDateFallback<DailyBalanceRecord>({
              collectionName: 'daily_balances',
              branchValue: code,
              fromDate: cleanFrom,
              toDate: cleanTo,
              isLifetime,
            }),
            { items: [] as DailyBalanceRecord[], hitCap: false }
          ),
          wrapSub(
            getDocs(
              query(
                collection(db, 'teller_cash_bags'),
                where('branchCode', '==', code),
                limit(1500)
              )
            ).then((snap) =>
              snap.docs.map((d) => ({ ...(d.data() as TellerCashBag), id: (d.data() as any).id || d.id }))
            ),
            [] as TellerCashBag[]
          ),
          queryCollectionByBranchWithDateFallback<VaultAuditLog>({
            collectionName: 'audit_logs',
            branchValue: code,
            fromDate: cleanFrom,
            toDate: cleanTo,
            isLifetime,
            rangeLimit: 1000,
            fallbackLimit: 1200,
          }).catch(() => ({ items: [] as VaultAuditLog[], hitCap: false })),
        ]);

        if (movRes.hitCap) truncatedWarnings.push(`Movements for ${code} reached query cap`);
        if (balRes.hitCap) truncatedWarnings.push(`Daily balances for ${code} reached query cap`);

        movRes.items.forEach((m) => movementsMap.set(m.id, m));
        balRes.items.forEach((b) => dailyMap.set(b.id, b));
        audRes.items.forEach((a) => auditMap.set(a.id, a));
        bagItems.forEach((bag) => {
          const lodgedInRange = inDateRange(bag.lodgeDate, cleanFrom, cleanTo, isLifetime);
          const issuedInRange = Boolean(bag.issuedDate && inDateRange(bag.issuedDate, cleanFrom, cleanTo, isLifetime));
          const heldDuringRange = bag.status === 'HELD' && bag.lodgeDate <= cleanTo;
          if (isLifetime || lodgedInRange || issuedInRange || heldDuringRange) {
            bagMap.set(bag.id, bag);
          }
        });
      }

      if (scope === 'CONSOLIDATED' || linkedExtensionCodes.length > 0) {
        const extByParent = await queryCollectionByBranchWithDateFallback<ExtensionBranchBalance>({
          collectionName: 'extension_balances',
          branchField: 'parentBranchCode',
          branchValue: branchCode,
          fromDate: cleanFrom,
          toDate: cleanTo,
          isLifetime,
          rangeLimit: 1500,
          fallbackLimit: 2000,
        }).catch(() => ({ items: [] as ExtensionBranchBalance[], hitCap: false }));
        extByParent.items.forEach((e) => extMap.set(e.id, e));
      } else {
        const extOwn = await queryCollectionByBranchWithDateFallback<ExtensionBranchBalance>({
          collectionName: 'extension_balances',
          branchField: 'branchCode',
          branchValue: branchCode,
          fromDate: cleanFrom,
          toDate: cleanTo,
          isLifetime,
          rangeLimit: 1000,
          fallbackLimit: 1200,
        }).catch(() => ({ items: [] as ExtensionBranchBalance[], hitCap: false }));
        extOwn.items.forEach((e) => extMap.set(e.id, e));
      }
    }
  } catch (error) {
    const msg = formatFirebaseActionError(error, 'Failed to load period report records.', 'Reports Query');
    showIslandError(msg, 'Report Query Failed');
    throw new Error(msg);
  }

  const movements = Array.from(movementsMap.values()).sort((a, b) => {
    const dCmp = (b.date || '').localeCompare(a.date || '');
    if (dCmp !== 0) return dCmp;
    return getTimestampSeconds(b.createdAt) - getTimestampSeconds(a.createdAt);
  });

  const dailyBalances = Array.from(dailyMap.values()).sort((a, b) =>
    (b.date || '').localeCompare(a.date || '')
  );

  const extensionBalances = Array.from(extMap.values()).sort((a, b) => {
    const dCmp = (b.date || '').localeCompare(a.date || '');
    if (dCmp !== 0) return dCmp;
    return (a.branchCode || '').localeCompare(b.branchCode || '', undefined, { numeric: true });
  });

  const tellerCashBags = Array.from(bagMap.values()).sort((a, b) => {
    const tCmp = (a.tellerNumber || '').localeCompare(b.tellerNumber || '', undefined, {
      numeric: true,
      sensitivity: 'base',
    });
    if (tCmp !== 0) return tCmp;
    return (b.lodgeDate || '').localeCompare(a.lodgeDate || '');
  });

  const auditLogs = Array.from(auditMap.values()).sort((a, b) => {
    const dCmp = (b.date || '').localeCompare(a.date || '');
    if (dCmp !== 0) return dCmp;
    return getTimestampSeconds(b.createdAt) - getTimestampSeconds(a.createdAt);
  });

  return {
    movements,
    dailyBalances,
    extensionBalances,
    tellerCashBags,
    auditLogs,
    fetchedAt: new Date().toISOString(),
    truncatedWarnings,
  };
}

