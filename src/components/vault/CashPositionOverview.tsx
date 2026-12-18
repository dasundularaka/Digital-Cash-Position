import React, { useMemo, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowRightLeft,
  ArrowUpRight,
  Briefcase,
  Building2,
  CheckCircle2,
  Clock,
  Edit3,
  Lock,
  Plus,
  Printer,
  Settings2,
  ThumbsUp,
  Trash2,
  XCircle,
} from 'lucide-react';
import {
  BookReconciliationSummary,
  DailyBalanceRecord,
  ExtensionBranchBalance,
  FourBookCounts,
  TellerCashBag,
  TellerCashBagGroup,
  VaultBookType,
  VaultBranch,
  VaultMovement,
  VaultUserProfile,
} from '../../types/vault';
import {
  calculateBookTotalLkr,
  calculateFourBooksTotalLkr,
  computeTellerCashBagSummary,
  createEmptyFourBookCounts,
  formatFirestoreTimestamp,
  formatLkr,
  formatPieces,
  getBookMeta,
  getMovementBookShortLabel,
  normalizeFourBookCounts,
  normalizeTellerNumber,
  VAULT_BOOKS,
} from '../../utils/vaultMath';
import { DenominationMatrixInput } from './DenominationMatrixInput';
import {
  approveExtensionBranchBalance,
  deleteSameDayTellerCashBag,
  issueTellerCashBags,
  lodgeTellerCashBag,
  recommendExtensionBranchBalance,
  rejectExtensionBranchBalance,
  saveBranchOpeningBalance,
  submitExtensionBranchBalance,
} from '../../services/vaultService';

interface CashPositionOverviewProps {
  user: VaultUserProfile;
  branchCode: string;
  branchName: string;
  activeBranch?: VaultBranch | null;
  parentMainBranch?: VaultBranch | null;
  linkedExtensions?: VaultBranch[];
  extensionBalances?: ExtensionBranchBalance[];
  tellerCashBags?: TellerCashBag[];
  selectedDate: string;
  openingSourceLabel: string;
  openingBooks: FourBookCounts;
  expectedClosingBooks?: FourBookCounts;
  reconciliations: BookReconciliationSummary[];
  movements: VaultMovement[];
  dailyBalance: DailyBalanceRecord | null;
  onNavigate: (tab: 'movements' | 'approvals' | 'print') => void;
  onSwitchBranch?: (branchCode: string) => void;
  onOpeningSaved: () => void;
}

