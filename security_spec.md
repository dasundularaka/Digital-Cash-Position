# Security Specification — Digital Cash Position

## Phase 0: Data & Access Control Invariants

1. **Default-Deny Global Safety Net**: Any path not explicitly matched inside `match /databases/{database}/documents` is denied for both reads and writes (`allow read, write: if false;`).
2. **Branch & Extension Isolation**: Every branch-scoped record (`vault_movements`, `daily_balances`, `vault_openings`, `teller_cash_bags`, `extension_balances`, `audit_logs`) is strictly accessible only to active staff belonging to that branch (`isBranchUser(branchCode)`), active staff of its verified parent main branch via `branch_links/{extCode}` (`isMainBranchFor(branchCode)`), or authenticated `ADMIN` / `SUPER_ADMIN` accounts (`isVaultAdmin()`).
3. **PII Isolation (`users/{uid}`)**: Staff emails, employee IDs, and role records are strictly unreadable by non-admin peers (`get` and `list` restricted to self, `isVaultAdmin()`, or verified email claim for `pre_<email>`). Unverified email tokens can never claim pre-provisioned profiles or bootstrap Super Admin access.
4. **Privilege Escalation Prevention**: Only `isSuperAdmin()` may create, modify, or delete `SUPER_ADMIN` or `dasundularaka@gmail.com` accounts, manage `transaction_categories`, or publish `systemConfig/appRelease`. Regular users cannot elevate `role`, `active`, or assigned `branchCode` via self-sync updates (only canonical casing normalization of their existing role is permitted).
5. **Dual-Control & State Machine Integrity**:
   - `vault_movements` must be created in `PENDING` status by an active branch `USER` (or `SUPER_ADMIN`) with `makerUid == request.auth.uid` on an open business date (`!isDayClosed(branchCode, date)`).
   - Supervisors can only transition `PENDING -> RECOMMENDED | REJECTED` (and cannot review their own `makerUid` unless `isSuperAdmin()`).
   - Managers can only transition `RECOMMENDED -> APPROVED | REJECTED` (and cannot review their own `makerUid` or `supervisorUid` unless `isSuperAdmin()`).
   - Closed EOD business dates (`daily_balances/{branchCode_date}.status == 'CLOSED'`) are terminal and block all `vault_movements`, `vault_openings`, `extension_balances`, `teller_cash_bags` mutations, and further `daily_balances` updates.
6. **Strict Schema & Size Guards**: Every document `create` enforces exact `keys().hasAll(...)` and `keys().hasOnly(...)`, and every `update` enforces `isValid[Entity](incoming())` plus `incoming().diff(existing()).affectedKeys().hasOnly(...)` along with `request.time` server timestamp binding.

---

## The "Dirty Dozen" Adversarial Payloads (Expected: `PERMISSION_DENIED`)

1. **Shadow Field Injection on Movement Create**: `vault_movements/mov_1` with valid movement fields plus `"isVerified": true` -> rejected by `isValidVaultMovement` `keys().hasOnly(...)`.
2. **Unverified Bootstrap Admin Spoof**: Auth token `{ email: "dasundularaka@gmail.com", email_verified: false }` attempting `setDoc(users/attacker, { role: "SUPER_ADMIN" })` -> rejected by `isVerifiedAuthEmail()`.
3. **Cross-User PII Blanket Read**: `USER` at Branch `001` calling `getDoc(users/other_uid)` -> rejected because `request.auth.uid != userId && !isVaultAdmin()`.
4. **Unscoped List Query Leak**: Non-admin user querying `vault_movements` without `branchCode` equality constraint -> rejected by `allow list: if isVaultAdmin() || canAccessBranch(existing().branchCode)`.
5. **Self-Role Escalation via User Update**: `USER` updating `users/{uid}` with `{ role: "ADMIN" }` -> rejected because self-update forbids changing `role` across tiers.
6. **Maker Identity Spoofing on Movement Create**: `USER` creating `vault_movements/mov_2` with `makerUid: "victim_uid"` -> rejected by `incoming().makerUid == request.auth.uid`.
7. **State Shortcutting (`PENDING -> APPROVED`)**: `MANAGER` updating `vault_movements/mov_1` from `PENDING` directly to `APPROVED` -> rejected because `APPROVED` requires `existing().status == 'RECOMMENDED'`.
8. **Dual-Control Self-Approval**: Same UID acting as `makerUid` and updating `status: "RECOMMENDED"` or `status: "APPROVED"` (non-Super Admin) -> rejected by `existing().makerUid != request.auth.uid`.
9. **Closed-Day Mutation**: Submitting or approving a movement when `daily_balances/{branchCode_date}.status == 'CLOSED'` -> rejected by `!isDayClosed(...)`.
10. **Oversized Document ID Poisoning**: Creating `vault_movements/{129+ chars}` or invalid characters (`mov/bad`) -> rejected by `isValidId(movementId)`.
11. **Value Poisoning on Update**: Sending `totalAmount: -500` or `rejectionReason: "no"` (< 3 chars) or `status: 12345` on update -> rejected by `isValidVaultMovementUpdate` / `rejectionReason.size() >= 3`.
12. **Client Timestamp Forgery**: Creating `vault_movements` with `createdAt: "2020-01-01T00:00:00Z"` instead of `serverTimestamp()` -> rejected by `incoming().createdAt == request.time && incoming().updatedAt == request.time`.
