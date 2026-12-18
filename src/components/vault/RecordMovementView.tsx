import React, { useEffect, useMemo, useState } from 'react';
import { ArrowDownLeft, ArrowUpRight, Lock, Send, ShieldAlert } from 'lucide-react';
import {
  FourBookCounts,
  MovementDirection,
  TransactionCategory,
  VaultBookType,
  VaultUserProfile,
} from '../../types/vault';
import {
  calculateBookTotalLkr,
  calculateFourBooksTotalLkr,
  createEmptyFourBookCounts,
  DEFAULT_TRANSACTION_CATEGORIES,
  formatLkr,
  getRoleLabel,
  VAULT_BOOKS,
} from '../../utils/vaultMath';
import { DenominationMatrixInput } from './DenominationMatrixInput';
import { createVaultMovement } from '../../services/vaultService';

interface RecordMovementViewProps {
  user: VaultUserProfile;
  selectedDate: string;
  isDayClosed: boolean;
  categories?: TransactionCategory[];
  onSubmitted: () => void;
}

export const RecordMovementView: React.FC<RecordMovementViewProps> = ({
  user,
  selectedDate,
  isDayClosed,
  categories = [],
  onSubmitted,
}) => {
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
  const totalAmount = calculateFourBooksTotalLkr(books);
  const hasAnyInvalidValues = Object.values(invalidBooks).some(Boolean);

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

  const handleSubmit = async (e: React.FormEvent) => {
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

    setSubmitting(true);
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
      setErrorMsg(err instanceof Error ? err.message : 'Could not submit movement.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-5">
        <h2 className="text-lg font-bold text-slate-900 dark:text-white">
          Record Vault Cash Movement
        </h2>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
          Enter Running Cash, New Notes, Coins, and Sundries together under one reference number.
          Entries start as <strong className="text-amber-600 dark:text-amber-400">PENDING</strong>{' '}
          until reviewed and approved.
        </p>

        {isDayClosed && (
          <div className="mt-4 p-3.5 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 flex items-center gap-2.5 text-xs text-slate-800 dark:text-slate-200">
            <Lock className="w-4 h-4 shrink-0" />
            <span>
              EOD Register for <strong>{selectedDate}</strong> is <strong>CLOSED</strong>. Firestore
              security rules block any new movements on a closed business date.
            </span>
          </div>
        )}

        {!isDayClosed && user.role !== 'USER' && user.role !== 'SUPER_ADMIN' && (
          <div className="mt-4 p-3.5 rounded-lg bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 flex items-center gap-2.5 text-xs text-amber-800 dark:text-amber-200">
            <ShieldAlert className="w-4 h-4 shrink-0" />
            <span>
              You are viewing as <strong>{getRoleLabel(user.role)}</strong>. Movement submission is
              permitted only for <strong>User</strong> or <strong>Super Admin</strong>.
            </span>
          </div>
        )}
      </div>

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
                  className={`min-h-[38px] inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-semibold transition cursor-pointer ${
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
                  className={`min-h-[38px] inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-semibold transition cursor-pointer ${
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
                Vault Books Included Under Reference <span className="font-mono">{referenceNo}</span>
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
                    <div className="text-[11px] opacity-75 mt-0.5 line-clamp-1">{b.description}</div>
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
    </div>
  );
};
