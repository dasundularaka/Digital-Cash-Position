import React, { useState } from 'react';
import { ArrowDownLeft, ArrowUpRight, Lock, Send, ShieldAlert } from 'lucide-react';
import {
  DenominationCounts,
  MovementDirection,
  VaultBookType,
  VaultUserProfile,
} from '../../types/vault';
import {
  calculateBookTotalLkr,
  createEmptyDenominationCounts,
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
  onSubmitted: () => void;
}

const CATEGORIES_BY_DIRECTION: Record<MovementDirection, string[]> = {
  LODGED: [
    'Teller EOD Cash Surrender',
    'CIT Inbound Consignment',
    'CBSL Currency Remittance In',
    'ATM Residual Cash Return',
    'Branch Vault Transfer In',
    'Mutilated / Soiled Note Receipt',
  ],
  ISSUED: [
    'Teller Opening Till Issue',
    'Teller Intraday Replenishment',
    'ATM Cash Replenishment',
    'CIT Outbound Consignment',
    'CBSL Unserviceable Remittance Out',
    'Branch Vault Transfer Out',
  ],
};

export const RecordMovementView: React.FC<RecordMovementViewProps> = ({
  user,
  selectedDate,
  isDayClosed,
  onSubmitted,
}) => {
  const [bookType, setBookType] = useState<VaultBookType>('RUNNING_CASH');
  const [direction, setDirection] = useState<MovementDirection>('ISSUED');
  const [category, setCategory] = useState<string>(CATEGORIES_BY_DIRECTION.ISSUED[0]);
  const [referenceNo, setReferenceNo] = useState<string>(
    () => `VLT-${selectedDate.replace(/-/g, '')}-${Math.floor(100 + Math.random() * 899)}`
  );
  const [counterparty, setCounterparty] = useState<string>('Teller Counter 01');
  const [remarks, setRemarks] = useState<string>('');
  const [counts, setCounts] = useState<DenominationCounts>(() =>
    createEmptyDenominationCounts('RUNNING_CASH')
  );
  const [submitting, setSubmitting] = useState(false);
  const [hasInvalidValues, setHasInvalidValues] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const canMake = (user.role === 'USER' || user.role === 'SUPER_ADMIN') && !isDayClosed;
  const totalAmount = calculateBookTotalLkr(bookType, counts);

  const handleBookChange = (nextBook: VaultBookType) => {
    setBookType(nextBook);
    setCounts(createEmptyDenominationCounts(nextBook));
  };

  const handleDirectionChange = (nextDir: MovementDirection) => {
    setDirection(nextDir);
    setCategory(CATEGORIES_BY_DIRECTION[nextDir][0]);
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

    if (hasInvalidValues) {
      setErrorMsg('Each entered LKR value must be an exact multiple of its denomination.');
      return;
    }

    if (totalAmount <= 0) {
      setErrorMsg('Please enter at least one denomination LKR value before submitting.');
      return;
    }

    setSubmitting(true);
    try {
      await createVaultMovement({
        actor: user,
        date: selectedDate,
        bookType,
        direction,
        category,
        referenceNo,
        counterparty,
        remarks,
        denominations: counts,
      });

      setCounts(createEmptyDenominationCounts(bookType));
      setRemarks('');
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
          All entries are submitted as <strong className="text-amber-600 dark:text-amber-400">PENDING</strong>{' '}
          and require Supervisor recommendation followed by Manager approval before affecting vault balances.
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
          {/* Book Selector */}
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-2">
              Select Vault Book
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
              {VAULT_BOOKS.map((b) => (
                <button
                  key={b.type}
                  type="button"
                  disabled={!canMake}
                  onClick={() => handleBookChange(b.type)}
                  className={`text-left p-3 rounded-lg border transition cursor-pointer disabled:opacity-60 ${
                    bookType === b.type
                      ? 'bg-teal-50 dark:bg-teal-950/50 border-teal-500 text-teal-900 dark:text-teal-200'
                      : 'bg-slate-50 dark:bg-slate-950/50 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:border-slate-300'
                  }`}
                >
                  <div className="text-xs font-bold">{b.shortLabel}</div>
                  <div className="text-[11px] opacity-75 mt-0.5 line-clamp-2">{b.description}</div>
                </button>
              ))}
            </div>
          </div>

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
                onChange={(e) => setCategory(e.target.value)}
                className="w-full min-h-[44px] px-3 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus:outline-none focus:ring-2 focus:ring-teal-600"
              >
                {CATEGORIES_BY_DIRECTION[direction].map((c) => (
                  <option key={c} value={c}>
                    {c}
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
                Counterparty / Teller / CIT
              </label>
              <input
                type="text"
                required
                disabled={!canMake}
                value={counterparty}
                onChange={(e) => setCounterparty(e.target.value)}
                placeholder="Teller Counter 01 / CIT Team"
                className="w-full min-h-[44px] px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus:outline-none focus:ring-2 focus:ring-teal-600"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
              Remarks (Optional)
            </label>
            <input
              type="text"
              disabled={!canMake}
              maxLength={400}
              value={remarks}
              onChange={(e) => setRemarks(e.target.value)}
              placeholder="Seal numbers, bag serials, or audit notes..."
              className="w-full min-h-[44px] px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus:outline-none focus:ring-2 focus:ring-teal-600"
            />
          </div>
        </div>

        {/* Value-First Denomination Calculator Matrix */}
        <DenominationMatrixInput
          bookType={bookType}
          counts={counts}
          onChange={setCounts}
          disabled={!canMake}
          onValidationChange={setHasInvalidValues}
        />

        {errorMsg && (
          <div className="p-3.5 rounded-lg bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 text-xs text-rose-800 dark:text-rose-200">
            {errorMsg}
          </div>
        )}

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div>
            <div className="text-xs text-slate-500 dark:text-slate-400">Movement Total</div>
            <div className="text-xl font-bold font-mono tabular-nums text-slate-900 dark:text-white">
              {formatLkr(totalAmount)}
            </div>
          </div>

          <button
            type="submit"
            disabled={!canMake || submitting || hasInvalidValues || totalAmount <= 0}
            className="min-h-[44px] inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg bg-teal-600 hover:bg-teal-500 disabled:opacity-50 text-white text-sm font-semibold transition cursor-pointer whitespace-nowrap"
          >
            <Send className="w-4 h-4" />
            <span>{submitting ? 'Submitting...' : 'Submit to Supervisor'}</span>
          </button>
        </div>
      </form>
    </div>
  );
};
