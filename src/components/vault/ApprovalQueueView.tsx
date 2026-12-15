import React, { useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Building2,
  CheckCircle2,
  Clock,
  Lock,
  ShieldAlert,
  ThumbsUp,
  XCircle,
} from 'lucide-react';
import { ExtensionBranchBalance, VaultMovement, VaultUserProfile } from '../../types/vault';
import {
  calculateBookTotalLkr,
  formatFirestoreTimestamp,
  formatLkr,
  formatPackBreakdownShort,
  formatPieces,
  getBookMeta,
  getDenominationsForBook,
  getRoleLabel,
  isCoinDenominationForBook,
  VAULT_BOOKS,
} from '../../utils/vaultMath';
import {
  approveExtensionBranchBalance,
  approveVaultMovement,
  isActorSuperAdmin,
  recommendExtensionBranchBalance,
  recommendVaultMovement,
  rejectExtensionBranchBalance,
  rejectVaultMovement,
} from '../../services/vaultService';

interface ApprovalQueueViewProps {
  user: VaultUserProfile;
  selectedDate: string;
  movements: VaultMovement[];
  extensionBalances?: ExtensionBranchBalance[];
  isDayClosed: boolean;
}

export const ApprovalQueueView: React.FC<ApprovalQueueViewProps> = ({
  user,
  selectedDate,
  movements,
  extensionBalances = [],
  isDayClosed,
}) => {
  const [busyId, setBusyId] = useState<string | null>(null);
  const [rejectingId, setRejectingId] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [actionError, setActionError] = useState<string | null>(null);

  const actorIsSuperAdmin = isActorSuperAdmin(user);
  const canRecommendRole = user.role === 'SUPERVISOR' || user.role === 'SUPER_ADMIN';
  const canApproveRole = user.role === 'MANAGER' || user.role === 'SUPER_ADMIN';

  const queueItems = movements.filter(
    (m) => m.status === 'PENDING' || m.status === 'RECOMMENDED'
  );
  const completedItems = movements.filter(
    (m) => m.status === 'APPROVED' || m.status === 'REJECTED'
  );
  const queuedExtBalances = extensionBalances.filter(
    (b) => b.status === 'PENDING' || b.status === 'RECOMMENDED'
  );
  const completedExtBalances = extensionBalances.filter(
    (b) => b.status === 'APPROVED' || b.status === 'REJECTED'
  );
  const totalQueueCount = queueItems.length + queuedExtBalances.length;

  const handleRecommend = async (m: VaultMovement) => {
    setActionError(null);
    setBusyId(m.id);
    try {
      await recommendVaultMovement({ movement: m, supervisor: user });
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Recommendation failed.');
    } finally {
      setBusyId(null);
    }
  };

  const handleApprove = async (m: VaultMovement) => {
    setActionError(null);
    setBusyId(m.id);
    try {
      await approveVaultMovement({ movement: m, checker: user });
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Approval failed.');
    } finally {
      setBusyId(null);
    }
  };

  const handleRejectConfirm = async (m: VaultMovement) => {
    setActionError(null);
    setBusyId(m.id);
    try {
      await rejectVaultMovement({
        movement: m,
        checker: user,
        rejectionReason: rejectReason,
      });
      setRejectingId(null);
      setRejectReason('');
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Rejection failed.');
    } finally {
      setBusyId(null);
    }
  };

  const handleRecommendExt = async (b: ExtensionBranchBalance) => {
    setActionError(null);
    setBusyId(b.id);
    try {
      await recommendExtensionBranchBalance({ balance: b, supervisor: user });
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Extension recommendation failed.');
    } finally {
      setBusyId(null);
    }
  };

  const handleApproveExt = async (b: ExtensionBranchBalance) => {
    setActionError(null);
    setBusyId(b.id);
    try {
      await approveExtensionBranchBalance({ balance: b, checker: user });
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Extension authorization failed.');
    } finally {
      setBusyId(null);
    }
  };

  const handleRejectExtConfirm = async (b: ExtensionBranchBalance) => {
    setActionError(null);
    setBusyId(b.id);
    try {
      await rejectExtensionBranchBalance({
        balance: b,
        checker: user,
        rejectionReason: rejectReason,
      });
      setRejectingId(null);
      setRejectReason('');
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Extension rejection failed.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-slate-900 dark:text-white">
            Multi-Tier Approval Queue ({selectedDate})
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Stage 1: Supervisor recommends PENDING entries · Stage 2: Manager approves RECOMMENDED
            entries.
          </p>
        </div>
        <div className="text-xs font-mono tabular-nums font-semibold text-amber-700 dark:text-amber-400">
          {totalQueueCount} Awaiting Action
        </div>
      </div>

      {isDayClosed && (
        <div className="p-3.5 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 flex items-center gap-2.5 text-xs text-slate-800 dark:text-slate-200">
          <Lock className="w-4 h-4 shrink-0" />
          <span>EOD Register for {selectedDate} is CLOSED. All approvals/rejections are locked.</span>
        </div>
      )}

      {!canRecommendRole && !canApproveRole && (
        <div className="p-3.5 rounded-lg bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 flex items-center gap-2.5 text-xs text-amber-800 dark:text-amber-200">
          <ShieldAlert className="w-4 h-4 shrink-0" />
          <span>
            You are viewing as <strong>{getRoleLabel(user.role)}</strong>. Only a{' '}
            <strong>Supervisor</strong> (Recommend), <strong>Manager</strong> (Approve), or{' '}
            <strong>Super Admin</strong> can action queued movements.
          </span>
        </div>
      )}

      {actionError && (
        <div className="p-3.5 rounded-lg bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 text-xs text-rose-800 dark:text-rose-200">
          {actionError}
        </div>
      )}

      {/* Queued Extension Branch Balances */}
      {queuedExtBalances.length > 0 && (
        <div className="space-y-4">
          <div className="text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-400 flex items-center gap-2">
            <Building2 className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
            <span>Extension Branch Balances Awaiting Authorization ({queuedExtBalances.length})</span>
          </div>
          {queuedExtBalances.map((b) => {
            const isPending = b.status === 'PENDING';
            const isRecommended = b.status === 'RECOMMENDED';
            const isSelfMaker = b.submittedByUid === user.uid;
            const isSelfSupervisor = b.supervisorUid === user.uid;
            const dualControlBlocked =
              !actorIsSuperAdmin &&
              ((isPending && isSelfMaker) || (isRecommended && (isSelfMaker || isSelfSupervisor)));
            const showSupervisorActions = isPending && canRecommendRole;
            const showManagerActions = isRecommended && canApproveRole;
            const canAct =
              !isDayClosed && !dualControlBlocked && (showSupervisorActions || showManagerActions);

            return (
              <div
                key={b.id}
                className="bg-white dark:bg-slate-900 border border-indigo-200 dark:border-indigo-900/70 rounded-xl p-4 sm:p-5 space-y-4"
              >
                <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="font-mono font-bold text-indigo-700 dark:text-indigo-400">
                        {b.branchCode}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-semibold text-slate-800 dark:text-slate-200">
                        Extension Branch Balance
                      </span>
                      <span aria-hidden="true">·</span>
                      <span
                        className={`font-mono font-bold ${
                          isRecommended
                            ? 'text-indigo-600 dark:text-indigo-400'
                            : 'text-amber-600 dark:text-amber-400'
                        }`}
                      >
                        {isRecommended ? 'RECOMMENDED' : 'PENDING RECOMMENDATION'}
                      </span>
                    </div>
                    <div className="text-sm font-semibold text-slate-900 dark:text-white">
                      {b.branchName} (Maintained by Main Branch {b.parentBranchCode})
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400">
                      Added by Chief Teller {b.submittedByName} ({b.submittedByEmployeeId}) ·{' '}
                      {formatFirestoreTimestamp(b.submittedAt)}
                    </div>
                    {isRecommended && b.supervisorName && (
                      <div className="text-xs text-indigo-700 dark:text-indigo-400 font-medium">
                        Recommended by {b.supervisorName} ({b.supervisorEmployeeId}) ·{' '}
                        {formatFirestoreTimestamp(b.recommendedAt)}
                      </div>
                    )}
                    {b.remarks && (
                      <p className="text-xs text-slate-600 dark:text-slate-300 pt-1">
                        Note: {b.remarks}
                      </p>
                    )}
                  </div>

                  <div className="text-left lg:text-right shrink-0">
                    <div className="text-xs text-slate-500 dark:text-slate-400">
                      Declared Extension Balance
                    </div>
                    <div className="text-xl font-bold font-mono tabular-nums text-slate-900 dark:text-white">
                      {formatLkr(b.totalLkr)}
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
                  {VAULT_BOOKS.map((book) => (
                    <div
                      key={book.type}
                      className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-950/60 border border-slate-200/70 dark:border-slate-800"
                    >
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        {book.shortLabel}
                      </div>
                      <div className="text-xs font-mono tabular-nums font-bold text-slate-900 dark:text-white mt-0.5">
                        {formatLkr(calculateBookTotalLkr(book.type, b.books?.[book.type]))}
                      </div>
                    </div>
                  ))}
                </div>

                {rejectingId === b.id ? (
                  <div className="p-3.5 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 space-y-3">
                    <label className="block text-xs font-semibold text-rose-900 dark:text-rose-200">
                      Mandatory Rejection Reason (recorded in immutable audit log)
                    </label>
                    <input
                      type="text"
                      value={rejectReason}
                      onChange={(e) => setRejectReason(e.target.value)}
                      placeholder="State discrepancy in extension branch balance..."
                      className="w-full min-h-[40px] px-3 py-2 text-xs rounded-lg border border-rose-300 dark:border-rose-700 bg-white dark:bg-slate-900 focus:outline-none focus:ring-2 focus:ring-rose-500"
                    />
                    <div className="flex flex-wrap items-center justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setRejectingId(null);
                          setRejectReason('');
                        }}
                        className="px-3 py-1.5 rounded-lg text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800 cursor-pointer"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        disabled={busyId === b.id || rejectReason.trim().length < 3}
                        onClick={() => handleRejectExtConfirm(b)}
                        className="px-4 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
                      >
                        {busyId === b.id ? 'Rejecting...' : 'Confirm Rejection'}
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                    <div className="text-xs text-slate-500 dark:text-slate-400">
                      {dualControlBlocked ? (
                        <span className="text-rose-600 dark:text-rose-400 font-medium">
                          Dual Control Lock: You cannot review your own submission or recommendation.
                        </span>
                      ) : isPending ? (
                        <span className="inline-flex items-center gap-1">
                          <Clock className="w-3.5 h-3.5 text-amber-500" />
                          Awaiting Supervisor Recommendation
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-indigo-600 dark:text-indigo-400">
                          <ThumbsUp className="w-3.5 h-3.5" />
                          Recommended · Awaiting Manager Final Authorization
                        </span>
                      )}
                    </div>

                    {(showSupervisorActions || showManagerActions) && (
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={!canAct || busyId === b.id}
                          onClick={() => {
                            setRejectingId(b.id);
                            setRejectReason('');
                          }}
                          className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-rose-300 dark:border-rose-800 text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/50 disabled:opacity-50 text-xs font-semibold transition cursor-pointer whitespace-nowrap"
                        >
                          <XCircle className="w-3.5 h-3.5" />
                          <span>Reject</span>
                        </button>

                        {showSupervisorActions && (
                          <button
                            type="button"
                            disabled={!canAct || busyId === b.id}
                            onClick={() => handleRecommendExt(b)}
                            className="min-h-[40px] inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-xs font-semibold transition cursor-pointer whitespace-nowrap"
                          >
                            <ThumbsUp className="w-3.5 h-3.5" />
                            <span>
                              {busyId === b.id ? 'Recommending...' : 'Recommend Balance'}
                            </span>
                          </button>
                        )}

                        {showManagerActions && (
                          <button
                            type="button"
                            disabled={!canAct || busyId === b.id}
                            onClick={() => handleApproveExt(b)}
                            className="min-h-[40px] inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-semibold transition cursor-pointer whitespace-nowrap"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>{busyId === b.id ? 'Authorizing...' : 'Authorize Balance'}</span>
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Pending & Recommended Movements */}
      {queueItems.length === 0 && queuedExtBalances.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-10 text-center">
          <CheckCircle2 className="w-8 h-8 text-emerald-500 mx-auto mb-2" />
          <div className="text-sm font-semibold text-slate-900 dark:text-white">
            All Vault Entries Reviewed
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            No pending or recommended entries awaiting action for {selectedDate}.
          </p>
        </div>
      ) : queueItems.length > 0 ? (
        <div className="space-y-4">
          {queueItems.map((m) => {
            const isPending = m.status === 'PENDING';
            const isRecommended = m.status === 'RECOMMENDED';
            const isSelfMaker = m.makerUid === user.uid;
            const isSelfSupervisor = m.supervisorUid === user.uid;
            const dualControlBlocked =
              !actorIsSuperAdmin &&
              ((isPending && isSelfMaker) ||
                (isRecommended && (isSelfMaker || isSelfSupervisor)));

            const showSupervisorActions = isPending && canRecommendRole;
            const showManagerActions = isRecommended && canApproveRole;
            const canAct = !isDayClosed && !dualControlBlocked && (showSupervisorActions || showManagerActions);

            const denoms = getDenominationsForBook(m.bookType).filter(
              (d) => Number(m.denominations?.[String(d)] ?? 0) > 0
            );

            return (
              <div
                key={m.id}
                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-5 space-y-4"
              >
                <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="font-mono font-bold text-slate-900 dark:text-white">
                        {m.referenceNo}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-semibold text-slate-700 dark:text-slate-300">
                        {getBookMeta(m.bookType).label}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span
                        className={`inline-flex items-center gap-1 font-semibold ${
                          m.direction === 'LODGED'
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-amber-700 dark:text-amber-400'
                        }`}
                      >
                        {m.direction === 'LODGED' ? (
                          <ArrowDownLeft className="w-3.5 h-3.5" />
                        ) : (
                          <ArrowUpRight className="w-3.5 h-3.5" />
                        )}
                        {m.direction}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span
                        className={`font-mono font-bold ${
                          isRecommended
                            ? 'text-indigo-600 dark:text-indigo-400'
                            : 'text-amber-600 dark:text-amber-400'
                        }`}
                      >
                        {isRecommended ? 'RECOMMENDED' : 'PENDING RECOMMENDATION'}
                      </span>
                    </div>
                    <div className="text-sm font-semibold text-slate-900 dark:text-white">
                      {m.category} — {m.counterparty}
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400">
                      Submitted by {m.makerName} ({m.makerEmployeeId}) ·{' '}
                      {formatFirestoreTimestamp(m.createdAt)}
                    </div>
                    {isRecommended && m.supervisorName && (
                      <div className="text-xs text-indigo-700 dark:text-indigo-400 font-medium">
                        Recommended by {m.supervisorName} ({m.supervisorEmployeeId}) ·{' '}
                        {formatFirestoreTimestamp(m.recommendedAt)}
                      </div>
                    )}
                    {m.remarks && (
                      <p className="text-xs text-slate-600 dark:text-slate-300 pt-1">
                        Note: {m.remarks}
                      </p>
                    )}
                  </div>

                  <div className="text-left lg:text-right shrink-0">
                    <div className="text-xs text-slate-500 dark:text-slate-400">Total Value</div>
                    <div className="text-xl font-bold font-mono tabular-nums text-slate-900 dark:text-white">
                      {formatLkr(m.totalAmount)}
                    </div>
                  </div>
                </div>

                {/* Denomination & Pack Breakdown */}
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
                  {denoms.map((d) => {
                    const qty = Number(m.denominations?.[String(d)] ?? 0);
                    const isCoin = isCoinDenominationForBook(m.bookType, d);
                    return (
                      <div
                        key={d}
                        className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-950/60 border border-slate-200/70 dark:border-slate-800"
                      >
                        <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                          Rs. {d.toLocaleString('en-US')}
                        </div>
                        <div className="text-xs font-mono tabular-nums font-bold text-teal-700 dark:text-teal-400 mt-0.5">
                          {formatLkr(qty * d, false)}
                        </div>
                        <div className="text-[11px] font-mono tabular-nums text-slate-800 dark:text-slate-200">
                          {formatPieces(qty)} {isCoin ? 'coins' : 'notes'}
                        </div>
                        <div className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5">
                          {formatPackBreakdownShort(qty, isCoin)}
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Rejection Form or Action Buttons */}
                {rejectingId === m.id ? (
                  <div className="p-3.5 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 space-y-3">
                    <label className="block text-xs font-semibold text-rose-900 dark:text-rose-200">
                      Mandatory Rejection Reason (recorded in immutable audit log)
                    </label>
                    <input
                      type="text"
                      value={rejectReason}
                      onChange={(e) => setRejectReason(e.target.value)}
                      placeholder="State exact discrepancy or missing voucher reference..."
                      className="w-full min-h-[40px] px-3 py-2 text-xs rounded-lg border border-rose-300 dark:border-rose-700 bg-white dark:bg-slate-900 focus:outline-none focus:ring-2 focus:ring-rose-500"
                    />
                    <div className="flex flex-wrap items-center justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setRejectingId(null);
                          setRejectReason('');
                        }}
                        className="px-3 py-1.5 rounded-lg text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800 cursor-pointer"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        disabled={busyId === m.id || rejectReason.trim().length < 3}
                        onClick={() => handleRejectConfirm(m)}
                        className="px-4 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
                      >
                        {busyId === m.id ? 'Rejecting...' : 'Confirm Rejection'}
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                    <div className="text-xs text-slate-500 dark:text-slate-400">
                      {dualControlBlocked ? (
                        <span className="text-rose-600 dark:text-rose-400 font-medium">
                          Dual Control Lock: You cannot review your own submission or recommendation.
                        </span>
                      ) : isPending ? (
                        <span className="inline-flex items-center gap-1">
                          <Clock className="w-3.5 h-3.5 text-amber-500" />
                          Awaiting Supervisor Recommendation
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-indigo-600 dark:text-indigo-400">
                          <ThumbsUp className="w-3.5 h-3.5" />
                          Recommended · Awaiting Manager Final Approval
                        </span>
                      )}
                    </div>

                    {(showSupervisorActions || showManagerActions) && (
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={!canAct || busyId === m.id}
                          onClick={() => {
                            setRejectingId(m.id);
                            setRejectReason('');
                          }}
                          className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-rose-300 dark:border-rose-800 text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/50 disabled:opacity-50 text-xs font-semibold transition cursor-pointer whitespace-nowrap"
                        >
                          <XCircle className="w-3.5 h-3.5" />
                          <span>Reject</span>
                        </button>

                        {showSupervisorActions && (
                          <button
                            type="button"
                            disabled={!canAct || busyId === m.id}
                            onClick={() => handleRecommend(m)}
                            className="min-h-[40px] inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-xs font-semibold transition cursor-pointer whitespace-nowrap"
                          >
                            <ThumbsUp className="w-3.5 h-3.5" />
                            <span>
                              {busyId === m.id ? 'Recommending...' : 'Recommend Movement'}
                            </span>
                          </button>
                        )}

                        {showManagerActions && (
                          <button
                            type="button"
                            disabled={!canAct || busyId === m.id}
                            onClick={() => handleApprove(m)}
                            className="min-h-[40px] inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-semibold transition cursor-pointer whitespace-nowrap"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>{busyId === m.id ? 'Approving...' : 'Approve Movement'}</span>
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      ) : null}

      {/* Completed Extension Branch Balances */}
      {completedExtBalances.length > 0 && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 text-xs font-bold text-slate-700 dark:text-slate-300">
            Completed Extension Branch Balances ({completedExtBalances.length})
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {completedExtBalances.map((b) => (
              <div
                key={b.id}
                className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
              >
                <div>
                  <span className="font-mono font-semibold text-slate-900 dark:text-white">
                    {b.branchCode}
                  </span>{' '}
                  <span className="text-slate-700 dark:text-slate-300">· {b.branchName}</span>
                  <div className="text-[11px] text-slate-500 mt-0.5">
                    Chief Teller: {b.submittedByName}
                    {b.supervisorName ? ` · Recommended: ${b.supervisorName}` : ''}
                  </div>
                  {b.rejectionReason && (
                    <div className="text-rose-600 dark:text-rose-400 mt-0.5">
                      Reason: {b.rejectionReason}
                    </div>
                  )}
                </div>
                <div className="flex items-center gap-4 shrink-0">
                  <span className="font-mono tabular-nums font-bold text-slate-900 dark:text-white">
                    {formatLkr(b.totalLkr)}
                  </span>
                  <span
                    className={`font-semibold ${
                      b.status === 'APPROVED'
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-rose-600 dark:text-rose-400'
                    }`}
                  >
                    {b.status === 'APPROVED' ? 'AUTHORIZED' : 'REJECTED'} by {b.checkerName}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Completed Today */}
      {completedItems.length > 0 && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 text-xs font-bold text-slate-700 dark:text-slate-300">
            Completed Movements ({completedItems.length})
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {completedItems.map((m) => (
              <div
                key={m.id}
                className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
              >
                <div>
                  <span className="font-mono font-semibold text-slate-900 dark:text-white">
                    {m.referenceNo}
                  </span>{' '}
                  <span className="text-slate-500">· {getBookMeta(m.bookType).shortLabel} ·</span>{' '}
                  <span className="text-slate-700 dark:text-slate-300">{m.category}</span>
                  {m.supervisorName && (
                    <div className="text-[11px] text-slate-500 mt-0.5">
                      Recommended by {m.supervisorName}
                    </div>
                  )}
                  {m.rejectionReason && (
                    <div className="text-rose-600 dark:text-rose-400 mt-0.5">
                      Reason: {m.rejectionReason}
                    </div>
                  )}
                </div>
                <div className="flex items-center gap-4 shrink-0">
                  <span className="font-mono tabular-nums font-bold text-slate-900 dark:text-white">
                    {formatLkr(m.totalAmount)}
                  </span>
                  <span
                    className={`font-semibold ${
                      m.status === 'APPROVED'
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-rose-600 dark:text-rose-400'
                    }`}
                  >
                    {m.status} by {m.checkerName}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
