import React, { useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  CheckCircle2,
  Clock,
  Lock,
  Plus,
  Printer,
  Settings2,
  ThumbsUp,
  XCircle,
} from 'lucide-react';
import {
  BookReconciliationSummary,
  DailyBalanceRecord,
  FourBookCounts,
  VaultBookType,
  VaultMovement,
  VaultUserProfile,
} from '../../types/vault';
import {
  calculateBookTotalLkr,
  calculateFourBooksTotalLkr,
  createEmptyFourBookCounts,
  formatLkr,
  formatPieces,
  getBookMeta,
  normalizeFourBookCounts,
  VAULT_BOOKS,
} from '../../utils/vaultMath';
import { DenominationMatrixInput } from './DenominationMatrixInput';
import { saveBranchOpeningBalance } from '../../services/vaultService';

interface CashPositionOverviewProps {
  user: VaultUserProfile;
  branchCode: string;
  branchName: string;
  selectedDate: string;
  openingSourceLabel: string;
  openingBooks: FourBookCounts;
  reconciliations: BookReconciliationSummary[];
  movements: VaultMovement[];
  dailyBalance: DailyBalanceRecord | null;
  onNavigate: (tab: 'movements' | 'approvals' | 'eod' | 'print') => void;
  onOpeningSaved: () => void;
}

export const CashPositionOverview: React.FC<CashPositionOverviewProps> = ({
  user,
  branchCode,
  branchName,
  selectedDate,
  openingSourceLabel,
  openingBooks,
  reconciliations,
  movements,
  dailyBalance,
  onNavigate,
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

  const grandOpening = reconciliations.reduce((s, r) => s + r.openingTotalLkr, 0);
  const grandIssued = reconciliations.reduce((s, r) => s + r.issuedTotalLkr, 0);
  const grandLodged = reconciliations.reduce((s, r) => s + r.lodgedTotalLkr, 0);
  const grandExpected = reconciliations.reduce((s, r) => s + r.expectedTotalLkr, 0);
  const grandPhysical = reconciliations.reduce((s, r) => s + r.physicalTotalLkr, 0);
  const grandVariance = grandPhysical - grandExpected;

  const pendingCount = movements.filter((m) => m.status === 'PENDING').length;
  const recommendedCount = movements.filter((m) => m.status === 'RECOMMENDED').length;
  const isClosed = dailyBalance?.status === 'CLOSED';
  const hasSavedCount = Boolean(dailyBalance?.countedByUid);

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
  const reviewableCount =
    user.role === 'SUPERVISOR'
      ? pendingCount
      : user.role === 'MANAGER'
      ? recommendedCount
      : user.role === 'SUPER_ADMIN'
      ? pendingCount + recommendedCount
      : 0;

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
            <span aria-hidden="true">·</span>
            <span className="font-mono">{selectedDate}</span>
            <span aria-hidden="true">·</span>
            <span
              className={`font-semibold ${
                isClosed
                  ? 'text-slate-900 dark:text-white'
                  : dailyBalance?.status === 'RECOMMENDED'
                  ? 'text-indigo-600 dark:text-indigo-400'
                  : dailyBalance?.status === 'COUNT_SUBMITTED'
                  ? 'text-amber-600 dark:text-amber-400'
                  : 'text-emerald-600 dark:text-emerald-400'
              }`}
            >
              {isClosed
                ? 'Day Closed & Locked'
                : dailyBalance?.status === 'RECOMMENDED'
                ? 'EOD Count Recommended · Awaiting Manager Lock'
                : dailyBalance?.status === 'COUNT_SUBMITTED'
                ? 'Physical Count Awaiting Supervisor Recommendation'
                : 'Vault Day Open'}
            </span>
          </div>
          <h2 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-white">
            Consolidated Vault Cash Position
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">{openingSourceLabel}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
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
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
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
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Expected Closing</div>
          <div className="mt-1.5 text-lg font-bold font-mono tabular-nums text-slate-900 dark:text-white">
            {formatLkr(grandExpected)}
          </div>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            {hasSavedCount ? 'Physical Count / Var' : 'Physical Count'}
          </div>
          <div className="mt-1.5 text-lg font-bold font-mono tabular-nums text-slate-900 dark:text-white">
            {hasSavedCount ? formatLkr(grandPhysical) : 'Pending Count'}
          </div>
          {hasSavedCount && (
            <div
              className={`text-xs font-mono tabular-nums font-semibold mt-0.5 ${
                grandVariance === 0
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-rose-600 dark:text-rose-400'
              }`}
            >
              Var: {grandVariance > 0 ? `+${formatLkr(grandVariance)}` : formatLkr(grandVariance)}
            </div>
          )}
        </div>
      </div>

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
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">Expected Closing</div>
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
                      <th className="py-2.5 px-2 text-right">Lodged</th>
                      <th className="py-2.5 px-2 text-right">Issued</th>
                      <th className="py-2.5 px-2 text-right">Expected</th>
                      <th className="py-2.5 px-3 text-right">Physical / Var</th>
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
                        <td className="py-2 px-2 text-right font-mono tabular-nums whitespace-nowrap">
                          <div className="font-semibold text-slate-900 dark:text-white">
                            {formatPieces(row.expectedCount)}
                          </div>
                          <div className="text-[10px] text-slate-500">{formatLkr(row.expectedLkr, false)}</div>
                        </td>
                        <td className="py-2 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                          {hasSavedCount ? (
                            <>
                              <div className="font-semibold text-slate-900 dark:text-white">
                                {formatPieces(row.physicalCount)}
                              </div>
                              <div
                                className={`text-[10px] font-semibold ${
                                  row.varianceCount === 0
                                    ? 'text-emerald-600 dark:text-emerald-400'
                                    : 'text-rose-600 dark:text-rose-400'
                                }`}
                              >
                                {row.varianceCount > 0 ? `+${row.varianceCount}` : row.varianceCount} (
                                {formatLkr(row.varianceLkr, false)})
                              </div>
                            </>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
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
                      <td className="py-2.5 px-2 text-right text-slate-900 dark:text-white whitespace-nowrap">
                        {formatLkr(book.expectedTotalLkr, false)}
                      </td>
                      <td className="py-2.5 px-3 text-right whitespace-nowrap">
                        {hasSavedCount ? (
                          <span
                            className={
                              book.varianceTotalLkr === 0
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : 'text-rose-600 dark:text-rose-400'
                            }
                          >
                            {formatLkr(book.physicalTotalLkr, false)}
                          </span>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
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
                  <th className="py-2.5 px-3">Counterparty</th>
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
                      {getBookMeta(m.bookType).shortLabel}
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
    </div>
  );
};
