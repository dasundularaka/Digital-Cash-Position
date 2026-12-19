#!/usr/bin/env node
/**
 * Cross-project Firestore sync for `branches`, `branch_links`, and `users`.
 *
 * Default direction:
 *   overtimerequest-prod / (default)  --->  cashposition-prod / (default)
 *
 * Uses your authenticated Google Cloud / Firebase session via
 * `gcloud auth print-access-token` (no service account key files needed).
 *
 * Usage:
 *   # 1. Preview changes without writing:
 *   node scripts/sync-users-branches.mjs --dry-run
 *
 *   # 2. Run sync (creates users as pre-provisioned & Suspended except system owner):
 *   node scripts/sync-users-branches.mjs
 *
 * Options:
 *   --source-project=<id>   Source GCP/Firebase project (default: overtimerequest-prod)
 *   --source-db=<id>        Source Firestore database ID (default: (default))
 *   --target-project=<id>   Target GCP/Firebase project (default: cashposition-prod)
 *   --target-db=<id>        Target Firestore database ID (default: (default))
 *   --default-role=<role>   Override role for non-owner users (USER|SUPERVISOR|MANAGER|ADMIN)
 *   --preserve-active       Keep source active/inactive status (default: false -> Suspended)
 *   --preserve-uids         Keep source UID as doc ID (only if Auth UIDs match in target)
 *   --overwrite             Overwrite matching existing docs in target
 *   --dry-run               Read & report what would sync without writing
 */

import { execSync } from 'node:child_process';

const SYSTEM_OWNER_EMAIL = 'dasundularaka@gmail.com';
const VALID_ROLES = new Set(['USER', 'SUPERVISOR', 'MANAGER', 'ADMIN', 'SUPER_ADMIN']);

function parseArgs(argv) {
  const opts = {
    sourceProject: 'overtimerequest-prod',
    sourceDb: '(default)',
    targetProject: 'cashposition-prod',
    targetDb: '(default)',
    defaultRole: '',
    preserveActive: false,
    preserveUids: false,
    overwrite: false,
    dryRun: false,
  };

  for (const arg of argv) {
    if (arg === '--dry-run') opts.dryRun = true;
    else if (arg === '--preserve-active') opts.preserveActive = true;
    else if (arg === '--preserve-uids') opts.preserveUids = true;
    else if (arg === '--overwrite') opts.overwrite = true;
    else if (arg.startsWith('--source-project=')) opts.sourceProject = arg.split('=')[1].trim();
    else if (arg.startsWith('--source-db=')) opts.sourceDb = arg.split('=')[1].trim();
    else if (arg.startsWith('--target-project=')) opts.targetProject = arg.split('=')[1].trim();
    else if (arg.startsWith('--target-db=')) opts.targetDb = arg.split('=')[1].trim();
    else if (arg.startsWith('--default-role=')) {
      const r = arg.split('=')[1].trim().toUpperCase();
      if (!VALID_ROLES.has(r) || r === 'SUPER_ADMIN') {
        throw new Error(`Invalid --default-role="${r}". Use USER, SUPERVISOR, MANAGER, or ADMIN.`);
      }
      opts.defaultRole = r;
    } else if (arg === '--help' || arg === '-h') {
      console.log('Run: node scripts/sync-users-branches.mjs [--dry-run] [--preserve-active] [--preserve-uids] [--overwrite]');
      process.exit(0);
    } else {
      throw new Error(`Unknown option: ${arg}`);
    }
  }

  if (opts.sourceProject === opts.targetProject && opts.sourceDb === opts.targetDb) {
    throw new Error('Source and target project/database must be different.');
  }

  return opts;
}

function getAccessToken() {
  const envToken = (process.env.GOOGLE_ACCESS_TOKEN || '').trim();
  if (envToken) return envToken;
  try {
    return execSync('gcloud auth print-access-token', {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    }).trim();
  } catch (err) {
    const stderr = err && typeof err === 'object' && 'stderr' in err ? String(err.stderr || '').trim() : '';
    throw new Error(
      `Could not obtain access token via "gcloud auth print-access-token". ` +
        `Run "gcloud auth login" (or run this script in Google Cloud Shell) with access to both projects. ${stderr}`
    );
  }
}

function encodeDbId(dbId) {
  const trimmed = String(dbId || '').trim();
  const normalized = !trimmed || trimmed.toLowerCase() === 'default' ? '(default)' : trimmed;
  return encodeURIComponent(normalized);
}

function dbBaseUrl(projectId, dbId) {
  return `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/${encodeDbId(dbId)}/documents`;
}

