import React, { useMemo, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Building2,
  CheckCircle2,
  Clock,
  Eye,
  Filter,
  Lock,
  ShieldAlert,
  ThumbsDown,
  ThumbsUp,
  X,
  XCircle,
} from 'lucide-react';
import {
  ExtensionBranchBalance,
  MovementStatus,
  VaultMovement,
  VaultUserProfile,
} from '../../types/vault';
import {
  calculateBookTotalLkr,
  formatFirestoreTimestamp,
  formatLkr,
  formatPackBreakdownShort,
  formatPieces,
  getDenominationsForBook,
  getMovementBookBreakdown,
  getMovementBookShortLabel,
  getRoleLabel,
  isCoinDenominationForBook,
  VAULT_BOOKS,
} from '../../utils/vaultMath';
import {
  approveExtensionBranchBalance,
  approveVaultMovement,
  extractReadableFirebaseError,
  isActorSuperAdmin,
  recommendExtensionBranchBalance,
  recommendVaultMovement,
  rejectExtensionBranchBalance,
  rejectVaultMovement,
} from '../../services/vaultService';
import { ConfirmDialog, ConfirmDialogDetail, ConfirmDialogTone } from './ConfirmDialog';

interface ApprovalQueueViewProps {
  user: VaultUserProfile;
  selectedDate: string;
  movements: VaultMovement[];
  extensionBalances?: ExtensionBranchBalance[];
  isDayClosed: boolean;
}

type QueueStatusFilter = 'ALL' | 'PENDING' | 'RECOMMENDED' | 'APPROVED' | 'REJECTED';

type ReviewTarget =
  | { kind: 'MOVEMENT'; item: VaultMovement }
  | { kind: 'EXTENSION'; item: ExtensionBranchBalance };

function getStatusBadgeMeta(status: MovementStatus, rejectedByRole?: string | null) {
  switch (status) {
    case 'PENDING':
      return {
        label: 'Pending',
        className:
          'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800',
        Icon: Clock,
      };
    case 'RECOMMENDED':
      return {
        label: 'Recommended',
        className:
          'bg-indigo-50 text-indigo-800 border-indigo-200 dark:bg-indigo-950/60 dark:text-indigo-300 dark:border-indigo-800',
        Icon: ThumbsUp,
      };
    case 'APPROVED':
      return {
        label: 'Approved',
        className:
          'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800',
        Icon: CheckCircle2,
      };
    case 'REJECTED':
    default:
      return {
        label: rejectedByRole === 'SUPERVISOR' ? 'Not Recommended' : 'Rejected',
        className:
          'bg-rose-50 text-rose-800 border-rose-200 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-800',
        Icon: XCircle,
      };
  }
}

