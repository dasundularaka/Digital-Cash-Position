import React, { useEffect, useState } from 'react';
import {
  Building2,
  Check,
  Database,
  Edit2,
  Lock,
  Plus,
  RefreshCw,
  Tag,
  Trash2,
  UserPlus,
  Users,
} from 'lucide-react';
import {
  TransactionCategory,
  TransactionCategoryDirection,
  VaultBranch,
  VaultRole,
  VaultUserProfile,
} from '../../types/vault';
import {
  adminCreateVaultUser,
  adminUpdateVaultUser,
  deleteTransactionCategory,
  extractReadableFirebaseError,
  isActorSuperAdmin,
  normalizeBranchCode,
  ProjectDbSyncResult,
  saveTransactionCategory,
  saveVaultBranch,
  seedDefaultTransactionCategories,
  subscribeToVaultUsers,
  syncUsersFromProjectDatabase,
  SYSTEM_OWNER_EMAIL,
} from '../../services/vaultService';
import { DEFAULT_TRANSACTION_CATEGORIES, getRoleLabel } from '../../utils/vaultMath';
import { ConfirmDialog, ConfirmDialogDetail, ConfirmDialogTone } from './ConfirmDialog';

interface AdminDirectoryViewProps {
  actor: VaultUserProfile;
  branches: VaultBranch[];
  categories?: TransactionCategory[];
}

