import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Briefcase,
  Lock,
  Plus,
  Send,
  ShieldAlert,
  Trash2,
} from 'lucide-react';
import {
  FourBookCounts,
  MovementDirection,
  TellerCashBag,
  TellerCashBagGroup,
  TransactionCategory,
  VaultBookType,
  VaultUserProfile,
} from '../../types/vault';
import {
  calculateBookTotalLkr,
  calculateFourBooksTotalLkr,
  computeTellerCashBagSummary,
  createEmptyFourBookCounts,
  DEFAULT_TRANSACTION_CATEGORIES,
  formatLkr,
  getRoleLabel,
  normalizeTellerNumber,
  VAULT_BOOKS,
} from '../../utils/vaultMath';
import { DenominationMatrixInput } from './DenominationMatrixInput';
import { ConfirmDialog, ConfirmDialogDetail, ConfirmDialogTone } from './ConfirmDialog';
import {
  createVaultMovement,
  deleteSameDayTellerCashBag,
  extractReadableFirebaseError,
  issueTellerCashBags,
  lodgeTellerCashBag,
} from '../../services/vaultService';
import { setOtaUnsavedWork } from '../../services/otaUpdateService';

interface RecordMovementViewProps {
  user: VaultUserProfile;
  branchCode: string;
  branchName: string;
  selectedDate: string;
  isDayClosed: boolean;
  categories?: TransactionCategory[];
  tellerCashBags?: TellerCashBag[];
  onSubmitted: () => void;
}