export const ApprovalQueueView: React.FC<ApprovalQueueViewProps> = ({
  user,
  selectedDate,
  movements,
  extensionBalances = [],
  isDayClosed,
}) => {
  const [statusFilter, setStatusFilter] = useState<QueueStatusFilter>('ALL');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [rejectingId, setRejectingId] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [actionError, setActionError] = useState<string | null>(null);
  const [reviewTarget, setReviewTarget] = useState<ReviewTarget | null>(null);
  const [modalRejectOpen, setModalRejectOpen] = useState(false);
  const [confirmState, setConfirmState] = useState<{
    title: string;
    description: string;
    confirmLabel: string;
    tone: ConfirmDialogTone;
    details?: ConfirmDialogDetail[];
    action: () => Promise<void>;
  } | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);

  const actorIsSuperAdmin = isActorSuperAdmin(user);
  const canRecommendRole = user.role === 'SUPERVISOR' || user.role === 'SUPER_ADMIN';
  const canApproveRole = user.role === 'MANAGER' || user.role === 'SUPER_ADMIN';

  const statusCounts = useMemo(() => {
    const allItems = [...movements, ...extensionBalances];
    return {
      ALL: allItems.length,
      PENDING: allItems.filter((item) => item.status === 'PENDING').length,
      RECOMMENDED: allItems.filter((item) => item.status === 'RECOMMENDED').length,
      APPROVED: allItems.filter((item) => item.status === 'APPROVED').length,
      REJECTED: allItems.filter((item) => item.status === 'REJECTED').length,
    };
  }, [movements, extensionBalances]);

  const filteredExtBalances = useMemo(() => {
    if (statusFilter === 'ALL') return extensionBalances;
    return extensionBalances.filter((b) => b.status === statusFilter);
  }, [extensionBalances, statusFilter]);

  const filteredMovements = useMemo(() => {
    if (statusFilter === 'ALL') return movements;
    return movements.filter((m) => m.status === statusFilter);
  }, [movements, statusFilter]);

  const awaitingActionCount = statusCounts.PENDING + statusCounts.RECOMMENDED;

  const openReviewModal = (target: ReviewTarget) => {
    setActionError(null);
    setRejectingId(null);
    setModalRejectOpen(false);
    setRejectReason('');
    setReviewTarget(target);
  };

  const closeReviewModal = () => {
    setReviewTarget(null);
    setModalRejectOpen(false);
    setRejectReason('');
  };

  const handleRecommend = async (m: VaultMovement) => {
    setActionError(null);
    setBusyId(m.id);
    try {
      await recommendVaultMovement({ movement: m, supervisor: user });
      if (reviewTarget?.kind === 'MOVEMENT' && reviewTarget.item.id === m.id) {
        closeReviewModal();
      }
    } catch (err) {
      setActionError(extractReadableFirebaseError(err, 'Recommendation failed.', 'Recommend Movement'));
    } finally {
      setBusyId(null);
    }
  };

  const handleApprove = async (m: VaultMovement) => {
    setActionError(null);
    setBusyId(m.id);
    try {
      await approveVaultMovement({ movement: m, checker: user });
      if (reviewTarget?.kind === 'MOVEMENT' && reviewTarget.item.id === m.id) {
        closeReviewModal();
      }
    } catch (err) {
      setActionError(extractReadableFirebaseError(err, 'Approval failed.', 'Approve Movement'));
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
      if (reviewTarget?.kind === 'MOVEMENT' && reviewTarget.item.id === m.id) {
        closeReviewModal();
      }
    } catch (err) {
      setActionError(extractReadableFirebaseError(err, 'Rejection failed.', 'Reject Movement'));
    } finally {
      setBusyId(null);
    }
  };

  const handleRecommendExt = async (b: ExtensionBranchBalance) => {
    setActionError(null);
    setBusyId(b.id);
    try {
      await recommendExtensionBranchBalance({ balance: b, supervisor: user });
      if (reviewTarget?.kind === 'EXTENSION' && reviewTarget.item.id === b.id) {
        closeReviewModal();
      }
    } catch (err) {
      setActionError(extractReadableFirebaseError(err, 'Extension recommendation failed.', 'Recommend Extension Balance'));
    } finally {
      setBusyId(null);
    }
  };

  const handleApproveExt = async (b: ExtensionBranchBalance) => {
    setActionError(null);
    setBusyId(b.id);
    try {
      await approveExtensionBranchBalance({ balance: b, checker: user });
      if (reviewTarget?.kind === 'EXTENSION' && reviewTarget.item.id === b.id) {
        closeReviewModal();
      }
    } catch (err) {
      setActionError(extractReadableFirebaseError(err, 'Extension authorization failed.', 'Authorize Extension Balance'));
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
      if (reviewTarget?.kind === 'EXTENSION' && reviewTarget.item.id === b.id) {
        closeReviewModal();
      }
    } catch (err) {
      setActionError(extractReadableFirebaseError(err, 'Extension rejection failed.', 'Reject Extension Balance'));
    } finally {
      setBusyId(null);
    }
  };

  const requestRecommendMovement = (m: VaultMovement) => {
    setConfirmState({
      title: 'Recommend Vault Movement',
      description: `Recommend movement ${m.referenceNo} (${m.direction}) for Manager approval?`,
      confirmLabel: 'Confirm Recommend',
      tone: 'indigo',
      details: [
        { label: 'Reference No', value: m.referenceNo },
        { label: 'Direction & Category', value: `${m.direction} · ${m.category}` },
        { label: 'Teller Number', value: m.counterparty },
        { label: 'Submitted By', value: m.makerName },
        { label: 'Total Amount', value: formatLkr(m.totalAmount) },
      ],
      action: () => handleRecommend(m),
    });
  };

  const requestApproveMovement = (m: VaultMovement) => {
    setConfirmState({
      title: 'Approve Vault Movement',
      description: `Finalize and post movement ${m.referenceNo} (${m.direction}) into today's vault position?`,
      confirmLabel: 'Confirm Approve',
      tone: 'emerald',
      details: [
        { label: 'Reference No', value: m.referenceNo },
        { label: 'Direction & Category', value: `${m.direction} · ${m.category}` },
        { label: 'Teller Number', value: m.counterparty },
        ...(m.supervisorName ? [{ label: 'Recommended By', value: m.supervisorName }] : []),
        { label: 'Total Amount', value: formatLkr(m.totalAmount) },
      ],
      action: () => handleApprove(m),
    });
  };

  const requestRecommendExt = (b: ExtensionBranchBalance) => {
    setConfirmState({
      title: 'Recommend Extension Balance',
      description: `Recommend extension branch ${b.branchCode} (${b.branchName}) balance for Manager authorization?`,
      confirmLabel: 'Confirm Recommend',
      tone: 'indigo',
      details: [
        { label: 'Extension Branch', value: `${b.branchCode} — ${b.branchName}` },
        { label: 'Main Branch', value: b.parentBranchCode },
        { label: 'Chief Teller', value: b.submittedByName },
        { label: 'Declared Total', value: formatLkr(b.totalLkr) },
      ],
      action: () => handleRecommendExt(b),
    });
  };

  const requestApproveExt = (b: ExtensionBranchBalance) => {
    setConfirmState({
      title: 'Approve Extension Balance',
      description: `Authorize and include extension branch ${b.branchCode} (${b.branchName}) balance in Main Branch consolidation?`,
      confirmLabel: 'Confirm Approve',
      tone: 'emerald',
      details: [
        { label: 'Extension Branch', value: `${b.branchCode} — ${b.branchName}` },
        { label: 'Main Branch', value: b.parentBranchCode },
        ...(b.supervisorName ? [{ label: 'Recommended By', value: b.supervisorName }] : []),
        { label: 'Authorized Total', value: formatLkr(b.totalLkr) },
      ],
      action: () => handleApproveExt(b),
    });
  };

  const activeModalMeta = useMemo(() => {
    if (!reviewTarget) return null;

    if (reviewTarget.kind === 'MOVEMENT') {
      const m = movements.find((x) => x.id === reviewTarget.item.id) || reviewTarget.item;
      const isPending = m.status === 'PENDING';
      const isRecommended = m.status === 'RECOMMENDED';
      const isSelfMaker = m.makerUid === user.uid;
      const isSelfSupervisor = m.supervisorUid === user.uid;
      const dualControlBlocked =
        !actorIsSuperAdmin &&
        ((isPending && isSelfMaker) || (isRecommended && (isSelfMaker || isSelfSupervisor)));
      const showSupervisorActions = isPending && canRecommendRole;
      const showManagerActions = isRecommended && canApproveRole;
      const canAct =
        !isDayClosed && !dualControlBlocked && (showSupervisorActions || showManagerActions);

      return {
        kind: 'MOVEMENT' as const,
        m,
        status: m.status,
        rejectedByRole: m.rejectedByRole,
        isPending,
        isRecommended,
        dualControlBlocked,
        showSupervisorActions,
        showManagerActions,
        canAct,
      };
    }

    const b =
      extensionBalances.find((x) => x.id === reviewTarget.item.id) || reviewTarget.item;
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

    return {
      kind: 'EXTENSION' as const,
      b,
      status: b.status,
      rejectedByRole: b.rejectedByRole,
      isPending,
      isRecommended,
      dualControlBlocked,
      showSupervisorActions,
      showManagerActions,
      canAct,
    };
  }, [
    reviewTarget,
    movements,
    extensionBalances,
    user.uid,
    actorIsSuperAdmin,
    canRecommendRole,
    canApproveRole,
    isDayClosed,
  ]);

  const totalFilteredCount = filteredMovements.length + filteredExtBalances.length;

  return (
    <div className="space-y-6">
      {/* Queue Header & Status Dropdown */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-bold text-slate-900 dark:text-white">
            Approval Queue ({selectedDate})
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Supervisor reviews Pending entries (Recommend / Not Recommend) · Manager finalizes
            Recommended entries (Approve / Reject).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 self-start sm:self-auto">
          <div className="text-xs font-mono tabular-nums font-semibold text-amber-700 dark:text-amber-400">
            {awaitingActionCount} Awaiting Action
          </div>

          <div className="flex items-center gap-2">
            <label
              htmlFor="approval-queue-filter"
              className="text-xs font-semibold text-slate-600 dark:text-slate-400 inline-flex items-center gap-1"
            >
              <Filter className="w-3.5 h-3.5" />
              <span>Status</span>
            </label>
            <select
              id="approval-queue-filter"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as QueueStatusFilter)}
              className="min-h-[40px] px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-semibold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-teal-600 cursor-pointer"
            >
              <option value="ALL">All ({statusCounts.ALL})</option>
              <option value="PENDING">Pending ({statusCounts.PENDING})</option>
              <option value="RECOMMENDED">Recommended ({statusCounts.RECOMMENDED})</option>
              <option value="APPROVED">Approved ({statusCounts.APPROVED})</option>
              <option value="REJECTED">Rejected ({statusCounts.REJECTED})</option>
            </select>
          </div>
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
            <strong>Supervisor</strong> (Recommend / Not Recommend), <strong>Manager</strong>{' '}
            (Approve / Reject), or <strong>Super Admin</strong> can action queued items.
          </span>
        </div>
      )}

      {actionError && (
        <div className="p-3.5 rounded-lg bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 text-xs text-rose-800 dark:text-rose-200">
          {actionError}
        </div>
      )}

      {/* Extension Branch Balance Cards */}
      {filteredExtBalances.length > 0 && (
        <div className="space-y-3">
          <div className="text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-400 flex items-center gap-2">
            <Building2 className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
            <span>Extension Branch Balances ({filteredExtBalances.length})</span>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {filteredExtBalances.map((b) => {
              const isPending = b.status === 'PENDING';
              const isRecommended = b.status === 'RECOMMENDED';
              const isSelfMaker = b.submittedByUid === user.uid;
              const isSelfSupervisor = b.supervisorUid === user.uid;
              const dualControlBlocked =
                !actorIsSuperAdmin &&
                ((isPending && isSelfMaker) ||
                  (isRecommended && (isSelfMaker || isSelfSupervisor)));
              const showSupervisorActions = isPending && canRecommendRole;
              const showManagerActions = isRecommended && canApproveRole;
              const canAct =
                !isDayClosed &&
                !dualControlBlocked &&
                (showSupervisorActions || showManagerActions);
              const badge = getStatusBadgeMeta(b.status, b.rejectedByRole);
              const BadgeIcon = badge.Icon;

              return (
                <div
                  key={b.id}
                  className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-5 flex flex-col justify-between gap-4 shadow-xs"
                >
                  <div className="space-y-3">
                    {/* Top row with reference on left and unique colored status label on top right */}
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5 text-xs">
                          <span className="font-mono font-bold text-indigo-700 dark:text-indigo-400">
                            {b.branchCode}
                          </span>
                          <span aria-hidden="true" className="text-slate-400">
                            ·
                          </span>
                          <span className="font-semibold text-slate-700 dark:text-slate-300">
                            Extension Branch Balance
                          </span>
                        </div>
                        <h3 className="text-sm font-bold text-slate-900 dark:text-white mt-1 truncate">
                          {b.branchName}
                        </h3>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          Main Branch {b.parentBranchCode}
                        </div>
                      </div>

                      <span
                        className={`shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-md border text-[11px] font-bold tracking-tight ${badge.className}`}
                      >
                        <BadgeIcon className="w-3.5 h-3.5" />
                        <span>{badge.label}</span>
                      </span>
                    </div>

                    {/* Amount & Book Summary */}
                    <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950/60 border border-slate-200/80 dark:border-slate-800 flex items-center justify-between gap-3">
                      <div className="text-xs text-slate-600 dark:text-slate-400 space-y-0.5">
                        <div>
                          Chief Teller:{' '}
                          <span className="font-semibold text-slate-900 dark:text-white">
                            {b.submittedByName} ({b.submittedByEmployeeId})
                          </span>
                        </div>
                        {b.supervisorName && (
                          <div>
                            Recommended by:{' '}
                            <span className="font-semibold text-indigo-700 dark:text-indigo-400">
                              {b.supervisorName}
                            </span>
                          </div>
                        )}
                        {b.checkerName && b.status !== 'PENDING' && b.status !== 'RECOMMENDED' && (
                          <div>
                            Finalized by:{' '}
                            <span className="font-semibold text-slate-900 dark:text-white">
                              {b.checkerName}
                            </span>
                          </div>
                        )}
                      </div>
                      <div className="text-right shrink-0">
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          Declared Total
                        </div>
                        <div className="text-lg font-bold font-mono tabular-nums text-slate-900 dark:text-white">
                          {formatLkr(b.totalLkr)}
                        </div>
                      </div>
                    </div>

                    {b.remarks && (
                      <p className="text-xs text-slate-600 dark:text-slate-300 line-clamp-2">
                        Remark: {b.remarks}
                      </p>
                    )}

                    {b.status === 'REJECTED' && b.rejectionReason && (
                      <div className="p-2.5 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs text-rose-800 dark:text-rose-200">
                        Reason: {b.rejectionReason}
                      </div>
                    )}
                  </div>

                  {/* Card Footer */}
                  {rejectingId === b.id ? (
                    <div className="p-3.5 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 space-y-2.5">
                      <label className="block text-xs font-semibold text-rose-900 dark:text-rose-200">
                        {showSupervisorActions
                          ? 'Mandatory Not-Recommend Reason'
                          : 'Mandatory Rejection Reason'}
                      </label>
                      <input
                        type="text"
                        value={rejectReason}
                        onChange={(e) => setRejectReason(e.target.value)}
                        placeholder="State discrepancy in extension branch balance..."
                        className="w-full min-h-[40px] px-3 py-2 text-xs rounded-lg border border-rose-300 dark:border-rose-700 bg-white dark:bg-slate-900 focus:outline-none focus:ring-2 focus:ring-rose-500"
                      />
                      <div className="flex items-center justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setRejectingId(null);
                            setRejectReason('');
                          }}
                          className="min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800 cursor-pointer"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          disabled={busyId === b.id || rejectReason.trim().length < 3}
                          onClick={() => handleRejectExtConfirm(b)}
                          className="min-h-[36px] px-3.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
                        >
                          {busyId === b.id
                            ? 'Saving...'
                            : showSupervisorActions
                              ? 'Confirm Not Recommend'
                              : 'Confirm Reject'}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2">
                      {dualControlBlocked && (showSupervisorActions || showManagerActions) && (
                        <div className="text-[11px] text-rose-600 dark:text-rose-400 font-medium">
                          Dual Control Lock: You cannot action your own submission or recommendation.
                        </div>
                      )}

                      <div className="flex items-center justify-end gap-2 flex-nowrap">
                        {showSupervisorActions && (
                          <button
                            type="button"
                            disabled={!canAct || busyId === b.id}
                            onClick={() => {
                              setRejectingId(b.id);
                              setRejectReason('');
                            }}
                            className="min-h-[40px] inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-rose-300 dark:border-rose-800 text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/50 disabled:opacity-50 text-xs font-semibold transition cursor-pointer whitespace-nowrap"
                          >
                            <ThumbsDown className="w-3.5 h-3.5" />
                            <span>Not Recommend</span>
                          </button>
                        )}

                        {showManagerActions && (
                          <button
                            type="button"
                            disabled={!canAct || busyId === b.id}
                            onClick={() => {
                              setRejectingId(b.id);
                              setRejectReason('');
                            }}
                            className="min-h-[40px] inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-rose-300 dark:border-rose-800 text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/50 disabled:opacity-50 text-xs font-semibold transition cursor-pointer whitespace-nowrap"
                          >
                            <XCircle className="w-3.5 h-3.5" />
                            <span>Reject</span>
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => openReviewModal({ kind: 'EXTENSION', item: b })}
                          className="min-h-[40px] inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold transition cursor-pointer whitespace-nowrap"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          <span>Review</span>
                        </button>

                        {showSupervisorActions && (
                          <button
                            type="button"
                            disabled={!canAct || busyId === b.id}
                            onClick={() => requestRecommendExt(b)}
                            className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-xs font-semibold transition cursor-pointer whitespace-nowrap"
                          >
                            <ThumbsUp className="w-3.5 h-3.5" />
                            <span>{busyId === b.id ? 'Saving...' : 'Recommend'}</span>
                          </button>
                        )}

                        {showManagerActions && (
                          <button
                            type="button"
                            disabled={!canAct || busyId === b.id}
                            onClick={() => requestApproveExt(b)}
                            className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-semibold transition cursor-pointer whitespace-nowrap"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>{busyId === b.id ? 'Saving...' : 'Approve'}</span>
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Vault Movements Cards */}
      {totalFilteredCount === 0 ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-10 text-center">
          <CheckCircle2 className="w-8 h-8 text-emerald-500 mx-auto mb-2" />
          <div className="text-sm font-semibold text-slate-900 dark:text-white">
            No Matching Queue Entries
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            No {statusFilter === 'ALL' ? '' : `${statusFilter.toLowerCase()} `}entries found for{' '}
            {selectedDate}.
          </p>
        </div>
      ) : filteredMovements.length > 0 ? (
        <div className="space-y-3">
          {filteredExtBalances.length > 0 && (
            <div className="text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-400">
              Vault Cash Movements ({filteredMovements.length})
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {filteredMovements.map((m) => {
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
              const canAct =
                !isDayClosed &&
                !dualControlBlocked &&
                (showSupervisorActions || showManagerActions);

              const badge = getStatusBadgeMeta(m.status, m.rejectedByRole);
              const BadgeIcon = badge.Icon;
              const bookSections = getMovementBookBreakdown(m);

              return (
                <div
                  key={m.id}
                  className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-5 flex flex-col justify-between gap-4 shadow-xs"
                >
                  <div className="space-y-3">
                    {/* Top Row: Reference + Direction left, Unique colored Status badge top right */}
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5 text-xs">
                          <span className="font-mono font-bold text-slate-900 dark:text-white">
                            {m.referenceNo}
                          </span>
                          <span aria-hidden="true" className="text-slate-400">
                            ·
                          </span>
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
                          <span aria-hidden="true" className="text-slate-400">
                            ·
                          </span>
                          <span className="font-semibold text-teal-700 dark:text-teal-400">
                            {getMovementBookShortLabel(m)}
                          </span>
                        </div>
                        <h3 className="text-sm font-bold text-slate-900 dark:text-white mt-1 truncate">
                          {m.category}
                        </h3>
                        <div className="text-xs text-slate-600 dark:text-slate-400">
                          Teller Number:{' '}
                          <span className="font-semibold text-slate-900 dark:text-slate-200">
                            {m.counterparty}
                          </span>
                        </div>
                      </div>

                      <span
                        className={`shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-md border text-[11px] font-bold tracking-tight ${badge.className}`}
                      >
                        <BadgeIcon className="w-3.5 h-3.5" />
                        <span>{badge.label}</span>
                      </span>
                    </div>

                    {/* Amount & Book Chips */}
                    <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950/60 border border-slate-200/80 dark:border-slate-800 flex items-center justify-between gap-3">
                      <div className="text-xs text-slate-600 dark:text-slate-400 space-y-0.5 min-w-0">
                        <div className="truncate">
                          Teller:{' '}
                          <span className="font-semibold text-slate-900 dark:text-white">
                            {m.makerName} ({m.makerEmployeeId})
                          </span>
                        </div>
                        {m.supervisorName && (
                          <div className="truncate">
                            Recommended:{' '}
                            <span className="font-semibold text-indigo-700 dark:text-indigo-400">
                              {m.supervisorName}
                            </span>
                          </div>
                        )}
                        {m.checkerName && (
                          <div className="truncate">
                            {m.status === 'APPROVED' ? 'Approved' : 'Reviewed'}:{' '}
                            <span className="font-semibold text-slate-900 dark:text-white">
                              {m.checkerName}
                            </span>
                          </div>
                        )}
                      </div>

                      <div className="text-right shrink-0">
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          Total Value
                        </div>
                        <div className="text-lg font-bold font-mono tabular-nums text-slate-900 dark:text-white">
                          {formatLkr(m.totalAmount)}
                        </div>
                      </div>
                    </div>

                    {/* Compact per-book subtotal strip when multiple books included */}
                    {bookSections.length > 1 && (
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                        {bookSections.map((sec) => (
                          <div
                            key={sec.bookType}
                            className="px-2 py-1.5 rounded-md bg-slate-50 dark:bg-slate-950/50 border border-slate-200/70 dark:border-slate-800"
                          >
                            <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                              {sec.shortLabel}
                            </div>
                            <div className="text-[11px] font-mono tabular-nums font-bold text-slate-900 dark:text-white">
                              {formatLkr(sec.totalLkr, false)}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}

                    {m.remarks && (
                      <p className="text-xs text-slate-600 dark:text-slate-300 line-clamp-2">
                        Remark: {m.remarks}
                      </p>
                    )}

                    {m.status === 'REJECTED' && m.rejectionReason && (
                      <div className="p-2.5 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs text-rose-800 dark:text-rose-200">
                        Reason: {m.rejectionReason}
                      </div>
                    )}
                  </div>

                  {/* Card Footer: Bottom One-Line Actions */}
                  {rejectingId === m.id ? (
                    <div className="p-3.5 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 space-y-2.5">
                      <label className="block text-xs font-semibold text-rose-900 dark:text-rose-200">
                        {showSupervisorActions
                          ? 'Mandatory Not-Recommend Reason (audit logged)'
                          : 'Mandatory Rejection Reason (audit logged)'}
                      </label>
                      <input
                        type="text"
                        value={rejectReason}
                        onChange={(e) => setRejectReason(e.target.value)}
                        placeholder="State exact discrepancy or missing voucher reference..."
                        className="w-full min-h-[40px] px-3 py-2 text-xs rounded-lg border border-rose-300 dark:border-rose-700 bg-white dark:bg-slate-900 focus:outline-none focus:ring-2 focus:ring-rose-500"
                      />
                      <div className="flex items-center justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setRejectingId(null);
                            setRejectReason('');
                          }}
                          className="min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800 cursor-pointer"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          disabled={busyId === m.id || rejectReason.trim().length < 3}
                          onClick={() => handleRejectConfirm(m)}
                          className="min-h-[36px] px-3.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
                        >
                          {busyId === m.id
                            ? 'Saving...'
                            : showSupervisorActions
                              ? 'Confirm Not Recommend'
                              : 'Confirm Reject'}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2">
                      {dualControlBlocked && (showSupervisorActions || showManagerActions) && (
                        <div className="text-[11px] text-rose-600 dark:text-rose-400 font-medium">
                          Dual Control Lock: You cannot action your own submission or recommendation.
                        </div>
                      )}

                      <div className="flex items-center justify-end gap-2 flex-nowrap">
                        {showSupervisorActions && (
                          <button
                            type="button"
                            disabled={!canAct || busyId === m.id}
                            onClick={() => {
                              setRejectingId(m.id);
                              setRejectReason('');
                            }}
                            className="min-h-[40px] inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-rose-300 dark:border-rose-800 text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/50 disabled:opacity-50 text-xs font-semibold transition cursor-pointer whitespace-nowrap"
                          >
                            <ThumbsDown className="w-3.5 h-3.5" />
                            <span>Not Recommend</span>
                          </button>
                        )}

                        {showManagerActions && (
                          <button
                            type="button"
                            disabled={!canAct || busyId === m.id}
                            onClick={() => {
                              setRejectingId(m.id);
                              setRejectReason('');
                            }}
                            className="min-h-[40px] inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-rose-300 dark:border-rose-800 text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/50 disabled:opacity-50 text-xs font-semibold transition cursor-pointer whitespace-nowrap"
                          >
                            <XCircle className="w-3.5 h-3.5" />
                            <span>Reject</span>
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => openReviewModal({ kind: 'MOVEMENT', item: m })}
                          className="min-h-[40px] inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold transition cursor-pointer whitespace-nowrap"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          <span>Review</span>
                        </button>

                        {showSupervisorActions && (
                          <button
                            type="button"
                            disabled={!canAct || busyId === m.id}
                            onClick={() => requestRecommendMovement(m)}
                            className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-xs font-semibold transition cursor-pointer whitespace-nowrap"
                          >
                            <ThumbsUp className="w-3.5 h-3.5" />
                            <span>{busyId === m.id ? 'Saving...' : 'Recommend'}</span>
                          </button>
                        )}

                        {showManagerActions && (
                          <button
                            type="button"
                            disabled={!canAct || busyId === m.id}
                            onClick={() => requestApproveMovement(m)}
                            className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-semibold transition cursor-pointer whitespace-nowrap"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>{busyId === m.id ? 'Saving...' : 'Approve'}</span>
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      ) : null}

      {/* Review Popup Panel */}
      {activeModalMeta && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs"
          onClick={closeReviewModal}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Transaction Full Review"
            className="w-full max-w-3xl max-h-[90vh] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-start justify-between gap-3">
              <div>
                <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  {activeModalMeta.kind === 'MOVEMENT'
                    ? 'Vault Cash Movement Review'
                    : 'Extension Branch Balance Review'}
                </div>
                <h3 className="text-base font-bold text-slate-900 dark:text-white mt-0.5">
                  {activeModalMeta.kind === 'MOVEMENT'
                    ? `${activeModalMeta.m.referenceNo} · ${activeModalMeta.m.category}`
                    : `${activeModalMeta.b.branchCode} — ${activeModalMeta.b.branchName}`}
                </h3>
              </div>

              <div className="flex items-center gap-2.5 shrink-0">
                {(() => {
                  const badge = getStatusBadgeMeta(
                    activeModalMeta.status,
                    activeModalMeta.rejectedByRole
                  );
                  const BadgeIcon = badge.Icon;
                  return (
                    <span
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md border text-[11px] font-bold ${badge.className}`}
                    >
                      <BadgeIcon className="w-3.5 h-3.5" />
                      <span>{badge.label}</span>
                    </span>
                  );
                })()}
                <button
                  type="button"
                  onClick={closeReviewModal}
                  aria-label="Close review panel"
                  className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 dark:hover:text-white dark:hover:bg-slate-800 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Modal Body */}
            <div className="p-5 overflow-y-auto space-y-5">
              {activeModalMeta.kind === 'MOVEMENT' ? (
                <>
                  {/* Movement Metadata */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
                    <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800">
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        Reference &amp; Date
                      </div>
                      <div className="font-mono font-bold text-slate-900 dark:text-white mt-0.5">
                        {activeModalMeta.m.referenceNo}
                      </div>
                      <div className="text-[11px] text-slate-500 mt-0.5">
                        {activeModalMeta.m.date} · Branch {activeModalMeta.m.branchCode}
                      </div>
                    </div>

                    <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800">
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        Direction &amp; Teller Number
                      </div>
                      <div className="font-bold text-slate-900 dark:text-white mt-0.5">
                        {activeModalMeta.m.direction}
                      </div>
                      <div className="text-[11px] text-slate-600 dark:text-slate-300 mt-0.5">
                        Teller Number: <strong>{activeModalMeta.m.counterparty}</strong>
                      </div>
                    </div>

                    <div className="p-3 rounded-lg bg-teal-50/70 dark:bg-teal-950/30 border border-teal-200 dark:border-teal-800">
                      <div className="text-[11px] text-teal-700 dark:text-teal-400">
                        Grand Total Value
                      </div>
                      <div className="text-lg font-bold font-mono tabular-nums text-teal-900 dark:text-teal-200 mt-0.5">
                        {formatLkr(activeModalMeta.m.totalAmount)}
                      </div>
                      <div className="text-[11px] text-teal-700 dark:text-teal-400 mt-0.5">
                        {getMovementBookShortLabel(activeModalMeta.m)}
                      </div>
                    </div>
                  </div>

                  {/* Remarks & Rejection Reason */}
                  <div className="space-y-2 text-xs">
                    <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800">
                      <span className="font-semibold text-slate-700 dark:text-slate-300">
                        Remarks:{' '}
                      </span>
                      <span className="text-slate-600 dark:text-slate-300">
                        {activeModalMeta.m.remarks || '—'}
                      </span>
                    </div>

                    {activeModalMeta.m.status === 'REJECTED' && activeModalMeta.m.rejectionReason && (
                      <div className="p-3 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200">
                        <strong>
                          {activeModalMeta.m.rejectedByRole === 'SUPERVISOR'
                            ? 'Not Recommended Reason:'
                            : 'Rejection Reason:'}
                        </strong>{' '}
                        {activeModalMeta.m.rejectionReason}
                      </div>
                    )}
                  </div>

                  {/* Governance Trail */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
                    <div className="p-3 rounded-lg border border-slate-200 dark:border-slate-800">
                      <div className="text-[11px] text-slate-500">Submitted By</div>
                      <div className="font-semibold text-slate-900 dark:text-white mt-0.5">
                        {activeModalMeta.m.makerName} ({activeModalMeta.m.makerEmployeeId})
                      </div>
                      <div className="text-[11px] text-slate-500 mt-0.5">
                        {formatFirestoreTimestamp(activeModalMeta.m.createdAt)}
                      </div>
                    </div>

                    <div className="p-3 rounded-lg border border-slate-200 dark:border-slate-800">
                      <div className="text-[11px] text-slate-500">Supervisor Recommendation</div>
                      <div className="font-semibold text-slate-900 dark:text-white mt-0.5">
                        {activeModalMeta.m.supervisorName
                          ? `${activeModalMeta.m.supervisorName} (${activeModalMeta.m.supervisorEmployeeId})`
                          : 'Pending'}
                      </div>
                      <div className="text-[11px] text-slate-500 mt-0.5">
                        {activeModalMeta.m.recommendedAt
                          ? formatFirestoreTimestamp(activeModalMeta.m.recommendedAt)
                          : '—'}
                      </div>
                    </div>

                    <div className="p-3 rounded-lg border border-slate-200 dark:border-slate-800">
                      <div className="text-[11px] text-slate-500">Final Decision</div>
                      <div className="font-semibold text-slate-900 dark:text-white mt-0.5">
                        {activeModalMeta.m.checkerName
                          ? `${activeModalMeta.m.checkerName} (${activeModalMeta.m.checkerEmployeeId})`
                          : 'Pending'}
                      </div>
                      <div className="text-[11px] text-slate-500 mt-0.5">
                        {activeModalMeta.m.reviewedAt
                          ? formatFirestoreTimestamp(activeModalMeta.m.reviewedAt)
                          : '—'}
                      </div>
                    </div>
                  </div>

                  {/* Full Multi-Book Denomination Breakdown */}
                  <div className="space-y-3">
                    <div className="text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-400">
                      Denomination &amp; Pack Breakdown
                    </div>
                    {getMovementBookBreakdown(activeModalMeta.m).map((sec) => {
                      const denoms = getDenominationsForBook(sec.bookType).filter(
                        (d) => Number(sec.counts[String(d)] ?? 0) > 0
                      );
                      return (
                        <div
                          key={sec.bookType}
                          className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/40 space-y-2.5"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-bold text-slate-900 dark:text-white">
                              {sec.label}
                            </span>
                            <span className="text-xs font-mono tabular-nums font-bold text-teal-700 dark:text-teal-400">
                              {formatLkr(sec.totalLkr)}
                            </span>
                          </div>
                          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2">
                            {denoms.map((d) => {
                              const qty = Number(sec.counts[String(d)] ?? 0);
                              const isCoin = isCoinDenominationForBook(sec.bookType, d);
                              return (
                                <div
                                  key={d}
                                  className="p-2.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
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
                        </div>
                      );
                    })}
                  </div>
                </>
              ) : (
                <>
                  {/* Extension Balance Metadata */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                    <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800">
                      <div className="text-[11px] text-slate-500">Extension &amp; Main Branch</div>
                      <div className="font-mono font-bold text-slate-900 dark:text-white mt-0.5">
                        {activeModalMeta.b.branchCode} — {activeModalMeta.b.branchName}
                      </div>
                      <div className="text-[11px] text-slate-500 mt-0.5">
                        Parent Main Branch: {activeModalMeta.b.parentBranchCode} ·{' '}
                        {activeModalMeta.b.date}
                      </div>
                    </div>

                    <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800">
                      <div className="text-[11px] text-slate-500">Submitted By</div>
                      <div className="font-semibold text-slate-900 dark:text-white mt-0.5">
                        {activeModalMeta.b.submittedByName} (
                        {activeModalMeta.b.submittedByEmployeeId})
                      </div>
                      <div className="text-[11px] text-slate-500 mt-0.5">
                        {formatFirestoreTimestamp(activeModalMeta.b.submittedAt)}
                      </div>
                    </div>

                    <div className="p-3 rounded-lg bg-indigo-50/70 dark:bg-indigo-950/30 border border-indigo-200 dark:border-indigo-800">
                      <div className="text-[11px] text-indigo-700 dark:text-indigo-400">
                        Declared Extension Total
                      </div>
                      <div className="text-lg font-bold font-mono tabular-nums text-indigo-900 dark:text-indigo-200 mt-0.5">
                        {formatLkr(activeModalMeta.b.totalLkr)}
                      </div>
                    </div>
                  </div>

                  {activeModalMeta.b.remarks && (
                    <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 text-xs">
                      <strong>Remarks:</strong> {activeModalMeta.b.remarks}
                    </div>
                  )}

                  {activeModalMeta.b.status === 'REJECTED' &&
                    activeModalMeta.b.rejectionReason && (
                      <div className="p-3 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs text-rose-800 dark:text-rose-200">
                        <strong>Reason:</strong> {activeModalMeta.b.rejectionReason}
                      </div>
                    )}

                  {/* Per-Book Extension Breakdown */}
                  <div className="space-y-3">
                    <div className="text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-400">
                      Book Breakdown
                    </div>
                    {VAULT_BOOKS.map((book) => {
                      const counts = activeModalMeta.b.books?.[book.type];
                      const bookTotal = calculateBookTotalLkr(book.type, counts);
                      const denoms = getDenominationsForBook(book.type).filter(
                        (d) => Number(counts?.[String(d)] ?? 0) > 0
                      );
                      return (
                        <div
                          key={book.type}
                          className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/40 space-y-2"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-bold text-slate-900 dark:text-white">
                              {book.label}
                            </span>
                            <span className="text-xs font-mono tabular-nums font-bold text-indigo-700 dark:text-indigo-400">
                              {formatLkr(bookTotal)}
                            </span>
                          </div>
                          {denoms.length > 0 && (
                            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2">
                              {denoms.map((d) => {
                                const qty = Number(counts?.[String(d)] ?? 0);
                                const isCoin = isCoinDenominationForBook(book.type, d);
                                return (
                                  <div
                                    key={d}
                                    className="p-2.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
                                  >
                                    <div className="text-[11px] font-mono text-slate-500">
                                      Rs. {d.toLocaleString('en-US')}
                                    </div>
                                    <div className="text-xs font-mono tabular-nums font-bold text-indigo-700 dark:text-indigo-400 mt-0.5">
                                      {formatLkr(qty * d, false)}
                                    </div>
                                    <div className="text-[11px] font-mono tabular-nums text-slate-800 dark:text-slate-200">
                                      {formatPieces(qty)} {isCoin ? 'coins' : 'notes'}
                                    </div>
                                    <div className="text-[10px] text-slate-500 mt-0.5">
                                      {formatPackBreakdownShort(qty, isCoin)}
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </>
              )}

              {/* Modal Rejection / Not Recommend Reason Box */}
              {modalRejectOpen && (
                <div className="p-3.5 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 space-y-2.5">
                  <label className="block text-xs font-semibold text-rose-900 dark:text-rose-200">
                    {activeModalMeta.showSupervisorActions
                      ? 'Mandatory Not-Recommend Reason (minimum 3 characters)'
                      : 'Mandatory Rejection Reason (minimum 3 characters)'}
                  </label>
                  <input
                    type="text"
                    value={rejectReason}
                    onChange={(e) => setRejectReason(e.target.value)}
                    placeholder="Enter reason for audit trail..."
                    autoFocus
                    className="w-full min-h-[40px] px-3 py-2 text-xs rounded-lg border border-rose-300 dark:border-rose-700 bg-white dark:bg-slate-900 focus:outline-none focus:ring-2 focus:ring-rose-500"
                  />
                </div>
              )}
            </div>

            {/* Modal Footer: Shows other buttons WITHOUT Review button */}
            <div className="px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 flex flex-wrap items-center justify-between gap-3">
              <div className="text-xs text-slate-500 dark:text-slate-400">
                {activeModalMeta.dualControlBlocked &&
                (activeModalMeta.showSupervisorActions || activeModalMeta.showManagerActions) ? (
                  <span className="text-rose-600 dark:text-rose-400 font-medium">
                    Dual Control Lock: You cannot action your own entry.
                  </span>
                ) : isDayClosed ? (
                  <span>EOD Register is CLOSED.</span>
                ) : (
                  <span>Verify all denominations before confirming.</span>
                )}
              </div>

              <div className="flex items-center gap-2 flex-nowrap">
                {modalRejectOpen ? (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        setModalRejectOpen(false);
                        setRejectReason('');
                      }}
                      className="min-h-[40px] px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-white dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      disabled={
                        !activeModalMeta.canAct ||
                        rejectReason.trim().length < 3 ||
                        busyId ===
                          (activeModalMeta.kind === 'MOVEMENT'
                            ? activeModalMeta.m.id
                            : activeModalMeta.b.id)
                      }
                      onClick={() => {
                        if (activeModalMeta.kind === 'MOVEMENT') {
                          handleRejectConfirm(activeModalMeta.m);
                        } else {
                          handleRejectExtConfirm(activeModalMeta.b);
                        }
                      }}
                      className="min-h-[40px] px-4 py-2 rounded-lg bg-rose-600 hover:bg-rose-500 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
                    >
                      {activeModalMeta.showSupervisorActions
                        ? 'Confirm Not Recommend'
                        : 'Confirm Reject'}
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={closeReviewModal}
                      className="min-h-[40px] px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-white dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
                    >
                      Close
                    </button>

                    {activeModalMeta.showSupervisorActions && (
                      <>
                        <button
                          type="button"
                          disabled={
                            !activeModalMeta.canAct ||
                            busyId ===
                              (activeModalMeta.kind === 'MOVEMENT'
                                ? activeModalMeta.m.id
                                : activeModalMeta.b.id)
                          }
                          onClick={() => setModalRejectOpen(true)}
                          className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-rose-300 dark:border-rose-800 text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/50 disabled:opacity-50 text-xs font-semibold cursor-pointer whitespace-nowrap"
                        >
                          <ThumbsDown className="w-3.5 h-3.5" />
                          <span>Not Recommend</span>
                        </button>
                        <button
                          type="button"
                          disabled={
                            !activeModalMeta.canAct ||
                            busyId ===
                              (activeModalMeta.kind === 'MOVEMENT'
                                ? activeModalMeta.m.id
                                : activeModalMeta.b.id)
                          }
                          onClick={() => {
                            if (activeModalMeta.kind === 'MOVEMENT') {
                              requestRecommendMovement(activeModalMeta.m);
                            } else {
                              requestRecommendExt(activeModalMeta.b);
                            }
                          }}
                          className="min-h-[40px] inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
                        >
                          <ThumbsUp className="w-3.5 h-3.5" />
                          <span>Recommend</span>
                        </button>
                      </>
                    )}

                    {activeModalMeta.showManagerActions && (
                      <>
                        <button
                          type="button"
                          disabled={
                            !activeModalMeta.canAct ||
                            busyId ===
                              (activeModalMeta.kind === 'MOVEMENT'
                                ? activeModalMeta.m.id
                                : activeModalMeta.b.id)
                          }
                          onClick={() => setModalRejectOpen(true)}
                          className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-rose-300 dark:border-rose-800 text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/50 disabled:opacity-50 text-xs font-semibold cursor-pointer whitespace-nowrap"
                        >
                          <XCircle className="w-3.5 h-3.5" />
                          <span>Reject</span>
                        </button>
                        <button
                          type="button"
                          disabled={
                            !activeModalMeta.canAct ||
                            busyId ===
                              (activeModalMeta.kind === 'MOVEMENT'
                                ? activeModalMeta.m.id
                                : activeModalMeta.b.id)
                          }
                          onClick={() => {
                            if (activeModalMeta.kind === 'MOVEMENT') {
                              requestApproveMovement(activeModalMeta.m);
                            } else {
                              requestApproveExt(activeModalMeta.b);
                            }
                          }}
                          className="min-h-[40px] inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>Approve</span>
                        </button>
                      </>
                    )}
                  </>
                )}
              </div>
            </div>
          </div>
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
