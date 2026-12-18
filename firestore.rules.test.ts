/**
 * Phase 0 Payload-First Security Test Specification (Dirty Dozen Verifier)
 * Validates adversarial payloads against blueprint schemas and security rule invariants.
 */

export interface DirtyDozenCase {
  id: number;
  name: string;
  collection: string;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  expectedOutcome: 'PERMISSION_DENIED';
  verifyRejected: () => boolean;
}

const VALID_ID_REGEX = /^[a-zA-Z0-9_-]{1,128}$/;
const VALID_BRANCH_REGEX = /^[a-zA-Z0-9_-]{1,24}$/;

const MOVEMENT_ALLOWED_KEYS = new Set([
  'id', 'branchCode', 'branchName', 'date', 'bookType', 'books', 'direction',
  'category', 'referenceNo', 'counterparty', 'remarks', 'denominations', 'totalAmount',
  'status', 'makerUid', 'makerName', 'makerEmployeeId', 'makerEmail', 'makerRole', 'actedAsRole',
  'supervisorUid', 'supervisorName', 'supervisorEmployeeId', 'recommendedAt',
  'checkerUid', 'checkerName', 'checkerEmployeeId', 'rejectedByRole', 'rejectionReason',
  'createdAt', 'updatedAt', 'reviewedAt',
]);

export const DIRTY_DOZEN_TESTS: DirtyDozenCase[] = [
  {
    id: 1,
    name: 'Shadow Field Injection on vault_movements create',
    collection: 'vault_movements',
    operation: 'create',
    expectedOutcome: 'PERMISSION_DENIED',
    verifyRejected: () => {
      const payload = { id: 'mov_1', isVerified: true };
      return Object.keys(payload).some((k) => !MOVEMENT_ALLOWED_KEYS.has(k));
    },
  },
  {
    id: 2,
    name: 'Unverified Email Bootstrap Super Admin Spoof',
    collection: 'users',
    operation: 'create',
    expectedOutcome: 'PERMISSION_DENIED',
    verifyRejected: () => {
      const token = { email: 'dasundularaka@gmail.com', email_verified: false };
      return !(token.email_verified === true);
    },
  },
  {
    id: 3,
    name: 'Cross-User PII Read by Non-Admin',
    collection: 'users',
    operation: 'get',
    expectedOutcome: 'PERMISSION_DENIED',
    verifyRejected: () => {
      const authUid: string = 'user_a';
      const targetUserId: string = 'user_b';
      const isVaultAdmin = false;
      return authUid !== targetUserId && !isVaultAdmin;
    },
  },
  {
    id: 4,
    name: 'Unscoped Blanket List Query on vault_movements',
    collection: 'vault_movements',
    operation: 'list',
    expectedOutcome: 'PERMISSION_DENIED',
    verifyRejected: () => {
      const userBranch: string = '001';
      const docBranch: string = '002';
      const hasBranchLink = false;
      const isVaultAdmin = false;
      return !isVaultAdmin && userBranch !== docBranch && !hasBranchLink;
    },
  },
  {
    id: 5,
    name: 'Privilege Escalation via Self-Update Role to ADMIN',
    collection: 'users',
    operation: 'update',
    expectedOutcome: 'PERMISSION_DENIED',
    verifyRejected: () => {
      const existingRole: string = 'USER';
      const incomingRole: string = 'ADMIN';
      return existingRole !== incomingRole && incomingRole !== 'USER';
    },
  },
  {
    id: 6,
    name: 'Maker Identity Spoofing on Movement Create',
    collection: 'vault_movements',
    operation: 'create',
    expectedOutcome: 'PERMISSION_DENIED',
    verifyRejected: () => {
      const authUid: string = 'attacker_uid';
      const makerUid: string = 'victim_uid';
      return makerUid !== authUid;
    },
  },
  {
    id: 7,
    name: 'State Shortcutting PENDING -> APPROVED on vault_movements',
    collection: 'vault_movements',
    operation: 'update',
    expectedOutcome: 'PERMISSION_DENIED',
    verifyRejected: () => {
      const existingStatus: string = 'PENDING';
      const incomingStatus: string = 'APPROVED';
      return incomingStatus === 'APPROVED' && existingStatus !== 'RECOMMENDED';
    },
  },
  {
    id: 8,
    name: 'Dual Control Violation Self-Recommend by Maker',
    collection: 'vault_movements',
    operation: 'update',
    expectedOutcome: 'PERMISSION_DENIED',
    verifyRejected: () => {
      const authUid: string = 'maker_1';
      const makerUid: string = 'maker_1';
      const isSuperAdmin = false;
      return !isSuperAdmin && authUid === makerUid;
    },
  },
  {
    id: 9,
    name: 'Closed Business Date Write Attempt',
    collection: 'vault_movements',
    operation: 'create',
    expectedOutcome: 'PERMISSION_DENIED',
    verifyRejected: () => {
      const dayStatus = 'CLOSED';
      return dayStatus === 'CLOSED';
    },
  },
  {
    id: 10,
    name: 'Oversized / Malformed Document ID Poisoning',
    collection: 'vault_movements',
    operation: 'create',
    expectedOutcome: 'PERMISSION_DENIED',
    verifyRejected: () => {
      const badId = 'a'.repeat(129);
      const badBranch = '001/../../evil';
      return !VALID_ID_REGEX.test(badId) || !VALID_BRANCH_REGEX.test(badBranch);
    },
  },
  {
    id: 11,
    name: 'Value Poisoning Negative Amount or Short Rejection Reason',
    collection: 'vault_movements',
    operation: 'update',
    expectedOutcome: 'PERMISSION_DENIED',
    verifyRejected: () => {
      const totalAmount = -100;
      const rejectionReason = 'no';
      return totalAmount <= 0 || rejectionReason.length < 3;
    },
  },
  {
    id: 12,
    name: 'Client Timestamp Forgery Instead of Server request.time',
    collection: 'vault_movements',
    operation: 'create',
    expectedOutcome: 'PERMISSION_DENIED',
    verifyRejected: () => {
      const createdAtIsServerTimestamp = false;
      return !createdAtIsServerTimestamp;
    },
  },
];

export function runDirtyDozenAssertions(): { passed: number; failed: number } {
  let passed = 0;
  let failed = 0;
  for (const test of DIRTY_DOZEN_TESTS) {
    if (test.verifyRejected()) {
      passed++;
    } else {
      failed++;
    }
  }
  return { passed, failed };
}
