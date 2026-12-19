import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Download,
  Lock,
  Printer,
} from 'lucide-react';
import {
  BookReconciliationSummary,
  DailyBalanceRecord,
  ExtensionBranchBalance,
  FourBookCounts,
  TellerCashBag,
  VaultBranch,
  VaultMovement,
  VaultUserProfile,
} from '../../types/vault';
import {
  computeTellerCashBagSummary,
  formatFirestoreTimestamp,
  formatLkr,
  formatPieces,
  getDayOfWeekName,
  getMovementBookShortLabel,
} from '../../utils/vaultMath';
import { extractReadableFirebaseError, finalizeAndLockEodRegister } from '../../services/vaultService';
import { generateEodRegisterPdf, triggerEodPdfDownload } from '../../utils/eodRegisterPdf';
import { showIslandSuccess, showIslandWarning } from '../../utils/dynamicIslandBus';
import { ConfirmDialog } from './ConfirmDialog';

interface PrintEodRegisterViewProps {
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
  approvedIssuedBooks: FourBookCounts;
  approvedLodgedBooks: FourBookCounts;
  expectedClosingBooks: FourBookCounts;
  reconciliations: BookReconciliationSummary[];
  movements: VaultMovement[];
  dailyBalance: DailyBalanceRecord | null;
  pendingCount: number;
  unapprovedExtCount?: number;
  onBack: () => void;
}