export const AdminDirectoryView: React.FC<AdminDirectoryViewProps> = ({
  actor,
  branches,
  categories = [],
}) => {
  const [users, setUsers] = useState<VaultUserProfile[]>([]);
  const [tab, setTab] = useState<'users' | 'branches' | 'categories'>('users');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const actorIsSuperAdmin = isActorSuperAdmin(actor);
  const assignableRoles: VaultRole[] = actorIsSuperAdmin
    ? ['USER', 'SUPERVISOR', 'MANAGER', 'ADMIN', 'SUPER_ADMIN']
    : ['USER', 'SUPERVISOR', 'MANAGER', 'ADMIN'];

  // Add Staff Modal
  const [showAddUser, setShowAddUser] = useState(false);
  const [addMode, setAddMode] = useState<'password' | 'existing'>('password');
  const [newEmail, setNewEmail] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [existingUid, setExistingUid] = useState('');
  const [newFullName, setNewFullName] = useState('');
  const [newEmployeeId, setNewEmployeeId] = useState('');
  const [newRole, setNewRole] = useState<VaultRole>('USER');
  const [newBranchCode, setNewBranchCode] = useState(branches[0]?.branchCode || '');
  const [creatingUser, setCreatingUser] = useState(false);

  // Sync from Project DB Modal
  const [showSyncModal, setShowSyncModal] = useState(false);
  const [sourceDatabaseId, setSourceDatabaseId] = useState('(default)');
  const [syncDefaultRole, setSyncDefaultRole] = useState<VaultRole>('USER');
  const [syncDefaultBranchCode, setSyncDefaultBranchCode] = useState(branches[0]?.branchCode || '');
  const [syncMissingBranches, setSyncMissingBranches] = useState(true);
  const [syncingDb, setSyncingDb] = useState(false);
  const [syncResult, setSyncResult] = useState<ProjectDbSyncResult | null>(null);

  // Staff Status Filter
  const [userStatusFilter, setUserStatusFilter] = useState<'ALL' | 'SUSPENDED' | 'ACTIVE'>('ALL');

  // Edit Staff State
  const [editingUser, setEditingUser] = useState<VaultUserProfile | null>(null);
  const [editingOriginalRole, setEditingOriginalRole] = useState<VaultRole>('USER');
  const [grantingAccessMode, setGrantingAccessMode] = useState(false);
  const [savingUser, setSavingUser] = useState(false);

  // Add/Edit Branch State
  const [showBranchForm, setShowBranchForm] = useState(false);
  const [editingBranchId, setEditingBranchId] = useState<string | null>(null);
  const [editingBranchPrevCode, setEditingBranchPrevCode] = useState<string>('');
  const [editingBranchCreatedAt, setEditingBranchCreatedAt] = useState<string | undefined>(undefined);
  const [bCode, setBCode] = useState('');
  const [bName, setBName] = useState('');
  const [bAddress, setBAddress] = useState('');
  const [bEmail, setBEmail] = useState('');
  const [bPhone, setBPhone] = useState('');
  const [bIsExtension, setBIsExtension] = useState(false);
  const [bParentBranchCode, setBParentBranchCode] = useState('');
  const [bActive, setBActive] = useState(true);
  const [savingBranch, setSavingBranch] = useState(false);
  const [branchFormError, setBranchFormError] = useState<string | null>(null);

  // Super Admin Transaction Category & Remark State
  const [showCategoryModal, setShowCategoryModal] = useState(false);
  const [editingCatId, setEditingCatId] = useState<string | null>(null);
  const [catName, setCatName] = useState('');
  const [catDirection, setCatDirection] = useState<TransactionCategoryDirection>('ISSUED');
  const [catRemark, setCatRemark] = useState('');
  const [catSortOrder, setCatSortOrder] = useState('10');
  const [catActive, setCatActive] = useState(true);
  const [savingCategory, setSavingCategory] = useState(false);
  const [catFormError, setCatFormError] = useState<string | null>(null);
  const [busyCategoryId, setBusyCategoryId] = useState<string | null>(null);
  const [seedingCategories, setSeedingCategories] = useState(false);
  const [confirmState, setConfirmState] = useState<{
    title: string;
    description: string;
    confirmLabel: string;
    tone: ConfirmDialogTone;
    details?: ConfirmDialogDetail[];
    action: () => Promise<void>;
  } | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);

  useEffect(() => {
    const unsub = subscribeToVaultUsers(branches, setUsers, setErrorMsg);
    return () => unsub();
  }, [branches]);

  useEffect(() => {
    if (branches.length > 0 && (!newBranchCode || !branches.some((b) => b.branchCode === newBranchCode))) {
      setNewBranchCode(branches[0].branchCode);
    }
    if (
      branches.length > 0 &&
      (!syncDefaultBranchCode || !branches.some((b) => b.branchCode === syncDefaultBranchCode))
    ) {
      setSyncDefaultBranchCode(branches[0].branchCode);
    }
  }, [branches, newBranchCode, syncDefaultBranchCode]);

  const resetAddUserForm = () => {
    setAddMode('password');
    setNewEmail('');
    setNewPassword('');
    setExistingUid('');
    setNewFullName('');
    setNewEmployeeId('');
    setNewRole('USER');
  };

  const handleCreateUser = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (!newBranchCode) {
      setErrorMsg('Please create at least one bank branch before provisioning staff.');
      return;
    }
    const selectedBranch = branches.find((b) => b.branchCode === newBranchCode);
    const trimmedUid = existingUid.trim();
    const linkMode: 'auto' | 'existing_uid' | 'pre_provision' =
      addMode === 'password'
        ? 'auto'
        : trimmedUid
        ? 'existing_uid'
        : 'pre_provision';

    setConfirmState({
      title: 'Confirm Add / Link Staff Account',
      description: `Provision or link ${newFullName.trim()} (${newEmail.trim().toLowerCase()}) with ${getRoleLabel(newRole)} permissions?`,
      confirmLabel: 'Confirm Add Staff',
      tone: 'primary',
      details: [
        { label: 'Full Name', value: newFullName.trim() },
        { label: 'Employee ID', value: newEmployeeId.trim() },
        { label: 'Email', value: newEmail.trim().toLowerCase() },
        { label: 'System Role', value: getRoleLabel(newRole) },
        { label: 'Branch', value: `${newBranchCode} — ${selectedBranch?.name || newBranchCode}` },
      ],
      action: async () => {
        setCreatingUser(true);
        try {
          await adminCreateVaultUser({
            actor,
            email: newEmail,
            password: addMode === 'password' ? newPassword : undefined,
            fullName: newFullName,
            employeeId: newEmployeeId,
            branchCode: newBranchCode,
            branchName: selectedBranch?.name || newBranchCode,
            role: newRole,
            linkMode,
            existingUid: trimmedUid || undefined,
          });
          setShowAddUser(false);
          resetAddUserForm();
        } catch (err) {
          setErrorMsg(extractReadableFirebaseError(err, 'Could not create user.', 'Add User'));
        } finally {
          setCreatingUser(false);
        }
      },
    });
  };

  const handleSyncFromDatabase = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSyncResult(null);
    const fallbackBranch = branches.find((b) => b.branchCode === syncDefaultBranchCode);

    setConfirmState({
      title: 'Confirm Staff Database Sync',
      description: `Import staff profiles from "${sourceDatabaseId.trim() || '(default)'}"? All newly synced accounts are created as Suspended until manually activated.`,
      confirmLabel: 'Confirm Sync Users',
      tone: 'indigo',
      details: [
        { label: 'Source Database', value: sourceDatabaseId.trim() || '(default)' },
        { label: 'Default Role', value: getRoleLabel(syncDefaultRole) },
        {
          label: 'Fallback Branch',
          value: syncDefaultBranchCode
            ? `${syncDefaultBranchCode} — ${fallbackBranch?.name || syncDefaultBranchCode}`
            : 'None',
        },
        { label: 'Sync Branches', value: syncMissingBranches ? 'Yes' : 'No' },
      ],
      action: async () => {
        setSyncingDb(true);
        try {
          const res = await syncUsersFromProjectDatabase({
            actor,
            sourceDatabaseId,
            defaultBranchCode: syncDefaultBranchCode,
            defaultBranchName: fallbackBranch?.name || syncDefaultBranchCode,
            defaultRole: syncDefaultRole,
            syncMissingBranches,
            existingUsers: users,
            existingBranches: branches,
          });
          setSyncResult(res);
        } catch (err) {
          setErrorMsg(extractReadableFirebaseError(err, 'Failed to sync users from database.', 'Database Sync'));
        } finally {
          setSyncingDb(false);
        }
      },
    });
  };

  const handleSaveUserEdit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingUser) return;
    setErrorMsg(null);
    const targetSnapshot = editingUser;
    const br = branches.find((b) => b.branchCode === targetSnapshot.branchCode);

    setConfirmState({
      title: grantingAccessMode ? 'Confirm Grant System Access' : 'Confirm Staff Profile Update',
      description: `Save updated role, branch, and access status for ${targetSnapshot.fullName}?`,
      confirmLabel: grantingAccessMode ? 'Confirm Grant Access' : 'Confirm Save Changes',
      tone: targetSnapshot.active ? 'emerald' : 'amber',
      details: [
        { label: 'Staff Member', value: `${targetSnapshot.fullName} (${targetSnapshot.employeeId})` },
        { label: 'System Role', value: getRoleLabel(targetSnapshot.role) },
        { label: 'Assigned Branch', value: `${targetSnapshot.branchCode} — ${br?.name || targetSnapshot.branchName}` },
        { label: 'Account Status', value: targetSnapshot.active ? 'Active' : 'Suspended' },
      ],
      action: async () => {
        setSavingUser(true);
        try {
          await adminUpdateVaultUser({
            actor,
            target: {
              ...targetSnapshot,
              branchName: br?.name || targetSnapshot.branchName,
            },
            previousRole: editingOriginalRole,
          });
          setEditingUser(null);
          setGrantingAccessMode(false);
        } catch (err) {
          setErrorMsg(extractReadableFirebaseError(err, 'Update failed.', 'Update Staff Profile'));
        } finally {
          setSavingUser(false);
        }
      },
    });
  };

  const mainBranches = branches.filter((b) => !b.isExtension);

  const openAddBranchModal = () => {
    setBranchFormError(null);
    setEditingBranchId(null);
    setEditingBranchPrevCode('');
    setEditingBranchCreatedAt(undefined);
    setBCode('');
    setBName('');
    setBAddress('');
    setBEmail('');
    setBPhone('');
    setBIsExtension(false);
    setBParentBranchCode(mainBranches[0]?.branchCode || '');
    setBActive(true);
    setShowBranchForm(true);
  };

  const openEditBranchModal = (b: VaultBranch) => {
    setBranchFormError(null);
    setEditingBranchId(b.docId || b.id);
    setEditingBranchPrevCode(b.branchCode);
    setEditingBranchCreatedAt(b.createdAt);
    setBCode(b.branchCode);
    setBName(b.name);
    setBAddress(b.address || '');
    setBEmail(b.email || '');
    setBPhone(b.telephone || '');
    setBIsExtension(Boolean(b.isExtension));
    setBParentBranchCode(
      b.parentBranchCode ||
        mainBranches.find((m) => m.branchCode !== b.branchCode)?.branchCode ||
        ''
    );
    setBActive(b.active !== false);
    setShowBranchForm(true);
  };

  const handleSaveBranch = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setBranchFormError(null);

    const cleanCode = normalizeBranchCode(bCode).slice(0, 24);
    if (!cleanCode || !/^[a-zA-Z0-9_-]{1,24}$/.test(cleanCode)) {
      const msg = 'Enter a valid Branch Code (letters, numbers, hyphen, or underscore).';
      setBranchFormError(msg);
      return;
    }

    const cleanName = bName.trim();
    if (!cleanName) {
      setBranchFormError('Branch Name is required.');
      return;
    }

    const duplicate = branches.find(
      (b) =>
        b.branchCode.toLowerCase() === cleanCode.toLowerCase() &&
        (b.docId || b.id) !== editingBranchId
    );
    if (duplicate) {
      setBranchFormError(
        `Branch code "${cleanCode}" already exists (${duplicate.name}). Edit that branch instead.`
      );
      return;
    }

    const cleanParent = bIsExtension ? normalizeBranchCode(bParentBranchCode).slice(0, 24) : '';
    if (bIsExtension && (!cleanParent || cleanParent === cleanCode)) {
      setBranchFormError('Select a valid parent Main Branch for this extension branch.');
      return;
    }

    const cleanId =
      editingBranchId || `br_${cleanCode.toLowerCase().replace(/[^a-z0-9_-]/g, '_')}`;

    setConfirmState({
      title: editingBranchId ? 'Confirm Update Bank Branch' : 'Confirm Add Bank Branch',
      description: `Save branch ${cleanCode} — ${cleanName} to the branch directory?`,
      confirmLabel: 'Confirm Save Branch',
      tone: 'primary',
      details: [
        { label: 'Branch Code', value: cleanCode },
        { label: 'Branch Name', value: cleanName },
        {
          label: 'Branch Type',
          value: bIsExtension ? `Extension (Main: ${cleanParent})` : 'Main Branch',
        },
        { label: 'Status', value: bActive ? 'Active' : 'Inactive' },
      ],
      action: async () => {
        setSavingBranch(true);
        try {
          await saveVaultBranch({
            actor,
            previousBranchCode: editingBranchId ? editingBranchPrevCode : undefined,
            branch: {
              id: cleanId,
              docId: editingBranchId || undefined,
              branchCode: cleanCode,
              name: cleanName,
              address: bAddress,
              email: bEmail,
              telephone: bPhone,
              active: bActive,
              isExtension: bIsExtension,
              parentBranchCode: bIsExtension ? cleanParent : null,
              createdAt: editingBranchCreatedAt,
            },
          });
          setShowBranchForm(false);
          setEditingBranchId(null);
          setEditingBranchPrevCode('');
          setEditingBranchCreatedAt(undefined);
          setBranchFormError(null);
          setBCode('');
          setBName('');
          setBAddress('');
          setBEmail('');
          setBPhone('');
          setBIsExtension(false);
          setBParentBranchCode('');
          setBActive(true);
        } catch (err) {
          const msg = extractReadableFirebaseError(err, 'Branch save failed.', 'Save Branch');
          setBranchFormError(msg);
          setErrorMsg(msg);
        } finally {
          setSavingBranch(false);
        }
      },
    });
  };

  const openAddCategoryModal = () => {
    setCatFormError(null);
    setEditingCatId(null);
    setCatName('');
    setCatDirection('ISSUED');
    setCatRemark('');
    setCatSortOrder(String((categories.length + 1) * 10));
    setCatActive(true);
    setShowCategoryModal(true);
  };

  const openEditCategoryModal = (cat: TransactionCategory) => {
    setCatFormError(null);
    setEditingCatId(cat.id);
    setCatName(cat.name);
    setCatDirection(cat.direction);
    setCatRemark(cat.defaultRemark || '');
    setCatSortOrder(String(cat.sortOrder ?? 100));
    setCatActive(cat.active !== false);
    setShowCategoryModal(true);
  };

  const handleSaveCategory = (e: React.FormEvent) => {
    e.preventDefault();
    setCatFormError(null);
    if (!catName.trim()) {
      setCatFormError('Category Name is required.');
      return;
    }

    setConfirmState({
      title: editingCatId ? 'Confirm Update Category' : 'Confirm Add Category',
      description: `Save transaction category "${catName.trim()}" and its auto-loaded remark?`,
      confirmLabel: 'Confirm Save Category',
      tone: 'primary',
      details: [
        { label: 'Category Name', value: catName.trim() },
        { label: 'Direction', value: catDirection === 'BOTH' ? 'ISSUED & LODGED' : catDirection },
        { label: 'Auto Remark', value: catRemark.trim() || 'None' },
        { label: 'Status', value: catActive ? 'Active' : 'Inactive' },
      ],
      action: async () => {
        setSavingCategory(true);
        try {
          await saveTransactionCategory({
            actor,
            category: {
              id: editingCatId || undefined,
              name: catName,
              direction: catDirection,
              defaultRemark: catRemark,
              active: catActive,
              sortOrder: Number(catSortOrder) || 100,
            },
          });
          setShowCategoryModal(false);
          setEditingCatId(null);
        } catch (err) {
          setCatFormError(extractReadableFirebaseError(err, 'Failed to save category.', 'Transaction Category'));
        } finally {
          setSavingCategory(false);
        }
      },
    });
  };

  const requestDeleteCategory = (cat: TransactionCategory) => {
    setErrorMsg(null);
    setConfirmState({
      title: 'Confirm Delete Transaction Category',
      description: `Permanently delete transaction category "${cat.name}"?`,
      confirmLabel: 'Confirm Delete',
      tone: 'danger',
      details: [
        { label: 'Category Name', value: cat.name },
        { label: 'Direction', value: cat.direction === 'BOTH' ? 'ISSUED & LODGED' : cat.direction },
        { label: 'Auto Remark', value: cat.defaultRemark || 'None' },
      ],
      action: async () => {
        setBusyCategoryId(cat.id);
        try {
          await deleteTransactionCategory({ actor, category: cat });
        } catch (err) {
          setErrorMsg(extractReadableFirebaseError(err, 'Failed to delete category.', 'Delete Category'));
        } finally {
          setBusyCategoryId(null);
        }
      },
    });
  };

  const requestSeedDefaultCategories = () => {
    setErrorMsg(null);
    setConfirmState({
      title: 'Confirm Load Default Presets',
      description: 'Seed any missing default transaction categories and auto-remarks into Firestore?',
      confirmLabel: 'Confirm Load Presets',
      tone: 'indigo',
      details: [
        { label: 'Current Categories', value: `${categories.length}` },
        { label: 'Default Presets', value: `${DEFAULT_TRANSACTION_CATEGORIES.length}` },
      ],
      action: async () => {
        setSeedingCategories(true);
        try {
          await seedDefaultTransactionCategories({ actor, existingCategories: categories });
        } catch (err) {
          setErrorMsg(extractReadableFirebaseError(err, 'Failed to load default categories.', 'Load Defaults'));
        } finally {
          setSeedingCategories(false);
        }
      },
    });
  };

  const isTargetProtectedSuperAdmin = (u: VaultUserProfile) =>
    !actorIsSuperAdmin &&
    (u.role === 'SUPER_ADMIN' || u.email.toLowerCase().trim() === SYSTEM_OWNER_EMAIL);

  const suspendedUsersCount = users.filter((u) => !u.active).length;
  const activeUsersCount = users.filter((u) => u.active).length;
  const filteredUsers = users.filter((u) => {
    if (userStatusFilter === 'SUSPENDED') return !u.active;
    if (userStatusFilter === 'ACTIVE') return u.active;
    return true;
  });

  return (
    <div className="space-y-6">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-bold text-slate-900 dark:text-white">
            Branch &amp; Vault Role Administration
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Assign User, Supervisor, Manager, and Admin permissions. Super Admin records are
            protected and editable only by the System Owner.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
            <button
              type="button"
              onClick={() => setTab('users')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md cursor-pointer whitespace-nowrap ${
                tab === 'users'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              <Users className="w-3.5 h-3.5" />
              <span>Staff ({users.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setTab('branches')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md cursor-pointer whitespace-nowrap ${
                tab === 'branches'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              <Building2 className="w-3.5 h-3.5" />
              <span>Branches ({branches.length})</span>
            </button>
            {actorIsSuperAdmin && (
              <button
                type="button"
                onClick={() => setTab('categories')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md cursor-pointer whitespace-nowrap ${
                  tab === 'categories'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                <Tag className="w-3.5 h-3.5" />
                <span>Categories ({categories.length})</span>
              </button>
            )}
          </div>

          {tab === 'users' ? (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setSyncResult(null);
                  setShowSyncModal(true);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-semibold cursor-pointer whitespace-nowrap"
              >
                <Database className="w-3.5 h-3.5" />
                <span>Sync from Project DB</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  resetAddUserForm();
                  setShowAddUser(true);
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-teal-600 hover:bg-teal-500 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
              >
                <UserPlus className="w-3.5 h-3.5" />
                <span>Add Staff</span>
              </button>
            </div>
          ) : tab === 'branches' ? (
            <button
              type="button"
              onClick={openAddBranchModal}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-teal-600 hover:bg-teal-500 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Branch</span>
            </button>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              {categories.length < DEFAULT_TRANSACTION_CATEGORIES.length && (
                <button
                  type="button"
                  disabled={seedingCategories}
                  onClick={requestSeedDefaultCategories}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 text-slate-700 dark:text-slate-200 text-xs font-semibold cursor-pointer whitespace-nowrap"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${seedingCategories ? 'animate-spin' : ''}`} />
                  <span>{seedingCategories ? 'Loading...' : 'Load Default Presets'}</span>
                </button>
              )}
              <button
                type="button"
                onClick={openAddCategoryModal}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-teal-600 hover:bg-teal-500 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Category</span>
              </button>
            </div>
          )}
        </div>
      </div>

      {errorMsg && (
        <div className="p-3.5 rounded-lg bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 text-xs text-rose-800 dark:text-rose-200">
          {errorMsg}
        </div>
      )}

      {tab === 'users' && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 bg-slate-50/40 dark:bg-slate-950/20">
            <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
              <button
                type="button"
                onClick={() => setUserStatusFilter('ALL')}
                className={`px-2.5 py-1 text-xs font-semibold rounded-md cursor-pointer whitespace-nowrap ${
                  userStatusFilter === 'ALL'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                All ({users.length})
              </button>
              <button
                type="button"
                onClick={() => setUserStatusFilter('SUSPENDED')}
                className={`px-2.5 py-1 text-xs font-semibold rounded-md cursor-pointer whitespace-nowrap ${
                  userStatusFilter === 'SUSPENDED'
                    ? 'bg-white dark:bg-slate-900 text-rose-700 dark:text-rose-300 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                Suspended ({suspendedUsersCount})
              </button>
              <button
                type="button"
                onClick={() => setUserStatusFilter('ACTIVE')}
                className={`px-2.5 py-1 text-xs font-semibold rounded-md cursor-pointer whitespace-nowrap ${
                  userStatusFilter === 'ACTIVE'
                    ? 'bg-white dark:bg-slate-900 text-emerald-700 dark:text-emerald-300 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                Active ({activeUsersCount})
              </button>
            </div>
            {suspendedUsersCount > 0 && (
              <span className="text-[11px] text-amber-700 dark:text-amber-300 font-medium">
                {suspendedUsersCount} account(s) suspended — Admins must grant access manually.
              </span>
            )}
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-semibold text-slate-500 dark:text-slate-400 bg-slate-50/50 dark:bg-slate-950/30">
                  <th className="py-2.5 px-4">Staff Member</th>
                  <th className="py-2.5 px-3">Employee ID</th>
                  <th className="py-2.5 px-3">Branch</th>
                  <th className="py-2.5 px-3">System Role</th>
                  <th className="py-2.5 px-3">Status</th>
                  <th className="py-2.5 px-4 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filteredUsers.length === 0 && (
                  <tr>
                    <td colSpan={6} className="py-8 px-4 text-center text-slate-500">
                      No staff profiles match this filter.
                    </td>
                  </tr>
                )}
                {filteredUsers.map((u) => {
                  const protectedOwner = isTargetProtectedSuperAdmin(u);
                  return (
                    <tr key={u.docId || u.uid} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                      <td className="py-3 px-4">
                        <div className="font-semibold text-slate-900 dark:text-white">{u.fullName}</div>
                        <div className="text-[11px] text-slate-500">{u.email}</div>
                      </td>
                      <td className="py-3 px-3 font-mono text-slate-700 dark:text-slate-300">
                        {u.employeeId}
                      </td>
                      <td className="py-3 px-3">
                        {u.branchCode ? (
                          <>
                            <span className="font-mono font-semibold text-slate-900 dark:text-white">
                              {u.branchCode}
                            </span>{' '}
                            <span className="text-slate-500">· {u.branchName}</span>
                          </>
                        ) : (
                          <span className="text-amber-600 dark:text-amber-400 font-semibold">
                            System-Wide
                          </span>
                        )}
                      </td>
                      <td
                        className={`py-3 px-3 font-semibold ${
                          u.role === 'SUPER_ADMIN'
                            ? 'text-indigo-700 dark:text-indigo-400'
                            : 'text-teal-700 dark:text-teal-400'
                        }`}
                      >
                        {getRoleLabel(u.role)}
                        {u.role === 'SUPER_ADMIN' && (
                          <span className="ml-1.5 text-[10px] font-mono text-slate-500 dark:text-slate-400">
                            · Owner
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-3">
                        <div
                          className={`font-semibold ${
                            u.active ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600'
                          }`}
                        >
                          {u.active ? 'Active' : 'Suspended'}
                        </div>
                        {u.pendingLink && (
                          <div className="text-[11px] text-amber-600 dark:text-amber-400 mt-0.5">
                            Pending First Sign-In
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right">
                        {protectedOwner ? (
                          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                            <Lock className="w-3 h-3" />
                            <span>Protected</span>
                          </span>
                        ) : (
                          <div className="inline-flex items-center justify-end gap-1.5">
                            {!u.active && (
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingOriginalRole(u.role);
                                  setGrantingAccessMode(true);
                                  setEditingUser({
                                    ...u,
                                    active: true,
                                    branchCode: u.branchCode || branches[0]?.branchCode || '',
                                  });
                                }}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-teal-600 hover:bg-teal-500 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
                              >
                                <Check className="w-3 h-3" />
                                <span>Grant Access</span>
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                setEditingOriginalRole(u.role);
                                setGrantingAccessMode(false);
                                setEditingUser({
                                  ...u,
                                  branchCode: u.branchCode || branches[0]?.branchCode || '',
                                });
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-semibold cursor-pointer whitespace-nowrap"
                            >
                              <Edit2 className="w-3 h-3" />
                              <span>Edit</span>
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'branches' && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {branches.length === 0 && (
            <div className="md:col-span-2 lg:col-span-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-8 text-center text-xs text-slate-500">
              No bank branches found in the database yet. Click Add Branch to register one.
            </div>
          )}
          {branches.map((b) => {
            const parentBranch = b.isExtension
              ? branches.find((m) => m.branchCode === b.parentBranchCode)
              : null;
            const childExtensions = !b.isExtension
              ? branches.filter((ext) => ext.isExtension && ext.parentBranchCode === b.branchCode)
              : [];

            return (
              <div
                key={b.id}
                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="font-mono text-xs font-bold text-teal-700 dark:text-teal-400">
                      {b.branchCode}
                    </span>
                    <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                      {b.isExtension ? '· Extension Branch' : '· Main Branch'}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span
                      className={`text-[11px] font-semibold ${
                        b.active !== false
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      {b.active !== false ? 'Active' : 'Inactive'}
                    </span>
                    <button
                      type="button"
                      onClick={() => openEditBranchModal(b)}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-[11px] font-semibold cursor-pointer"
                    >
                      <Edit2 className="w-3 h-3" />
                      <span>Edit</span>
                    </button>
                  </div>
                </div>
                <div className="text-sm font-bold text-slate-900 dark:text-white">{b.name}</div>
                {b.isExtension && b.parentBranchCode && (
                  <div className="text-xs font-medium text-indigo-700 dark:text-indigo-400">
                    Maintained by Main Branch:{' '}
                    <span className="font-mono font-bold">{b.parentBranchCode}</span>
                    {parentBranch ? ` · ${parentBranch.name}` : ''}
                  </div>
                )}
                {!b.isExtension && childExtensions.length > 0 && (
                  <div className="text-xs text-slate-600 dark:text-slate-300">
                    Extensions ({childExtensions.length}):{' '}
                    <span className="font-mono">
                      {childExtensions.map((ext) => `${ext.branchCode} (${ext.name})`).join(', ')}
                    </span>
                  </div>
                )}
                {b.address && <div className="text-xs text-slate-500">{b.address}</div>}
                {(b.telephone || b.email) && (
                  <div className="text-[11px] text-slate-500 pt-1">
                    {b.telephone} {b.telephone && b.email ? '·' : ''} {b.email}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {tab === 'categories' && actorIsSuperAdmin && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="px-4 py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 bg-slate-50/40 dark:bg-slate-950/20">
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                Transaction Categories &amp; Auto-Loaded Remarks
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Super Admins can add, edit, or delete categories and default remarks. Selecting a category in Record Movement automatically loads its remark.
              </p>
            </div>
          </div>

          {categories.length === 0 ? (
            <div className="p-8 text-center space-y-3">
              <div className="text-xs text-slate-600 dark:text-slate-400 max-w-lg mx-auto">
                No custom categories are saved in Firestore yet (built-in default categories are currently active). Click <strong>Load Default Presets</strong> to customize existing categories or <strong>Add Category</strong> to create a new one.
              </div>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-semibold text-slate-500 dark:text-slate-400 bg-slate-50/50 dark:bg-slate-950/30">
                    <th className="py-2.5 px-4">Category Name</th>
                    <th className="py-2.5 px-3">Direction</th>
                    <th className="py-2.5 px-3">Auto-Loaded Remark</th>
                    <th className="py-2.5 px-3">Status</th>
                    <th className="py-2.5 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {categories.map((cat) => (
                    <tr key={cat.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                      <td className="py-3 px-4 font-semibold text-slate-900 dark:text-white">
                        {cat.name}
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap font-mono text-[11px] font-semibold">
                        <span
                          className={
                            cat.direction === 'ISSUED'
                              ? 'text-amber-700 dark:text-amber-400'
                              : cat.direction === 'LODGED'
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-indigo-700 dark:text-indigo-400'
                          }
                        >
                          {cat.direction === 'BOTH' ? 'ISSUED & LODGED' : cat.direction}
                        </span>
                      </td>
                      <td className="py-3 px-3 text-slate-600 dark:text-slate-300 max-w-md">
                        {cat.defaultRemark || <span className="text-slate-400">No default remark</span>}
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <span
                          className={`font-semibold ${
                            cat.active !== false
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-slate-500 dark:text-slate-400'
                          }`}
                        >
                          {cat.active !== false ? 'Active' : 'Inactive'}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => openEditCategoryModal(cat)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-semibold cursor-pointer"
                          >
                            <Edit2 className="w-3 h-3" />
                            <span>Edit</span>
                          </button>
                          <button
                            type="button"
                            disabled={busyCategoryId === cat.id}
                            onClick={() => requestDeleteCategory(cat)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-rose-200 dark:border-rose-800 hover:bg-rose-50 dark:hover:bg-rose-950/50 disabled:opacity-50 text-rose-700 dark:text-rose-300 text-xs font-semibold cursor-pointer"
                          >
                            <Trash2 className="w-3 h-3" />
                            <span>{busyCategoryId === cat.id ? 'Deleting...' : 'Delete'}</span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Add User Modal */}
      {showAddUser && (
        <div className="fixed inset-0 z-50 bg-black/55 flex items-center justify-center p-3 sm:p-4">
          <form
            onSubmit={handleCreateUser}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl max-w-lg w-full max-h-[calc(100dvh-1.5rem)] overflow-y-auto p-4 sm:p-5 space-y-4 shadow-xl"
          >
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                Add or Link Staff Account
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Create a new login or grant this database access to an email already registered in
                another database in this Firebase project.
              </p>
            </div>

            <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
              <button
                type="button"
                onClick={() => setAddMode('password')}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md cursor-pointer ${
                  addMode === 'password'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                New / Existing Password
              </button>
              <button
                type="button"
                onClick={() => setAddMode('existing')}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md cursor-pointer ${
                  addMode === 'existing'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                Existing Auth User (UID / Email)
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold mb-1">Full Name</label>
                <input
                  type="text"
                  required
                  value={newFullName}
                  onChange={(e) => setNewFullName(e.target.value)}
                  className="w-full min-h-[40px] px-3 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Employee ID</label>
                <input
                  type="text"
                  required
                  value={newEmployeeId}
                  onChange={(e) => setNewEmployeeId(e.target.value)}
                  placeholder="EMP-2010"
                  className="w-full min-h-[40px] px-3 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold mb-1">Email</label>
                <input
                  type="email"
                  required
                  value={newEmail}
                  onChange={(e) => setNewEmail(e.target.value)}
                  className="w-full min-h-[40px] px-3 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              {addMode === 'password' ? (
                <div>
                  <label className="block text-xs font-semibold mb-1">
                    Password (New or Existing)
                  </label>
                  <input
                    type="password"
                    required
                    minLength={6}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="Min 6 characters"
                    className="w-full min-h-[40px] px-3 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
              ) : (
                <div>
                  <label className="block text-xs font-semibold mb-1">
                    Firebase Auth UID (Optional)
                  </label>
                  <input
                    type="text"
                    value={existingUid}
                    onChange={(e) => setExistingUid(e.target.value)}
                    placeholder="Leave blank for email claim"
                    className="w-full min-h-[40px] px-3 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
              )}
            </div>

            {addMode === 'existing' && (
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                If you leave Auth UID blank, access is pre-provisioned by email and automatically
                links when the user signs in with Google or a verified email. Enter their UID from
                Firebase Console &gt; Authentication for immediate Email/Password linking.
              </p>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold mb-1">System Role</label>
                <select
                  value={newRole}
                  onChange={(e) => setNewRole(e.target.value as VaultRole)}
                  className="w-full min-h-[40px] px-3 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  {assignableRoles.map((r) => (
                    <option key={r} value={r}>
                      {getRoleLabel(r)}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Assigned Branch</label>
                <select
                  value={newBranchCode}
                  onChange={(e) => setNewBranchCode(e.target.value)}
                  disabled={branches.length === 0}
                  className="w-full min-h-[40px] px-3 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  {branches.length === 0 && <option value="">No branches configured</option>}
                  {branches.map((b) => (
                    <option key={b.id} value={b.branchCode}>
                      {b.branchCode} — {b.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => {
                  setShowAddUser(false);
                  resetAddUserForm();
                }}
                className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={creatingUser || branches.length === 0}
                className="px-4 py-2 rounded-lg bg-teal-600 hover:bg-teal-500 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
              >
                {creatingUser
                  ? 'Saving...'
                  : addMode === 'existing'
                  ? existingUid.trim()
                    ? 'Link User by UID'
                    : 'Grant Email Access'
                  : 'Create / Link Account'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Sync from Project DB Modal */}
      {showSyncModal && (
        <div className="fixed inset-0 z-50 bg-black/55 flex items-center justify-center p-3 sm:p-4">
          <form
            onSubmit={handleSyncFromDatabase}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl max-w-lg w-full max-h-[calc(100dvh-1.5rem)] overflow-y-auto p-4 sm:p-5 space-y-4 shadow-xl"
          >
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                Sync Staff from Another Database in This Project
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Imports users from another Firestore database in the same Firebase project without
                recreating Firebase Auth accounts. All newly synced accounts are created as{' '}
                <strong className="text-slate-800 dark:text-slate-200">Suspended</strong> — Admins
                must assign their Vault Role &amp; Branch and grant access manually.
              </p>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="block text-xs font-semibold">Source Database ID</label>
                <button
                  type="button"
                  onClick={() => setSourceDatabaseId('(default)')}
                  className="text-[11px] font-semibold text-teal-600 dark:text-teal-400 hover:underline cursor-pointer"
                >
                  Use (default)
                </button>
              </div>
              <input
                type="text"
                required
                value={sourceDatabaseId}
                onChange={(e) => setSourceDatabaseId(e.target.value)}
                placeholder="(default)"
                className="w-full min-h-[40px] px-3 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold mb-1">
                  Default Role (if unmapped)
                </label>
                <select
                  value={syncDefaultRole}
                  onChange={(e) => setSyncDefaultRole(e.target.value as VaultRole)}
                  className="w-full min-h-[40px] px-3 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  {assignableRoles.map((r) => (
                    <option key={r} value={r}>
                      {getRoleLabel(r)}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">
                  Fallback Branch (if unassigned)
                </label>
                <select
                  value={syncDefaultBranchCode}
                  onChange={(e) => setSyncDefaultBranchCode(e.target.value)}
                  className="w-full min-h-[40px] px-3 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  {branches.length === 0 && <option value="">None configured yet</option>}
                  {branches.map((b) => (
                    <option key={b.id} value={b.branchCode}>
                      {b.branchCode} — {b.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <label className="flex items-center gap-2 text-xs font-semibold cursor-pointer">
              <input
                type="checkbox"
                checked={syncMissingBranches}
                onChange={(e) => setSyncMissingBranches(e.target.checked)}
                className="w-4 h-4 accent-teal-600"
              />
              <span>Also import missing branches from source database</span>
            </label>

            {syncResult && (
              <div className="p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-xs text-emerald-900 dark:text-emerald-200 space-y-1">
                <div className="font-semibold">
                  Sync completed from &quot;{syncResult.sourceDatabaseId}&quot;
                </div>
                <div>
                  Imported users: {syncResult.importedUsers} · Imported branches:{' '}
                  {syncResult.importedBranches} · Skipped existing: {syncResult.skippedExisting}
                  {syncResult.skippedProtected > 0
                    ? ` · Protected skipped: ${syncResult.skippedProtected}`
                    : ''}
                </div>
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => {
                  setShowSyncModal(false);
                  setSyncResult(null);
                }}
                className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold cursor-pointer"
              >
                Close
              </button>
              <button
                type="submit"
                disabled={syncingDb}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-teal-600 hover:bg-teal-500 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${syncingDb ? 'animate-spin' : ''}`} />
                <span>{syncingDb ? 'Syncing...' : 'Sync Users Now'}</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Edit User Modal */}
      {editingUser && (
        <div className="fixed inset-0 z-50 bg-black/55 flex items-center justify-center p-3 sm:p-4">
          <form
            onSubmit={handleSaveUserEdit}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl max-w-md w-full max-h-[calc(100dvh-1.5rem)] overflow-y-auto p-4 sm:p-5 space-y-4 shadow-xl"
          >
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              {grantingAccessMode
                ? `Grant System Access — ${editingUser.fullName}`
                : `Edit Staff Assignment — ${editingUser.fullName}`}
            </h3>
            {grantingAccessMode && (
              <div className="p-3 rounded-lg bg-teal-50 dark:bg-teal-950/40 border border-teal-200 dark:border-teal-800 text-xs text-teal-900 dark:text-teal-200">
                Confirm this user&apos;s Vault Role and Assigned Branch below, then click{' '}
                <strong>Save &amp; Grant Access</strong> to activate their account.
              </div>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold mb-1">Full Name</label>
                <input
                  type="text"
                  required
                  value={editingUser.fullName}
                  onChange={(e) =>
                    setEditingUser({ ...editingUser, fullName: e.target.value })
                  }
                  className="w-full min-h-[40px] px-3 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Employee ID</label>
                <input
                  type="text"
                  required
                  value={editingUser.employeeId}
                  onChange={(e) =>
                    setEditingUser({ ...editingUser, employeeId: e.target.value })
                  }
                  className="w-full min-h-[40px] px-3 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold mb-1">Role</label>
                <select
                  value={editingUser.role}
                  onChange={(e) =>
                    setEditingUser({ ...editingUser, role: e.target.value as VaultRole })
                  }
                  className="w-full min-h-[40px] px-3 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  {assignableRoles.map((r) => (
                    <option key={r} value={r}>
                      {getRoleLabel(r)}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Branch Code</label>
                <select
                  value={editingUser.branchCode}
                  onChange={(e) =>
                    setEditingUser({ ...editingUser, branchCode: e.target.value })
                  }
                  className="w-full min-h-[40px] px-3 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  {branches.map((b) => (
                    <option key={b.id} value={b.branchCode}>
                      {b.branchCode} — {b.name}
                    </option>
                  ))}
                  {editingUser.branchCode &&
                    !branches.some((b) => b.branchCode === editingUser.branchCode) && (
                      <option value={editingUser.branchCode}>{editingUser.branchCode}</option>
                    )}
                </select>
              </div>
            </div>
            <label className="flex items-center gap-2 text-xs font-semibold cursor-pointer">
              <input
                type="checkbox"
                checked={editingUser.active}
                onChange={(e) => setEditingUser({ ...editingUser, active: e.target.checked })}
                className="w-4 h-4 accent-teal-600"
              />
              <span>Account Active (permitted to access branch vault)</span>
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => {
                  setEditingUser(null);
                  setGrantingAccessMode(false);
                }}
                className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingUser}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-teal-600 hover:bg-teal-500 text-white text-xs font-semibold cursor-pointer"
              >
                <Check className="w-3.5 h-3.5" />
                <span>
                  {savingUser
                    ? 'Saving...'
                    : grantingAccessMode
                    ? 'Save & Grant Access'
                    : 'Save Changes'}
                </span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Add / Edit Branch Modal */}
      {showBranchForm && (
        <div className="fixed inset-0 z-50 bg-black/55 flex items-center justify-center p-3 sm:p-4">
          <form
            onSubmit={handleSaveBranch}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl max-w-md w-full max-h-[calc(100dvh-1.5rem)] overflow-y-auto p-4 sm:p-5 space-y-4 shadow-xl"
          >
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              {editingBranchId ? 'Edit Bank Branch' : 'Add Bank Branch'}
            </h3>
            {branchFormError && (
              <div className="p-3 rounded-lg bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 text-xs text-rose-800 dark:text-rose-200">
                {branchFormError}
              </div>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold mb-1">Branch Code</label>
                <input
                  type="text"
                  required
                  value={bCode}
                  onChange={(e) => setBCode(e.target.value)}
                  placeholder="Enter branch code"
                  className="w-full min-h-[40px] px-3 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Branch Name</label>
                <input
                  type="text"
                  required
                  value={bName}
                  onChange={(e) => setBName(e.target.value)}
                  placeholder="Enter branch name"
                  className="w-full min-h-[40px] px-3 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Address</label>
              <input
                type="text"
                value={bAddress}
                onChange={(e) => setBAddress(e.target.value)}
                className="w-full min-h-[40px] px-3 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold mb-1">Telephone</label>
                <input
                  type="text"
                  value={bPhone}
                  onChange={(e) => setBPhone(e.target.value)}
                  className="w-full min-h-[40px] px-3 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Email</label>
                <input
                  type="text"
                  inputMode="email"
                  value={bEmail}
                  onChange={(e) => setBEmail(e.target.value)}
                  placeholder="branch@bank.lk"
                  className="w-full min-h-[40px] px-3 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
            </div>

            <div className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 space-y-3">
              <label className="flex items-center gap-2 text-xs font-semibold cursor-pointer">
                <input
                  type="checkbox"
                  checked={bIsExtension}
                  disabled={branches.some(
                    (ext) => ext.isExtension && ext.parentBranchCode === normalizeBranchCode(bCode)
                  )}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    setBIsExtension(checked);
                    if (checked && !bParentBranchCode) {
                      const normalizedCurrent = normalizeBranchCode(bCode);
                      const firstMain = mainBranches.find(
                        (m) => m.branchCode !== normalizedCurrent
                      );
                      setBParentBranchCode(firstMain?.branchCode || '');
                    }
                  }}
                  className="w-4 h-4 accent-teal-600"
                />
                <span>Extension Branch (maintained by a Main Branch)</span>
              </label>

              {branches.some(
                (ext) => ext.isExtension && ext.parentBranchCode === normalizeBranchCode(bCode)
              ) && (
                <p className="text-[11px] text-amber-700 dark:text-amber-300">
                  This Main Branch maintains linked extension branches and cannot be converted into an extension branch.
                </p>
              )}

              {bIsExtension && (
                <div>
                  <label className="block text-xs font-semibold mb-1">
                    Assigned Main Branch
                  </label>
                  <select
                    required={bIsExtension}
                    value={bParentBranchCode}
                    onChange={(e) => setBParentBranchCode(e.target.value)}
                    className="w-full min-h-[40px] px-3 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  >
                    <option value="">Select Main Branch...</option>
                    {mainBranches
                      .filter((m) => m.branchCode !== normalizeBranchCode(bCode))
                      .map((m) => (
                        <option key={m.id} value={m.branchCode}>
                          {m.branchCode} — {m.name}
                        </option>
                      ))}
                  </select>
                </div>
              )}

              <label className="flex items-center gap-2 text-xs font-semibold cursor-pointer">
                <input
                  type="checkbox"
                  checked={bActive}
                  onChange={(e) => setBActive(e.target.checked)}
                  className="w-4 h-4 accent-teal-600"
                />
                <span>Branch Active</span>
              </label>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => {
                  setBranchFormError(null);
                  setShowBranchForm(false);
                }}
                className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingBranch}
                className="px-4 py-2 rounded-lg bg-teal-600 hover:bg-teal-500 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
              >
                {savingBranch ? 'Saving...' : 'Save Branch'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Add/Edit Transaction Category Modal (Super Admin Only) */}
      {showCategoryModal && actorIsSuperAdmin && (
        <div className="fixed inset-0 z-50 bg-black/55 flex items-center justify-center p-3 sm:p-4">
          <form
            onSubmit={handleSaveCategory}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl max-w-lg w-full max-h-[calc(100dvh-1.5rem)] overflow-y-auto p-4 sm:p-5 space-y-4 shadow-xl"
          >
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              {editingCatId ? 'Edit Transaction Category' : 'Add Transaction Category'}
            </h3>

            {catFormError && (
              <div className="p-3 rounded-lg bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 text-xs text-rose-800 dark:text-rose-200">
                {catFormError}
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold mb-1">Category Name</label>
              <input
                type="text"
                required
                maxLength={80}
                value={catName}
                onChange={(e) => setCatName(e.target.value)}
                placeholder="e.g. Teller Opening Till Issue"
                className="w-full min-h-[40px] px-3 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold mb-1">Movement Direction</label>
                <select
                  value={catDirection}
                  onChange={(e) => setCatDirection(e.target.value as TransactionCategoryDirection)}
                  className="w-full min-h-[40px] px-3 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  <option value="ISSUED">Issued (-)</option>
                  <option value="LODGED">Lodged (+)</option>
                  <option value="BOTH">Both Directions</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Sort Order</label>
                <input
                  type="number"
                  min={0}
                  max={10000}
                  value={catSortOrder}
                  onChange={(e) => setCatSortOrder(e.target.value)}
                  className="w-full min-h-[40px] px-3 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold mb-1">
                Auto-Loaded Remark
              </label>
              <textarea
                rows={3}
                maxLength={500}
                value={catRemark}
                onChange={(e) => setCatRemark(e.target.value)}
                placeholder="Remark text automatically populated when this category is selected..."
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>

            <label className="flex items-center gap-2 text-xs font-semibold cursor-pointer">
              <input
                type="checkbox"
                checked={catActive}
                onChange={(e) => setCatActive(e.target.checked)}
                className="w-4 h-4 accent-teal-600"
              />
              <span>Category Active</span>
            </label>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => {
                  setCatFormError(null);
                  setShowCategoryModal(false);
                }}
                className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingCategory}
                className="px-4 py-2 rounded-lg bg-teal-600 hover:bg-teal-500 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
              >
                {savingCategory ? 'Saving...' : 'Save Category'}
              </button>
            </div>
          </form>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(confirmState)}
        title={confirmState?.title || ''}
        description={confirmState?.description || ''}
        confirmLabel={confirmState?.confirmLabel}
        tone={confirmState?.tone}
        details={confirmState?.details}
        busy={confirmBusy}
        onCancel={() => {
          if (!confirmBusy) setConfirmState(null);
        }}
        onConfirm={async () => {
          if (!confirmState) return;
          setConfirmBusy(true);
          try {
            await confirmState.action();
            setConfirmState(null);
          } finally {
            setConfirmBusy(false);
          }
        }}
      />
    </div>
  );
};
