import React, { useEffect, useState } from 'react';
import { Building2, Check, Edit2, Lock, Plus, UserPlus, Users } from 'lucide-react';
import { VaultBranch, VaultRole, VaultUserProfile } from '../../types/vault';
import {
  adminCreateVaultUser,
  adminUpdateVaultUser,
  isActorSuperAdmin,
  saveVaultBranch,
  subscribeToVaultUsers,
  SYSTEM_OWNER_EMAIL,
} from '../../services/vaultService';
import { getRoleLabel } from '../../utils/vaultMath';

interface AdminDirectoryViewProps {
  actor: VaultUserProfile;
  branches: VaultBranch[];
}

export const AdminDirectoryView: React.FC<AdminDirectoryViewProps> = ({ actor, branches }) => {
  const [users, setUsers] = useState<VaultUserProfile[]>([]);
  const [tab, setTab] = useState<'users' | 'branches'>('users');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const actorIsSuperAdmin = isActorSuperAdmin(actor);
  const assignableRoles: VaultRole[] = actorIsSuperAdmin
    ? ['USER', 'SUPERVISOR', 'MANAGER', 'ADMIN', 'SUPER_ADMIN']
    : ['USER', 'SUPERVISOR', 'MANAGER', 'ADMIN'];

  // Add Staff Modal
  const [showAddUser, setShowAddUser] = useState(false);
  const [newEmail, setNewEmail] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newFullName, setNewFullName] = useState('');
  const [newEmployeeId, setNewEmployeeId] = useState('');
  const [newRole, setNewRole] = useState<VaultRole>('USER');
  const [newBranchCode, setNewBranchCode] = useState(branches[0]?.branchCode || '');
  const [creatingUser, setCreatingUser] = useState(false);

  // Edit Staff State
  const [editingUser, setEditingUser] = useState<VaultUserProfile | null>(null);
  const [editingOriginalRole, setEditingOriginalRole] = useState<VaultRole>('USER');
  const [savingUser, setSavingUser] = useState(false);

  // Add/Edit Branch State
  const [showBranchForm, setShowBranchForm] = useState(false);
  const [editingBranchId, setEditingBranchId] = useState<string | null>(null);
  const [bCode, setBCode] = useState('');
  const [bName, setBName] = useState('');
  const [bAddress, setBAddress] = useState('');
  const [bEmail, setBEmail] = useState('');
  const [bPhone, setBPhone] = useState('');
  const [savingBranch, setSavingBranch] = useState(false);

  useEffect(() => {
    const unsub = subscribeToVaultUsers(branches, setUsers, setErrorMsg);
    return () => unsub();
  }, [branches]);

  useEffect(() => {
    if (branches.length > 0 && (!newBranchCode || !branches.some((b) => b.branchCode === newBranchCode))) {
      setNewBranchCode(branches[0].branchCode);
    }
  }, [branches, newBranchCode]);

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (!newBranchCode) {
      setErrorMsg('Please create at least one bank branch before provisioning staff.');
      return;
    }
    setCreatingUser(true);
    try {
      const selectedBranch = branches.find((b) => b.branchCode === newBranchCode);
      await adminCreateVaultUser({
        actor,
        email: newEmail,
        password: newPassword,
        fullName: newFullName,
        employeeId: newEmployeeId,
        branchCode: newBranchCode,
        branchName: selectedBranch?.name || newBranchCode,
        role: newRole,
      });
      setShowAddUser(false);
      setNewEmail('');
      setNewPassword('');
      setNewFullName('');
      setNewEmployeeId('');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not create user.');
    } finally {
      setCreatingUser(false);
    }
  };

  const handleSaveUserEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingUser) return;
    setSavingUser(true);
    setErrorMsg(null);
    try {
      const br = branches.find((b) => b.branchCode === editingUser.branchCode);
      await adminUpdateVaultUser({
        actor,
        target: {
          ...editingUser,
          branchName: br?.name || editingUser.branchName,
        },
        previousRole: editingOriginalRole,
      });
      setEditingUser(null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Update failed.');
    } finally {
      setSavingUser(false);
    }
  };

  const openAddBranchModal = () => {
    setEditingBranchId(null);
    setBCode('');
    setBName('');
    setBAddress('');
    setBEmail('');
    setBPhone('');
    setShowBranchForm(true);
  };

  const openEditBranchModal = (b: VaultBranch) => {
    setEditingBranchId(b.id);
    setBCode(b.branchCode);
    setBName(b.name);
    setBAddress(b.address || '');
    setBEmail(b.email || '');
    setBPhone(b.telephone || '');
    setShowBranchForm(true);
  };

  const handleSaveBranch = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingBranch(true);
    setErrorMsg(null);
    try {
      const cleanId =
        editingBranchId || `br_${bCode.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '_')}`;
      await saveVaultBranch({
        actor,
        branch: {
          id: cleanId,
          branchCode: bCode,
          name: bName,
          address: bAddress,
          email: bEmail,
          telephone: bPhone,
          active: true,
        },
      });
      setShowBranchForm(false);
      setEditingBranchId(null);
      setBCode('');
      setBName('');
      setBAddress('');
      setBEmail('');
      setBPhone('');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Branch save failed.');
    } finally {
      setSavingBranch(false);
    }
  };

  const isTargetProtectedSuperAdmin = (u: VaultUserProfile) =>
    !actorIsSuperAdmin &&
    (u.role === 'SUPER_ADMIN' || u.email.toLowerCase().trim() === SYSTEM_OWNER_EMAIL);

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
          </div>

          {tab === 'users' ? (
            <button
              type="button"
              onClick={() => setShowAddUser(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-teal-600 hover:bg-teal-500 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
            >
              <UserPlus className="w-3.5 h-3.5" />
              <span>Add Staff</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={openAddBranchModal}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-teal-600 hover:bg-teal-500 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Branch</span>
            </button>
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
                {users.length === 0 && (
                  <tr>
                    <td colSpan={6} className="py-8 px-4 text-center text-slate-500">
                      No staff profiles found in the database yet.
                    </td>
                  </tr>
                )}
                {users.map((u) => {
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
                        <span
                          className={`font-semibold ${
                            u.active ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600'
                          }`}
                        >
                          {u.active ? 'Active' : 'Suspended'}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right">
                        {protectedOwner ? (
                          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                            <Lock className="w-3 h-3" />
                            <span>Protected</span>
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              setEditingOriginalRole(u.role);
                              setEditingUser({
                                ...u,
                                branchCode: u.branchCode || branches[0]?.branchCode || '',
                              });
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-semibold cursor-pointer"
                          >
                            <Edit2 className="w-3 h-3" />
                            <span>Edit</span>
                          </button>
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
          {branches.map((b) => (
            <div
              key={b.id}
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-2"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-xs font-bold text-teal-700 dark:text-teal-400">
                  {b.branchCode}
                </span>
                <div className="flex items-center gap-2">
                  <span className="text-[11px] text-emerald-600 dark:text-emerald-400 font-semibold">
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
              {b.address && <div className="text-xs text-slate-500">{b.address}</div>}
              {(b.telephone || b.email) && (
                <div className="text-[11px] text-slate-500 pt-1">
                  {b.telephone} {b.telephone && b.email ? '·' : ''} {b.email}
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Add User Modal */}
      {showAddUser && (
        <div className="fixed inset-0 z-50 bg-black/55 flex items-center justify-center p-3 sm:p-4">
          <form
            onSubmit={handleCreateUser}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl max-w-lg w-full max-h-[calc(100dvh-1.5rem)] overflow-y-auto p-4 sm:p-5 space-y-4 shadow-xl"
          >
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              Provision New Staff Account
            </h3>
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
              <div>
                <label className="block text-xs font-semibold mb-1">Initial Password</label>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="w-full min-h-[40px] px-3 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
            </div>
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
                onClick={() => setShowAddUser(false)}
                className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={creatingUser || branches.length === 0}
                className="px-4 py-2 rounded-lg bg-teal-600 hover:bg-teal-500 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
              >
                {creatingUser ? 'Creating...' : 'Create Account'}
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
              Edit Staff Assignment — {editingUser.fullName}
            </h3>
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
                onClick={() => setEditingUser(null)}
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
                <span>{savingUser ? 'Saving...' : 'Save Changes'}</span>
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
                  type="email"
                  value={bEmail}
                  onChange={(e) => setBEmail(e.target.value)}
                  className="w-full min-h-[40px] px-3 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowBranchForm(false)}
                className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingBranch}
                className="px-4 py-2 rounded-lg bg-teal-600 hover:bg-teal-500 text-white text-xs font-semibold cursor-pointer"
              >
                {savingBranch ? 'Saving...' : 'Save Branch'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