export const PrintEodRegisterView: React.FC<PrintEodRegisterViewProps> = ({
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
  approvedIssuedBooks,
  approvedLodgedBooks,
  expectedClosingBooks,
  reconciliations,
  movements,
  dailyBalance,
  pendingCount,
  unapprovedExtCount = 0,
  onBack,
}) => {
  const [orientation, setOrientation] = useState<'landscape' | 'portrait'>('landscape');
  const [showZeroDenoms, setShowZeroDenoms] = useState(true);
  const [includeMovements, setIncludeMovements] = useState(true);
  const [lockConfirmOpen, setLockConfirmOpen] = useState(false);
  const [printConfirmOpen, setPrintConfirmOpen] = useState(false);
  const [locking, setLocking] = useState(false);
  const [lockError, setLockError] = useState<string | null>(null);
  const [downloadingPdf, setDownloadingPdf] = useState(false);
  const [printNotice, setPrintNotice] = useState<string | null>(null);

  const printTimestamp = useMemo(
    () =>
      new Date().toLocaleString('en-GB', {
        dateStyle: 'medium',
        timeStyle: 'medium',
      }),
    []
  );
  const dayOfWeek = getDayOfWeekName(selectedDate);

  const grandOpening = reconciliations.reduce((s, r) => s + r.openingTotalLkr, 0);
  const grandIssued = reconciliations.reduce((s, r) => s + r.issuedTotalLkr, 0);
  const grandLodged = reconciliations.reduce((s, r) => s + r.lodgedTotalLkr, 0);
  const grandClosing = reconciliations.reduce((s, r) => s + r.expectedTotalLkr, 0);
  const grandNetMovement = grandLodged - grandIssued;

  const bagSummary = useMemo(
    () => computeTellerCashBagSummary(tellerCashBags, selectedDate),
    [tellerCashBags, selectedDate]
  );
  const hasTellerBagActivity =
    bagSummary.heldClosingLkr > 0 ||
    bagSummary.openingCarriedOverLkr > 0 ||
    bagSummary.lodgedTodayLkr > 0 ||
    bagSummary.issuedTodayLkr > 0 ||
    bagSummary.heldGroups.length > 0 ||
    bagSummary.issuedTodayGroups.length > 0;
  const totalVaultWithBags = grandClosing + bagSummary.heldClosingLkr;

  const isExtensionView = Boolean(activeBranch?.isExtension && activeBranch?.parentBranchCode);
  const authorizedExtTotal = extensionBalances
    .filter((b) => b.status === 'APPROVED')
    .reduce((s, b) => s + (b.totalLkr || 0), 0);
  const ownExtBalance = isExtensionView
    ? extensionBalances.find((b) => b.branchCode === branchCode) || null
    : null;

  const approvedMovements = useMemo(
    () => movements.filter((m) => m.status === 'APPROVED'),
    [movements]
  );

  const hasNegativeClosing = useMemo(
    () => reconciliations.some((book) => book.rows.some((r) => r.expectedCount < 0)),
    [reconciliations]
  );

  const isClosed = dailyBalance?.status === 'CLOSED';
  const canLockEod =
    !isClosed && (user.role === 'MANAGER' || user.role === 'SUPER_ADMIN');
  const registerRef =
    dailyBalance?.verificationHash ||
    `EOD-${branchCode}-${selectedDate.replace(/-/g, '')}`;

  const handleDownloadPdf = async () => {
    setPrintNotice(null);
    setDownloadingPdf(true);
    try {
      const blob = await generateEodRegisterPdf({
        user,
        branchCode,
        branchName,
        activeBranch,
        parentMainBranch,
        extensionBalances,
        bagSummary,
        selectedDate,
        openingSourceLabel,
        reconciliations,
        approvedMovements,
        dailyBalance,
        orientation,
        showZeroDenoms,
        includeMovements,
        printTimestamp,
        registerRef,
      });
      triggerEodPdfDownload(blob, branchCode, selectedDate);
      showIslandSuccess(
        `Saved EOD Register PDF for ${branchCode} (${selectedDate}).`,
        'PDF Ready'
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not generate EOD Register PDF.';
      setPrintNotice(msg);
      showIslandWarning(msg, 'PDF Export Failed');
    } finally {
      setDownloadingPdf(false);
    }
  };

  const handleConfirmPrint = () => {
    setPrintNotice(null);
    setPrintConfirmOpen(false);
    try {
      if (typeof window.print !== 'function') {
        const msg = 'Direct printing is unavailable in this browser window. Click "Download PDF" to save and print the register.';
        setPrintNotice(msg);
        showIslandWarning(msg, 'Print Blocked');
        return;
      }
      window.print();
    } catch {
      const msg = 'This preview window blocks direct printing permissions. Click "Download PDF" to save and print the register.';
      setPrintNotice(msg);
      showIslandWarning(msg, 'Print Blocked');
    }
  };

  const handleConfirmLockEod = async (remarksInput: string) => {
    setLockError(null);
    setLocking(true);
    let detailedError: string | null = null;
    try {
      await finalizeAndLockEodRegister({
        checker: user,
        date: selectedDate,
        openingBooks,
        approvedIssuedBooks,
        approvedLodgedBooks,
        expectedClosingBooks,
        pendingCount,
        remarks: remarksInput,
        onErrorDetail: (msg) => {
          detailedError = msg;
        },
      });
      setLockConfirmOpen(false);
    } catch (err) {
      setLockError(
        detailedError ||
          extractReadableFirebaseError(err, 'Failed to lock EOD register.', 'Lock EOD Register')
      );
      setLockConfirmOpen(false);
    } finally {
      setLocking(false);
    }
  };

  return (
    <div className="space-y-4">
      <style>{`@media print { @page { size: A4 ${orientation}; margin: 10mm; } }`}</style>

      {/* Non-print Control Bar */}
      <div className="no-print bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={onBack}
              className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap shrink-0"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Back</span>
            </button>
            <div className="min-w-0">
              <h2 className="text-sm font-bold text-slate-900 dark:text-white truncate">
                Official EOD Vault Cash Register
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                Cash count equals physical balance · Print-ready A4 register &amp; movement schedule
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800">
              <button
                type="button"
                onClick={() => setOrientation('landscape')}
                className={`px-2.5 py-1 text-xs font-semibold rounded-md cursor-pointer whitespace-nowrap ${
                  orientation === 'landscape'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                A4 Landscape
              </button>
              <button
                type="button"
                onClick={() => setOrientation('portrait')}
                className={`px-2.5 py-1 text-xs font-semibold rounded-md cursor-pointer whitespace-nowrap ${
                  orientation === 'portrait'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                A4 Portrait
              </button>
            </div>

            <button
              type="button"
              onClick={() => setShowZeroDenoms((prev) => !prev)}
              className={`min-h-[38px] px-3 py-1.5 rounded-lg border text-xs font-semibold cursor-pointer whitespace-nowrap transition ${
                showZeroDenoms
                  ? 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-200'
                  : 'border-teal-600 bg-teal-50 dark:bg-teal-950/50 text-teal-800 dark:text-teal-300'
              }`}
            >
              {showZeroDenoms ? 'All Denoms' : 'Active Denoms Only'}
            </button>

            <button
              type="button"
              onClick={() => setIncludeMovements((prev) => !prev)}
              className={`min-h-[38px] px-3 py-1.5 rounded-lg border text-xs font-semibold cursor-pointer whitespace-nowrap transition ${
                includeMovements
                  ? 'border-teal-600 bg-teal-50 dark:bg-teal-950/50 text-teal-800 dark:text-teal-300'
                  : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-200'
              }`}
            >
              {includeMovements ? 'Movements: On' : 'Movements: Off'}
            </button>

            {canLockEod && (
              <button
                type="button"
                disabled={pendingCount > 0 || hasNegativeClosing}
                onClick={() => {
                  setLockError(null);
                  setLockConfirmOpen(true);
                }}
                title={
                  pendingCount > 0
                    ? `Approve or reject ${pendingCount} queued movement(s) before locking EOD`
                    : hasNegativeClosing
                    ? 'Verify negative denomination closing counts before locking EOD'
                    : 'Lock today’s EOD register and carry forward closing balance'
                }
                className="min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg border border-emerald-600 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
              >
                <Lock className="w-3.5 h-3.5" />
                <span>Lock EOD Day</span>
              </button>
            )}

            <button
              type="button"
              disabled={downloadingPdf}
              onClick={() => void handleDownloadPdf()}
              className="min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg border border-indigo-600 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              <span>{downloadingPdf ? 'Preparing PDF...' : 'Download PDF'}</span>
            </button>

            <button
              type="button"
              onClick={() => setPrintConfirmOpen(true)}
              className="min-h-[38px] inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-slate-900 dark:bg-slate-800 hover:bg-slate-800 dark:hover:bg-slate-700 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Print EOD Register</span>
            </button>
          </div>
        </div>

        {!isClosed && pendingCount > 0 && (
          <div className="px-3.5 py-2.5 rounded-lg bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 flex items-center gap-2 text-xs text-amber-800 dark:text-amber-200">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>
              <strong>{pendingCount} movement(s)</strong> are still pending Supervisor recommendation or Manager approval for {selectedDate} and are excluded from Closing Balance until approved.
            </span>
          </div>
        )}

        {!isClosed && !isExtensionView && unapprovedExtCount > 0 && (
          <div className="px-3.5 py-2.5 rounded-lg bg-indigo-50 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-800 flex items-center gap-2 text-xs text-indigo-900 dark:text-indigo-200">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>
              <strong>{unapprovedExtCount} extension branch balance(s)</strong> are awaiting recommendation or authorization and are excluded from the Consolidated Authorized Extensions total until approved.
            </span>
          </div>
        )}

        {!isClosed && hasNegativeClosing && (
          <div className="px-3.5 py-2.5 rounded-lg bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 flex items-center gap-2 text-xs text-rose-800 dark:text-rose-200">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>
              <strong>Negative Expected Denomination Detected:</strong> One or more denominations show a negative closing balance. Verify opening stock or issued movements before locking EOD.
            </span>
          </div>
        )}

        {lockError && (
          <div className="px-3.5 py-2.5 rounded-lg bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-xs text-rose-800 dark:text-rose-200 font-medium">
            {lockError}
          </div>
        )}

        {printNotice && (
          <div className="px-3.5 py-2.5 rounded-lg bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 flex items-center justify-between gap-2 text-xs text-amber-800 dark:text-amber-200 font-medium">
            <span>{printNotice}</span>
            <button
              type="button"
              onClick={() => void handleDownloadPdf()}
              disabled={downloadingPdf}
              className="px-2.5 py-1 rounded-md bg-amber-700 hover:bg-amber-600 text-white text-[11px] font-semibold cursor-pointer shrink-0 whitespace-nowrap"
            >
              Download PDF
            </button>
          </div>
        )}
      </div>

      {/* Printable Official EOD Sheet */}
      <div className="print-only-sheet bg-white text-slate-950 border border-slate-300 rounded-xl p-5 sm:p-7 shadow-xs space-y-5">
        {/* Institutional Header */}
        <div className="border-b-2 border-slate-900 pb-4 flex flex-col sm:flex-row sm:items-start justify-between gap-4">
          <div className="space-y-1.5">
            <div className="text-[11px] font-bold tracking-wider uppercase text-slate-600">
              End-of-Day Treasury &amp; Branch Vault Register
            </div>
            <h1 className="text-xl font-extrabold text-slate-950 tracking-tight">
              Digital Cash Position — Daily Vault Register
            </h1>
            <div className="pt-1 grid grid-cols-2 sm:grid-cols-4 gap-x-6 gap-y-1 text-xs">
              <div>
                <span className="text-slate-500">Branch Code:</span>{' '}
                <strong className="font-mono">{branchCode}</strong>
              </div>
              <div>
                <span className="text-slate-500">Branch Name:</span>{' '}
                <strong>{branchName}</strong>
              </div>
              <div>
                <span className="text-slate-500">Register Date:</span>{' '}
                <strong className="font-mono">{selectedDate}</strong>
              </div>
              <div>
                <span className="text-slate-500">Day:</span>{' '}
                <strong>{dayOfWeek}</strong>
              </div>
            </div>
            {isExtensionView && activeBranch?.parentBranchCode && (
              <div className="text-[11px] font-semibold text-slate-800">
                Extension Branch maintained by Main Branch: <span className="font-mono">{activeBranch.parentBranchCode}</span>
                {parentMainBranch ? ` — ${parentMainBranch.name}` : ''}
                {ownExtBalance ? ` · Declared Extension Balance (${ownExtBalance.status}): ${formatLkr(ownExtBalance.totalLkr)}` : ''}
              </div>
            )}
            <div className="text-[11px] text-slate-600">{openingSourceLabel}</div>
          </div>

          <div className="text-left sm:text-right text-[11px] space-y-1 border border-slate-300 rounded-md p-3 bg-slate-50 shrink-0 min-w-[230px]">
            <div>
              <span className="text-slate-500">Register Status:</span>{' '}
              <strong className={isClosed ? 'text-emerald-800' : 'text-slate-900'}>
                {isClosed ? 'CLOSED & LOCKED' : 'LIVE POSITION (OPEN)'}
              </strong>
            </div>
            <div>
              <span className="text-slate-500">Register Ref:</span>{' '}
              <span className="font-mono font-bold">{registerRef}</span>
            </div>
            <div>
              <span className="text-slate-500">Prepared By:</span>{' '}
              <span>
                {user.fullName} ({user.employeeId})
              </span>
            </div>
            <div>
              <span className="text-slate-500">Printed:</span>{' '}
              <span className="font-mono">{printTimestamp}</span>
            </div>
          </div>
        </div>

        {/* Section 1: Consolidated 4-Book Summary */}
        <div className="print-avoid-break space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-xs font-bold uppercase tracking-wider text-slate-800">
              1. Consolidated Vault Cash Position (LKR)
            </h2>
            <span className="text-[11px] text-slate-600">
              Cash count equals physical vault balance across all four books
            </span>
          </div>

          <div className="border border-slate-400 rounded-md overflow-hidden">
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="border-b border-slate-300 bg-slate-100 text-slate-700">
                  <th className="py-2 px-3 text-left">Vault Book</th>
                  <th className="py-2 px-3 text-right">Opening Balance</th>
                  <th className="py-2 px-3 text-right">Approved Lodged (+)</th>
                  <th className="py-2 px-3 text-right">Approved Issued (-)</th>
                  <th className="py-2 px-3 text-right">Net Movement</th>
                  <th className="py-2 px-3 text-right">Closing / Physical Balance</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 font-mono tabular-nums">
                {reconciliations.map((book) => {
                  const netMove = book.lodgedTotalLkr - book.issuedTotalLkr;
                  return (
                    <tr key={book.bookType}>
                      <td className="py-2 px-3 font-sans font-semibold text-slate-900">
                        {book.label}
                      </td>
                      <td className="py-2 px-3 text-right whitespace-nowrap">
                        {formatLkr(book.openingTotalLkr)}
                      </td>
                      <td className="py-2 px-3 text-right whitespace-nowrap text-emerald-800">
                        {formatLkr(book.lodgedTotalLkr)}
                      </td>
                      <td className="py-2 px-3 text-right whitespace-nowrap text-amber-800">
                        {formatLkr(book.issuedTotalLkr)}
                      </td>
                      <td className="py-2 px-3 text-right whitespace-nowrap">
                        {netMove > 0 ? `+${formatLkr(netMove)}` : formatLkr(netMove)}
                      </td>
                      <td className="py-2 px-3 text-right whitespace-nowrap font-bold text-slate-950">
                        {formatLkr(book.expectedTotalLkr)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr className="border-t-2 border-slate-900 bg-slate-100 font-mono tabular-nums font-extrabold text-slate-950">
                  <td className="py-2.5 px-3 font-sans">Grand Total Vault Cash</td>
                  <td className="py-2.5 px-3 text-right whitespace-nowrap">
                    {formatLkr(grandOpening)}
                  </td>
                  <td className="py-2.5 px-3 text-right whitespace-nowrap">
                    {formatLkr(grandLodged)}
                  </td>
                  <td className="py-2.5 px-3 text-right whitespace-nowrap">
                    {formatLkr(grandIssued)}
                  </td>
                  <td className="py-2.5 px-3 text-right whitespace-nowrap">
                    {grandNetMovement > 0
                      ? `+${formatLkr(grandNetMovement)}`
                      : formatLkr(grandNetMovement)}
                  </td>
                  <td className="py-2.5 px-3 text-right whitespace-nowrap text-sm">
                    {formatLkr(grandClosing)}
                  </td>
                </tr>
                {hasTellerBagActivity && (
                  <>
                    <tr className="border-t border-slate-300 bg-slate-50 font-mono tabular-nums text-slate-900">
                      <td className="py-2 px-3 font-sans font-semibold">
                        Teller Cash Bags Held (Unissued · {bagSummary.heldGroups.length} teller
                        {bagSummary.heldGroups.length === 1 ? '' : 's'})
                      </td>
                      <td className="py-2 px-3 text-right whitespace-nowrap">
                        {formatLkr(bagSummary.openingCarriedOverLkr)}
                      </td>
                      <td className="py-2 px-3 text-right whitespace-nowrap text-emerald-800">
                        {formatLkr(bagSummary.lodgedTodayLkr)}
                      </td>
                      <td className="py-2 px-3 text-right whitespace-nowrap text-amber-800">
                        {formatLkr(bagSummary.issuedTodayLkr)}
                      </td>
                      <td className="py-2 px-3 text-right whitespace-nowrap">
                        {bagSummary.lodgedTodayLkr - bagSummary.issuedTodayLkr > 0
                          ? `+${formatLkr(bagSummary.lodgedTodayLkr - bagSummary.issuedTodayLkr)}`
                          : formatLkr(bagSummary.lodgedTodayLkr - bagSummary.issuedTodayLkr)}
                      </td>
                      <td className="py-2 px-3 text-right whitespace-nowrap font-bold">
                        {formatLkr(bagSummary.heldClosingLkr)}
                      </td>
                    </tr>
                    <tr className="border-t-2 border-slate-900 bg-slate-200/70 font-mono tabular-nums font-extrabold text-slate-950">
                      <td colSpan={5} className="py-2.5 px-3 font-sans">
                        Total Vault Cash (4 Denominated Books + Held Teller Cash Bags)
                      </td>
                      <td className="py-2.5 px-3 text-right whitespace-nowrap text-sm">
                        {formatLkr(totalVaultWithBags)}
                      </td>
                    </tr>
                  </>
                )}
              </tfoot>
            </table>
          </div>

          {dailyBalance?.varianceRemarks && (
            <div className="px-3 py-2 border border-slate-300 rounded bg-slate-50 text-xs">
              <strong>EOD Remarks:</strong> {dailyBalance.varianceRemarks}
            </div>
          )}
        </div>

        {/* Teller Cash Bags Schedule (A-Z by Teller Number) */}
        {hasTellerBagActivity && (
          <div className="print-avoid-break space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-xs font-bold uppercase tracking-wider text-slate-800">
                Teller Cash Bags Schedule (A–Z by Teller Number)
              </h2>
              <span className="text-[11px] text-slate-600">
                Non-denominated teller bags · Unissued bags carry over automatically
              </span>
            </div>

            <div className="border border-slate-400 rounded-md overflow-hidden">
              <table className="w-full text-[10px] border-collapse">
                <thead>
                  <tr className="border-b border-slate-300 bg-slate-100 text-slate-700">
                    <th className="py-1.5 px-2.5 text-left">Teller Number (A–Z)</th>
                    <th className="py-1.5 px-2 text-left">Last Lodge Date</th>
                    <th className="py-1.5 px-2 text-right">Carried Over</th>
                    <th className="py-1.5 px-2 text-right">Lodged Today</th>
                    <th className="py-1.5 px-2 text-left">Status</th>
                    <th className="py-1.5 px-2.5 text-right">Amount Held (LKR)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {bagSummary.heldGroups.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-2.5 px-2.5 text-center text-slate-500">
                        No unissued teller cash bags remaining in vault at closing on {selectedDate}.
                      </td>
                    </tr>
                  ) : (
                    bagSummary.heldGroups.map((group) => (
                      <tr key={group.tellerKey}>
                        <td className="py-1.5 px-2.5 font-mono font-bold whitespace-nowrap">
                          {group.tellerNumber}
                        </td>
                        <td className="py-1.5 px-2 font-mono whitespace-nowrap">
                          {group.lastLodgeDate}
                        </td>
                        <td className="py-1.5 px-2 text-right font-mono tabular-nums whitespace-nowrap">
                          {formatLkr(group.carriedOverAmountLkr)}
                        </td>
                        <td className="py-1.5 px-2 text-right font-mono tabular-nums whitespace-nowrap text-emerald-800">
                          {formatLkr(group.lodgedTodayAmountLkr)}
                        </td>
                        <td className="py-1.5 px-2 whitespace-nowrap font-semibold">
                          HELD (Carry Over)
                        </td>
                        <td className="py-1.5 px-2.5 text-right font-mono tabular-nums font-bold whitespace-nowrap">
                          {formatLkr(group.totalAmountLkr)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
                <tfoot>
                  <tr className="border-t-2 border-slate-900 bg-slate-100 font-mono tabular-nums font-extrabold text-slate-950">
                    <td colSpan={5} className="py-2 px-2.5 font-sans text-right">
                      Total Held Teller Cash Bags Carried Over
                    </td>
                    <td className="py-2 px-2.5 text-right whitespace-nowrap text-xs">
                      {formatLkr(bagSummary.heldClosingLkr)}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>

            {bagSummary.issuedTodayGroups.length > 0 && (
              <div className="px-3 py-2 border border-slate-300 rounded bg-slate-50 text-[10px] text-slate-800">
                <strong>Issued Out From Vault Today ({selectedDate}):</strong>{' '}
                {bagSummary.issuedTodayGroups
                  .map(
                    (g) =>
                      `${g.tellerNumber} (${formatLkr(g.totalAmountLkr)}, Last Lodge ${g.lastLodgeDate})`
                  )
                  .join(' · ')}{' '}
                — <strong>Total Issued: {formatLkr(bagSummary.issuedTodayLkr)}</strong>
              </div>
            )}
          </div>
        )}

        {/* Maintained Extension Branches Balance Schedule (Main Branch Only) */}
        {!isExtensionView && linkedExtensions.length > 0 && (
          <div className="print-avoid-break space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-xs font-bold uppercase tracking-wider text-slate-800">
                Maintained Extension Branches Balance Schedule ({linkedExtensions.length})
              </h2>
              <span className="text-[11px] text-slate-600">
                Authorized extension balances consolidate into the Main Branch total
              </span>
            </div>

            <div className="border border-slate-400 rounded-md overflow-hidden">
              <table className="w-full text-[10px] border-collapse">
                <thead>
                  <tr className="border-b border-slate-300 bg-slate-100 text-slate-700">
                    <th className="py-1.5 px-2.5 text-left">Extension Code &amp; Name</th>
                    <th className="py-1.5 px-2 text-left">Authorization Status</th>
                    <th className="py-1.5 px-2 text-left">Chief Teller / Authorizers</th>
                    <th className="py-1.5 px-2.5 text-right">Submitted Balance (LKR)</th>
                    <th className="py-1.5 px-2.5 text-right">Authorized Total (LKR)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {linkedExtensions.map((ext) => {
                    const extBal = extensionBalances.find((b) => b.branchCode === ext.branchCode);
                    const isAuth = extBal?.status === 'APPROVED';
                    return (
                      <tr key={ext.id}>
                        <td className="py-1.5 px-2.5 font-semibold">
                          <span className="font-mono">{ext.branchCode}</span> — {ext.name}
                        </td>
                        <td className="py-1.5 px-2">
                          {extBal
                            ? extBal.status === 'APPROVED'
                              ? 'AUTHORIZED'
                              : extBal.status === 'RECOMMENDED'
                              ? 'RECOMMENDED (Pending Mgr)'
                              : extBal.status === 'PENDING'
                              ? 'PENDING (Pending Sup)'
                              : 'REJECTED'
                            : 'NOT SUBMITTED'}
                        </td>
                        <td className="py-1.5 px-2 text-[9px] text-slate-600">
                          {extBal ? (
                            <>
                              Teller: {extBal.submittedByName}
                              {extBal.supervisorName ? ` · Sup: ${extBal.supervisorName}` : ''}
                              {extBal.checkerName ? ` · Mgr: ${extBal.checkerName}` : ''}
                            </>
                          ) : (
                            '—'
                          )}
                        </td>
                        <td className="py-1.5 px-2.5 text-right font-mono tabular-nums whitespace-nowrap">
                          {extBal ? formatLkr(extBal.totalLkr) : 'LKR 0.00'}
                        </td>
                        <td className="py-1.5 px-2.5 text-right font-mono tabular-nums font-bold whitespace-nowrap">
                          {isAuth && extBal ? formatLkr(extBal.totalLkr) : 'LKR 0.00'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot>
                  <tr className="border-t border-slate-400 bg-slate-50 font-mono tabular-nums font-bold">
                    <td colSpan={4} className="py-1.5 px-2.5 font-sans text-right">
                      Total Authorized Extension Balances
                    </td>
                    <td className="py-1.5 px-2.5 text-right whitespace-nowrap">
                      {formatLkr(authorizedExtTotal)}
                    </td>
                  </tr>
                  <tr className="border-t-2 border-slate-900 bg-slate-100 font-mono tabular-nums font-extrabold text-slate-950">
                    <td colSpan={4} className="py-2 px-2.5 font-sans text-right">
                      {hasTellerBagActivity
                        ? 'Consolidated Closing Cash (Main Vault Books + Teller Bags + Authorized Extensions)'
                        : 'Consolidated Closing Cash (Main Branch + Authorized Extensions)'}
                    </td>
                    <td className="py-2 px-2.5 text-right whitespace-nowrap text-xs">
                      {formatLkr(totalVaultWithBags + authorizedExtTotal)}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>
        )}

        {/* Section 2: Denomination Breakdown by Book */}
        <div className="space-y-2">
          <h2 className="text-xs font-bold uppercase tracking-wider text-slate-800">
            2. Denomination Breakdown by Book
          </h2>

          <div
            className={`grid gap-4 ${
              orientation === 'landscape' ? 'grid-cols-1 md:grid-cols-2' : 'grid-cols-1'
            }`}
          >
            {reconciliations.map((book) => {
              const visibleRows = showZeroDenoms
                ? book.rows
                : book.rows.filter(
                    (r) =>
                      r.openingCount !== 0 ||
                      r.lodgedCount !== 0 ||
                      r.issuedCount !== 0 ||
                      r.expectedCount !== 0
                  );

              return (
                <div
                  key={book.bookType}
                  className="print-avoid-break border border-slate-400 rounded-md overflow-hidden"
                >
                  <div className="px-3 py-2 bg-slate-100 border-b border-slate-400 flex items-center justify-between gap-2 text-xs font-bold">
                    <span className="truncate">{book.label}</span>
                    <span className="font-mono tabular-nums shrink-0">
                      Closing: {formatLkr(book.expectedTotalLkr)}
                    </span>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-[10px] border-collapse">
                      <thead>
                        <tr className="border-b border-slate-300 bg-slate-50 text-slate-700">
                          <th className="py-1.5 px-2.5 text-left">Denom</th>
                          <th className="py-1.5 px-2 text-right">Opening</th>
                          <th className="py-1.5 px-2 text-right">Lodged (+)</th>
                          <th className="py-1.5 px-2 text-right">Issued (-)</th>
                          <th className="py-1.5 px-2.5 text-right">Closing Balance</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 font-mono tabular-nums">
                        {visibleRows.length === 0 ? (
                          <tr>
                            <td colSpan={5} className="py-3 px-2.5 text-center font-sans text-slate-500">
                              No denomination balances or activity recorded for this book.
                            </td>
                          </tr>
                        ) : (
                          visibleRows.map((r) => (
                            <tr key={r.denomination}>
                              <td className="py-1 px-2.5 font-semibold whitespace-nowrap">
                                Rs. {r.denomination.toLocaleString('en-US')}
                              </td>
                              <td className="py-1 px-2 text-right whitespace-nowrap">
                                <div>{formatPieces(r.openingCount)}</div>
                                <div className="text-[9px] text-slate-500">
                                  {formatLkr(r.openingLkr, false)}
                                </div>
                              </td>
                              <td className="py-1 px-2 text-right whitespace-nowrap">
                                <div>{formatPieces(r.lodgedCount)}</div>
                                <div className="text-[9px] text-slate-500">
                                  {formatLkr(r.lodgedLkr, false)}
                                </div>
                              </td>
                              <td className="py-1 px-2 text-right whitespace-nowrap">
                                <div>{formatPieces(r.issuedCount)}</div>
                                <div className="text-[9px] text-slate-500">
                                  {formatLkr(r.issuedLkr, false)}
                                </div>
                              </td>
                              <td className="py-1 px-2.5 text-right font-semibold whitespace-nowrap">
                                <div>{formatPieces(r.expectedCount)}</div>
                                <div className="text-[9px] text-slate-700">
                                  {formatLkr(r.expectedLkr, false)}
                                </div>
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                      <tfoot>
                        <tr className="border-t border-slate-400 bg-slate-100 font-mono tabular-nums font-bold">
                          <td className="py-1.5 px-2.5">Total</td>
                          <td className="py-1.5 px-2 text-right whitespace-nowrap">
                            {formatLkr(book.openingTotalLkr, false)}
                          </td>
                          <td className="py-1.5 px-2 text-right whitespace-nowrap">
                            {formatLkr(book.lodgedTotalLkr, false)}
                          </td>
                          <td className="py-1.5 px-2 text-right whitespace-nowrap">
                            {formatLkr(book.issuedTotalLkr, false)}
                          </td>
                          <td className="py-1.5 px-2.5 text-right whitespace-nowrap">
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
        </div>

        {/* Section 3: Approved Vault Movements Schedule */}
        {includeMovements && (
          <div className="print-avoid-break space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-xs font-bold uppercase tracking-wider text-slate-800">
                3. Approved Vault Cash Movements Schedule ({approvedMovements.length})
              </h2>
              {pendingCount > 0 && (
                <span className="text-[10px] text-amber-800 font-medium">
                  {pendingCount} pending/recommended movement(s) excluded until Manager approval
                </span>
              )}
            </div>

            <div className="border border-slate-400 rounded-md overflow-hidden">
              <table className="w-full text-[10px] border-collapse">
                <thead>
                  <tr className="border-b border-slate-300 bg-slate-100 text-slate-700">
                    <th className="py-1.5 px-2.5 text-left">Ref No</th>
                    <th className="py-1.5 px-2 text-left">Book</th>
                    <th className="py-1.5 px-2 text-left">Direction</th>
                    <th className="py-1.5 px-2 text-left">Category &amp; Teller Number</th>
                    <th className="py-1.5 px-2 text-left">Dual-Control Sign-Off</th>
                    <th className="py-1.5 px-2.5 text-right">Amount (LKR)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {approvedMovements.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-3 px-2.5 text-center text-slate-500">
                        No approved cash movements recorded on {selectedDate}.
                      </td>
                    </tr>
                  ) : (
                    approvedMovements.map((m) => (
                      <tr key={m.id}>
                        <td className="py-1.5 px-2.5 font-mono font-semibold whitespace-nowrap">
                          {m.referenceNo}
                        </td>
                        <td className="py-1.5 px-2 whitespace-nowrap">
                          {getMovementBookShortLabel(m)}
                        </td>
                        <td className="py-1.5 px-2 font-semibold whitespace-nowrap">
                          {m.direction}
                        </td>
                        <td className="py-1.5 px-2">
                          <span className="font-semibold">{m.category}</span> — {m.counterparty}
                        </td>
                        <td className="py-1.5 px-2 text-[9px] text-slate-600">
                          Teller: {m.makerName}
                          {m.supervisorName ? ` · Sup: ${m.supervisorName}` : ''}
                          {m.checkerName ? ` · Mgr: ${m.checkerName}` : ''}
                        </td>
                        <td className="py-1.5 px-2.5 text-right font-mono tabular-nums font-bold whitespace-nowrap">
                          {formatLkr(m.totalAmount)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* Section 4: Dual-Custody Certification & Sign-Off Footer */}
        <div className="print-avoid-break border-t-2 border-slate-900 pt-4 grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
          <div className="border border-slate-300 rounded-md p-3.5 space-y-3">
            <div className="font-bold text-slate-900">1. Prepared By (Vault Officer)</div>
            <div className="text-[11px] space-y-0.5 text-slate-700">
              <div>
                <strong>Staff:</strong> {user.fullName} ({user.employeeId})
              </div>
              <div>
                <strong>Generated:</strong>{' '}
                <span className="font-mono">{printTimestamp}</span>
              </div>
            </div>
            <div className="pt-6 border-b border-slate-500" />
            <div className="flex justify-between text-[10px] text-slate-600">
              <span>Officer Signature</span>
              <span>Date / Time</span>
            </div>
          </div>

          <div className="border border-slate-300 rounded-md p-3.5 space-y-3">
            <div className="font-bold text-slate-900">2. Custodian Verification (Supervisor)</div>
            <div className="text-[11px] space-y-0.5 text-slate-700">
              <div>
                <strong>Digital Stamp:</strong>{' '}
                {dailyBalance?.supervisorName
                  ? `${dailyBalance.supervisorName} (${dailyBalance.supervisorEmployeeId})`
                  : 'Physical Custodian Sign-Off'}
              </div>
              <div>
                <strong>Timestamp:</strong>{' '}
                <span className="font-mono">
                  {dailyBalance?.recommendedAt
                    ? formatFirestoreTimestamp(dailyBalance.recommendedAt)
                    : '____________________'}
                </span>
              </div>
            </div>
            <div className="pt-6 border-b border-slate-500" />
            <div className="flex justify-between text-[10px] text-slate-600">
              <span>Supervisor Signature</span>
              <span>Date / Time</span>
            </div>
          </div>

          <div className="border border-slate-300 rounded-md p-3.5 space-y-3">
            <div className="font-bold text-slate-900">
              3. Approved &amp; Vault Seal (Branch Manager)
            </div>
            <div className="text-[11px] space-y-0.5 text-slate-700">
              <div>
                <strong>Digital Stamp:</strong>{' '}
                {dailyBalance?.checkerName
                  ? `${dailyBalance.checkerName} (${dailyBalance.checkerEmployeeId})`
                  : 'Pending EOD Lock / Manual Sign-Off'}
              </div>
              <div>
                <strong>Timestamp:</strong>{' '}
                <span className="font-mono">
                  {dailyBalance?.closedAt
                    ? formatFirestoreTimestamp(dailyBalance.closedAt)
                    : '____________________'}
                </span>
              </div>
              {isClosed && dailyBalance?.verificationHash && (
                <div>
                  <strong>Vault Seal Hash:</strong>{' '}
                  <span className="font-mono break-all">{dailyBalance.verificationHash}</span>
                </div>
              )}
            </div>
            <div className="pt-6 border-b border-slate-500" />
            <div className="flex justify-between text-[10px] text-slate-600">
              <span>Manager Signature</span>
              <span>Branch Vault Seal</span>
            </div>
          </div>
        </div>
      </div>

      <ConfirmDialog
        open={lockConfirmOpen}
        title="Finalize & Lock EOD Register"
        description={`Lock all vault movements for ${branchCode} on ${selectedDate} and carry forward closing balances to the next business day?`}
        confirmLabel="Confirm & Lock EOD"
        tone="emerald"
        details={[
          { label: 'Branch', value: `${branchCode} — ${branchName}` },
          { label: 'Register Date', value: selectedDate },
          { label: '4-Book Closing', value: formatLkr(grandClosing) },
          ...(bagSummary.heldClosingLkr > 0
            ? [
                { label: 'Held Teller Cash Bags', value: formatLkr(bagSummary.heldClosingLkr) },
                { label: 'Total Vault Cash', value: formatLkr(totalVaultWithBags) },
              ]
            : []),
        ]}
        inputLabel="EOD Remarks / Vault Seal Reference (Optional)"
        inputPlaceholder="Optional EOD remarks or vault seal reference..."
        inputRequired={false}
        busy={locking}
        onCancel={() => {
          if (!locking) setLockConfirmOpen(false);
        }}
        onConfirm={handleConfirmLockEod}
      />

      <ConfirmDialog
        open={printConfirmOpen}
        title="Print EOD Vault Register"
        description="Open the browser print dialog for this Official EOD Vault Cash Register?"
        confirmLabel="Print Register"
        tone="primary"
        details={[
          { label: 'Branch', value: `${branchCode} — ${branchName}` },
          { label: 'Register Date', value: selectedDate },
          {
            label: 'Page Orientation',
            value: orientation === 'landscape' ? 'A4 Landscape' : 'A4 Portrait',
          },
          { label: 'Register Status', value: isClosed ? 'CLOSED & LOCKED' : 'LIVE POSITION (OPEN)' },
        ]}
        onCancel={() => setPrintConfirmOpen(false)}
        onConfirm={handleConfirmPrint}
      />
    </div>
  );
};
