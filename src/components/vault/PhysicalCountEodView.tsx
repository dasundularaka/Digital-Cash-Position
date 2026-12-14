import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  CopyCheck,
  Lock,
  Printer,
  Save,
  Send,
  ThumbsUp,
} from 'lucide-react';
import {
  BookReconciliationSummary,
  CoinPackConfigMap,
  DailyBalanceRecord,
  FourBookCounts,
  VaultBookType,
  VaultUserProfile,
} from '../../types/vault';
import {
  calculateFourBooksTotalLkr,
  computeBookReconciliation,
  createEmptyFourBookCounts,
  DEFAULT_COIN_PACK_CONFIG,
  formatFirestoreTimestamp,
  formatLkr,
  normalizeFourBookCounts,
  VAULT_BOOKS,
} from '../../utils/vaultMath';
import { DenominationMatrixInput } from './DenominationMatrixInput';
import {
  isActorSuperAdmin,
  recommendEodCount,
  savePhysicalVaultCount,
  verifyAndCloseEod,
} from '../../services/vaultService';

interface PhysicalCountEodViewProps {
  user: VaultUserProfile;
  selectedDate: string;
  openingBooks: FourBookCounts;
  approvedIssuedBooks: FourBookCounts;
  approvedLodgedBooks: FourBookCounts;
  expectedClosingBooks: FourBookCounts;
  dailyBalance: DailyBalanceRecord | null;
  pendingCount: number;
  onOpenPrintView: () => void;
}

