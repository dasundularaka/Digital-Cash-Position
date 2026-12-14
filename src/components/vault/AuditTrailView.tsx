import React, { useEffect, useState } from 'react';
import { History, Search } from 'lucide-react';
import { VaultAuditLog } from '../../types/vault';
import { subscribeToBranchAuditLogs } from '../../services/vaultService';
import { formatFirestoreTimestamp, formatLkr, getRoleLabel } from '../../utils/vaultMath';

interface AuditTrailViewProps {
  branchCode: string;
  selectedDate: string;
  canViewAllBranches?: boolean;
}

export const AuditTrailView: React.FC<AuditTrailViewProps> = ({
  branchCode,
  selectedDate,
  canViewAllBranches = false,
}) => {
  const [logs, setLogs] = useState<VaultAuditLog[]>([]);
  const [filterDateOnly, setFilterDateOnly] = useState(true);
  const [scopeAllBranches, setScopeAllBranches] = useState(false);
  const [search, setSearch] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const activeScope = canViewAllBranches && scopeAllBranches ? 'ALL' : branchCode;

  useEffect(() => {
    setErrorMsg(null);
    const unsub = subscribeToBranchAuditLogs(
      activeScope,
      filterDateOnly ? selectedDate : null,
      setLogs,
      setErrorMsg
    );
    return () => unsub();
  }, [activeScope, selectedDate, filterDateOnly]);

  const filtered = logs.filter((l) => {
    if (!search.trim()) return true;
    const q = search.toLowerCase();
    return (
      l.action.toLowerCase().includes(q) ||
      l.actorName.toLowerCase().includes(q) ||
      l.actorEmployeeId.toLowerCase().includes(q) ||
      (l.actorEmail || '').toLowerCase().includes(q) ||
      (l.actedAsRole || '').toLowerCase().includes(q) ||
      l.summary.toLowerCase().includes(q)
    );
  });

  return (
    <div className="space-y-5">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <History className="w-5 h-5 text-teal-600 dark:text-teal-400" />
            <span>
              Immutable Audit Trail ({activeScope === 'ALL' ? 'All Branches & System' : branchCode})
            </span>
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Append-only Firestore ledger recording server timestamps, user details, and View-As
            context.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative w-full sm:w-56">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search actor, email, action..."
              className="w-full min-h-[38px] pl-8 pr-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus:outline-none focus:ring-2 focus:ring-teal-600"
            />
          </div>

          {canViewAllBranches && (
            <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
              <button
                type="button"
                onClick={() => setScopeAllBranches(false)}
                className={`px-2.5 py-1 text-xs font-semibold rounded-md cursor-pointer whitespace-nowrap ${
                  !scopeAllBranches
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                {branchCode}
              </button>
              <button
                type="button"
                onClick={() => setScopeAllBranches(true)}
                className={`px-2.5 py-1 text-xs font-semibold rounded-md cursor-pointer whitespace-nowrap ${
                  scopeAllBranches
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                All System
              </button>
            </div>
          )}

          <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
            <button
              type="button"
              onClick={() => setFilterDateOnly(true)}
              className={`px-2.5 py-1 text-xs font-semibold rounded-md cursor-pointer whitespace-nowrap ${
                filterDateOnly
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              {selectedDate}
            </button>
            <button
              type="button"
              onClick={() => setFilterDateOnly(false)}
              className={`px-2.5 py-1 text-xs font-semibold rounded-md cursor-pointer whitespace-nowrap ${
                !filterDateOnly
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              All Dates
            </button>
          </div>
        </div>
      </div>

      {errorMsg && (
        <div className="p-3.5 rounded-lg bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 text-xs text-rose-800 dark:text-rose-200">
          {errorMsg}
        </div>
      )}

      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        {filtered.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
            No audit records found for the selected filter.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-semibold text-slate-500 dark:text-slate-400 bg-slate-50/50 dark:bg-slate-950/30">
                  <th className="py-2.5 px-4">Timestamp</th>
                  <th className="py-2.5 px-3">Action / Scope</th>
                  <th className="py-2.5 px-3">Actor &amp; Role Context</th>
                  <th className="py-2.5 px-3">Summary</th>
                  <th className="py-2.5 px-4 text-right">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filtered.map((log) => (
                  <tr key={log.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                    <td className="py-2.5 px-4 font-mono text-[11px] text-slate-600 dark:text-slate-400 whitespace-nowrap">
                      {formatFirestoreTimestamp(log.createdAt)}
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      <div className="font-mono font-semibold text-slate-900 dark:text-white">
                        {log.action}
                      </div>
                      <div className="text-[11px] font-mono text-slate-500">{log.branchCode}</div>
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      <div className="font-semibold text-slate-900 dark:text-white">
                        {log.actorName}
                        {log.actorEmail ? (
                          <span className="font-normal text-slate-500"> · {log.actorEmail}</span>
                        ) : null}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {log.actorEmployeeId} · {getRoleLabel(log.actorRole)}
                        {log.actedAsRole && log.actedAsRole !== log.actorRole && (
                          <span className="text-indigo-600 dark:text-indigo-400 font-semibold">
                            {' '}
                            · View as {getRoleLabel(log.actedAsRole)}
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="py-2.5 px-3 text-slate-700 dark:text-slate-300 max-w-md">
                      {log.summary}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold text-slate-900 dark:text-white whitespace-nowrap">
                      {typeof log.amountLkr === 'number' ? formatLkr(log.amountLkr) : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