export const CashPositionOverview: React.FC<CashPositionOverviewProps> = ({
  user,
  branchCode,
  branchName,
  activeBranch,
  parentMainBranch,
  linkedExtensions = [],
  extensionBalances = [],
  tellerCashBags = [],
  selectedDate,
  openingSourceLabel,
  openingBooks,
  expectedClosingBooks,
  reconciliations,
  movements,
  dailyBalance,
  onNavigate,
  onSwitchBranch,
  onOpeningSaved,
}) => {
  const [statusFilter, setStatusFilter] = useState<
    'ALL' | 'PENDING' | 'RECOMMENDED' | 'APPROVED' | 'REJECTED'
  >('ALL');
  const [showOpeningModal, setShowOpeningModal] = useState(false);
  const [openingDraft, setOpeningDraft] = useState<FourBookCounts>(openingBooks);
  const [openingBookTab, setOpeningBookTab] = useState<VaultBookType>('RUNNING_CASH');
  const [savingOpening, setSavingOpening] = useState(false);
  const [hasInvalidOpeningValues, setHasInvalidOpeningValues] = useState(false);

  // Extension Branch Balance Modal & Inline Authorization State
  const [extModalBranch, setExtModalBranch] = useState<VaultBranch | null>(null);
  const [extDraft, setExtDraft] = useState<FourBookCounts>(createEmptyFourBookCounts);
  const [extBookTab, setExtBookTab] = useState<VaultBookType>('RUNNING_CASH');
  const [extRemarks, setExtRemarks] = useState('');
  const [savingExtBalance, setSavingExtBalance] = useState(false);
  const [hasInvalidExtValues, setHasInvalidExtValues] = useState(false);
  const [extActionBusyId, setExtActionBusyId] = useState<string | null>(null);
  const [extRejectingId, setExtRejectingId] = useState<string | null>(null);
  const [extRejectReason, setExtRejectReason] = useState('');

  // Teller Cash Bags (Non-Denominated) State
  const [bagTellerNo, setBagTellerNo] = useState('');
  const [bagAmountInput, setBagAmountInput] = useState('');
  const [bagRemarks, setBagRemarks] = useState('');
  const [savingBag, setSavingBag] = useState(false);
  const [bagError, setBagError] = useState<string | null>(null);
  const [bagBusyTellerKey, setBagBusyTellerKey] = useState<string | null>(null);

  const grandOpening = reconciliations.reduce((s, r) => s + r.openingTotalLkr, 0);
  const grandIssued = reconciliations.reduce((s, r) => s + r.issuedTotalLkr, 0);
  const grandLodged = reconciliations.reduce((s, r) => s + r.lodgedTotalLkr, 0);
  const grandExpected = reconciliations.reduce((s, r) => s + r.expectedTotalLkr, 0);

  const pendingCount = movements.filter((m) => m.status === 'PENDING').length;
  const recommendedCount = movements.filter((m) => m.status === 'RECOMMENDED').length;
  const unapprovedCount = pendingCount + recommendedCount;
  const isClosed = dailyBalance?.status === 'CLOSED';

  const isExtensionView = Boolean(activeBranch?.isExtension && activeBranch?.parentBranchCode);
  const ownExtBalance = isExtensionView
    ? extensionBalances.find((b) => b.branchCode === branchCode) || null
    : null;

  const approvedExtBalances = extensionBalances.filter((b) => b.status === 'APPROVED');
  const pendingAuthExtBalances = extensionBalances.filter(
    (b) => b.status === 'PENDING' || b.status === 'RECOMMENDED'
  );
  const authorizedExtTotal = approvedExtBalances.reduce((s, b) => s + (b.totalLkr || 0), 0);
  const pendingAuthExtTotal = pendingAuthExtBalances.reduce((s, b) => s + (b.totalLkr || 0), 0);

  const extPendingCount = extensionBalances.filter((b) => b.status === 'PENDING').length;
  const extRecommendedCount = extensionBalances.filter((b) => b.status === 'RECOMMENDED').length;

  const filteredMovements = movements.filter((m) =>
    statusFilter === 'ALL' ? true : m.status === statusFilter
  );

  const actorIsSuperAdmin = user.role === 'SUPER_ADMIN' || user.actualRole === 'SUPER_ADMIN';
  const firstZeroOpeningBook =
    reconciliations.find((r) => r.openingTotalLkr === 0)?.bookType || 'RUNNING_CASH';
  const anyBookZeroOpening = reconciliations.some((r) => r.openingTotalLkr === 0);

  const handleOpenInitModal = (initialTab?: VaultBookType) => {
    setOpeningBookTab(initialTab || (grandOpening > 0 ? firstZeroOpeningBook : 'RUNNING_CASH'));
    setOpeningDraft(
      calculateFourBooksTotalLkr(openingBooks) > 0
        ? normalizeFourBookCounts(openingBooks)
        : createEmptyFourBookCounts()
    );
    setShowOpeningModal(true);
  };

  const handleSaveOpening = async () => {
    setSavingOpening(true);
    try {
      await saveBranchOpeningBalance({
        branchCode,
        branchName,
        effectiveDate: selectedDate,
        books: openingDraft,
        actor: user,
      });
      setShowOpeningModal(false);
      onOpeningSaved();
    } finally {
      setSavingOpening(false);
    }
  };

  const canEditAllBooksOpening = actorIsSuperAdmin || user.role === 'ADMIN';
  const canInitOpening =
    canEditAllBooksOpening ||
    (user.role === 'USER' && !isClosed && (grandOpening === 0 || anyBookZeroOpening));
  const isCarriedForwardFromClosedDay = openingSourceLabel.startsWith('Carried forward');
  const canRecordMovement = (user.role === 'USER' || user.role === 'SUPER_ADMIN') && !isClosed;

  // Strictly Chief Teller (USER) or Super Admin can add/update extension branch balances
  const canSubmitExtensionBalance =
    (user.role === 'USER' || actorIsSuperAdmin) && !isClosed;
  const canRecommendExt = user.role === 'SUPERVISOR' || actorIsSuperAdmin;
  const canApproveExt = user.role === 'MANAGER' || actorIsSuperAdmin;

  const bagSummary = useMemo(
    () => computeTellerCashBagSummary(tellerCashBags, selectedDate),
    [tellerCashBags, selectedDate]
  );

  const normalizedDraftTeller = normalizeTellerNumber(bagTellerNo);
  const existingDraftTellerGroup = normalizedDraftTeller
    ? bagSummary.heldGroups.find((g) => g.tellerKey === normalizedDraftTeller) || null
    : null;
  const parsedDraftBagAmount = Number(bagAmountInput);
  const totalVaultWithBagsLkr = grandExpected + bagSummary.heldClosingLkr;

  const canOperateTellerBags = !isClosed;

  const handleLodgeBag = async (e: React.FormEvent) => {
    e.preventDefault();
    setBagError(null);
    const teller = normalizeTellerNumber(bagTellerNo);
    const amt = Number(bagAmountInput);
    if (!teller) {
      setBagError('Enter a valid Teller Number (e.g. T-01).');
      return;
    }
    if (!Number.isFinite(amt) || amt <= 0) {
      setBagError('Enter a valid cash bag amount greater than LKR 0.00.');
      return;
    }
    setSavingBag(true);
    try {
      await lodgeTellerCashBag({
        actor: user,
        branchCode,
        branchName,
        tellerNumber: teller,
        amountLkr: amt,
        lodgeDate: selectedDate,
        remarks: bagRemarks,
      });
      setBagTellerNo('');
      setBagAmountInput('');
      setBagRemarks('');
    } catch (err) {
      setBagError(err instanceof Error ? err.message : 'Failed to lodge teller cash bag.');
    } finally {
      setSavingBag(false);
    }
  };

  const handleIssueTellerBag = async (group: TellerCashBagGroup) => {
    setBagError(null);
    setBagBusyTellerKey(group.tellerKey);
    try {
      await issueTellerCashBags({
        actor: user,
        branchCode,
        tellerNumber: group.tellerNumber,
        bags: group.bags,
        issuedDate: selectedDate,
      });
    } catch (err) {
      setBagError(err instanceof Error ? err.message : 'Failed to issue teller cash bag.');
    } finally {
      setBagBusyTellerKey(null);
    }
  };

  const handleDeleteSameDayBag = async (group: TellerCashBagGroup) => {
    if (!group.canDeleteSameDay || group.bags.length === 0) return;
    setBagError(null);
    setBagBusyTellerKey(group.tellerKey);
    try {
      await deleteSameDayTellerCashBag({
        actor: user,
        bag: group.bags[0],
      });
    } catch (err) {
      setBagError(err instanceof Error ? err.message : 'Failed to remove cash bag entry.');
    } finally {
      setBagBusyTellerKey(null);
    }
  };

  const reviewableCount =
    user.role === 'SUPERVISOR'
      ? pendingCount + extPendingCount
      : user.role === 'MANAGER'
      ? recommendedCount + extRecommendedCount
      : user.role === 'SUPER_ADMIN'
      ? pendingCount + recommendedCount + extPendingCount + extRecommendedCount
      : 0;

  const openExtBalanceModal = (extBranch: VaultBranch, existing?: ExtensionBranchBalance | null) => {
    setExtModalBranch(extBranch);
    setExtBookTab('RUNNING_CASH');
    if (existing?.books) {
      setExtDraft(normalizeFourBookCounts(existing.books));
      setExtRemarks(existing.remarks || '');
    } else if (isExtensionView && extBranch.branchCode === branchCode && expectedClosingBooks) {
      setExtDraft(normalizeFourBookCounts(expectedClosingBooks));
      setExtRemarks('');
    } else {
      setExtDraft(createEmptyFourBookCounts());
      setExtRemarks('');
    }
  };

  const handleSaveExtBalance = async () => {
    if (!extModalBranch) return;
    const parentCode = extModalBranch.parentBranchCode || (isExtensionView ? activeBranch?.parentBranchCode : branchCode) || '';
    setSavingExtBalance(true);
    try {
      await submitExtensionBranchBalance({
        actor: user,
        extensionBranch: extModalBranch,
        parentBranchCode: parentCode,
        date: selectedDate,
        books: extDraft,
        remarks: extRemarks,
      });
      setExtModalBranch(null);
    } finally {
      setSavingExtBalance(false);
    }
  };

  const handleRecommendExt = async (bal: ExtensionBranchBalance) => {
    setExtActionBusyId(bal.id);
    try {
      await recommendExtensionBranchBalance({ balance: bal, supervisor: user });
    } finally {
      setExtActionBusyId(null);
    }
  };

  const handleApproveExt = async (bal: ExtensionBranchBalance) => {
    setExtActionBusyId(bal.id);
    try {
      await approveExtensionBranchBalance({ balance: bal, checker: user });
    } finally {
      setExtActionBusyId(null);
    }
  };

  const handleRejectExtConfirm = async (bal: ExtensionBranchBalance) => {
    setExtActionBusyId(bal.id);
    try {
      await rejectExtensionBranchBalance({
        balance: bal,
        checker: user,
        rejectionReason: extRejectReason,
      });
      setExtRejectingId(null);
      setExtRejectReason('');
    } finally {
      setExtActionBusyId(null);
    }
  };

  const renderExtBalanceStatus = (bal: ExtensionBranchBalance) => {
    if (bal.status === 'APPROVED') {
      return (
        <span className="inline-flex items-center gap-1 font-semibold text-emerald-700 dark:text-emerald-400">
          <CheckCircle2 className="w-3.5 h-3.5" /> Authorized
        </span>
      );
    }
    if (bal.status === 'RECOMMENDED') {
      return (
        <span className="inline-flex items-center gap-1 font-semibold text-indigo-600 dark:text-indigo-400">
          <ThumbsUp className="w-3.5 h-3.5" /> Recommended · Awaiting Manager Auth
        </span>
      );
    }
    if (bal.status === 'PENDING') {
      return (
        <span className="inline-flex items-center gap-1 font-semibold text-amber-600 dark:text-amber-400">
          <Clock className="w-3.5 h-3.5" /> Added to Authorize · Awaiting Supervisor
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 font-semibold text-rose-600 dark:text-rose-400">
        <XCircle className="w-3.5 h-3.5" /> Rejected
      </span>
    );
  };

  return (
    <div className="space-y-6">
      {/* Status & Action Header */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
            <span className="font-mono font-semibold text-slate-800 dark:text-slate-200">
              {branchCode}
            </span>
            <span aria-hidden="true">·</span>
            <span>{branchName}</span>
            {isExtensionView && activeBranch?.parentBranchCode && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-semibold text-indigo-600 dark:text-indigo-400">
                  Extension of {activeBranch.parentBranchCode}
                  {parentMainBranch ? ` (${parentMainBranch.name})` : ''}
                </span>
              </>
            )}
            <span aria-hidden="true">·</span>
            <span className="font-mono">{selectedDate}</span>
            <span aria-hidden="true">·</span>
            <span
              className={`font-semibold ${
                isClosed
                  ? 'text-slate-900 dark:text-white'
                  : unapprovedCount + pendingAuthExtBalances.length > 0
                  ? 'text-amber-600 dark:text-amber-400'
                  : 'text-emerald-600 dark:text-emerald-400'
              }`}
            >
              {isClosed
                ? 'Day Closed & Locked'
                : unapprovedCount + pendingAuthExtBalances.length > 0
                ? `Vault Day Open · ${unapprovedCount + pendingAuthExtBalances.length} Awaiting Approval`
                : 'Vault Day Open · Balanced'}
            </span>
          </div>
          <h2 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-white">
            {isExtensionView
              ? 'Extension Branch Vault Cash Position'
              : 'Consolidated Vault Cash Position'}
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">{openingSourceLabel}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {isExtensionView && activeBranch?.parentBranchCode && onSwitchBranch && (
            <button
              type="button"
              onClick={() => onSwitchBranch(activeBranch.parentBranchCode!)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-indigo-300 dark:border-indigo-700 bg-indigo-50/70 dark:bg-indigo-950/40 hover:bg-indigo-100 dark:hover:bg-indigo-900/50 text-xs font-semibold text-indigo-800 dark:text-indigo-200 transition cursor-pointer whitespace-nowrap min-h-[40px]"
            >
              <ArrowRightLeft className="w-3.5 h-3.5" />
              <span>Main Branch ({activeBranch.parentBranchCode})</span>
            </button>
          )}

          {isExtensionView && activeBranch && canSubmitExtensionBalance && (
            <button
              type="button"
              onClick={() => openExtBalanceModal(activeBranch, ownExtBalance)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold transition cursor-pointer whitespace-nowrap min-h-[40px]"
            >
              <Edit3 className="w-3.5 h-3.5" />
              <span>{ownExtBalance ? 'Update Extension Balance' : 'Add Extension Balance'}</span>
            </button>
          )}

          {canInitOpening && (
            <button
              type="button"
              onClick={() => handleOpenInitModal()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 transition cursor-pointer whitespace-nowrap min-h-[40px]"
            >
              <Settings2 className="w-3.5 h-3.5" />
              <span>
                {grandOpening === 0
                  ? 'Initialize Opening Stock'
                  : canEditAllBooksOpening
                  ? 'Edit Opening Stock'
                  : 'Set Missing Opening Stock'}
              </span>
            </button>
          )}

          {canRecordMovement && (
            <button
              type="button"
              onClick={() => onNavigate('movements')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-teal-600 hover:bg-teal-500 text-white text-xs font-semibold transition cursor-pointer whitespace-nowrap min-h-[40px]"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Record Movement</span>
            </button>
          )}

          {reviewableCount > 0 && (
            <button
              type="button"
              onClick={() => onNavigate('approvals')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-amber-600 hover:bg-amber-500 text-white text-xs font-semibold transition cursor-pointer whitespace-nowrap min-h-[40px]"
            >
              <Clock className="w-3.5 h-3.5" />
              <span>
                {user.role === 'SUPERVISOR'
                  ? `Recommend ${reviewableCount} Pending`
                  : user.role === 'MANAGER'
                  ? `Approve ${reviewableCount} Recommended`
                  : `Review ${reviewableCount} Queued`}
              </span>
            </button>
          )}

          <button
            type="button"
            onClick={() => onNavigate('print')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-900 dark:bg-slate-800 hover:bg-slate-800 dark:hover:bg-slate-700 text-white text-xs font-semibold transition cursor-pointer whitespace-nowrap min-h-[40px]"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>Print EOD Register</span>
          </button>
        </div>
      </div>

      {/* Grand KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Opening Vault</div>
          <div className="mt-1.5 text-lg font-bold font-mono tabular-nums text-slate-900 dark:text-white">
            {formatLkr(grandOpening)}
          </div>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Approved Lodged (+)</div>
          <div className="mt-1.5 text-lg font-bold font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
            {formatLkr(grandLodged)}
          </div>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Approved Issued (-)</div>
          <div className="mt-1.5 text-lg font-bold font-mono tabular-nums text-amber-600 dark:text-amber-400">
            {formatLkr(grandIssued)}
          </div>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            {isExtensionView ? 'Extension Closing / Physical Balance' : 'Vault Closing (Books + Cash Bags)'}
          </div>
          <div className="mt-1.5 text-lg font-bold font-mono tabular-nums text-slate-900 dark:text-white">
            {formatLkr(totalVaultWithBagsLkr)}
          </div>
          {bagSummary.heldClosingLkr > 0 && (
            <div className="mt-1 text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
              Books {formatLkr(grandExpected, false)} + Bags {formatLkr(bagSummary.heldClosingLkr, false)}
            </div>
          )}
        </div>
      </div>

      {/* Teller Cash Bags (Non-Denominated · Carried Over Daily Until Issued) */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="px-4 py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-slate-50/70 dark:bg-slate-950/40">
          <div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Briefcase className="w-4 h-4 text-teal-600 dark:text-teal-400" />
              <span>Teller Cash Bags in Vault ({bagSummary.heldGroups.length})</span>
            </h3>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
              Non-denominated teller cash bags sorted A–Z by teller number. Unissued bags carry over automatically to the next day; clicking Issue deducts the bag amount from the vault immediately.
            </p>
          </div>
          <div className="text-left sm:text-right shrink-0">
            <div className="text-[11px] text-slate-500 dark:text-slate-400">Held Cash Bags Total</div>
            <div className="text-base font-bold font-mono tabular-nums text-teal-700 dark:text-teal-400">
              {formatLkr(bagSummary.heldClosingLkr)}
            </div>
          </div>
        </div>

        {/* Summary Strip */}
        <div className="grid grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 dark:divide-slate-800 border-b border-slate-200 dark:border-slate-800 bg-slate-50/30 dark:bg-slate-950/20 text-xs">
          <div className="p-3">
            <div className="text-[11px] text-slate-500 dark:text-slate-400">Carried Over (Opening)</div>
            <div className="mt-0.5 font-bold font-mono tabular-nums text-slate-900 dark:text-white">
              {formatLkr(bagSummary.openingCarriedOverLkr)}
            </div>
          </div>
          <div className="p-3">
            <div className="text-[11px] text-slate-500 dark:text-slate-400">Lodged Today (+)</div>
            <div className="mt-0.5 font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
              {formatLkr(bagSummary.lodgedTodayLkr)}
            </div>
          </div>
          <div className="p-3">
            <div className="text-[11px] text-slate-500 dark:text-slate-400">Issued Today (-)</div>
            <div className="mt-0.5 font-bold font-mono tabular-nums text-amber-700 dark:text-amber-400">
              {formatLkr(bagSummary.issuedTodayLkr)}
            </div>
          </div>
          <div className="p-3">
            <div className="text-[11px] text-slate-500 dark:text-slate-400">Total Vault (Books + Bags)</div>
            <div className="mt-0.5 font-bold font-mono tabular-nums text-slate-900 dark:text-white">
              {formatLkr(totalVaultWithBagsLkr)}
            </div>
          </div>
        </div>

        {/* Quick Lodge Form (Teller Number + Value only) */}
        {canOperateTellerBags && (
          <form
            onSubmit={handleLodgeBag}
            className="p-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/30 space-y-2.5"
          >
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
              <div className="sm:col-span-3">
                <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Teller Number
                </label>
                <input
                  type="text"
                  required
                  value={bagTellerNo}
                  onChange={(e) => setBagTellerNo(e.target.value)}
                  placeholder="e.g. T-01"
                  maxLength={32}
                  className="w-full min-h-[38px] px-3 text-xs font-mono uppercase rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div className="sm:col-span-4">
                <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Cash Bag Value (LKR)
                </label>
                <input
                  type="number"
                  required
                  min="0.01"
                  step="0.01"
                  value={bagAmountInput}
                  onChange={(e) => setBagAmountInput(e.target.value)}
                  placeholder="0.00"
                  className="w-full min-h-[38px] px-3 text-xs font-mono tabular-nums rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div className="sm:col-span-3">
                <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Note (Optional)
                </label>
                <input
                  type="text"
                  value={bagRemarks}
                  onChange={(e) => setBagRemarks(e.target.value)}
                  placeholder="Seal / bag ref..."
                  maxLength={300}
                  className="w-full min-h-[38px] px-3 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div className="sm:col-span-2">
                <button
                  type="submit"
                  disabled={savingBag}
                  className="w-full min-h-[38px] inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-teal-600 hover:bg-teal-500 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{savingBag ? 'Adding...' : 'Add Bag'}</span>
                </button>
              </div>
            </div>

            {existingDraftTellerGroup && Number.isFinite(parsedDraftBagAmount) && parsedDraftBagAmount > 0 && (
              <div className="text-[11px] text-teal-800 dark:text-teal-300">
                Teller <strong className="font-mono">{existingDraftTellerGroup.tellerNumber}</strong> currently holds{' '}
                <strong className="font-mono">{formatLkr(existingDraftTellerGroup.totalAmountLkr)}</strong> (last lodge{' '}
                <span className="font-mono">{existingDraftTellerGroup.lastLodgeDate}</span>). Adding{' '}
                <strong className="font-mono">{formatLkr(parsedDraftBagAmount)}</strong> brings total held to{' '}
                <strong className="font-mono">
                  {formatLkr(existingDraftTellerGroup.totalAmountLkr + parsedDraftBagAmount)}
                </strong>
                .
              </div>
            )}

            {bagError && (
              <div className="p-2.5 rounded-lg bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 text-xs text-rose-800 dark:text-rose-200">
                {bagError}
              </div>
            )}
          </form>
        )}

        {/* Teller-Wise (A-Z) Held Cash Bags Table */}
        {bagSummary.heldGroups.length === 0 ? (
          <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
            No teller cash bags are currently held in the vault for {selectedDate}.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-semibold text-slate-500 dark:text-slate-400 bg-slate-50/40 dark:bg-slate-950/20">
                  <th className="py-2.5 px-4">Teller Number (A–Z)</th>
                  <th className="py-2.5 px-3">Last Lodge Date</th>
                  <th className="py-2.5 px-3">Carry-Over / Today</th>
                  <th className="py-2.5 px-3 text-right">Cash Bag Amount (LKR)</th>
                  <th className="py-2.5 px-4 text-right">Vault Issue</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {bagSummary.heldGroups.map((group) => {
                  const isBusy = bagBusyTellerKey === group.tellerKey;
                  return (
                    <tr key={group.tellerKey} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                      <td className="py-3 px-4 font-mono font-bold text-slate-900 dark:text-white whitespace-nowrap">
                        {group.tellerNumber}
                      </td>
                      <td className="py-3 px-3 font-mono text-slate-700 dark:text-slate-300 whitespace-nowrap">
                        {group.lastLodgeDate}
                      </td>
                      <td className="py-3 px-3 text-[11px] text-slate-600 dark:text-slate-400">
                        {group.carriedOverAmountLkr > 0 && group.lodgedTodayAmountLkr > 0 ? (
                          <span>
                            Carried {formatLkr(group.carriedOverAmountLkr, false)} + Today{' '}
                            {formatLkr(group.lodgedTodayAmountLkr, false)}
                          </span>
                        ) : group.carriedOverAmountLkr > 0 ? (
                          <span className="text-amber-700 dark:text-amber-400 font-medium">
                            Carried Over
                          </span>
                        ) : (
                          <span className="text-emerald-700 dark:text-emerald-400 font-medium">
                            Lodged Today
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums font-bold text-slate-900 dark:text-white whitespace-nowrap">
                        {formatLkr(group.totalAmountLkr)}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          {group.canDeleteSameDay && canOperateTellerBags && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleDeleteSameDayBag(group)}
                              title="Remove same-day entry"
                              className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-rose-50 dark:hover:bg-rose-950/50 text-slate-500 hover:text-rose-600 disabled:opacity-50 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={!canOperateTellerBags || isBusy}
                            onClick={() => handleIssueTellerBag(group)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
                          >
                            <ArrowUpRight className="w-3.5 h-3.5" />
                            <span>{isBusy ? 'Issuing...' : 'Issue'}</span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr className="border-t border-slate-200 dark:border-slate-700 bg-slate-50/80 dark:bg-slate-950/40 font-mono tabular-nums font-bold">
                  <td colSpan={3} className="py-2.5 px-4 font-sans text-slate-900 dark:text-white">
                    Total Held Teller Cash Bags ({bagSummary.heldGroups.length} Teller{bagSummary.heldGroups.length === 1 ? '' : 's'})
                  </td>
                  <td className="py-2.5 px-3 text-right text-teal-700 dark:text-teal-400 whitespace-nowrap">
                    {formatLkr(bagSummary.heldClosingLkr)}
                  </td>
                  <td className="py-2.5 px-4" />
                </tr>
              </tfoot>
            </table>
          </div>
        )}

        {/* Issued Today Log (automatically deducted from vault on selectedDate) */}
        {bagSummary.issuedTodayGroups.length > 0 && (
          <div className="border-t border-slate-200 dark:border-slate-800 bg-slate-50/40 dark:bg-slate-950/20 px-4 py-3 space-y-2">
            <div className="flex items-center justify-between text-[11px] font-semibold text-slate-600 dark:text-slate-400">
              <span>Issued Out From Vault Today ({selectedDate})</span>
              <span className="font-mono text-amber-700 dark:text-amber-400">
                Total Out: {formatLkr(bagSummary.issuedTodayLkr)}
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
              {bagSummary.issuedTodayGroups.map((group) => {
                const lastBag = group.bags[group.bags.length - 1];
                return (
                  <div
                    key={group.tellerKey}
                    className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="font-mono font-bold text-slate-900 dark:text-white truncate">
                        {group.tellerNumber}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        Last Lodge: <span className="font-mono">{group.lastLodgeDate}</span>
                        {lastBag?.issuedByName ? ` · Out by ${lastBag.issuedByName}` : ''}
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="font-mono font-bold text-amber-700 dark:text-amber-400">
                        -{formatLkr(group.totalAmountLkr)}
                      </div>
                      <div className="text-[10px] font-semibold text-emerald-700 dark:text-emerald-400">
                        Issued Out
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Direct Extension Branch Balance Authorization Status Card (when switched into an extension branch) */}
      {isExtensionView && activeBranch && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-5 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <Building2 className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                <span>Extension Branch Balance Authorization ({selectedDate})</span>
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Chief Teller submits or updates this extension branch&apos;s balance for Supervisor recommendation and Main Branch Manager authorization.
              </p>
            </div>
            {canSubmitExtensionBalance && (
              <button
                type="button"
                onClick={() => openExtBalanceModal(activeBranch, ownExtBalance)}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold cursor-pointer whitespace-nowrap self-start sm:self-auto"
              >
                <Edit3 className="w-3.5 h-3.5" />
                <span>{ownExtBalance ? 'Update Balance for Authorization' : 'Add Extension Balance'}</span>
              </button>
            )}
          </div>

          {!ownExtBalance ? (
            <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-slate-950/50 border border-slate-200 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-400">
              No extension balance declaration has been submitted for {selectedDate} yet.
              {canSubmitExtensionBalance
                ? ' Click Add Extension Balance to submit this extension branch’s balance for authorization.'
                : ' Waiting for Chief Teller submission.'}
            </div>
          ) : (
            <div className="p-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/40 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-1">
                  <div className="text-xs">{renderExtBalanceStatus(ownExtBalance)}</div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    Chief Teller: {ownExtBalance.submittedByName} ({ownExtBalance.submittedByEmployeeId}) · {formatFirestoreTimestamp(ownExtBalance.submittedAt)}
                    {ownExtBalance.supervisorName && ` · Recommended: ${ownExtBalance.supervisorName}`}
                    {ownExtBalance.checkerName && ` · ${ownExtBalance.status === 'APPROVED' ? 'Authorized' : 'Reviewed'}: ${ownExtBalance.checkerName}`}
                  </div>
                  {ownExtBalance.remarks && (
                    <div className="text-xs text-slate-600 dark:text-slate-300">Note: {ownExtBalance.remarks}</div>
                  )}
                  {ownExtBalance.rejectionReason && (
                    <div className="text-xs text-rose-600 dark:text-rose-400 font-medium">
                      Rejection Reason: {ownExtBalance.rejectionReason}
                    </div>
                  )}
                </div>
                <div className="text-right">
                  <div className="text-[11px] text-slate-500">Submitted Extension Balance</div>
                  <div className="text-lg font-bold font-mono tabular-nums text-slate-900 dark:text-white">
                    {formatLkr(ownExtBalance.totalLkr)}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-2 border-t border-slate-200/80 dark:border-slate-800 text-xs">
                {VAULT_BOOKS.map((b) => (
                  <div key={b.type}>
                    <div className="text-[11px] text-slate-500">{b.shortLabel}</div>
                    <div className="font-mono tabular-nums font-semibold text-slate-900 dark:text-white">
                      {formatLkr(calculateBookTotalLkr(b.type, ownExtBalance.books?.[b.type]))}
                    </div>
                  </div>
                ))}
              </div>

              {/* Inline Supervisor / Manager Actions */}
              {!isClosed &&
                ((ownExtBalance.status === 'PENDING' && canRecommendExt) ||
                  (ownExtBalance.status === 'RECOMMENDED' && canApproveExt)) && (
                  <div className="pt-2 border-t border-slate-200/80 dark:border-slate-800">
                    {extRejectingId === ownExtBalance.id ? (
                      <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                        <input
                          type="text"
                          value={extRejectReason}
                          onChange={(e) => setExtRejectReason(e.target.value)}
                          placeholder="Reason for rejecting extension balance..."
                          className="flex-1 min-h-[36px] px-3 text-xs rounded-lg border border-rose-300 dark:border-rose-700 bg-white dark:bg-slate-900"
                        />
                        <div className="flex items-center gap-2 justify-end">
                          <button
                            type="button"
                            onClick={() => {
                              setExtRejectingId(null);
                              setExtRejectReason('');
                            }}
                            className="px-3 py-1.5 rounded-lg text-xs font-semibold border border-slate-300 dark:border-slate-700 cursor-pointer"
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            disabled={extActionBusyId === ownExtBalance.id || extRejectReason.trim().length < 3}
                            onClick={() => handleRejectExtConfirm(ownExtBalance)}
                            className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
                          >
                            Confirm Reject
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-[11px] text-slate-500">
                          {!actorIsSuperAdmin &&
                          ((ownExtBalance.status === 'PENDING' && ownExtBalance.submittedByUid === user.uid) ||
                            (ownExtBalance.status === 'RECOMMENDED' &&
                              (ownExtBalance.submittedByUid === user.uid || ownExtBalance.supervisorUid === user.uid)))
                            ? 'Dual Control Lock: Another custodian must authorize.'
                            : 'Ready for your authorization action.'}
                        </span>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            disabled={
                              extActionBusyId === ownExtBalance.id ||
                              (!actorIsSuperAdmin &&
                                ((ownExtBalance.status === 'PENDING' && ownExtBalance.submittedByUid === user.uid) ||
                                  (ownExtBalance.status === 'RECOMMENDED' &&
                                    (ownExtBalance.submittedByUid === user.uid ||
                                      ownExtBalance.supervisorUid === user.uid))))
                            }
                            onClick={() => {
                              setExtRejectingId(ownExtBalance.id);
                              setExtRejectReason('');
                            }}
                            className="px-3 py-1.5 rounded-lg border border-rose-300 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs font-semibold disabled:opacity-50 cursor-pointer"
                          >
                            Reject
                          </button>
                          {ownExtBalance.status === 'PENDING' && canRecommendExt && (
                            <button
                              type="button"
                              disabled={
                                extActionBusyId === ownExtBalance.id ||
                                (!actorIsSuperAdmin && ownExtBalance.submittedByUid === user.uid)
                              }
                              onClick={() => handleRecommendExt(ownExtBalance)}
                              className="px-3.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
                            >
                              {extActionBusyId === ownExtBalance.id ? 'Saving...' : 'Recommend'}
                            </button>
                          )}
                          {ownExtBalance.status === 'RECOMMENDED' && canApproveExt && (
                            <button
                              type="button"
                              disabled={
                                extActionBusyId === ownExtBalance.id ||
                                (!actorIsSuperAdmin &&
                                  (ownExtBalance.submittedByUid === user.uid ||
                                    ownExtBalance.supervisorUid === user.uid))
                              }
                              onClick={() => handleApproveExt(ownExtBalance)}
                              className="px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
                            >
                              {extActionBusyId === ownExtBalance.id ? 'Authorizing...' : 'Authorize Balance'}
                            </button>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                )}
            </div>
          )}
        </div>
      )}

      {/* Main Branch: Extension Branches Balancing & Consolidated Position */}
      {!isExtensionView && linkedExtensions.length > 0 && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="px-4 py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-slate-50/70 dark:bg-slate-950/40">
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <Building2 className="w-4 h-4 text-teal-600 dark:text-teal-400" />
                <span>Extension Branches Balancing ({linkedExtensions.length})</span>
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                Maintained by {branchCode}. Only Chief Teller (User) can add or update extension branch balances; pending authorization entries appear below in real time.
              </p>
            </div>
            {pendingAuthExtBalances.length > 0 && (
              <div className="text-xs font-semibold text-amber-700 dark:text-amber-300 font-mono tabular-nums">
                {pendingAuthExtBalances.length} Added to Authorize ({formatLkr(pendingAuthExtTotal)})
              </div>
            )}
          </div>

          {/* Consolidated Totals Strip (Main + Authorized Extensions) */}
          <div className="grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 dark:divide-slate-800 border-b border-slate-200 dark:border-slate-800 bg-slate-50/30 dark:bg-slate-950/20">
            <div className="p-3.5">
              <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                Main Branch ({branchCode}) Balance
              </div>
              <div className="mt-1 text-base font-bold font-mono tabular-nums text-slate-900 dark:text-white">
                {formatLkr(grandExpected)}
              </div>
            </div>
            <div className="p-3.5">
              <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                Authorized Extensions ({approvedExtBalances.length}/{linkedExtensions.length})
              </div>
              <div className="mt-1 text-base font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                {formatLkr(authorizedExtTotal)}
              </div>
            </div>
            <div className="p-3.5">
              <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                Consolidated Total (Main + Authorized Extensions)
              </div>
              <div className="mt-1 text-base font-bold font-mono tabular-nums text-teal-700 dark:text-teal-400">
                {formatLkr(grandExpected + authorizedExtTotal)}
              </div>
            </div>
          </div>

          {/* Linked Extension Rows */}
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {linkedExtensions.map((ext) => {
              const extBal = extensionBalances.find((b) => b.branchCode === ext.branchCode) || null;
              const isAwaitingSup = extBal?.status === 'PENDING';
              const isAwaitingMgr = extBal?.status === 'RECOMMENDED';
              const dualBlocked =
                !actorIsSuperAdmin &&
                extBal &&
                ((isAwaitingSup && extBal.submittedByUid === user.uid) ||
                  (isAwaitingMgr &&
                    (extBal.submittedByUid === user.uid || extBal.supervisorUid === user.uid)));

              return (
                <div key={ext.id} className="p-4 space-y-3 hover:bg-slate-50/50 dark:hover:bg-slate-800/20">
                  <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="font-mono font-bold text-slate-900 dark:text-white">
                          {ext.branchCode}
                        </span>
                        <span className="font-semibold text-slate-800 dark:text-slate-200">
                          {ext.name}
                        </span>
                        <span aria-hidden="true">·</span>
                        {extBal ? (
                          renderExtBalanceStatus(extBal)
                        ) : (
                          <span className="text-slate-500 dark:text-slate-400">
                            No extension balance added for {selectedDate}
                          </span>
                        )}
                      </div>

                      {extBal && (
                        <>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">
                            Added by {extBal.submittedByName} ({extBal.submittedByEmployeeId}) ·{' '}
                            {formatFirestoreTimestamp(extBal.submittedAt)}
                            {extBal.supervisorName && ` · Recommended by ${extBal.supervisorName}`}
                            {extBal.checkerName &&
                              ` · ${extBal.status === 'APPROVED' ? 'Authorized' : 'Reviewed'} by ${extBal.checkerName}`}
                          </div>
                          {extBal.remarks && (
                            <div className="text-xs text-slate-600 dark:text-slate-300">
                              Note: {extBal.remarks}
                            </div>
                          )}
                          {extBal.rejectionReason && (
                            <div className="text-xs text-rose-600 dark:text-rose-400 font-medium">
                              Rejection Reason: {extBal.rejectionReason}
                            </div>
                          )}
                        </>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-3 shrink-0">
                      <div className="text-left lg:text-right mr-1">
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          {extBal?.status === 'APPROVED'
                            ? 'Authorized Balance'
                            : extBal
                            ? 'Submitted Balance'
                            : 'Balance'}
                        </div>
                        <div
                          className={`text-base font-bold font-mono tabular-nums ${
                            extBal?.status === 'APPROVED'
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : extBal?.status === 'PENDING' || extBal?.status === 'RECOMMENDED'
                              ? 'text-amber-700 dark:text-amber-400'
                              : 'text-slate-900 dark:text-white'
                          }`}
                        >
                          {formatLkr(extBal?.totalLkr || 0)}
                        </div>
                      </div>

                      {onSwitchBranch && (
                        <button
                          type="button"
                          onClick={() => onSwitchBranch(ext.branchCode)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer whitespace-nowrap"
                        >
                          <ArrowRightLeft className="w-3.5 h-3.5" />
                          <span>Switch Branch</span>
                        </button>
                      )}

                      {canSubmitExtensionBalance && (
                        <button
                          type="button"
                          onClick={() => openExtBalanceModal(ext, extBal)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                          <span>{extBal ? 'Update Balance' : 'Add Balance'}</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Book breakdown when submitted */}
                  {extBal && (
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs">
                      {VAULT_BOOKS.map((b) => (
                        <div key={b.type}>
                          <span className="text-[11px] text-slate-500">{b.shortLabel}: </span>
                          <span className="font-mono tabular-nums font-semibold text-slate-800 dark:text-slate-200">
                            {formatLkr(calculateBookTotalLkr(b.type, extBal.books?.[b.type]), false)}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Inline authorization controls when awaiting Supervisor / Manager */}
                  {!isClosed &&
                    extBal &&
                    ((isAwaitingSup && canRecommendExt) || (isAwaitingMgr && canApproveExt)) && (
                      <div className="pt-2 border-t border-slate-100 dark:border-slate-800">
                        {extRejectingId === extBal.id ? (
                          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                            <input
                              type="text"
                              value={extRejectReason}
                              onChange={(e) => setExtRejectReason(e.target.value)}
                              placeholder="Enter rejection reason..."
                              className="flex-1 min-h-[36px] px-3 text-xs rounded-lg border border-rose-300 dark:border-rose-700 bg-white dark:bg-slate-900"
                            />
                            <div className="flex items-center gap-2 justify-end">
                              <button
                                type="button"
                                onClick={() => {
                                  setExtRejectingId(null);
                                  setExtRejectReason('');
                                }}
                                className="px-3 py-1.5 rounded-lg text-xs font-semibold border border-slate-300 dark:border-slate-700 cursor-pointer"
                              >
                                Cancel
                              </button>
                              <button
                                type="button"
                                disabled={extActionBusyId === extBal.id || extRejectReason.trim().length < 3}
                                onClick={() => handleRejectExtConfirm(extBal)}
                                className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
                              >
                                Confirm Reject
                              </button>
                            </div>
                          </div>
                        ) : (
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-[11px] text-slate-500">
                              {dualBlocked
                                ? 'Dual Control Lock: Another custodian must review.'
                                : isAwaitingSup
                                ? 'Added to authorize — awaiting Supervisor recommendation.'
                                : 'Recommended — awaiting Manager final authorization.'}
                            </span>
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                disabled={extActionBusyId === extBal.id || Boolean(dualBlocked)}
                                onClick={() => {
                                  setExtRejectingId(extBal.id);
                                  setExtRejectReason('');
                                }}
                                className="px-3 py-1.5 rounded-lg border border-rose-300 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs font-semibold disabled:opacity-50 cursor-pointer"
                              >
                                Reject
                              </button>
                              {isAwaitingSup && canRecommendExt && (
                                <button
                                  type="button"
                                  disabled={extActionBusyId === extBal.id || Boolean(dualBlocked)}
                                  onClick={() => handleRecommendExt(extBal)}
                                  className="px-3.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
                                >
                                  {extActionBusyId === extBal.id ? 'Saving...' : 'Recommend'}
                                </button>
                              )}
                              {isAwaitingMgr && canApproveExt && (
                                <button
                                  type="button"
                                  disabled={extActionBusyId === extBal.id || Boolean(dualBlocked)}
                                  onClick={() => handleApproveExt(extBal)}
                                  className="px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
                                >
                                  {extActionBusyId === extBal.id ? 'Authorizing...' : 'Authorize Balance'}
                                </button>
                              )}
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* 4 Books Side-by-Side Reconciliation Cards */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
        {reconciliations.map((book) => {
          const meta = getBookMeta(book.bookType);
          return (
            <div
              key={book.bookType}
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden"
            >
              <div className="px-4 py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 bg-slate-50/70 dark:bg-slate-950/40">
                <div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">{meta.label}</h3>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">{meta.description}</p>
                </div>
                <div className="flex items-center gap-3">
                  {(canEditAllBooksOpening ||
                    (user.role === 'USER' && !isClosed && book.openingTotalLkr === 0)) && (
                    <button
                      type="button"
                      onClick={() => handleOpenInitModal(book.bookType)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-[11px] font-semibold text-slate-700 dark:text-slate-200 transition cursor-pointer whitespace-nowrap"
                    >
                      <Settings2 className="w-3 h-3" />
                      <span>{book.openingTotalLkr === 0 ? 'Set Opening' : 'Edit Opening'}</span>
                    </button>
                  )}
                  <div className="text-right">
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">Closing Balance</div>
                    <div className="text-sm font-bold font-mono tabular-nums text-slate-900 dark:text-white">
                      {formatLkr(book.expectedTotalLkr)}
                    </div>
                  </div>
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-semibold text-slate-500 dark:text-slate-400 bg-slate-50/40 dark:bg-slate-950/20">
                      <th className="py-2.5 px-3">Denom</th>
                      <th className="py-2.5 px-2 text-right">Opening</th>
                      <th className="py-2.5 px-2 text-right">Lodged (+)</th>
                      <th className="py-2.5 px-2 text-right">Issued (-)</th>
                      <th className="py-2.5 px-3 text-right">Closing Balance</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                    {book.rows.map((row) => (
                      <tr key={row.denomination} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                        <td className="py-2 px-3 font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                          Rs. {row.denomination.toLocaleString('en-US')}
                        </td>
                        <td className="py-2 px-2 text-right font-mono tabular-nums whitespace-nowrap">
                          <div className="text-slate-800 dark:text-slate-200">{formatPieces(row.openingCount)}</div>
                          <div className="text-[10px] text-slate-500">{formatLkr(row.openingLkr, false)}</div>
                        </td>
                        <td className="py-2 px-2 text-right font-mono tabular-nums whitespace-nowrap">
                          <div className="text-emerald-700 dark:text-emerald-400">{formatPieces(row.lodgedCount)}</div>
                          <div className="text-[10px] text-slate-500">{formatLkr(row.lodgedLkr, false)}</div>
                        </td>
                        <td className="py-2 px-2 text-right font-mono tabular-nums whitespace-nowrap">
                          <div className="text-amber-700 dark:text-amber-400">{formatPieces(row.issuedCount)}</div>
                          <div className="text-[10px] text-slate-500">{formatLkr(row.issuedLkr, false)}</div>
                        </td>
                        <td className="py-2 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                          <div className="font-semibold text-slate-900 dark:text-white">
                            {formatPieces(row.expectedCount)}
                          </div>
                          <div className="text-[10px] text-slate-500">{formatLkr(row.expectedLkr, false)}</div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="border-t border-slate-200 dark:border-slate-700 bg-slate-50/80 dark:bg-slate-950/40 font-mono tabular-nums font-bold">
                      <td className="py-2.5 px-3 text-slate-900 dark:text-white">Total</td>
                      <td className="py-2.5 px-2 text-right text-slate-800 dark:text-slate-200 whitespace-nowrap">
                        {formatLkr(book.openingTotalLkr, false)}
                      </td>
                      <td className="py-2.5 px-2 text-right text-emerald-700 dark:text-emerald-400 whitespace-nowrap">
                        {formatLkr(book.lodgedTotalLkr, false)}
                      </td>
                      <td className="py-2.5 px-2 text-right text-amber-700 dark:text-amber-400 whitespace-nowrap">
                        {formatLkr(book.issuedTotalLkr, false)}
                      </td>
                      <td className="py-2.5 px-3 text-right text-slate-900 dark:text-white whitespace-nowrap">
                        {formatLkr(book.expectedTotalLkr, false)}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </div>
          );
        })}
      </div>

      {/* Daily Movements Ledger */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="px-4 py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              Vault Cash Movements ({selectedDate})
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Only APPROVED movements update Expected Closing balances.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg self-start sm:self-auto">
            {(['ALL', 'PENDING', 'RECOMMENDED', 'APPROVED', 'REJECTED'] as const).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`px-2.5 py-1 text-xs font-semibold rounded-md transition cursor-pointer whitespace-nowrap ${
                  statusFilter === st
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
                }`}
              >
                {st === 'ALL' ? 'All' : st.charAt(0) + st.slice(1).toLowerCase()}
              </button>
            ))}
          </div>
        </div>

        {filteredMovements.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
            No vault cash movements match this filter for {selectedDate}.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-semibold text-slate-500 dark:text-slate-400 bg-slate-50/50 dark:bg-slate-950/30">
                  <th className="py-2.5 px-4">Ref / Category</th>
                  <th className="py-2.5 px-3">Book</th>
                  <th className="py-2.5 px-3">Direction</th>
                  <th className="py-2.5 px-3">Teller Number</th>
                  <th className="py-2.5 px-3 text-right">Amount (LKR)</th>
                  <th className="py-2.5 px-3">Governance Trail</th>
                  <th className="py-2.5 px-4">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filteredMovements.map((m) => (
                  <tr key={m.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                    <td className="py-3 px-4">
                      <div className="font-mono font-semibold text-slate-900 dark:text-white">
                        {m.referenceNo}
                      </div>
                      <div className="text-[11px] text-slate-500">{m.category}</div>
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap text-slate-700 dark:text-slate-300">
                      {getMovementBookShortLabel(m)}
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap">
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
                    </td>
                    <td className="py-3 px-3 text-slate-700 dark:text-slate-300">
                      <div>{m.counterparty}</div>
                      {m.remarks && <div className="text-[11px] text-slate-500">{m.remarks}</div>}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums font-bold text-slate-900 dark:text-white whitespace-nowrap">
                      {formatLkr(m.totalAmount)}
                    </td>
                    <td className="py-3 px-3 text-[11px] text-slate-600 dark:text-slate-400 space-y-0.5">
                      <div>User: {m.makerName}</div>
                      {m.supervisorName && <div>Supervisor: {m.supervisorName}</div>}
                      {m.checkerName && <div>Manager: {m.checkerName}</div>}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      {m.status === 'APPROVED' && (
                        <span className="inline-flex items-center gap-1 font-semibold text-emerald-700 dark:text-emerald-400">
                          <CheckCircle2 className="w-3.5 h-3.5" /> Approved
                        </span>
                      )}
                      {m.status === 'RECOMMENDED' && (
                        <span className="inline-flex items-center gap-1 font-semibold text-indigo-600 dark:text-indigo-400">
                          <ThumbsUp className="w-3.5 h-3.5" /> Recommended
                        </span>
                      )}
                      {m.status === 'PENDING' && (
                        <span className="inline-flex items-center gap-1 font-semibold text-amber-600 dark:text-amber-400">
                          <Clock className="w-3.5 h-3.5" /> Pending
                        </span>
                      )}
                      {m.status === 'REJECTED' && (
                        <div>
                          <span className="inline-flex items-center gap-1 font-semibold text-rose-600 dark:text-rose-400">
                            <XCircle className="w-3.5 h-3.5" /> Rejected
                          </span>
                          {m.rejectionReason && (
                            <div className="text-[11px] text-rose-600 dark:text-rose-400 mt-0.5 max-w-[180px] truncate">
                              {m.rejectionReason}
                            </div>
                          )}
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Initialize Opening Balance Modal */}
      {showOpeningModal && (
        <div className="fixed inset-0 z-50 bg-black/55 flex items-center justify-center p-3 sm:p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl max-w-4xl w-full max-h-[calc(100dvh-1.5rem)] sm:max-h-[90dvh] flex flex-col overflow-hidden shadow-xl">
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                  Initialize Baseline Opening Vault Stock ({branchCode})
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Used when no prior closed EOD register exists. Total:{' '}
                  <strong className="font-mono text-slate-900 dark:text-white">
                    {formatLkr(calculateFourBooksTotalLkr(openingDraft))}
                  </strong>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowOpeningModal(false)}
                className="px-3 py-1.5 rounded-lg text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                Close
              </button>
            </div>

            <div className="px-5 pt-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap gap-1.5">
              {VAULT_BOOKS.map((b) => {
                const draftBookTotal = calculateBookTotalLkr(b.type, openingDraft[b.type]);
                return (
                  <button
                    key={b.type}
                    type="button"
                    onClick={() => setOpeningBookTab(b.type)}
                    className={`px-3 py-2 text-xs font-semibold border-b-2 transition cursor-pointer whitespace-nowrap flex items-center gap-1.5 ${
                      openingBookTab === b.type
                        ? 'border-teal-600 text-teal-700 dark:text-teal-400'
                        : 'border-transparent text-slate-500 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    <span>{b.shortLabel}</span>
                    <span className="font-mono text-[11px] opacity-80">
                      ({formatLkr(draftBookTotal, false)})
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="p-5 overflow-y-auto flex-1 space-y-4">
              {isCarriedForwardFromClosedDay && (
                <div className="px-3.5 py-2.5 rounded-lg border border-amber-200 dark:border-amber-800/70 bg-amber-50/70 dark:bg-amber-950/30 text-xs text-amber-800 dark:text-amber-200">
                  Today&apos;s active opening balances are carried forward from a prior closed EOD
                  register ({openingSourceLabel}). Saving here updates the branch&apos;s baseline
                  opening stock record; for dates after a closed day, new Sundries stock enters via
                  a Sundries Lodged movement or that day&apos;s closing count.
                </div>
              )}
              <DenominationMatrixInput
                bookType={openingBookTab}
                counts={openingDraft[openingBookTab]}
                disabled={!canEditAllBooksOpening && calculateBookTotalLkr(openingBookTab, openingBooks[openingBookTab]) > 0}
                onValidationChange={setHasInvalidOpeningValues}
                onChange={(nextCounts) =>
                  setOpeningDraft((prev) => ({
                    ...prev,
                    [openingBookTab]: nextCounts,
                  }))
                }
              />
            </div>

            <div className="px-5 py-4 border-t border-slate-200 dark:border-slate-800 flex items-center justify-end gap-3 bg-slate-50 dark:bg-slate-950/40">
              <button
                type="button"
                onClick={() => setShowOpeningModal(false)}
                className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={savingOpening || hasInvalidOpeningValues}
                onClick={handleSaveOpening}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-teal-600 hover:bg-teal-500 disabled:opacity-60 text-white text-xs font-semibold cursor-pointer"
              >
                <Lock className="w-3.5 h-3.5" />
                <span>{savingOpening ? 'Saving...' : 'Save Opening Stock'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Chief Teller Extension Branch Balance Entry Modal */}
      {extModalBranch && (
        <div className="fixed inset-0 z-50 bg-black/55 flex items-center justify-center p-3 sm:p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl max-w-4xl w-full max-h-[calc(100dvh-1.5rem)] sm:max-h-[90dvh] flex flex-col overflow-hidden shadow-xl">
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                  Add / Update Extension Branch Balance ({extModalBranch.branchCode} — {extModalBranch.name})
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Date: <span className="font-mono">{selectedDate}</span> · Submitted for Supervisor recommendation &amp; Manager authorization · Total:{' '}
                  <strong className="font-mono text-slate-900 dark:text-white">
                    {formatLkr(calculateFourBooksTotalLkr(extDraft))}
                  </strong>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setExtModalBranch(null)}
                className="px-3 py-1.5 rounded-lg text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                Close
              </button>
            </div>

            <div className="px-5 pt-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap gap-1.5">
              {VAULT_BOOKS.map((b) => {
                const draftBookTotal = calculateBookTotalLkr(b.type, extDraft[b.type]);
                return (
                  <button
                    key={b.type}
                    type="button"
                    onClick={() => setExtBookTab(b.type)}
                    className={`px-3 py-2 text-xs font-semibold border-b-2 transition cursor-pointer whitespace-nowrap flex items-center gap-1.5 ${
                      extBookTab === b.type
                        ? 'border-indigo-600 text-indigo-700 dark:text-indigo-400'
                        : 'border-transparent text-slate-500 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    <span>{b.shortLabel}</span>
                    <span className="font-mono text-[11px] opacity-80">
                      ({formatLkr(draftBookTotal, false)})
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="p-5 overflow-y-auto flex-1 space-y-4">
              <DenominationMatrixInput
                bookType={extBookTab}
                counts={extDraft[extBookTab]}
                onValidationChange={setHasInvalidExtValues}
                onChange={(nextCounts) =>
                  setExtDraft((prev) => ({
                    ...prev,
                    [extBookTab]: nextCounts,
                  }))
                }
              />

              <div>
                <label className="block text-xs font-semibold mb-1 text-slate-700 dark:text-slate-300">
                  Remarks / Reference (Optional)
                </label>
                <input
                  type="text"
                  value={extRemarks}
                  onChange={(e) => setExtRemarks(e.target.value)}
                  maxLength={500}
                  placeholder="E.g. Extension counter EOD cash balance handed over or verified..."
                  className="w-full min-h-[40px] px-3 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
            </div>

            <div className="px-5 py-4 border-t border-slate-200 dark:border-slate-800 flex items-center justify-end gap-3 bg-slate-50 dark:bg-slate-950/40">
              <button
                type="button"
                onClick={() => setExtModalBranch(null)}
                className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={savingExtBalance || hasInvalidExtValues}
                onClick={handleSaveExtBalance}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-60 text-white text-xs font-semibold cursor-pointer"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>{savingExtBalance ? 'Submitting...' : 'Submit for Authorization'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