function fromFirestoreValue(val) {
  if (!val || typeof val !== 'object') return null;
  if ('nullValue' in val) return null;
  if ('booleanValue' in val) return Boolean(val.booleanValue);
  if ('integerValue' in val) return Number(val.integerValue);
  if ('doubleValue' in val) return Number(val.doubleValue);
  if ('stringValue' in val) return String(val.stringValue);
  if ('timestampValue' in val) return String(val.timestampValue);
  if ('arrayValue' in val) {
    return Array.isArray(val.arrayValue?.values)
      ? val.arrayValue.values.map(fromFirestoreValue)
      : [];
  }
  if ('mapValue' in val) {
    const out = {};
    const fields = val.mapValue?.fields || {};
    for (const [k, v] of Object.entries(fields)) {
      out[k] = fromFirestoreValue(v);
    }
    return out;
  }
  return null;
}

function toFirestoreValue(val) {
  if (val === null || val === undefined) return { nullValue: null };
  if (typeof val === 'boolean') return { booleanValue: val };
  if (typeof val === 'number') {
    if (!Number.isFinite(val)) return { nullValue: null };
    return Number.isInteger(val) ? { integerValue: String(val) } : { doubleValue: val };
  }
  if (typeof val === 'string') return { stringValue: val };
  if (Array.isArray(val)) {
    return { arrayValue: { values: val.map(toFirestoreValue) } };
  }
  if (typeof val === 'object') {
    const fields = {};
    for (const [k, v] of Object.entries(val)) {
      if (v !== undefined) fields[k] = toFirestoreValue(v);
    }
    return { mapValue: { fields } };
  }
  return { stringValue: String(val) };
}

function toFirestoreFields(obj) {
  const fields = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) fields[k] = toFirestoreValue(v);
  }
  return fields;
}

function docIdFromName(name) {
  const parts = String(name || '').split('/');
  return decodeURIComponent(parts[parts.length - 1] || '');
}