export const PhysicalCountEodView: React.FC<PhysicalCountEodViewProps> = ({
  user,
  selectedDate,
  openingBooks,
  approvedIssuedBooks,
  approvedLodgedBooks,
  expectedClosingBooks,
  dailyBalance,
  pendingCount,
  onOpenPrintView,
}) => {
  const [activeBook, setActiveBook] = useState<VaultBookType>('RUNNING_CASH');
  const [physicalBooks, setPhysicalBooks] = useState<FourBookCounts>(() =>
    dailyBalance?.physicalCountBooks
      ? normalizeFourBookCounts(dailyBalance.physicalCountBooks)
      : createEmptyFourBookCounts()
  );
  const [varianceRemarks, setVarianceRemarks] = useState<string>(
    dailyBalance?.varianceRemarks || ''
  );
  const [coinPackConfig, setCoinPackConfig] = useState<CoinPackConfigMap>(
    DEFAULT_COIN_PACK_CONFIG
  );
  const [saving, setSaving] = useState(false);
  const [recommending, setRecommending] = useState(false);
  const [locking, setLocking] = useState(false);
  const [hasInvalidValues, setHasInvalidValues] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (dailyBalance?.physicalCountBooks) {
      setPhysicalBooks(normalizeFourBookCounts(dailyBalance.physicalCountBooks));
    } else {
      setPhysicalBooks(createEmptyFourBookCounts());
    }
    setVarianceRemarks(dailyBalance?.varianceRemarks || '');
  }, [dailyBalance?.id, dailyBalance?.updatedAt]);

  const actorIsSuperAdmin = isActorSuperAdmin(user);
  const isClosed = dailyBalance?.status === 'CLOSED';
  const isCountSubmitted = dailyBalance?.status === 'COUNT_SUBMITTED';
  const isRecommended = dailyBalance?.status === 'RECOMMENDED';

  const canEditCount =
    (user.role === 'SUPER_ADMIN' || (user.role === 'USER' && !isRecommended)) && !isClosed;

  const isSupervisorRole = user.role === 'SUPERVISOR' || user.role === 'SUPER_ADMIN';
  const canSupervisorRecommend =
    isSupervisorRole &&
    isCountSubmitted &&
    pendingCount === 0 &&
    Boolean(dailyBalance?.countedByUid) &&
    (actorIsSuperAdmin || dailyBalance?.countedByUid !== user.uid);

  const isManagerRole = user.role === 'MANAGER' || user.role === 'SUPER_ADMIN';
  const canManagerApproveLock =
    isManagerRole &&
    isRecommended &&
    pendingCount === 0 &&
    Boolean(dailyBalance?.countedByUid) &&
    Boolean(dailyBalance?.supervisorUid) &&
    (actorIsSuperAdmin ||
      (dailyBalance?.countedByUid !== user.uid && dailyBalance?.supervisorUid !== user.uid));

  const bookSummaries: BookReconciliationSummary[] = VAULT_BOOKS.map((b) =>
    computeBookReconciliation(
      b.type,
      openingBooks,
      approvedIssuedBooks,
      approvedLodgedBooks,
      physicalBooks
    )
  );

  const totalExpectedLkr = calculateFourBooksTotalLkr(expectedClosingBooks);
  const totalPhysicalLkr = calculateFourBooksTotalLkr(physicalBooks);
  const totalVarianceLkr = totalPhysicalLkr - totalExpectedLkr;

  const handleCopyExpected = () => {
    setPhysicalBooks(normalizeFourBookCounts(expectedClosingBooks));
  };

  const handleSaveCount = async (submitForSignoff: boolean) => {
    setErrorMsg(null);
    if (hasInvalidValues) {
      setErrorMsg('Each entered LKR value must be an exact multiple of its denomination.');
      return;
    }
    if (submitForSignoff && totalVarianceLkr !== 0 && varianceRemarks.trim().length < 3) {
      setErrorMsg(
        'A variance exists between Expected Closing and Physical Count. Please enter a Variance Explanation before submitting.'
      );
      return;
    }

    setSaving(true);
    try {
      await savePhysicalVaultCount({
        actor: user,
        date: selectedDate,
        openingBooks,
        approvedIssuedBooks,
        approvedLodgedBooks,
        expectedClosingBooks,
        physicalCountBooks: physicalBooks,
        varianceRemarks,
        submitForSignoff,
        existingRecord: dailyBalance,
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save physical count.');
    } finally {
      setSaving(false);
    }
  };

  const handleRecommendEod = async () => {
    setErrorMsg(null);
    if (!dailyBalance) return;
    setRecommending(true);
    try {
      await recommendEodCount({
        supervisor: user,
        balance: dailyBalance,
        pendingCount,
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not recommend EOD register.');
    } finally {
      setRecommending(false);
    }
  };

  const handleVerifyAndLock = async () => {
    setErrorMsg(null);
    if (!dailyBalance) return;
    setLocking(true);
    try {
      await verifyAndCloseEod({
        checker: user,
        balance: dailyBalance,
        pendingCount,
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not lock EOD register.');
    } finally {
      setLocking(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <div className="text-xs font-mono text-slate-500 dark:text-slate-400">
            {user.branchCode} · {selectedDate}
          </div>
          <h2 className="text-lg font-bold text-slate-900 dark:text-white mt-0.5">
            Physical Vault Count &amp; End-of-Day Balancing
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Step 1: User counts &amp; submits · Step 2: Supervisor recommends · Step 3: Manager
            approves &amp; locks the EOD register.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {canEditCount && (
            <button
              type="button"
              onClick={handleCopyExpected}
              className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 transition cursor-pointer whitespace-nowrap"
            >
              <CopyCheck className="w-3.5 h-3.5" />
              <span>Match Expected Counts</span>
            </button>
          )}
          <button
            type="button"
            onClick={onOpenPrintView}
            className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-900 dark:bg-slate-800 hover:bg-slate-800 text-white text-xs font-semibold transition cursor-pointer whitespace-nowrap"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>Open Print Register</span>
          </button>
        </div>
      </div>

      {/* Closed Lock Status */}
      {isClosed && dailyBalance && (
        <div className="bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 rounded-xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <Lock className="w-5 h-5 text-emerald-700 dark:text-emerald-400 mt-0.5 shrink-0" />
            <div className="text-xs space-y-1">
              <div className="font-bold text-emerald-900 dark:text-emerald-200 text-sm">
                EOD Register Approved &amp; Locked
              </div>
              <div className="text-emerald-800 dark:text-emerald-300">
                Counted by <strong>{dailyBalance.countedByName}</strong> (
                {dailyBalance.countedByEmployeeId})
                {dailyBalance.supervisorName ? (
                  <>
                    {' '}
                    · Recommended by <strong>{dailyBalance.supervisorName}</strong> (
                    {dailyBalance.supervisorEmployeeId})
                  </>
                ) : null}{' '}
                · Approved by <strong>{dailyBalance.checkerName}</strong> (
                {dailyBalance.checkerEmployeeId}) at{' '}
                {formatFirestoreTimestamp(dailyBalance.closedAt)}
              </div>
              {dailyBalance.verificationHash && (
                <div className="font-mono text-[11px] text-emerald-700 dark:text-emerald-400">
                  Verification ID: {dailyBalance.verificationHash}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Pending Movement Guard */}
      {!isClosed && pendingCount > 0 && (
        <div className="p-3.5 rounded-lg bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 flex items-center gap-2.5 text-xs text-amber-800 dark:text-amber-200">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>
            <strong>{pendingCount} movement(s)</strong> are still awaiting recommendation or Manager
            approval for {selectedDate}. Complete all queued movements before EOD recommendation/lock.
          </span>
        </div>
      )}

      {/* 4-Book Totals Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        {bookSummaries.map((s) => (
          <button
            key={s.bookType}
            type="button"
            onClick={() => setActiveBook(s.bookType)}
            className={`text-left p-4 rounded-xl border transition cursor-pointer ${
              activeBook === s.bookType
                ? 'bg-teal-50/70 dark:bg-teal-950/30 border-teal-500'
                : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-slate-300'
            }`}
          >
            <div className="text-xs font-bold text-slate-900 dark:text-white">{s.label}</div>
            <div className="mt-2 space-y-1 text-xs font-mono tabular-nums">
              <div className="flex justify-between text-slate-500 dark:text-slate-400">
                <span>Expected:</span>
                <span>{formatLkr(s.expectedTotalLkr, false)}</span>
              </div>
              <div className="flex justify-between text-slate-900 dark:text-white font-semibold">
                <span>Physical:</span>
                <span>{formatLkr(s.physicalTotalLkr, false)}</span>
              </div>
              <div
                className={`flex justify-between font-bold ${
                  s.varianceTotalLkr === 0
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-rose-600 dark:text-rose-400'
                }`}
              >
                <span>Variance:</span>
                <span>
                  {s.varianceTotalLkr > 0
                    ? `+${formatLkr(s.varianceTotalLkr, false)}`
                    : formatLkr(s.varianceTotalLkr, false)}
                </span>
              </div>
            </div>
          </button>
        ))}
      </div>

      {/* Active Book Denomination Value Entry */}
      <DenominationMatrixInput
        bookType={activeBook}
        counts={physicalBooks[activeBook]}
        expectedCounts={expectedClosingBooks[activeBook]}
        disabled={!canEditCount}
        coinPackConfig={coinPackConfig}
        onCoinPackConfigChange={setCoinPackConfig}
        onValidationChange={setHasInvalidValues}
        onChange={(nextCounts) =>
          setPhysicalBooks((prev) => ({
            ...prev,
            [activeBook]: nextCounts,
          }))
        }
      />

      {/* Grand Variance & Sign-off Box */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-5 space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pb-4 border-b border-slate-200 dark:border-slate-800">
          <div>
            <div className="text-xs text-slate-500 dark:text-slate-400">Grand Expected Closing</div>
            <div className="text-lg font-bold font-mono tabular-nums text-slate-900 dark:text-white mt-0.5">
              {formatLkr(totalExpectedLkr)}
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-500 dark:text-slate-400">Grand Physical Count</div>
            <div className="text-lg font-bold font-mono tabular-nums text-slate-900 dark:text-white mt-0.5">
              {formatLkr(totalPhysicalLkr)}
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-500 dark:text-slate-400">Net Vault Variance</div>
            <div
              className={`text-lg font-bold font-mono tabular-nums mt-0.5 ${
                totalVarianceLkr === 0
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-rose-600 dark:text-rose-400'
              }`}
            >
              {totalVarianceLkr > 0
                ? `+${formatLkr(totalVarianceLkr)} (Excess)`
                : totalVarianceLkr < 0
                ? `${formatLkr(totalVarianceLkr)} (Shortage)`
                : `${formatLkr(0)} (Balanced)`}
            </div>
          </div>
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
            Variance Explanation / EOD Remarks{' '}
            {totalVarianceLkr !== 0 && (
              <span className="text-rose-600">*Required for non-zero variance</span>
            )}
          </label>
          <textarea
            rows={2}
            disabled={!canEditCount}
            value={varianceRemarks}
            onChange={(e) => setVarianceRemarks(e.target.value)}
            placeholder="Document any cash shortage/excess details, vault seal numbers, or EOD notes..."
            className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 disabled:bg-slate-100 dark:disabled:bg-slate-800/60 focus:outline-none focus:ring-2 focus:ring-teal-600"
          />
        </div>

        {errorMsg && (
          <div className="p-3 rounded-lg bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 text-xs text-rose-800 dark:text-rose-200">
            {errorMsg}
          </div>
        )}

        {/* Role-specific Actions */}
        {!isClosed && (
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2">
            <div className="text-xs text-slate-500 dark:text-slate-400 space-y-0.5">
              {dailyBalance?.countedByName ? (
                <div>
                  Counted by <strong>{dailyBalance.countedByName}</strong> (
                  {dailyBalance.countedByEmployeeId}) ·{' '}
                  {formatFirestoreTimestamp(dailyBalance.countedAt)}
                </div>
              ) : (
                <div>No physical count saved yet for {selectedDate}.</div>
              )}
              {dailyBalance?.supervisorName && (
                <div className="text-indigo-600 dark:text-indigo-400 font-medium">
                  Recommended by <strong>{dailyBalance.supervisorName}</strong> (
                  {dailyBalance.supervisorEmployeeId}) ·{' '}
                  {formatFirestoreTimestamp(dailyBalance.recommendedAt)}
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              {canEditCount && (
                <>
                  <button
                    type="button"
                    disabled={saving || hasInvalidValues}
                    onClick={() => handleSaveCount(false)}
                    className="min-h-[42px] inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer whitespace-nowrap"
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>{saving ? 'Saving...' : 'Save Draft Count'}</span>
                  </button>
                  <button
                    type="button"
                    disabled={saving || hasInvalidValues}
                    onClick={() => handleSaveCount(true)}
                    className="min-h-[42px] inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-teal-600 hover:bg-teal-500 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>{saving ? 'Submitting...' : 'Submit Count to Supervisor'}</span>
                  </button>
                </>
              )}

              {isSupervisorRole && (
                <button
                  type="button"
                  disabled={!canSupervisorRecommend || recommending}
                  onClick={handleRecommendEod}
                  className="min-h-[42px] inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
                >
                  <ThumbsUp className="w-3.5 h-3.5" />
                  <span>
                    {recommending
                      ? 'Recommending...'
                      : isRecommended
                      ? 'Recommended to Manager'
                      : !isCountSubmitted
                      ? 'Awaiting User Count Submission'
                      : 'Recommend EOD Count'}
                  </span>
                </button>
              )}

              {isManagerRole && (
                <button
                  type="button"
                  disabled={!canManagerApproveLock || locking}
                  onClick={handleVerifyAndLock}
                  className="min-h-[42px] inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-slate-900 dark:bg-emerald-600 hover:bg-slate-800 dark:hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>
                    {locking
                      ? 'Locking EOD...'
                      : !isRecommended
                      ? 'Awaiting Supervisor Recommendation'
                      : 'Approve & Lock EOD Register'}
                  </span>
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
