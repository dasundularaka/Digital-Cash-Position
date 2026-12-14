# Security Summary

**Reviewed Files**: 36  
**Issues Resolved**: 8

### Issues Resolved
| Area | File | Line | What Was Happening | Impact | Status | How It Was Fixed |
|---|---|---|---|---|---|---|
| Self-Assigned Branch Access | `firestore.rules` | 548–558 | Any active user without a `branchCode` could update their own profile with an arbitrary branch code and gain branch-level read/write access. | High | Fixed | Restricted self-update `branchCode` backfill strictly to legacy records that already have an admin-assigned `branchName`/`branch` or invalid legacy code format. |
| Profile Field Injection & Unverified Email Backfill | `firestore.rules` | 247–254, 484, 507–546 | Self-updates allowed injecting arbitrary extra fields, overwriting missing `fullName`/`employeeId`/`branchName` after creation, or backfilling `email` without verified email proof. | High | Fixed | Enforced strict field allowlists (`hasOnly` / `affectedKeys().hasOnly`), required `email_verified == true` for email backfill, and locked identity fields once populated. |
| Pre-Provisioned Sign-In Lookup | `firestore.rules` | 470–474 | Users claiming a pre-provisioned profile on first Google sign-in could not read their `pre_*` document directly by ID. | Medium | Fixed | Allowed direct `get` access solely on a user's own verified `pre_<sanitized_email>` document during sign-in claim. |
| Unvalidated Denomination Maps | `firestore.rules` | 126–185 | Currency count maps in opening stock, movements, and daily balances accepted arbitrary keys or invalid value types. | Medium | Fixed | Added per-book denomination allowlists (`5000`, `2000`, `1000`, `500`, `100`, `50`, `20` for notes; `20..1` for coins; `5000..1` for sundries) and strict integer checks. |
| Post-Recommendation EOD Tampering | `firestore.rules` & `src/components/vault/PhysicalCountEodView.tsx` | 747 & 93–94 | After a Supervisor recommended an EOD physical count (`RECOMMENDED`), a branch User could still overwrite the count and reset sign-off before Manager closure. | High | Fixed | Restricted branch User updates to `OPEN` or `COUNT_SUBMITTED` in both Firestore rules and UI (`canEditCount`), leaving pre-close override exclusively to Super Admin. |
| Audit Log Role Spoofing | `firestore.rules` | 815–816 | Non-admin branch users could write `audit_logs` records claiming `actorRole` of `ADMIN` or `SUPER_ADMIN`. | Medium | Fixed | Verified that `actorRole` of `SUPER_ADMIN` requires `isSuperAdmin()` and `ADMIN` requires `isVaultAdmin()` on log creation. |
| Unused Google Drive OAuth Scope | `src/firebase/config.ts` | 71 | Google sign-in requested an unused `drive.file` scope beyond basic identity authentication. | Low | Fixed | Removed the extra Drive scope so sign-in only requests standard identity authentication. |
| Unbounded Client Text Inputs | `src/services/vaultService.ts` | Multiple | Text inputs such as remarks, rejection reasons, names, and references relied solely on server rules for max length checks. | Low | Fixed | Added defensive `.trim().slice(...)` bounds aligned with `firebase-blueprint.json` across write helpers, and synced blueprint schemas. |

### Safeguards Verified
| Area | File | How It's Protected |
|---|---|---|
| Global Default-Deny & RBAC | `firestore.rules` | Unmatched paths default to deny (`allow read, write: if false`); all vault actions enforce active status, verified identity, branch membership, and five-tier role separation (`USER`, `SUPERVISOR`, `MANAGER`, `ADMIN`, `SUPER_ADMIN`). |
| Dual-Custody & Day-Lock Integrity | `firestore.rules` & `src/services/vaultService.ts` | Makers cannot recommend or approve their own movements; Supervisors cannot approve their own recommendations; `CLOSED` daily registers block further branch movements or edits. |
| Append-Only Audit Trail | `firestore.rules` | `audit_logs` enforces server timestamps (`request.time`), UID ownership, and permanently denies `update` and `delete`. |
| XSS & DOM Safety | `src/components/vault/*` | React JSX binds all text safely without `dangerouslySetInnerHTML`, `innerHTML`, or dynamic code execution (`eval`). |
| Secrets & Client Configuration | `.env.example`, `src/firebase/config.ts` | No private API secrets or service-account credentials are stored in client code; public Firebase config supports environment overrides cleanly. |

## PoC Verification

### 1. Branch Escalation via Self-Updated `branchCode`
#### Summary
| Field | Value |
|---|---|
| Issue Type | Broken Branch Access Control |
| Impact | High |
| Affected File | `firestore.rules:548-558` |
| Test Scenario | Authenticated `USER` whose `/users/{uid}` profile has `branchCode: ""` and no `branchName` attempts `updateDoc(doc(db, 'users', uid), { branchCode: 'HQ01' })`. |