async function listCollection(projectId, dbId, collectionName, token) {
  const docs = [];
  let pageToken = '';

  do {
    const qs = new URLSearchParams({ pageSize: '300' });
    if (pageToken) qs.set('pageToken', pageToken);
    const url = `${dbBaseUrl(projectId, dbId)}/${encodeURIComponent(collectionName)}?${qs.toString()}`;
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${token}` },
    });

    if (res.status === 404) return [];
    if (!res.ok) {
      const body = await res.text();
      throw new Error(`Failed reading ${projectId}/${dbId}/${collectionName} (HTTP ${res.status}): ${body}`);
    }

    const json = await res.json();
    for (const d of json.documents || []) {
      const data = {};
      for (const [k, v] of Object.entries(d.fields || {})) {
        data[k] = fromFirestoreValue(v);
      }
      docs.push({ id: docIdFromName(d.name), data });
    }
    pageToken = json.nextPageToken || '';
  } while (pageToken);

  return docs;
}

async function upsertDoc(projectId, dbId, collectionName, docId, data, token) {
  const url = `${dbBaseUrl(projectId, dbId)}/${encodeURIComponent(collectionName)}/${encodeURIComponent(docId)}`;
  const res = await fetch(url, {
    method: 'PATCH',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ fields: toFirestoreFields(data) }),
  });

  if (!res.ok) {
    const body = await res.text();
    throw new Error(`Failed writing ${projectId}/${dbId}/${collectionName}/${docId} (HTTP ${res.status}): ${body}`);
  }
}

function normalizeBranchCode(raw) {
  return String(raw || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '-')
    .slice(0, 24);
}

function sanitizeDocId(raw, fallback) {
  const cleaned = String(raw || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 128);
  return cleaned || fallback;
}

function makePreProvisionedUserDocId(email) {
  const clean = email.trim().toLowerCase().replace(/[^a-z0-9]/g, '_');
  return `pre_${clean}`.slice(0, 128);
}

function mapVaultRole(email, rawRole) {
  const lowerEmail = email.trim().toLowerCase();
  const r = String(rawRole || '').trim();
  const lower = r.toLowerCase();

  if (
    lowerEmail === SYSTEM_OWNER_EMAIL ||
    r === 'SUPER_ADMIN' ||
    lower === 'super_admin' ||
    lower === 'super admin' ||
    lower === 'superadmin'
  ) {
    return 'SUPER_ADMIN';
  }
  if (r === 'ADMIN' || lower === 'admin') return 'ADMIN';
  if (
    r === 'MANAGER' ||
    lower === 'manager' ||
    r === 'BRANCH_MANAGER' ||
    lower === 'branch_manager' ||
    lower === 'branch manager' ||
    r === 'CHECKER' ||
    lower === 'checker'
  ) {
    return 'MANAGER';
  }
  if (r === 'SUPERVISOR' || lower === 'supervisor') return 'SUPERVISOR';
  return 'USER';
}

function resolveBranch(raw, branchesByCode, branchesByName, branchesById) {
  let branchCode = raw.branchCode ? normalizeBranchCode(raw.branchCode) : '';
  let branchName = String(raw.branchName || raw.branch || '').trim();

  if (!branchCode) {
    const rawLower = branchName.toLowerCase();
    const matched =
      (raw.branchId && branchesById.get(String(raw.branchId))) ||
      (rawLower && branchesByName.get(rawLower)) ||
      (rawLower && branchesByCode.get(rawLower)) ||
      null;
    if (matched) {
      branchCode = matched.branchCode;
      branchName = matched.name;
    }
  } else if (!branchName && branchesByCode.has(branchCode.toLowerCase())) {
    branchName = branchesByCode.get(branchCode.toLowerCase()).name;
  }

  return {
    branchCode: branchCode.slice(0, 24),
    branchName: (branchName || branchCode).slice(0, 120),
  };
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const nowIso = new Date().toISOString();

  console.log('=== Cross-Project Firestore Sync ===');
  console.log(`Source: ${opts.sourceProject} / ${opts.sourceDb}`);
  console.log(`Target: ${opts.targetProject} / ${opts.targetDb}`);
  console.log(`Mode:   ${opts.dryRun ? 'DRY RUN (no writes)' : 'LIVE WRITE'}`);
  console.log(`Users:  ${opts.preserveUids ? 'Preserve source UIDs' : 'Pre-provisioned (pre_<email>, auto-links on Google Sign-In)'}`);
  console.log(`Active: ${opts.preserveActive ? 'Preserve source active status' : 'Suspended (active: false, except system owner)'}`);
  console.log(`Target: ${opts.overwrite ? 'Overwrite existing docs' : 'Skip existing docs'}`);
  console.log('');

  const token = getAccessToken();

  console.log('Reading source and target collections...');
  const [sourceBranches, sourceUsers, targetBranches, targetUsers] = await Promise.all([
    listCollection(opts.sourceProject, opts.sourceDb, 'branches', token),
    listCollection(opts.sourceProject, opts.sourceDb, 'users', token),
    listCollection(opts.targetProject, opts.targetDb, 'branches', token),
    listCollection(opts.targetProject, opts.targetDb, 'users', token),
  ]);

  console.log(`Source found: ${sourceBranches.length} branch(es), ${sourceUsers.length} user(s)`);
  console.log(`Target found: ${targetBranches.length} branch(es), ${targetUsers.length} user(s)\n`);

  const targetBranchCodes = new Set(
    targetBranches.map((b) => normalizeBranchCode(b.data.branchCode || b.id).toLowerCase()).filter(Boolean)
  );
  const branchesByCode = new Map();
  const branchesByName = new Map();
  const branchesById = new Map();

  for (const b of [...targetBranches, ...sourceBranches]) {
    const code = normalizeBranchCode(b.data.branchCode || b.id);
    const name = String(b.data.name || '').trim();
    if (!code || !name) continue;
    const rec = { id: sanitizeDocId(b.data.id || b.id, `br_${code.toLowerCase()}`), branchCode: code, name };
    branchesByCode.set(code.toLowerCase(), rec);
    branchesByName.set(name.toLowerCase(), rec);
    branchesById.set(b.id, rec);
  }

  let branchesWritten = 0;
  let branchesSkipped = 0;
  let linksWritten = 0;

  for (const b of sourceBranches) {
    const raw = b.data;
    const code = normalizeBranchCode(raw.branchCode || b.id);
    const name = String(raw.name || '').trim().slice(0, 120);
    if (!code || !name) {
      branchesSkipped++;
      continue;
    }

    if (!opts.overwrite && targetBranchCodes.has(code.toLowerCase())) {
      branchesSkipped++;
      continue;
    }

    const branchId = sanitizeDocId(raw.id || b.id, `br_${code.toLowerCase()}`);
    const parentCandidate = raw.parentBranchCode ? normalizeBranchCode(raw.parentBranchCode) : '';
    const isExtension = Boolean(raw.isExtension && parentCandidate && parentCandidate !== code);
    const parentBranchCode = isExtension ? parentCandidate : null;

    const branchPayload = {
      id: branchId,
      branchCode: code,
      name,
      address: raw.address ? String(raw.address).trim().slice(0, 240) : '',
      telephone: raw.telephone ? String(raw.telephone).trim().slice(0, 40) : '',
      email: raw.email ? String(raw.email).trim().slice(0, 160) : '',
      notes: raw.notes ? String(raw.notes).trim().slice(0, 400) : '',
      mapLink: raw.mapLink ? String(raw.mapLink).trim().slice(0, 400) : '',
      active: raw.active !== false,
      isExtension,
      parentBranchCode,
      createdAt: typeof raw.createdAt === 'string' && raw.createdAt.length <= 64 ? raw.createdAt : nowIso,
      updatedAt: nowIso,
    };

    if (opts.dryRun) {
      console.log(`[DRY-RUN] branch -> ${branchId} (${code} — ${name})${isExtension ? ` [ext of ${parentBranchCode}]` : ''}`);
    } else {
      await upsertDoc(opts.targetProject, opts.targetDb, 'branches', branchId, branchPayload, token);
      if (isExtension && parentBranchCode) {
        await upsertDoc(
          opts.targetProject,
          opts.targetDb,
          'branch_links',
          code,
          {
            branchCode: code,
            branchName: name,
            parentBranchCode,
            active: raw.active !== false,
            updatedAt: nowIso,
          },
          token
        );
        linksWritten++;
      }
    }

    targetBranchCodes.add(code.toLowerCase());
    branchesWritten++;
  }

  const targetUserIds = new Set(targetUsers.map((u) => u.id));
  const targetEmails = new Set(
    targetUsers.map((u) => String(u.data.email || '').trim().toLowerCase()).filter(Boolean)
  );

  let usersWritten = 0;
  let usersSkipped = 0;

  for (const u of sourceUsers) {
    const raw = u.data;
    const email = String(raw.email || '').trim().toLowerCase().slice(0, 160);
    if (!email) {
      usersSkipped++;
      continue;
    }

    const isOwner = email === SYSTEM_OWNER_EMAIL;
    const sourceUid = String(raw.uid || u.id).trim();
    const targetDocId = opts.preserveUids
      ? sanitizeDocId(sourceUid, makePreProvisionedUserDocId(email))
      : makePreProvisionedUserDocId(email);

    if (!opts.overwrite && (targetUserIds.has(targetDocId) || targetEmails.has(email))) {
      usersSkipped++;
      continue;
    }

    const mappedRole = mapVaultRole(email, raw.role);
    const assignedRole = isOwner ? 'SUPER_ADMIN' : opts.defaultRole || mappedRole;
    const { branchCode, branchName } = resolveBranch(raw, branchesByCode, branchesByName, branchesById);
    const fullName = String(raw.fullName || raw.name || email).trim().slice(0, 120);
    const employeeId = String(raw.employeeId || raw.employeeNumber || raw.pfNumber || sourceUid.slice(0, 12))
      .trim()
      .slice(0, 40);
    const active = isOwner ? true : opts.preserveActive ? raw.active !== false : false;
    const pendingLink = targetDocId.startsWith('pre_');

    const userPayload = {
      uid: pendingLink ? targetDocId : sourceUid,
      docId: targetDocId,
      id: targetDocId,
      email,
      fullName,
      name: fullName,
      employeeId,
      employeeNumber: employeeId,
      role: assignedRole,
      branchCode,
      branchName,
      branch: branchName,
      active,
      pendingLink,
      createdAt: typeof raw.createdAt === 'string' && raw.createdAt.length <= 64 ? raw.createdAt : nowIso,
      updatedAt: nowIso,
    };

    if (opts.dryRun) {
      console.log(
        `[DRY-RUN] user   -> ${targetDocId} (${email}, role=${assignedRole}, branch=${branchCode || 'NONE'}, active=${active})`
      );
    } else {
      await upsertDoc(opts.targetProject, opts.targetDb, 'users', targetDocId, userPayload, token);
    }

    targetUserIds.add(targetDocId);
    targetEmails.add(email);
    usersWritten++;
  }

  console.log('\n=== Summary ===');
  console.log(`Branches ${opts.dryRun ? 'to write' : 'written'}:     ${branchesWritten} (skipped: ${branchesSkipped})`);
  if (!opts.dryRun && linksWritten > 0) {
    console.log(`Branch links written: ${linksWritten}`);
  }
  console.log(`Users ${opts.dryRun ? 'to write' : 'written'}:        ${usersWritten} (skipped: ${usersSkipped})`);
}

main().catch((err) => {
  console.error('\nSync failed:', err instanceof Error ? err.message : String(err));
  process.exit(1);
});