export const RecordMovementView: React.FC<RecordMovementViewProps> = ({
  user,
  branchCode,
  branchName,
  selectedDate,
  isDayClosed,
  categories = [],
  tellerCashBags = [],
  onSubmitted,
}) => {
  const [entryMode, setEntryMode] = useState<'MOVEMENT' | 'CASH_BAG'>('MOVEMENT');
  const [bagSubTab, setBagSubTab] = useState<'LODGE' | 'ISSUE'>('LODGE');

  // 4-Book Cash Movement State
  const [activeBookTab, setActiveBookTab] = useState<VaultBookType>('RUNNING_CASH');
  const [direction, setDirection] = useState<MovementDirection>('ISSUED');

  const activeCategoryPool = useMemo(() => {
    const customActive = categories.filter((c) => c.active !== false && c.name.trim().length > 0);
    return customActive.length > 0 ? customActive : DEFAULT_TRANSACTION_CATEGORIES;
  }, [categories]);

  const directionCategories = useMemo(() => {
    const matched = activeCategoryPool.filter(
      (c) => c.direction === direction || c.direction === 'BOTH'
    );
    if (matched.length > 0) return matched;
    return DEFAULT_TRANSACTION_CATEGORIES.filter((c) => c.direction === direction);
  }, [activeCategoryPool, direction]);

  const [category, setCategory] = useState<string>(
    () => directionCategories[0]?.name || DEFAULT_TRANSACTION_CATEGORIES[0].name
  );
  const [remarks, setRemarks] = useState<string>(
    () => directionCategories[0]?.defaultRemark || DEFAULT_TRANSACTION_CATEGORIES[0].defaultRemark
  );
  const [referenceNo, setReferenceNo] = useState<string>(
    () => `VLT-${selectedDate.replace(/-/g, '')}-${Math.floor(100 + Math.random() * 899)}`
  );
  const [tellerNumber, setTellerNumber] = useState<string>('');
  const [books, setBooks] = useState<FourBookCounts>(createEmptyFourBookCounts);
  const [submitting, setSubmitting] = useState(false);
  const [invalidBooks, setInvalidBooks] = useState<Record<VaultBookType, boolean>>({
    RUNNING_CASH: false,
    NEW_NOTES: false,
    COINS: false,
    SUNDRIES: false,
  });
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Teller Cash Bag State (Lodge & Issue exclusively here)
  const [bagTellerNo, setBagTellerNo] = useState('');
  const [bagAmountInput, setBagAmountInput] = useState('');
  const [bagRemarks, setBagRemarks] = useState('');
  const [savingBag, setSavingBag] = useState(false);
  const [bagError, setBagError] = useState<string | null>(null);
  const [bagBusyTellerKey, setBagBusyTellerKey] = useState<string | null>(null);

  // Shared Confirmation State
  const [confirmState, setConfirmState] = useState<{
    title: string;
    description: string;
    confirmLabel: string;
    tone: ConfirmDialogTone;
    details?: ConfirmDialogDetail[];
    action: () => Promise<void>;
  } | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);

  // Keep selected category and auto-loaded remark synced when categories load from Firestore or direction changes
  useEffect(() => {
    if (directionCategories.length === 0) return;
    const found = directionCategories.find((c) => c.name === category);
    if (!found) {
      setCategory(directionCategories[0].name);
      setRemarks(directionCategories[0].defaultRemark || '');
    }
  }, [directionCategories, category]);

  const canMake = (user.role === 'USER' || user.role === 'SUPER_ADMIN') && !isDayClosed;
  const canOperateTellerBags = !isDayClosed && Boolean(branchCode);
  const totalAmount = calculateFourBooksTotalLkr(books);
  const hasAnyInvalidValues = Object.values(invalidBooks).some(Boolean);

  useEffect(() => {
    const hasDraft =
      totalAmount > 0 || Boolean(tellerNumber.trim()) || Boolean(bagAmountInput.trim()) || Boolean(bagTellerNo.trim());
    setOtaUnsavedWork(hasDraft);
  }, [totalAmount, tellerNumber, bagAmountInput, bagTellerNo]);

  useEffect(() => {
    return () => {
      setOtaUnsavedWork(false);
    };
  }, []);

  const bagSummary = useMemo(
    () => computeTellerCashBagSummary(tellerCashBags, selectedDate),
    [tellerCashBags, selectedDate]
  );
  const normalizedDraftTeller = normalizeTellerNumber(bagTellerNo);
  const existingDraftTellerGroup = normalizedDraftTeller
    ? bagSummary.heldGroups.find((g) => g.tellerKey === normalizedDraftTeller) || null
    : null;
  const parsedDraftBagAmount = Number(bagAmountInput);

  const handleDirectionChange = (nextDir: MovementDirection) => {
    setDirection(nextDir);
    const nextPool = activeCategoryPool.filter(
      (c) => c.direction === nextDir || c.direction === 'BOTH'
    );
    const fallbackPool =
      nextPool.length > 0
        ? nextPool
        : DEFAULT_TRANSACTION_CATEGORIES.filter((c) => c.direction === nextDir);
    const first = fallbackPool[0];
    if (first) {
      setCategory(first.name);
      setRemarks(first.defaultRemark || '');
    }
  };

  const handleCategoryChange = (nextCategoryName: string) => {
    setCategory(nextCategoryName);
    const selectedObj = directionCategories.find((c) => c.name === nextCategoryName);
    setRemarks(selectedObj?.defaultRemark || '');
  };

  const executeMovementSubmit = async () => {
    setSubmitting(true);
    setErrorMsg(null);
    let detailedError: string | null = null;
    try {
      await createVaultMovement({
        actor: user,
        date: selectedDate,
        books,
        direction,
        category,
        referenceNo,
        counterparty: tellerNumber.trim().toUpperCase(),
        remarks,
        onErrorDetail: (msg) => {
          detailedError = msg;
        },
      });

      setBooks(createEmptyFourBookCounts());
      setInvalidBooks({
        RUNNING_CASH: false,
        NEW_NOTES: false,
        COINS: false,
        SUNDRIES: false,
      });
      setTellerNumber('');
      const currentCatObj = directionCategories.find((c) => c.name === category);
      setRemarks(currentCatObj?.defaultRemark || '');
      setReferenceNo(
        `VLT-${selectedDate.replace(/-/g, '')}-${Math.floor(100 + Math.random() * 899)}`
      );
      onSubmitted();
    } catch (err) {
      setErrorMsg(
        detailedError ||
          extractReadableFirebaseError(err, 'Could not submit movement.', 'Record Movement')
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (!canMake) {
      setErrorMsg(
        isDayClosed
          ? 'This business date is CLOSED & LOCKED. No further movements are permitted.'
          : 'Only User or Super Admin officers can submit vault cash movements.'
      );
      return;
    }

    if (!branchCode && !user.branchCode) {
      setErrorMsg('No active branch is selected for your profile.');
      return;
    }

    if (!category.trim()) {
      setErrorMsg('Please select a valid Transaction Category.');
      return;
    }

    if (!referenceNo.trim()) {
      setErrorMsg('Please enter a Voucher / Reference No.');
      return;
    }

    if (!tellerNumber.trim()) {
      setErrorMsg('Please enter a Teller Number.');
      return;
    }

    if (hasAnyInvalidValues) {
      setErrorMsg('Each entered LKR value must be an exact multiple of its denomination.');
      return;
    }

    if (totalAmount <= 0) {
      setErrorMsg(
        'Please enter at least one denomination LKR value across Running Cash, New Notes, Coins, or Sundries before submitting.'
      );
      return;
    }

    const activeBookDetails: ConfirmDialogDetail[] = VAULT_BOOKS.map((b) => ({
      book: b.shortLabel,
      amt: calculateBookTotalLkr(b.type, books[b.type]),
    }))
      .filter((x) => x.amt > 0)
      .map((x) => ({ label: x.book, value: formatLkr(x.amt) }));

    setConfirmState({
      title: 'Confirm Cash Movement Submission',
      description: `Submit this ${direction === 'ISSUED' ? 'Issued (-)' : 'Lodged (+)'} cash movement to the approval queue?`,
      confirmLabel: 'Confirm & Submit',
      tone: direction === 'ISSUED' ? 'amber' : 'emerald',
      details: [
        { label: 'Branch & Date', value: `${branchCode || user.branchCode} · ${selectedDate}` },
        { label: 'Reference No', value: referenceNo.trim() },
        { label: 'Direction', value: direction },
        { label: 'Category', value: category },
        { label: 'Teller Number', value: tellerNumber.trim().toUpperCase() },
        ...activeBookDetails,
        { label: 'Grand Total', value: formatLkr(totalAmount) },
      ],
      action: executeMovementSubmit,
    });
  };

  const handleRequestLodgeBag = (e: React.FormEvent) => {
    e.preventDefault();
    setBagError(null);
    if (!canOperateTellerBags) {
      setBagError('Day is closed & locked. No cash bag movements are permitted.');
      return;
    }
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

    const combinedAfter = (existingDraftTellerGroup?.totalAmountLkr || 0) + amt;

    setConfirmState({
      title: 'Confirm Lodge Teller Cash Bag',
      description: `Lodge sealed cash bag for Teller ${teller} into the branch vault? It will appear on the dashboard until issued.`,
      confirmLabel: 'Confirm Lodge Bag',
      tone: 'emerald',
      details: [
        { label: 'Branch & Date', value: `${branchCode} · ${selectedDate}` },
        { label: 'Teller Number', value: teller },
        { label: 'Lodge Amount', value: formatLkr(amt) },
        ...(existingDraftTellerGroup
          ? [{ label: 'New Held Total', value: formatLkr(combinedAfter) }]
          : []),
        ...(bagRemarks.trim() ? [{ label: 'Note / Seal Ref', value: bagRemarks.trim() }] : []),
      ],
      action: async () => {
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
          setBagError(extractReadableFirebaseError(err, 'Failed to lodge teller cash bag.', 'Lodge Cash Bag'));
        } finally {
          setSavingBag(false);
        }
      },
    });
  };

  const handleRequestIssueBag = (group: TellerCashBagGroup) => {
    setBagError(null);
    setConfirmState({
      title: 'Confirm Issue Teller Cash Bag',
      description: `Issue Teller ${group.tellerNumber} held cash bag out from vault? This immediately deducts the bag from the dashboard.`,
      confirmLabel: 'Confirm Issue Bag',
      tone: 'amber',
      details: [
        { label: 'Branch & Issue Date', value: `${branchCode} · ${selectedDate}` },
        { label: 'Teller Number', value: group.tellerNumber },
        { label: 'Last Lodge Date', value: group.lastLodgeDate },
        { label: 'Amount Issued Out', value: formatLkr(group.totalAmountLkr) },
      ],
      action: async () => {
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
          setBagError(extractReadableFirebaseError(err, 'Failed to issue teller cash bag.', 'Issue Cash Bag'));
        } finally {
          setBagBusyTellerKey(null);
        }
      },
    });
  };

  const handleRequestDeleteSameDayBag = (group: TellerCashBagGroup) => {
    if (!group.canDeleteSameDay || group.bags.length === 0) return;
    setBagError(null);
    const bag = group.bags[0];
    setConfirmState({
      title: 'Delete Same-Day Cash Bag Entry',
      description: `Permanently remove today's lodged cash bag entry for Teller ${group.tellerNumber}?`,
      confirmLabel: 'Confirm Delete',
      tone: 'danger',
      details: [
        { label: 'Teller Number', value: group.tellerNumber },
        { label: 'Lodge Date', value: bag.lodgeDate },
        { label: 'Entry Amount', value: formatLkr(bag.amountLkr) },
      ],
      action: async () => {
        setBagBusyTellerKey(group.tellerKey);
        try {
          await deleteSameDayTellerCashBag({
            actor: user,
            bag,
          });
        } catch (err) {
          setBagError(extractReadableFirebaseError(err, 'Failed to remove cash bag entry.', 'Remove Cash Bag'));
        } finally {
          setBagBusyTellerKey(null);
        }
      },
    });
  };

  return (
    <div className="space-y-5">
      {/* Header + Mode Switcher */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-slate-900 dark:text-white">
              {entryMode === 'MOVEMENT'
                ? 'Record Vault Cash Movement'
                : 'Teller Cash Bags (Lodge & Issue)'}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {entryMode === 'MOVEMENT' ? (
                <>
                  Enter Running Cash, New Notes, Coins, and Sundries together under one reference
                  number. Entries start as{' '}
                  <strong className="text-amber-600 dark:text-amber-400">PENDING</strong> until
                  reviewed and approved.
                </>
              ) : (
                <>
                  Lodge or issue non-denominated teller cash bags exclusively here. Held bags show on
                  the Cash Position dashboard until issued out.
                </>
              )}
            </p>
          </div>

          <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800 self-start lg:self-auto shrink-0">
            <button
              type="button"
              onClick={() => setEntryMode('MOVEMENT')}
              className={`min-h-[38px] px-3 py-1.5 rounded-md text-xs font-semibold transition cursor-pointer whitespace-nowrap ${
                entryMode === 'MOVEMENT'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              Cash Movement (4 Books)
            </button>
            <button
              type="button"
              onClick={() => setEntryMode('CASH_BAG')}
              className={`min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition cursor-pointer whitespace-nowrap ${
                entryMode === 'CASH_BAG'
                  ? 'bg-white dark:bg-slate-900 text-teal-700 dark:text-teal-400 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <Briefcase className="w-3.5 h-3.5" />
              <span>Teller Cash Bag</span>
              {bagSummary.heldGroups.length > 0 && (
                <span className="px-1.5 py-0.2 rounded bg-teal-100 dark:bg-teal-950 text-teal-800 dark:text-teal-300 font-mono text-[10px] font-bold">
                  {bagSummary.heldGroups.length}
                </span>
              )}
            </button>
          </div>
        </div>

        {isDayClosed && (
          <div className="p-3.5 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 flex items-center gap-2.5 text-xs text-slate-800 dark:text-slate-200">
            <Lock className="w-4 h-4 shrink-0" />
            <span>
              EOD Register for <strong>{selectedDate}</strong> is <strong>CLOSED</strong>. Firestore
              security rules block any new movements or cash bag operations on a closed business
              date.
            </span>
          </div>
        )}

        {entryMode === 'MOVEMENT' &&
          !isDayClosed &&
          user.role !== 'USER' &&
          user.role !== 'SUPER_ADMIN' && (
            <div className="p-3.5 rounded-lg bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 flex items-center gap-2.5 text-xs text-amber-800 dark:text-amber-200">
              <ShieldAlert className="w-4 h-4 shrink-0" />
              <span>
                You are viewing as <strong>{getRoleLabel(user.role)}</strong>. 4-book movement
                submission is permitted only for <strong>User</strong> or{' '}
                <strong>Super Admin</strong>.
              </span>
            </div>
          )}
      </div>

      {entryMode === 'MOVEMENT' ? (
        <form onSubmit={handleSubmit} className="space-y-5">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-5 space-y-5">
            {/* Direction & Metadata */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  Movement Direction
                </label>
                <div className="grid grid-cols-2 gap-1.5 p-1 rounded-lg bg-slate-100 dark:bg-slate-800">
                  <button
                    type="button"
                    disabled={!canMake}
                    onClick={() => handleDirectionChange('ISSUED')}
                    className={`min-h-[38px] inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-semibold transition cursor-pointer whitespace-nowrap ${
                      direction === 'ISSUED'
                        ? 'bg-white dark:bg-slate-900 text-amber-700 dark:text-amber-400 shadow-xs'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    <ArrowUpRight className="w-3.5 h-3.5" />
                    <span>Issued (-)</span>
                  </button>
                  <button
                    type="button"
                    disabled={!canMake}
                    onClick={() => handleDirectionChange('LODGED')}
                    className={`min-h-[38px] inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-semibold transition cursor-pointer whitespace-nowrap ${
                      direction === 'LODGED'
                        ? 'bg-white dark:bg-slate-900 text-emerald-700 dark:text-emerald-400 shadow-xs'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    <ArrowDownLeft className="w-3.5 h-3.5" />
                    <span>Lodged (+)</span>
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  Transaction Category
                </label>
                <select
                  disabled={!canMake}
                  value={category}
                  onChange={(e) => handleCategoryChange(e.target.value)}
                  className="w-full min-h-[44px] px-3 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus:outline-none focus:ring-2 focus:ring-teal-600"
                >
                  {directionCategories.map((c) => (
                    <option key={c.id} value={c.name}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  Voucher / Reference No
                </label>
                <input
                  type="text"
                  required
                  disabled={!canMake}
                  value={referenceNo}
                  onChange={(e) => setReferenceNo(e.target.value)}
                  placeholder="VLT-20261211-101"
                  className="w-full min-h-[44px] px-3 py-2 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus:outline-none focus:ring-2 focus:ring-teal-600"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  Teller Number
                </label>
                <input
                  type="text"
                  required
                  disabled={!canMake}
                  value={tellerNumber}
                  onChange={(e) => setTellerNumber(e.target.value)}
                  placeholder="e.g. T-01"
                  maxLength={120}
                  className="w-full min-h-[44px] px-3 py-2 text-xs font-mono uppercase rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus:outline-none focus:ring-2 focus:ring-teal-600"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                Remarks (Auto-loaded from Category)
              </label>
              <input
                type="text"
                disabled={!canMake}
                maxLength={500}
                value={remarks}
                onChange={(e) => setRemarks(e.target.value)}
                placeholder="Auto-loaded category remark or custom audit note..."
                className="w-full min-h-[44px] px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus:outline-none focus:ring-2 focus:ring-teal-600"
              />
            </div>

            {/* Multi-Book Tabs Under One Reference */}
            <div>
              <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Vault Books Included Under Reference{' '}
                  <span className="font-mono">{referenceNo}</span>
                </label>
                <span className="text-[11px] text-slate-500 dark:text-slate-400">
                  Switch tabs freely — entered amounts in every book stay saved together
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                {VAULT_BOOKS.map((b) => {
                  const bookSubtotal = calculateBookTotalLkr(b.type, books[b.type]);
                  const isActive = activeBookTab === b.type;
                  const hasError = invalidBooks[b.type];
                  return (
                    <button
                      key={b.type}
                      type="button"
                      disabled={!canMake}
                      onClick={() => setActiveBookTab(b.type)}
                      className={`text-left p-3 rounded-lg border transition cursor-pointer disabled:opacity-60 ${
                        hasError
                          ? 'bg-rose-50 dark:bg-rose-950/40 border-rose-500 text-rose-900 dark:text-rose-200'
                          : isActive
                          ? 'bg-teal-50 dark:bg-teal-950/50 border-teal-500 text-teal-900 dark:text-teal-200'
                          : bookSubtotal > 0
                          ? 'bg-emerald-50/50 dark:bg-emerald-950/20 border-emerald-300 dark:border-emerald-800 text-slate-800 dark:text-slate-200'
                          : 'bg-slate-50 dark:bg-slate-950/50 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:border-slate-300'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold">{b.shortLabel}</span>
                        <span className="text-[11px] font-mono tabular-nums font-bold">
                          {formatLkr(bookSubtotal, false)}
                        </span>
                      </div>
                      <div className="text-[11px] opacity-75 mt-0.5 line-clamp-1">
                        {b.description}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Value-First Denomination Calculator Matrix for Active Book Tab */}
          <DenominationMatrixInput
            bookType={activeBookTab}
            counts={books[activeBookTab]}
            onChange={(nextCounts) =>
              setBooks((prev) => ({
                ...prev,
                [activeBookTab]: nextCounts,
              }))
            }
            disabled={!canMake}
            onValidationChange={(hasErr) =>
              setInvalidBooks((prev) =>
                prev[activeBookTab] === hasErr ? prev : { ...prev, [activeBookTab]: hasErr }
              )
            }
          />

          {errorMsg && (
            <div className="p-3.5 rounded-lg bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 text-xs text-rose-800 dark:text-rose-200">
              {errorMsg}
            </div>
          )}

          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
            <div className="space-y-1.5">
              <div className="text-xs text-slate-500 dark:text-slate-400">
                Combined Movement Total (All Books)
              </div>
              <div className="text-xl font-bold font-mono tabular-nums text-slate-900 dark:text-white">
                {formatLkr(totalAmount)}
              </div>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] font-mono tabular-nums text-slate-600 dark:text-slate-400">
                {VAULT_BOOKS.map((b) => (
                  <span key={b.type}>
                    {b.shortLabel}:{' '}
                    <strong className="text-slate-800 dark:text-slate-200">
                      {formatLkr(calculateBookTotalLkr(b.type, books[b.type]), false)}
                    </strong>
                  </span>
                ))}
              </div>
            </div>

            <button
              type="submit"
              disabled={!canMake || submitting || hasAnyInvalidValues || totalAmount <= 0}
              className="min-h-[44px] inline-flex items-center justify-center gap-2 px-6 py-2.5 rounded-lg bg-teal-600 hover:bg-teal-500 disabled:opacity-50 text-white text-sm font-semibold transition cursor-pointer whitespace-nowrap shrink-0"
            >
              <Send className="w-4 h-4" />
              <span>{submitting ? 'Submitting...' : 'Submit'}</span>
            </button>
          </div>
        </form>
      ) : (
        /* Exclusive Teller Cash Bag Lodge / Issue Mode */
        <div className="space-y-5">
          {/* Sub-tab Strip & Summary */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 bg-slate-50/60 dark:bg-slate-950/30">
              <div className="inline-flex items-center gap-1.5 p-1 rounded-lg bg-slate-100 dark:bg-slate-800">
                <button
                  type="button"
                  onClick={() => setBagSubTab('LODGE')}
                  className={`min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-md text-xs font-semibold transition cursor-pointer whitespace-nowrap ${
                    bagSubTab === 'LODGE'
                      ? 'bg-white dark:bg-slate-900 text-emerald-700 dark:text-emerald-400 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  <ArrowDownLeft className="w-3.5 h-3.5" />
                  <span>Lodge Cash Bag (+)</span>
                </button>
                <button
                  type="button"
                  onClick={() => setBagSubTab('ISSUE')}
                  className={`min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-md text-xs font-semibold transition cursor-pointer whitespace-nowrap ${
                    bagSubTab === 'ISSUE'
                      ? 'bg-white dark:bg-slate-900 text-amber-700 dark:text-amber-400 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  <ArrowUpRight className="w-3.5 h-3.5" />
                  <span>Issue Cash Bag (-) ({bagSummary.heldGroups.length})</span>
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-4 text-xs">
                <div>
                  <span className="text-slate-500 dark:text-slate-400">Carried Over: </span>
                  <strong className="font-mono tabular-nums text-slate-900 dark:text-white">
                    {formatLkr(bagSummary.openingCarriedOverLkr)}
                  </strong>
                </div>
                <div>
                  <span className="text-slate-500 dark:text-slate-400">Lodged Today: </span>
                  <strong className="font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                    {formatLkr(bagSummary.lodgedTodayLkr)}
                  </strong>
                </div>
                <div>
                  <span className="text-slate-500 dark:text-slate-400">Issued Today: </span>
                  <strong className="font-mono tabular-nums text-amber-700 dark:text-amber-400">
                    {formatLkr(bagSummary.issuedTodayLkr)}
                  </strong>
                </div>
                <div>
                  <span className="text-slate-500 dark:text-slate-400">Held in Vault: </span>
                  <strong className="font-mono tabular-nums text-teal-700 dark:text-teal-400">
                    {formatLkr(bagSummary.heldClosingLkr)}
                  </strong>
                </div>
              </div>
            </div>

            {bagError && (
              <div className="mx-4 mt-4 p-3 rounded-lg bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 text-xs text-rose-800 dark:text-rose-200">
                {bagError}
              </div>
            )}

            {bagSubTab === 'LODGE' ? (
              <form onSubmit={handleRequestLodgeBag} className="p-4 sm:p-5 space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
                  <div className="sm:col-span-3">
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                      Teller Number
                    </label>
                    <input
                      type="text"
                      required
                      disabled={!canOperateTellerBags}
                      value={bagTellerNo}
                      onChange={(e) => setBagTellerNo(e.target.value)}
                      placeholder="e.g. T-01"
                      maxLength={32}
                      className="w-full min-h-[42px] px-3 text-xs font-mono uppercase rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus:outline-none focus:ring-2 focus:ring-teal-600"
                    />
                  </div>
                  <div className="sm:col-span-4">
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                      Cash Bag Value (LKR)
                    </label>
                    <input
                      type="number"
                      required
                      disabled={!canOperateTellerBags}
                      min="0.01"
                      step="0.01"
                      value={bagAmountInput}
                      onChange={(e) => setBagAmountInput(e.target.value)}
                      placeholder="0.00"
                      className="w-full min-h-[42px] px-3 text-xs font-mono tabular-nums rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus:outline-none focus:ring-2 focus:ring-teal-600"
                    />
                  </div>
                  <div className="sm:col-span-5">
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                      Seal / Audit Note (Optional)
                    </label>
                    <input
                      type="text"
                      disabled={!canOperateTellerBags}
                      value={bagRemarks}
                      onChange={(e) => setBagRemarks(e.target.value)}
                      placeholder="Bag seal tag or remarks..."
                      maxLength={300}
                      className="w-full min-h-[42px] px-3 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus:outline-none focus:ring-2 focus:ring-teal-600"
                    />
                  </div>
                </div>

                {existingDraftTellerGroup &&
                  Number.isFinite(parsedDraftBagAmount) &&
                  parsedDraftBagAmount > 0 && (
                    <div className="p-3 rounded-lg bg-teal-50/70 dark:bg-teal-950/30 border border-teal-200 dark:border-teal-800 text-xs text-teal-900 dark:text-teal-200">
                      Teller <strong className="font-mono">{existingDraftTellerGroup.tellerNumber}</strong>{' '}
                      already holds{' '}
                      <strong className="font-mono">
                        {formatLkr(existingDraftTellerGroup.totalAmountLkr)}
                      </strong>{' '}
                      (last lodge <span className="font-mono">{existingDraftTellerGroup.lastLodgeDate}</span>).
                      Lodging <strong className="font-mono">{formatLkr(parsedDraftBagAmount)}</strong> brings
                      held total to{' '}
                      <strong className="font-mono">
                        {formatLkr(existingDraftTellerGroup.totalAmountLkr + parsedDraftBagAmount)}
                      </strong>
                      .
                    </div>
                  )}

                <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                  <div className="text-xs text-slate-500 dark:text-slate-400">
                    No denominations required · Unissued cash bags carry over automatically.
                  </div>
                  <button
                    type="submit"
                    disabled={!canOperateTellerBags || savingBag}
                    className="min-h-[42px] inline-flex items-center gap-2 px-5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-semibold transition cursor-pointer whitespace-nowrap"
                  >
                    <Plus className="w-4 h-4" />
                    <span>{savingBag ? 'Lodging...' : 'Lodge Cash Bag'}</span>
                  </button>
                </div>
              </form>
            ) : (
              <div>
                {bagSummary.heldGroups.length === 0 ? (
                  <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
                    No held teller cash bags are available to issue on {selectedDate}. Switch to{' '}
                    <strong>Lodge Cash Bag (+)</strong> to lodge a bag into the vault.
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
                          <th className="py-2.5 px-4 text-right">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {bagSummary.heldGroups.map((group) => {
                          const isBusy = bagBusyTellerKey === group.tellerKey;
                          return (
                            <tr
                              key={group.tellerKey}
                              className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30"
                            >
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
                                      onClick={() => handleRequestDeleteSameDayBag(group)}
                                      title="Delete same-day bag entry"
                                      className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-rose-50 dark:hover:bg-rose-950/50 text-slate-500 hover:text-rose-600 disabled:opacity-50 cursor-pointer"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    disabled={!canOperateTellerBags || isBusy}
                                    onClick={() => handleRequestIssueBag(group)}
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
                            Total Held Teller Cash Bags ({bagSummary.heldGroups.length} Teller
                            {bagSummary.heldGroups.length === 1 ? '' : 's'})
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
            )}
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