#### How It Was Fixed
Self-updates to `branchCode` now succeed only when an administrator has already populated `branchName`/`branch` on the legacy profile or when normalizing an invalid non-empty code, preventing an unassigned user from adopting an arbitrary branch.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Client sends `update` on `/users/{uid}` changing `branchCode` from `""` to `"HQ01"`. | Request enters `match /users/{userId}` `allow update`. |
| 2 | `incoming().diff(existing()).affectedKeys().hasAny(['branchCode'])` evaluates `true`. | Rules verify branch backfill conditions at `firestore.rules:548-558`. |
| 3 | `existing()` lacks non-empty `branchName` and `branch`, and `existing().get('branchCode', '') == ''` fails non-empty `isValidBranchCode`. | **Blocked (`PERMISSION_DENIED`)** |

#### Conclusion
**Fix Verified** - An unassigned user can no longer assign themselves a branch code to read or modify branch vault records.

---

### 2. Post-Recommendation EOD Physical Count Overwrite
#### Summary
| Field | Value |
|---|---|
| Issue Type | Workflow State Bypass |
| Impact | High |
| Affected File | `firestore.rules:747` & `src/components/vault/PhysicalCountEodView.tsx:93-94` |
| Test Scenario | After a Supervisor transitions `/daily_balances/HQ01_2026-12-14` to `RECOMMENDED`, a branch `USER` submits `setDoc(..., { status: 'OPEN', supervisorUid: null })`. |

#### How It Was Fixed
Both the UI edit toggle and Firestore `daily_balances` update rule restrict `USER` edits strictly to `OPEN` and `COUNT_SUBMITTED` registers, reserving pre-close override exclusively for `SUPER_ADMIN`.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | `PhysicalCountEodView.tsx:93-94` sets `canEditCount` to `false` when `isRecommended` is true for a non-Super-Admin `USER`. | UI prevents count editing. |
| 2 | Direct client `setDoc` hits `match /daily_balances/{balanceId}` `allow update` (`firestore.rules:746-747`). | `(isSuperAdmin() || existing().status in ['OPEN', 'COUNT_SUBMITTED'])` evaluates `false`. |
| 3 | Supervisor (`COUNT_SUBMITTED` only) and Manager (`RECOMMENDED -> CLOSED` only) branches also reject the write. | **Blocked (`PERMISSION_DENIED`)** |

#### Conclusion
**Fix Verified** - Supervisor-recommended EOD registers remain locked against non-admin count edits until Manager approval closes the day.

---

### 3. Arbitrary Denomination Keys & Negative Note Counts
#### Summary
| Field | Value |
|---|---|
| Issue Type | Missing Input Schema Validation |
| Impact | Medium |
| Affected File | `firestore.rules:134-185` |
| Test Scenario | Branch `USER` submits a `RUNNING_CASH` movement with `denominations: { "5000": -2, "fake_note": 100 }`. |

#### How It Was Fixed
Added strict key allowlists and non-negative integer constraints per vault book (`isValidNoteBookMap`, `isValidCoinBookMap`, `isValidSundryBookMap`).

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Movement creation reaches `isValidVaultMovement(incoming())` (`firestore.rules:313`). | Calls `isValidDenomMapForBook('RUNNING_CASH', data.denominations)`. |
| 2 | `isValidNoteBookMap(m, false)` checks `m.keys().hasOnly(['5000', '2000', '1000', '500', '100', '50', '20'])` and `isNonNegIntKey`. | Both `"fake_note"` and `-2` fail validation. |
| 3 | Firestore rejects the document creation before persistence. | **Blocked (`PERMISSION_DENIED`)** |

#### Conclusion
**Fix Verified** - Only recognized LKR denominations with valid integer counts can be persisted to vault movements, openings, or daily balances.

---

### 4. Audit Log Privilege Spoofing
#### Summary
| Field | Value |
|---|---|
| Issue Type | Spoofed Privilege Metadata |
| Impact | Medium |
| Affected File | `firestore.rules:815-816` |
| Test Scenario | Standard branch `USER` attempts to write an `/audit_logs/{logId}` entry with `actorRole: "SUPER_ADMIN"`. |

#### How It Was Fixed
`match /audit_logs/{logId}` now verifies that `SUPER_ADMIN` or `ADMIN` values in `actorRole` match the caller's verified database privilege level.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Request enters `match /audit_logs/{logId}` `allow create` (`firestore.rules:810`). | Evaluates payload and actor identity. |
| 2 | Line 815 evaluates `(!isSuperAdminRoleValue(incoming().actorRole) || isSuperAdmin())`. | `isSuperAdmin()` returns `false` for standard branch `USER`. |
| 3 | Create operation is rejected without appending the spoofed entry. | **Blocked (`PERMISSION_DENIED`)** |

#### Conclusion
**Fix Verified** - Staff members cannot forge administrative `actorRole` entries in the immutable audit log.
