import React, { useState } from 'react';
import { ArrowLeft, Printer } from 'lucide-react';
import {
  BookReconciliationSummary,
  DailyBalanceRecord,
  VaultUserProfile,
} from '../../types/vault';
import {
  formatFirestoreTimestamp,
  formatLkr,
  formatPieces,
  getDayOfWeekName,
} from '../../utils/vaultMath';

interface PrintEodRegisterViewProps {
  user: VaultUserProfile;
  branchCode: string;
  branchName: string;
  selectedDate: string;
  reconciliations: BookReconciliationSummary[];
  dailyBalance: DailyBalanceRecord | null;
  onBack: () => void;
}

export const PrintEodRegisterView: React.FC<PrintEodRegisterViewProps> = ({
  branchCode,
  branchName,
  selectedDate,
  reconciliations,
  dailyBalance,
  onBack,
}) => {
  const [orientation, setOrientation] = useState<'landscape' | 'portrait'>('landscape');
  const printTimestamp = new Date().toLocaleString('en-GB', {
    dateStyle: 'medium',
    timeStyle: 'medium',
  });
  const dayOfWeek = getDayOfWeekName(selectedDate);

  const grandOpening = reconciliations.reduce((s, r) => s + r.openingTotalLkr, 0);
  const grandIssued = reconciliations.reduce((s, r) => s + r.issuedTotalLkr, 0);
  const grandLodged = reconciliations.reduce((s, r) => s + r.lodgedTotalLkr, 0);
  const grandExpected = reconciliations.reduce((s, r) => s + r.expectedTotalLkr, 0);
  const grandPhysical = reconciliations.reduce((s, r) => s + r.physicalTotalLkr, 0);
  const grandVariance = grandPhysical - grandExpected;

  const isClosed = dailyBalance?.status === 'CLOSED';
  const verificationId =
    dailyBalance?.verificationHash ||
    `UNVERIFIED-DRAFT-${branchCode}-${selectedDate.replace(/-/g, '')}`;

  const handlePrint = () => {
    window.print();
  };

  return (
    <div className="space-y-4">
      <style>{`@media print { @page { size: A4 ${orientation}; margin: 10mm; } }`}</style>

      {/* Non-print Control Bar */}
      <div className="no-print bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to Workspace</span>
          </button>
          <div>
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">
              Official EOD Vault Register Print Preview
            </h2>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Audit-ready A4 layout with dual-custody sign-off footer
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800">
            <button
              type="button"
              onClick={() => setOrientation('landscape')}
              className={`px-2.5 py-1 text-xs font-semibold rounded-md cursor-pointer ${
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
              className={`px-2.5 py-1 text-xs font-semibold rounded-md cursor-pointer ${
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
            onClick={handlePrint}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-slate-900 dark:bg-teal-600 hover:bg-slate-800 text-white text-xs font-semibold cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>Print Official EOD Sheet</span>
          </button>
        </div>
      </div>

      {/* Printable Official EOD Sheet */}
      <div className="print-only-sheet bg-white text-slate-950 border border-slate-300 rounded-xl p-5 sm:p-7 shadow-xs space-y-5">
        {/* Bank & Branch Header */}
        <div className="border-b-2 border-slate-900 pb-4 flex flex-col sm:flex-row sm:items-start justify-between gap-4">
          <div>
            <div className="text-[11px] font-bold tracking-wider uppercase text-slate-600">
              Official End-of-Day Treasury &amp; Vault Cash Register
            </div>
            <h1 className="text-xl font-extrabold text-slate-950 mt-0.5">
              Digital Cash Position — EOD Vault Balancing Sheet
            </h1>
            <div className="mt-2 grid grid-cols-2 sm:grid-cols-4 gap-x-6 gap-y-1 text-xs">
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
                <span className="text-slate-500">Day of Week:</span>{' '}
                <strong>{dayOfWeek}</strong>
              </div>
            </div>
          </div>

          <div className="text-left sm:text-right text-[11px] space-y-1 border border-slate-300 rounded-md p-2.5 bg-slate-50 shrink-0">
            <div>
              <span className="text-slate-500">Status:</span>{' '}
              <strong className={isClosed ? 'text-emerald-800' : 'text-amber-700'}>
                {isClosed ? 'VERIFIED & CLOSED' : dailyBalance?.status || 'OPEN / DRAFT'}
              </strong>
            </div>
            <div>
              <span className="text-slate-500">Printed:</span>{' '}
              <span className="font-mono">{printTimestamp}</span>
            </div>
            <div>
              <span className="text-slate-500">Verification ID:</span>{' '}
              <span className="font-mono font-bold">{verificationId}</span>
            </div>
          </div>
        </div>

        {/* Side-by-Side 4 Book Summary Tables */}
        <div
          className={`grid gap-4 ${
            orientation === 'landscape' ? 'grid-cols-1 md:grid-cols-2' : 'grid-cols-1'
          }`}
        >
          {reconciliations.map((book) => (
            <div
              key={book.bookType}
              className="print-avoid-break border border-slate-400 rounded-md overflow-hidden"
            >
              <div className="px-3 py-2 bg-slate-100 border-b border-slate-400 flex items-center justify-between gap-2 text-xs font-bold">
                <span className="truncate">{book.label}</span>
                <span className="font-mono tabular-nums shrink-0">
                  Physical: {formatLkr(book.physicalTotalLkr)}
                </span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-[10px] border-collapse">
                <thead>
                  <tr className="border-b border-slate-300 bg-slate-50 text-slate-700">
                    <th className="py-1.5 px-2 text-left">Denom</th>
                    <th className="py-1.5 px-1.5 text-right">Opening</th>
                    <th className="py-1.5 px-1.5 text-right">Issued (-)</th>
                    <th className="py-1.5 px-1.5 text-right">Lodged (+)</th>
                    <th className="py-1.5 px-1.5 text-right">Expected</th>
                    <th className="py-1.5 px-1.5 text-right">Physical</th>
                    <th className="py-1.5 px-2 text-right">Variance</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 font-mono tabular-nums">
                  {book.rows.map((r) => (
                    <tr key={r.denomination}>
                      <td className="py-1 px-2 font-semibold whitespace-nowrap">
                        Rs. {r.denomination.toLocaleString('en-US')}
                      </td>
                      <td className="py-1 px-1.5 text-right whitespace-nowrap">
                        <div>{formatPieces(r.openingCount)}</div>
                        <div className="text-[9px] text-slate-500">
                          {formatLkr(r.openingLkr, false)}
                        </div>
                      </td>
                      <td className="py-1 px-1.5 text-right whitespace-nowrap">
                        <div>{formatPieces(r.issuedCount)}</div>
                        <div className="text-[9px] text-slate-500">
                          {formatLkr(r.issuedLkr, false)}
                        </div>
                      </td>
                      <td className="py-1 px-1.5 text-right whitespace-nowrap">
                        <div>{formatPieces(r.lodgedCount)}</div>
                        <div className="text-[9px] text-slate-500">
                          {formatLkr(r.lodgedLkr, false)}
                        </div>
                      </td>
                      <td className="py-1 px-1.5 text-right font-semibold whitespace-nowrap">
                        <div>{formatPieces(r.expectedCount)}</div>
                        <div className="text-[9px] text-slate-600">
                          {formatLkr(r.expectedLkr, false)}
                        </div>
                      </td>
                      <td className="py-1 px-1.5 text-right font-semibold whitespace-nowrap">
                        <div>{formatPieces(r.physicalCount)}</div>
                        <div className="text-[9px] text-slate-600">
                          {formatLkr(r.physicalLkr, false)}
                        </div>
                      </td>
                      <td className="py-1 px-2 text-right whitespace-nowrap">
                        <div>{r.varianceCount > 0 ? `+${r.varianceCount}` : r.varianceCount}</div>
                        <div className="text-[9px]">{formatLkr(r.varianceLkr, false)}</div>
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="border-t border-slate-400 bg-slate-100 font-mono tabular-nums font-bold">
                    <td className="py-1.5 px-2">Total</td>
                    <td className="py-1.5 px-1.5 text-right whitespace-nowrap">
                      {formatLkr(book.openingTotalLkr, false)}
                    </td>
                    <td className="py-1.5 px-1.5 text-right whitespace-nowrap">
                      {formatLkr(book.issuedTotalLkr, false)}
                    </td>
                    <td className="py-1.5 px-1.5 text-right whitespace-nowrap">
                      {formatLkr(book.lodgedTotalLkr, false)}
                    </td>
                    <td className="py-1.5 px-1.5 text-right whitespace-nowrap">
                      {formatLkr(book.expectedTotalLkr, false)}
                    </td>
                    <td className="py-1.5 px-1.5 text-right whitespace-nowrap">
                      {formatLkr(book.physicalTotalLkr, false)}
                    </td>
                    <td className="py-1.5 px-2 text-right whitespace-nowrap">
                      {book.varianceTotalLkr > 0
                        ? `+${formatLkr(book.varianceTotalLkr, false)}`
                        : formatLkr(book.varianceTotalLkr, false)}
                    </td>
                  </tr>
                </tfoot>
              </table>
              </div>
            </div>
          ))}
        </div>

        {/* Consolidated Grand Vault Cash Position Box */}
        <div className="print-avoid-break border-2 border-slate-900 rounded-md p-4 bg-slate-50">
          <div className="text-xs font-bold uppercase tracking-wide text-slate-700 mb-2">
            Consolidated Grand Vault Cash Position (All 4 Books — LKR)
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-6 gap-3 text-xs font-mono tabular-nums">
            <div>
              <div className="text-[10px] font-sans text-slate-500">Grand Opening</div>
              <div className="font-bold">{formatLkr(grandOpening)}</div>
            </div>
            <div>
              <div className="text-[10px] font-sans text-slate-500">Approved Issued (-)</div>
              <div className="font-bold">{formatLkr(grandIssued)}</div>
            </div>
            <div>
              <div className="text-[10px] font-sans text-slate-500">Approved Lodged (+)</div>
              <div className="font-bold">{formatLkr(grandLodged)}</div>
            </div>
            <div>
              <div className="text-[10px] font-sans text-slate-500">Expected Closing</div>
              <div className="font-bold">{formatLkr(grandExpected)}</div>
            </div>
            <div>
              <div className="text-[10px] font-sans text-slate-500">Physical Vault Count</div>
              <div className="font-extrabold text-sm">{formatLkr(grandPhysical)}</div>
            </div>
            <div>
              <div className="text-[10px] font-sans text-slate-500">Net Variance</div>
              <div className="font-bold">
                {grandVariance > 0 ? `+${formatLkr(grandVariance)}` : formatLkr(grandVariance)}
              </div>
            </div>
          </div>

          {dailyBalance?.varianceRemarks && (
            <div className="mt-3 pt-2 border-t border-slate-300 text-xs">
              <strong>Variance / EOD Remarks:</strong> {dailyBalance.varianceRemarks}
            </div>
          )}
        </div>

        {/* Formal Three-Tier Governance Sign-Off Footer */}
        <div className="print-avoid-break border-t-2 border-slate-900 pt-4 grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
          <div className="border border-slate-300 rounded-md p-3.5 space-y-3">
            <div className="font-bold text-slate-900">
              1. Prepared &amp; Counted By (User)
            </div>
            <div className="text-[11px] space-y-0.5 text-slate-700">
              <div>
                <strong>Digital Stamp:</strong>{' '}
                {dailyBalance?.countedByName
                  ? `${dailyBalance.countedByName} (${dailyBalance.countedByEmployeeId})`
                  : 'Pending User Count'}
              </div>
              <div>
                <strong>Timestamp:</strong>{' '}
                <span className="font-mono">
                  {formatFirestoreTimestamp(dailyBalance?.countedAt)}
                </span>
              </div>
            </div>
            <div className="pt-6 border-b border-slate-500" />
            <div className="flex justify-between text-[10px] text-slate-600">
              <span>User Signature</span>
              <span>Date / Time</span>
            </div>
          </div>

          <div className="border border-slate-300 rounded-md p-3.5 space-y-3">
            <div className="font-bold text-slate-900">
              2. Recommended By (Supervisor)
            </div>
            <div className="text-[11px] space-y-0.5 text-slate-700">
              <div>
                <strong>Digital Stamp:</strong>{' '}
                {dailyBalance?.supervisorName
                  ? `${dailyBalance.supervisorName} (${dailyBalance.supervisorEmployeeId})`
                  : 'Pending Recommendation'}
              </div>
              <div>
                <strong>Timestamp:</strong>{' '}
                <span className="font-mono">
                  {formatFirestoreTimestamp(dailyBalance?.recommendedAt)}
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
              3. Approved &amp; Locked By (Manager)
            </div>
            <div className="text-[11px] space-y-0.5 text-slate-700">
              <div>
                <strong>Digital Stamp:</strong>{' '}
                {dailyBalance?.checkerName
                  ? `${dailyBalance.checkerName} (${dailyBalance.checkerEmployeeId})`
                  : 'Pending Manager Lock'}
              </div>
              <div>
                <strong>Timestamp:</strong>{' '}
                <span className="font-mono">
                  {formatFirestoreTimestamp(dailyBalance?.closedAt)}
                </span>
              </div>
            </div>
            <div className="pt-6 border-b border-slate-500" />
            <div className="flex justify-between text-[10px] text-slate-600">
              <span>Manager Signature</span>
              <span>Branch Vault Seal</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
