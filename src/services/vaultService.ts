import { initializeApp, deleteApp } from 'firebase/app';
import {
  getAuth,
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signOut,
} from 'firebase/auth';
import {
  collection,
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
  type Unsubscribe,
} from 'firebase/firestore';
import { db, firebaseConfig, getProjectFirestore } from '../firebase/config';
import { handleFirestoreError, OperationType } from '../firebase/errors';
import {
  DailyBalanceRecord,
  DenominationCounts,
  FourBookCounts,
  MovementDirection,
  VaultAuditLog,
  VaultBookType,
  VaultBranch,
  VaultMovement,
  VaultOpeningBalance,
  VaultRole,
  VaultUserProfile,
} from '../types/vault';
import {
  calculateBookTotalLkr,
  calculateFourBooksTotalLkr,
  createEmptyFourBookCounts,
  generateVerificationHash,
  getBookMeta,
  getRoleLabel,
  getTodayDateStr,
  normalizeDenominationCounts,
  normalizeFourBookCounts,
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
  } else if (rawRole === 'MANAGER' || rawRoleLower === 'manager' || rawRole === 'CHECKER' || rawRoleLower === 'checker') {
    role = 'MANAGER';
  } else if (rawRole === 'SUPERVISOR' || rawRoleLower === 'supervisor') {
    role = 'SUPERVISOR';
  } else if (
    rawRole === 'USER' ||
    rawRole === 'MAKER' ||
    rawRoleLower === 'user' ||
    rawRoleLower === 'maker' ||
    rawRoleLower === 'employee' ||
    rawRoleLower === 'staff'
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
  const actualRole = params.actor.actualRole || params.actor.role;
  const actedAsRole = params.actor.role;

  const payload = sanitizeFirestoreData({
    id,
    branchCode: safeBranch.slice(0, 24),
    date: params.date || getTodayDateStr(),
    action: params.action.trim().slice(0, 64),
    actorUid: params.actor.uid.slice(0, 128),
    actorName: (params.actor.fullName || 'Staff Member').trim().slice(0, 120),
    actorEmployeeId: (params.actor.employeeId || 'STAFF').trim().slice(0, 40),
    actorEmail: (params.actor.email || '').trim().slice(0, 160),
    actorRole: String(actualRole).slice(0, 32),
    actedAsRole: String(actedAsRole).slice(0, 32),
    targetType: params.targetType.trim().slice(0, 40),
    targetId: params.targetId.trim().slice(0, 128),
    summary: params.summary.trim().slice(0, 500),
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
        return {
          id: String(data.id || d.id),
          branchCode: normalizeBranchCode(data.branchCode || d.id),
          name: String(data.name || 'Unnamed Branch'),
          address: data.address ? String(data.address) : undefined,
          telephone: data.telephone ? String(data.telephone) : undefined,
          email: data.email ? String(data.email) : undefined,
          notes: data.notes ? String(data.notes) : undefined,
          active: data.active !== false,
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
          return {
            id: String(data.id || d.id),
            branchCode: normalizeBranchCode(data.branchCode || d.id),
            name: String(data.name || 'Unnamed Branch'),
            address: data.address ? String(data.address) : undefined,
            telephone: data.telephone ? String(data.telephone) : undefined,
            email: data.email ? String(data.email) : undefined,
            notes: data.notes ? String(data.notes) : undefined,
            active: data.active !== false,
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
  const normalized = normalizeFourBookCounts(params.books);
  const totalLkr = calculateFourBooksTotalLkr(normalized);
  const path = `vault_openings/${params.branchCode}`;

  try {
    await setDoc(doc(db, 'vault_openings', params.branchCode), {
      branchCode: params.branchCode.slice(0, 24),
      branchName: (params.branchName || params.branchCode).trim().slice(0, 120),
      effectiveDate: params.effectiveDate,
      books: normalized,
      totalLkr,
      updatedByUid: params.actor.uid.slice(0, 128),
      updatedByName: (params.actor.fullName || 'Staff Member').trim().slice(0, 120),
      updatedAt: serverTimestamp(),
    });

    await appendVaultAuditLog({
      branchCode: params.branchCode,
      date: params.effectiveDate,
      action: 'OPENING_INITIALIZED',
      actor: params.actor,
      targetType: 'vault_opening',
      targetId: params.branchCode,
      summary: `Set baseline opening vault stock for ${params.branchCode} (as ${getRoleLabel(params.actor.role)})`,
      amountLkr: totalLkr,
    });

    showIslandSuccess('Opening vault stock saved successfully.', 'Opening Stock Updated');
  } catch (error) {
    showIslandError(formatFirebaseActionError(error, 'Failed to save opening stock.', 'Opening Stock'), 'Save Rejected');
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function createVaultMovement(params: {
  actor: VaultUserProfile;
  date: string;
  bookType: VaultBookType;
  direction: MovementDirection;
  category: string;
  referenceNo: string;
  counterparty: string;
  remarks?: string;
  denominations: DenominationCounts;
}): Promise<VaultMovement> {
  const normalizedDenoms = normalizeDenominationCounts(params.bookType, params.denominations);
  const totalAmount = calculateBookTotalLkr(params.bookType, normalizedDenoms);
  if (totalAmount <= 0) {
    throw new Error('Total movement amount must be greater than LKR 0.00.');
  }

  const id = makeDocId('mov');
  const movement: VaultMovement = {
    id,
    branchCode: params.actor.branchCode.slice(0, 24),
    branchName: (params.actor.branchName || params.actor.branchCode).trim().slice(0, 120),
    date: params.date,
    bookType: params.bookType,
    direction: params.direction,
    category: params.category.trim().slice(0, 80),
    referenceNo: params.referenceNo.trim().slice(0, 64),
    counterparty: params.counterparty.trim().slice(0, 120),
    remarks: (params.remarks || '').trim().slice(0, 500),
    denominations: normalizedDenoms,
    totalAmount,
    status: 'PENDING',
    makerUid: params.actor.uid.slice(0, 128),
    makerName: (params.actor.fullName || 'Staff Member').trim().slice(0, 120),
    makerEmployeeId: (params.actor.employeeId || 'STAFF').trim().slice(0, 40),
    makerEmail: (params.actor.email || '').trim().slice(0, 160),
    makerRole: String(params.actor.actualRole || params.actor.role).slice(0, 32),
    actedAsRole: String(params.actor.role).slice(0, 32),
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

  try {
    await setDoc(doc(db, 'vault_movements', id), sanitizeFirestoreData(movement));
    await appendVaultAuditLog({
      branchCode: params.actor.branchCode,
      date: params.date,
      action: 'MOVEMENT_SUBMITTED',
      actor: params.actor,
      targetType: 'vault_movement',
      targetId: id,
      summary: `${params.direction} ${getBookMeta(params.bookType).shortLabel} (${params.referenceNo}) submitted for Supervisor recommendation`,
      amountLkr: totalAmount,
    });
    showIslandSuccess(
      `${params.direction} movement (${params.referenceNo}) submitted for Supervisor recommendation.`,
      'Submitted to Supervisor'
    );
    return movement;
  } catch (error) {
    const msg = formatFirebaseActionError(error, 'Failed to submit vault movement.', 'Record Movement');
    showIslandError(msg, 'Submission Blocked');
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
      supervisorUid: supervisor.uid,
      supervisorName: supervisor.fullName.trim().slice(0, 120),
      supervisorEmployeeId: supervisor.employeeId.trim().slice(0, 40),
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
      summary: `Recommended ${movement.direction} ${getBookMeta(movement.bookType).shortLabel} (${movement.referenceNo}) for Manager approval`,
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
      checkerUid: checker.uid,
      checkerName: checker.fullName.trim().slice(0, 120),
      checkerEmployeeId: checker.employeeId.trim().slice(0, 40),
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
      summary: `Approved ${movement.direction} ${getBookMeta(movement.bookType).shortLabel} (${movement.referenceNo})`,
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
  const cleanReason = rejectionReason.trim();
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
      checkerUid: checker.uid,
      checkerName: checker.fullName.trim().slice(0, 120),
      checkerEmployeeId: checker.employeeId.trim().slice(0, 40),
      rejectedByRole: checker.role,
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

export async function savePhysicalVaultCount(params: {
  actor: VaultUserProfile;
  date: string;
  openingBooks: FourBookCounts;
  approvedIssuedBooks: FourBookCounts;
  approvedLodgedBooks: FourBookCounts;
  expectedClosingBooks: FourBookCounts;
  physicalCountBooks: FourBookCounts;
  varianceRemarks: string;
  submitForSignoff: boolean;
  existingRecord: DailyBalanceRecord | null;
}): Promise<void> {
  const cleanBranchCode = normalizeBranchCode(params.actor.branchCode).slice(0, 24);
  if (!cleanBranchCode) {
    throw new Error('Select a valid branch before saving a physical vault count.');
  }
  const balanceId = `${cleanBranchCode}_${params.date}`;
  const path = `daily_balances/${balanceId}`;
  const openingTotalLkr = calculateFourBooksTotalLkr(params.openingBooks);
  const expectedClosingTotalLkr = calculateFourBooksTotalLkr(params.expectedClosingBooks);
  const physicalCountTotalLkr = calculateFourBooksTotalLkr(params.physicalCountBooks);
  const varianceTotalLkr = physicalCountTotalLkr - expectedClosingTotalLkr;

  const status = params.submitForSignoff ? 'COUNT_SUBMITTED' : 'OPEN';

  const docRef = doc(db, 'daily_balances', balanceId);
  const cleanRemarks = params.varianceRemarks.trim().slice(0, 500) || null;
  if (params.submitForSignoff && varianceTotalLkr !== 0 && (!cleanRemarks || cleanRemarks.length < 3)) {
    throw new Error('A non-zero variance requires a Variance Explanation (at least 3 characters) before submitting.');
  }

  try {
    const existingSnap = await getDoc(docRef);
    const existingData = existingSnap.exists() ? (existingSnap.data() as Record<string, any>) : null;
    if (existingData?.status === 'CLOSED') {
      throw new Error(`EOD Register for ${params.date} is already CLOSED and locked.`);
    }

    const mutableFields: Record<string, any> = {
      branchName: (params.actor.branchName?.trim() || cleanBranchCode || 'Branch').slice(0, 120),
      status,
      openingBooks: normalizeFourBookCounts(params.openingBooks),
      approvedIssuedBooks: normalizeFourBookCounts(params.approvedIssuedBooks),
      approvedLodgedBooks: normalizeFourBookCounts(params.approvedLodgedBooks),
      expectedClosingBooks: normalizeFourBookCounts(params.expectedClosingBooks),
      physicalCountBooks: normalizeFourBookCounts(params.physicalCountBooks),
      openingTotalLkr,
      expectedClosingTotalLkr,
      physicalCountTotalLkr,
      varianceTotalLkr,
      varianceRemarks: cleanRemarks,
      countedByUid: params.actor.uid.slice(0, 128),
      countedByName: (params.actor.fullName?.trim() || 'Staff Member').slice(0, 120),
      countedByEmployeeId: (params.actor.employeeId?.trim() || 'STAFF').slice(0, 40),
      countedAt: serverTimestamp(),
      supervisorUid: null,
      supervisorName: null,
      supervisorEmployeeId: null,
      recommendedAt: null,
      checkerUid: null,
      checkerName: null,
      checkerEmployeeId: null,
      closedAt: null,
      verificationHash: null,
      updatedAt: serverTimestamp(),
    };

    if (existingData) {
      if (!existingData.id) mutableFields.id = balanceId;
      if (!existingData.branchCode) mutableFields.branchCode = cleanBranchCode;
      if (!existingData.date) mutableFields.date = params.date;
      if (!existingData.createdAt) mutableFields.createdAt = serverTimestamp();
      await updateDoc(docRef, mutableFields);
    } else {
      await setDoc(docRef, {
        id: balanceId,
        branchCode: cleanBranchCode,
        date: params.date,
        ...mutableFields,
        createdAt: serverTimestamp(),
      });
    }

    await appendVaultAuditLog({
      branchCode: params.actor.branchCode,
      date: params.date,
      action: params.submitForSignoff ? 'PHYSICAL_COUNT_SUBMITTED' : 'PHYSICAL_COUNT_SAVED',
      actor: params.actor,
      targetType: 'daily_balance',
      targetId: balanceId,
      summary: params.submitForSignoff
        ? `Submitted physical vault count for Supervisor recommendation (Variance: LKR ${varianceTotalLkr.toLocaleString()})`
        : `Saved draft physical vault count`,
      amountLkr: physicalCountTotalLkr,
    });

    showIslandSuccess(
      params.submitForSignoff
        ? 'Physical count submitted to Supervisor for recommendation.'
        : 'Physical count saved.',
      params.submitForSignoff ? 'Submitted to Supervisor' : 'Count Saved'
    );
  } catch (error) {
    const msg = formatFirebaseActionError(error, 'Could not save physical vault count.', 'Physical Count');
    showIslandError(msg, 'Save Rejected');
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function recommendEodCount(params: {
  supervisor: VaultUserProfile;
  balance: DailyBalanceRecord;
  pendingCount: number;
}): Promise<void> {
  const { supervisor, balance, pendingCount } = params;
  const superAdminOverride = isActorSuperAdmin(supervisor);

  if (balance.status !== 'COUNT_SUBMITTED') {
    throw new Error('Physical count must be submitted before Supervisor recommendation.');
  }
  if (pendingCount > 0) {
    throw new Error(
      `Cannot recommend EOD register while ${pendingCount} movement(s) are still unapproved.`
    );
  }
  if (!superAdminOverride && balance.countedByUid && balance.countedByUid === supervisor.uid) {
    throw new Error('Dual Control Violation: Recommending Supervisor must differ from the submitting User.');
  }
  if (balance.varianceTotalLkr !== 0 && !balance.varianceRemarks?.trim()) {
    throw new Error('Non-zero variance requires a recorded variance explanation before recommending.');
  }

  const path = `daily_balances/${balance.id}`;
  try {
    await updateDoc(doc(db, 'daily_balances', balance.id), {
      status: 'RECOMMENDED',
      supervisorUid: supervisor.uid.slice(0, 128),
      supervisorName: (supervisor.fullName || 'Supervisor').trim().slice(0, 120),
      supervisorEmployeeId: (supervisor.employeeId || 'SUP').trim().slice(0, 40),
      recommendedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    await appendVaultAuditLog({
      branchCode: balance.branchCode,
      date: balance.date,
      action: 'EOD_RECOMMENDED',
      actor: supervisor,
      targetType: 'daily_balance',
      targetId: balance.id,
      summary: `Recommended EOD Vault Count (${balance.date}) for Manager verification & lock`,
      amountLkr: balance.physicalCountTotalLkr,
    });

    showIslandSuccess(
      `Recommended EOD register for ${balance.date} to Manager.`,
      'EOD Count Recommended'
    );
  } catch (error) {
    const msg = formatFirebaseActionError(error, 'Could not recommend EOD register.', 'Recommend EOD');
    showIslandError(msg, 'EOD Recommendation Rejected');
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function verifyAndCloseEod(params: {
  checker: VaultUserProfile;
  balance: DailyBalanceRecord;
  pendingCount: number;
}): Promise<void> {
  const { checker, balance, pendingCount } = params;
  const superAdminOverride = isActorSuperAdmin(checker);

  if (balance.status !== 'RECOMMENDED') {
    throw new Error('EOD count must be RECOMMENDED by a Supervisor before Manager approval & lock.');
  }
  if (pendingCount > 0) {
    throw new Error(
      `Cannot close EOD register while ${pendingCount} movement(s) remain unapproved.`
    );
  }
  if (
    !superAdminOverride &&
    ((balance.countedByUid && balance.countedByUid === checker.uid) ||
      (balance.supervisorUid && balance.supervisorUid === checker.uid))
  ) {
    throw new Error('Dual Control Violation: Approving Manager must differ from submitting User and recommending Supervisor.');
  }
  if (balance.varianceTotalLkr !== 0 && !balance.varianceRemarks?.trim()) {
    throw new Error('Non-zero variance requires a recorded variance explanation before closing.');
  }

  const verificationHash = await generateVerificationHash({
    branchCode: balance.branchCode,
    date: balance.date,
    expectedClosingTotalLkr: balance.expectedClosingTotalLkr,
    physicalCountTotalLkr: balance.physicalCountTotalLkr,
    varianceTotalLkr: balance.varianceTotalLkr,
    countedByUid: balance.countedByUid || 'SYSTEM',
    checkerUid: checker.uid,
  });

  const path = `daily_balances/${balance.id}`;
  try {
    await updateDoc(doc(db, 'daily_balances', balance.id), {
      status: 'CLOSED',
      checkerUid: checker.uid.slice(0, 128),
      checkerName: (checker.fullName || 'Manager').trim().slice(0, 120),
      checkerEmployeeId: (checker.employeeId || 'MGR').trim().slice(0, 40),
      closedAt: serverTimestamp(),
      verificationHash: verificationHash.slice(0, 128),
      updatedAt: serverTimestamp(),
    });

    await appendVaultAuditLog({
      branchCode: balance.branchCode,
      date: balance.date,
      action: 'EOD_APPROVED_LOCKED',
      actor: checker,
      targetType: 'daily_balance',
      targetId: balance.id,
      summary: `Approved & Locked Official EOD Vault Register (${verificationHash})`,
      amountLkr: balance.physicalCountTotalLkr,
    });

    showIslandSuccess(
      `EOD Register locked for ${balance.date}. Hash: ${verificationHash}`,
      'EOD Approved & Locked'
    );
  } catch (error) {
    const msg = formatFirebaseActionError(error, 'Could not lock EOD register.', 'Lock EOD Register');
    showIslandError(msg, 'EOD Lock Rejected');
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function saveVaultBranch(params: {
  branch: VaultBranch;
  actor: VaultUserProfile;
}): Promise<void> {
  const cleanCode = normalizeBranchCode(params.branch.branchCode);
  const id = params.branch.id || `br_${cleanCode.toLowerCase()}`;
  const path = `branches/${id}`;
  const nowIso = new Date().toISOString();

  try {
    await setDoc(
      doc(db, 'branches', id),
      sanitizeFirestoreData({
        id: id.slice(0, 128),
        branchCode: cleanCode.slice(0, 24),
        name: params.branch.name.trim().slice(0, 120),
        address: (params.branch.address?.trim() || '').slice(0, 240),
        telephone: (params.branch.telephone?.trim() || '').slice(0, 40),
        email: (params.branch.email?.trim() || '').slice(0, 160),
        active: params.branch.active !== false,
        createdAt: params.branch.createdAt || nowIso,
        updatedAt: nowIso,
      }),
      { merge: true }
    );

    await appendVaultAuditLog({
      branchCode: cleanCode,
      date: getTodayDateStr(),
      action: 'BRANCH_UPDATED',
      actor: params.actor,
      targetType: 'branch',
      targetId: id,
      summary: `Saved branch ${cleanCode} — ${params.branch.name.trim()}`,
    });

    showIslandSuccess(`Branch ${cleanCode} saved.`, 'Branch Directory Updated');
  } catch (error) {
    const msg = formatFirebaseActionError(error, 'Could not save branch.', 'Save Branch');
    showIslandError(msg, 'Branch Save Failed');
    handleFirestoreError(error, OperationType.WRITE, path);
  }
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
        await setDoc(
          doc(db, 'branches', branchId),
          sanitizeFirestoreData({
            id: branchId,
            branchCode: code,
            name,
            address: raw.address ? String(raw.address).slice(0, 240) : '',
            telephone: raw.telephone ? String(raw.telephone).slice(0, 40) : '',
            email: raw.email ? String(raw.email).slice(0, 160) : '',
            active: raw.active !== false,
            createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : nowIso,
            updatedAt: nowIso,
          }),
          { merge: true }
        );
        const added: VaultBranch = { id: branchId, branchCode: code, name, active: raw.active !== false };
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

    const rawRoleStr = String(raw.role || '').trim();
    const isSourceSuperAdmin =
      mapped.role === 'SUPER_ADMIN' || targetEmail === SYSTEM_OWNER_EMAIL;

    if (!actorIsOwner && isSourceSuperAdmin) {
      skippedProtected++;
      continue;
    }

    // Preserve explicit Vault roles if recognized; otherwise apply chosen defaultRole
    const recognizedVaultRoles = new Set(['USER', 'SUPERVISOR', 'MANAGER', 'ADMIN', 'SUPER_ADMIN']);
    const assignedRole: VaultRole =
      targetEmail === SYSTEM_OWNER_EMAIL
        ? 'SUPER_ADMIN'
        : recognizedVaultRoles.has(rawRoleStr.toUpperCase())
        ? mapped.role
        : params.defaultRole;

    const resolvedBranchCode = mapped.branchCode || normalizeBranchCode(params.defaultBranchCode);
    const resolvedBranchName =
      mapped.branchName ||
      knownBranches.find((b) => b.branchCode === resolvedBranchCode)?.name ||
      params.defaultBranchName ||
      resolvedBranchCode;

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
      active: mapped.active,
      createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : nowIso,
      updatedAt: nowIso,
    });

    await setDoc(doc(db, 'users', targetUid), payload, { merge: true });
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
      summary: `Synced ${importedUsers} user(s) and ${importedBranches} branch(es) from "${sourceDbId}" database into ${firebaseConfig.firestoreDatabaseId}`,
    });
  }

  showIslandSuccess(
    `Synced ${importedUsers} user(s)${importedBranches > 0 ? ` and ${importedBranches} branch(es)` : ''} from "${sourceDbId}".`,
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

  const targetDocId = params.target.docId || params.target.uid;
  const path = `users/${targetDocId}`;
  try {
    await updateDoc(doc(db, 'users', targetDocId), {
      uid: params.target.uid,
      employeeId: params.target.employeeId.trim(),
      fullName: params.target.fullName.trim(),
      name: params.target.fullName.trim(),
      branchCode: normalizeBranchCode(params.target.branchCode),
      branchName: params.target.branchName.trim(),
      branch: params.target.branchName.trim(),
      role: params.target.role,
      active: params.target.active,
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
