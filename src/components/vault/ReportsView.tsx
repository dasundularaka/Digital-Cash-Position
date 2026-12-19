import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  Calendar,
  CheckSquare,
  Code2,
  FileCode2,
  FileSpreadsheet,
  FileText,
  Filter,
  Printer,
  RefreshCw,
  RotateCcw,
  Search,
  Square,
  Table2,
} from 'lucide-react';
import {
  BranchPeriodReportData,
  MovementDirection,
  MovementStatus,
  ReportBranchScope,
  ReportExportFormat,
  ReportExportSectionKey,
  ReportExportSections,
  ReportPeriodPreset,
  VaultBranch,
  VaultMovementBookType,
  VaultUserProfile,
} from '../../types/vault';
import { extractReadableFirebaseError, fetchPeriodReportData } from '../../services/vaultService';
import {
  formatLkr,
  getMovementBookShortLabel,
  getTodayDateStr,
  resolveReportDateRange,
  VAULT_BOOKS,
} from '../../utils/vaultMath';
import {
  buildComputedPeriodReport,
  DEFAULT_EXPORT_SECTIONS,
  extractReportFilterOptions,
} from '../../utils/reportAnalytics';
import { exportPeriodReport } from '../../utils/reportExport';
import { showIslandError, showIslandSuccess } from '../../utils/dynamicIslandBus';
import { ConfirmDialog, ConfirmDialogDetail, ConfirmDialogTone } from './ConfirmDialog';

interface ReportsViewProps {
  user: VaultUserProfile;
  branchCode: string;
  branchName: string;
  linkedExtensions?: VaultBranch[];
  canAccessAllBranches?: boolean;
  selectedDate: string;
}

const PERIOD_PRESETS: Array<{ id: ReportPeriodPreset; label: string }> = [
  { id: 'TODAY', label: 'Today' },
  { id: 'LAST_WEEK', label: 'Last Week' },
  { id: 'LAST_MONTH', label: 'Last Month' },
  { id: 'LAST_3_MONTHS', label: 'Last 03 Months' },
  { id: 'LAST_YEAR', label: 'Last Year' },
  { id: 'LIFETIME', label: 'Lifetime' },
  { id: 'CUSTOM', label: 'Custom' },
];

const EXPORT_BUTTONS: Array<{
  format: ReportExportFormat;
  label: string;
  sub: string;
  icon: React.ComponentType<{ className?: string }>;
  toneClass: string;
}> = [
  {
    format: 'pdf',
    label: 'PDF',
    sub: 'A4 Report',
    icon: FileText,
    toneClass: 'bg-rose-600 hover:bg-rose-500 text-white border-rose-600',
  },
  {
    format: 'xlsx',
    label: 'Excel',
    sub: '.xlsx Workbook',
    icon: FileSpreadsheet,
    toneClass: 'bg-emerald-600 hover:bg-emerald-500 text-white border-emerald-600',
  },
  {
    format: 'docx',
    label: 'Word',
    sub: '.docx Document',
    icon: FileText,
    toneClass: 'bg-blue-600 hover:bg-blue-500 text-white border-blue-600',
  },
  {
    format: 'csv',
    label: 'CSV',
    sub: 'Spreadsheet',
    icon: Table2,
    toneClass: 'bg-white dark:bg-slate-950 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-100 border-slate-300 dark:border-slate-700',
  },
  {
    format: 'html',
    label: 'HTML',
    sub: 'Web Report',
    icon: FileCode2,
    toneClass: 'bg-white dark:bg-slate-950 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-100 border-slate-300 dark:border-slate-700',
  },
  {
    format: 'json',
    label: 'JSON',
    sub: 'Structured Data',
    icon: Code2,
    toneClass: 'bg-white dark:bg-slate-950 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-100 border-slate-300 dark:border-slate-700',
  },
];

const STATUS_STYLE: Record<MovementStatus, string> = {
  APPROVED: 'text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/60 border-emerald-200 dark:border-emerald-800',
  RECOMMENDED: 'text-indigo-700 dark:text-indigo-400 bg-indigo-50 dark:bg-indigo-950/60 border-indigo-200 dark:border-indigo-800',
  PENDING: 'text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/60 border-amber-200 dark:border-amber-800',
  REJECTED: 'text-rose-700 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/60 border-rose-200 dark:border-rose-800',
};

const EXPORT_SECTION_META: Array<{
  key: ReportExportSectionKey;
  label: string;
}> = [
  { key: 'summary', label: 'Totals & Summary' },
  { key: 'lodging', label: 'Cash Lodging (+)' },
  { key: 'issuing', label: 'Cash Issuing (-)' },
  { key: 'booksAndCategories', label: '4-Book & Categories' },
  { key: 'tellersAndBags', label: 'Tellers & Cash Bags' },
  { key: 'dailyEod', label: 'Daily EOD History' },
  { key: 'extensions', label: 'Extension Balances' },
  { key: 'auditLogs', label: 'Audit Trail' },
];

export const ReportsView: React.FC<ReportsViewProps> = ({
  user,
  branchCode,
  branchName,
  linkedExtensions = [],
  canAccessAllBranches = false,
  selectedDate,
}) => {
  const todayAnchor = useMemo(() => selectedDate || getTodayDateStr(), [selectedDate]);

  const [preset, setPreset] = useState<ReportPeriodPreset>('LAST_MONTH');
  const [customFrom, setCustomFrom] = useState<string>(
    () => resolveReportDateRange('LAST_MONTH', todayAnchor).fromDate
  );
  const [customTo, setCustomTo] = useState<string>(() => todayAnchor);
  const [appliedCustomRange, setAppliedCustomRange] = useState<{ from: string; to: string }>({
    from: resolveReportDateRange('LAST_MONTH', todayAnchor).fromDate,
    to: todayAnchor,
  });

  const [scope, setScope] = useState<ReportBranchScope>('CURRENT');
  const [branchFilter, setBranchFilter] = useState<string>('ALL');
  const [directionFilter, setDirectionFilter] = useState<'ALL' | MovementDirection>('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | MovementStatus>('ALL');
  const [bookFilter, setBookFilter] = useState<VaultMovementBookType>('ALL');
  const [categoryFilter, setCategoryFilter] = useState<string>('ALL');
  const [tellerFilter, setTellerFilter] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [exportSections, setExportSections] = useState<ReportExportSections>(
    () => ({ ...DEFAULT_EXPORT_SECTIONS })
  );

  const [reportSubTab, setReportSubTab] = useState<
    'overview' | 'ledger' | 'daily' | 'custody' | 'audit'
  >('overview');

  const [rawData, setRawData] = useState<BranchPeriodReportData>({
    movements: [],
    dailyBalances: [],
    extensionBalances: [],
    tellerCashBags: [],
    auditLogs: [],
    fetchedAt: '',
    truncatedWarnings: [],
  });
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [exportingFormat, setExportingFormat] = useState<ReportExportFormat | null>(null);

  const [confirmState, setConfirmState] = useState<{
    title: string;
    description: string;
    confirmLabel: string;
    tone: ConfirmDialogTone;
    details?: ConfirmDialogDetail[];
    action: () => Promise<void> | void;
  } | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);

  const linkedExtCodes = useMemo(
    () => linkedExtensions.map((e) => e.branchCode).filter(Boolean),
    [linkedExtensions]
  );

  // Reset scope safely if user switches branch or loses multi-branch access
  useEffect(() => {
    if (scope === 'ALL' && !canAccessAllBranches) {
      setScope('CURRENT');
    } else if (scope === 'CONSOLIDATED' && linkedExtCodes.length === 0) {
      setScope('CURRENT');
    }
    setBranchFilter('ALL');
  }, [scope, canAccessAllBranches, linkedExtCodes.length, branchCode]);

  const activeRange = useMemo(
    () =>
      resolveReportDateRange(
        preset,
        todayAnchor,
        appliedCustomRange.from,
        appliedCustomRange.to
      ),
    [preset, todayAnchor, appliedCustomRange.from, appliedCustomRange.to]
  );

  const scopeLabel = useMemo(() => {
    if (scope === 'ALL' && canAccessAllBranches) {
      return 'All Branches (System-wide)';
    }
    if (scope === 'CONSOLIDATED' && linkedExtCodes.length > 0) {
      return `${branchCode} — ${branchName} + ${linkedExtCodes.length} Extension(s)`;
    }
    return `${branchCode} — ${branchName}`;
  }, [scope, canAccessAllBranches, linkedExtCodes.length, branchCode, branchName]);

  const loadReportData = useCallback(async () => {
    if (!branchCode && scope !== 'ALL') return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const data = await fetchPeriodReportData({
        branchCode,
        scope,
        linkedExtensionCodes: linkedExtCodes,
        fromDate: activeRange.fromDate,
        toDate: activeRange.toDate,
        isLifetime: activeRange.isLifetime,
        canAccessAllBranches,
      });
      setRawData(data);
    } catch (err) {
      setErrorMsg(extractReadableFirebaseError(err, 'Could not fetch period report records.', 'Reports Query'));
    } finally {
      setLoading(false);
    }
  }, [
    branchCode,
    scope,
    linkedExtCodes,
    activeRange.fromDate,
    activeRange.toDate,
    activeRange.isLifetime,
    canAccessAllBranches,
  ]);

  useEffect(() => {
    void loadReportData();
  }, [loadReportData]);

  const filterDropdownOptions = useMemo(() => extractReportFilterOptions(rawData), [rawData]);

  // Keep category / teller / branch filters valid if loaded dataset changes
  useEffect(() => {
    if (
      categoryFilter !== 'ALL' &&
      !filterDropdownOptions.categories.some((c) => c.toLowerCase() === categoryFilter.toLowerCase())
    ) {
      setCategoryFilter('ALL');
    }
    if (
      tellerFilter !== 'ALL' &&
      !filterDropdownOptions.tellers.some((t) => t.toUpperCase() === tellerFilter.toUpperCase())
    ) {
      setTellerFilter('ALL');
    }
    if (
      branchFilter !== 'ALL' &&
      !filterDropdownOptions.branches.some((b) => b.code === branchFilter)
    ) {
      setBranchFilter('ALL');
    }
  }, [filterDropdownOptions, categoryFilter, tellerFilter, branchFilter]);

  const handleSelectPreset = (nextPreset: ReportPeriodPreset) => {
    setPreset(nextPreset);
    const resolved = resolveReportDateRange(
      nextPreset,
      todayAnchor,
      appliedCustomRange.from,
      appliedCustomRange.to
    );
    setCustomFrom(resolved.fromDate);
    setCustomTo(resolved.toDate);
    if (nextPreset === 'CUSTOM') {
      setAppliedCustomRange({ from: resolved.fromDate, to: resolved.toDate });
    }
  };

  const handleDatePickerChange = (which: 'from' | 'to', value: string) => {
    const nextFrom = which === 'from' ? value : customFrom;
    const nextTo = which === 'to' ? value : customTo;
    setCustomFrom(nextFrom);
    setCustomTo(nextTo);
    setPreset('CUSTOM');
    if (/^\d{4}-\d{2}-\d{2}$/.test(nextFrom) && /^\d{4}-\d{2}-\d{2}$/.test(nextTo)) {
      const safeFrom = nextFrom <= nextTo ? nextFrom : nextTo;
      const safeTo = nextFrom <= nextTo ? nextTo : nextFrom;
      setAppliedCustomRange({ from: safeFrom, to: safeTo });
    }
  };

  const handleApplyCustomDates = (e: React.FormEvent) => {
    e.preventDefault();
    const safeFrom = customFrom <= customTo ? customFrom : customTo;
    const safeTo = customFrom <= customTo ? customTo : customFrom;
    setCustomFrom(safeFrom);
    setCustomTo(safeTo);
    setPreset('CUSTOM');
    setAppliedCustomRange({ from: safeFrom, to: safeTo });
    void loadReportData();
  };

  const hasActiveGranularFilters =
    branchFilter !== 'ALL' ||
    directionFilter !== 'ALL' ||
    statusFilter !== 'ALL' ||
    bookFilter !== 'ALL' ||
    categoryFilter !== 'ALL' ||
    tellerFilter !== 'ALL' ||
    searchQuery.trim().length > 0;

  const handleResetFilters = () => {
    setBranchFilter('ALL');
    setDirectionFilter('ALL');
    setStatusFilter('ALL');
    setBookFilter('ALL');
    setCategoryFilter('ALL');
    setTellerFilter('ALL');
    setSearchQuery('');
  };

  const toggleExportSection = (key: ReportExportSectionKey) => {
    setExportSections((prev) => ({
      ...prev,
      [key]: !prev[key],
    }));
  };

  const applyExportPreset = (mode: 'ALL' | 'MOVEMENTS' | 'EOD') => {
    if (mode === 'ALL') {
      setExportSections({ ...DEFAULT_EXPORT_SECTIONS });
    } else if (mode === 'MOVEMENTS') {
      setExportSections({
        summary: true,
        lodging: true,
        issuing: true,
        booksAndCategories: false,
        tellersAndBags: false,
        dailyEod: false,
        extensions: false,
        auditLogs: false,
      });
    } else {
      setExportSections({
        summary: true,
        lodging: false,
        issuing: false,
        booksAndCategories: true,
        tellersAndBags: true,
        dailyEod: true,
        extensions: true,
        auditLogs: false,
      });
    }
  };

  const selectedExportCount = useMemo(
    () => Object.values(exportSections).filter(Boolean).length,
    [exportSections]
  );

  const selectedExportLabels = useMemo(
    () =>
      EXPORT_SECTION_META.filter((item) => exportSections[item.key]).map((item) => item.label),
    [exportSections]
  );

  const computedReport = useMemo(
    () =>
      buildComputedPeriodReport(rawData, {
        preset,
        periodLabel: activeRange.label,
        fromDate: activeRange.fromDate,
        toDate: activeRange.toDate,
        isLifetime: activeRange.isLifetime,
        scope,
        branchCode,
        branchName,
        scopeLabel,
        branchFilter,
        directionFilter,
        statusFilter,
        bookFilter,
        categoryFilter,
        tellerFilter,
        searchQuery,
        preparedBy: `${user.fullName} (${user.employeeId})`,
        exportSections,
      }),
    [
      rawData,
      preset,
      activeRange,
      scope,
      branchCode,
      branchName,
      scopeLabel,
      branchFilter,
      directionFilter,
      statusFilter,
      bookFilter,
      categoryFilter,
      tellerFilter,
      searchQuery,
      user.fullName,
      user.employeeId,
      exportSections,
    ]
  );

  const requestExportDownload = (format: ReportExportFormat) => {
    if (selectedExportCount === 0) {
      showIslandError('Select at least one section under "What to Export" before downloading.', 'No Sections Selected');
      return;
    }

    const labelMap: Record<ReportExportFormat, string> = {
      pdf: 'PDF Document (.pdf)',
      xlsx: 'Excel Workbook (.xlsx)',
      docx: 'Word Document (.docx)',
      csv: 'CSV Spreadsheet (.csv)',
      html: 'HTML Web Report (.html)',
      json: 'JSON Data Archive (.json)',
    };

    setConfirmState({
      title: `Download ${labelMap[format]}`,
      description: `Generate and download the filtered vault report with your ${selectedExportCount} selected section(s)?`,
      confirmLabel: `Download .${format.toUpperCase()}`,
      tone: format === 'xlsx' ? 'emerald' : format === 'docx' ? 'indigo' : 'primary',
      details: [
        { label: 'Export Format', value: labelMap[format] },
        { label: 'Branch Scope', value: branchFilter === 'ALL' ? scopeLabel : branchFilter },
        {
          label: 'Date Range',
          value: activeRange.isLifetime
            ? `Lifetime through ${activeRange.toDate}`
            : `${activeRange.fromDate} to ${activeRange.toDate}`,
        },
        { label: 'Included Sections', value: selectedExportLabels.join(', ') },
        { label: 'Matched Transactions', value: String(computedReport.totals.totalTransactions) },
        { label: 'Cash Lodging (+)', value: `${computedReport.totals.lodgedCount} txns · ${formatLkr(computedReport.totals.totalLodgedLkr)}` },
        { label: 'Cash Issuing (-)', value: `${computedReport.totals.issuedCount} txns · ${formatLkr(computedReport.totals.totalIssuedLkr)}` },
      ],
      action: async () => {
        setExportingFormat(format);
        try {
          const filename = await exportPeriodReport(computedReport, format);
          showIslandSuccess(`Downloaded ${filename}`, 'Report Export Ready');
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'Failed to generate report file.';
          showIslandError(msg, 'Export Failed');
        } finally {
          setExportingFormat(null);
        }
      },
    });
  };

  const requestPrintReport = () => {
    setConfirmState({
      title: 'Print Filtered Report',
      description: 'Open the browser print dialog for this filtered period report?',
      confirmLabel: 'Print Report',
      tone: 'primary',
      details: [
        { label: 'Branch Scope', value: branchFilter === 'ALL' ? scopeLabel : branchFilter },
        { label: 'Period', value: activeRange.label },
        { label: 'Transactions', value: String(computedReport.totals.totalTransactions) },
      ],
      action: () => {
        try {
          window.print();
        } catch {
          showIslandError(
            'Direct printing is blocked by this browser window. Use the PDF export button instead.',
            'Print Blocked'
          );
        }
      },
    });
  };

  const { totals, eodSummary, cashBagSummary, extensionSummary } = computedReport;

  const sectionCountMap: Record<ReportExportSectionKey, string> = {
    summary: `${totals.totalTransactions} txns`,
    lodging: `${totals.lodgedCount} · ${formatLkr(totals.totalLodgedLkr, false)}`,
    issuing: `${totals.issuedCount} · ${formatLkr(totals.totalIssuedLkr, false)}`,
    booksAndCategories: `${computedReport.categoryBreakdown.length} cats`,
    tellersAndBags: `${computedReport.tellerCashBags.length} bags`,
    dailyEod: `${computedReport.dailyTrend.length} days`,
    extensions: `${computedReport.extensionBalances.length} subs`,
    auditLogs: `${computedReport.auditLogCount} events`,
  };

  return (
    <div className="space-y-4">
      <style>{`@media print { @page { size: A4 landscape; margin: 10mm; } }`}</style>

      {/* Filter & Export Control Bar */}
      <div className="no-print bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div>
            <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <FileSpreadsheet className="w-5 h-5 text-teal-600 dark:text-teal-400 shrink-0" />
              <span>Period Reports &amp; Multi-Format Exports</span>
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Select a From–To period, filter database transactions by direction, status, book, category, or teller, choose what to include, and export to PDF, Excel, Word, CSV, HTML, or JSON.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {(canAccessAllBranches || linkedExtCodes.length > 0) && (
              <select
                aria-label="Report branch scope"
                value={scope}
                onChange={(e) => setScope(e.target.value as ReportBranchScope)}
                className="h-9 px-3 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-100"
              >
                <option value="CURRENT">Current Branch ({branchCode})</option>
                {linkedExtCodes.length > 0 && (
                  <option value="CONSOLIDATED">
                    Consolidated ({branchCode} + {linkedExtCodes.length} Ext)
                  </option>
                )}
                {canAccessAllBranches && <option value="ALL">All Branches (System-wide)</option>}
              </select>
            )}

            <button
              type="button"
              disabled={loading}
              onClick={() => void loadReportData()}
              className="h-9 inline-flex items-center gap-1.5 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer whitespace-nowrap disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Refresh Data</span>
            </button>

            <button
              type="button"
              onClick={requestPrintReport}
              className="h-9 inline-flex items-center gap-1.5 px-3.5 rounded-lg bg-slate-900 dark:bg-indigo-600 hover:bg-slate-800 dark:hover:bg-indigo-500 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Print</span>
            </button>
          </div>
        </div>

        {/* Period Presets + Always-Visible From / To Database Range */}
        <div className="space-y-3 pt-2 border-t border-slate-200 dark:border-slate-800">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="inline-flex items-center gap-1 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mr-1">
              <Calendar className="w-3.5 h-3.5" />
              Period:
            </span>
            {PERIOD_PRESETS.map((p) => {
              const active = preset === p.id;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => handleSelectPreset(p.id)}
                  className={`min-h-[34px] px-3 py-1.5 rounded-lg text-xs font-semibold border transition cursor-pointer whitespace-nowrap ${
                    active
                      ? 'bg-slate-900 dark:bg-indigo-600 text-white border-slate-900 dark:border-indigo-600'
                      : 'bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  {p.label}
                </button>
              );
            })}
          </div>

          <form
            onSubmit={handleApplyCustomDates}
            className="flex flex-wrap items-end gap-3 p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800"
          >
            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
                From Date
              </label>
              <input
                type="date"
                required
                value={customFrom}
                onChange={(e) => handleDatePickerChange('from', e.target.value)}
                className="h-9 px-2.5 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
                To Date
              </label>
              <input
                type="date"
                required
                value={customTo}
                onChange={(e) => handleDatePickerChange('to', e.target.value)}
                className="h-9 px-2.5 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
              />
            </div>
            <button
              type="submit"
              disabled={loading}
              className="h-9 inline-flex items-center gap-1.5 px-4 rounded-lg bg-teal-600 hover:bg-teal-500 text-white text-xs font-semibold cursor-pointer whitespace-nowrap disabled:opacity-50"
            >
              <Filter className="w-3.5 h-3.5" />
              <span>Query Database Range</span>
            </button>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono ml-auto">
              {activeRange.isLifetime
                ? `Lifetime through ${activeRange.toDate}`
                : `${activeRange.fromDate} → ${activeRange.toDate}`}
            </div>
          </form>

          {/* Granular Database & Content Filters */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search Ref, Teller, Category, Staff..."
                className="w-full h-9 pl-8 pr-3 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-600"
              />
            </div>

            <select
              aria-label="Filter by direction"
              value={directionFilter}
              onChange={(e) => setDirectionFilter(e.target.value as 'ALL' | MovementDirection)}
              className="h-9 px-2.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-100"
            >
              <option value="ALL">All Directions (Lodging &amp; Issuing)</option>
              <option value="LODGED">Cash Lodging (+) Only</option>
              <option value="ISSUED">Cash Issuing (-) Only</option>
            </select>

            <select
              aria-label="Filter by workflow status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'ALL' | MovementStatus)}
              className="h-9 px-2.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-100"
            >
              <option value="ALL">All Approval Statuses</option>
              <option value="APPROVED">Approved Only</option>
              <option value="RECOMMENDED">Recommended Only</option>
              <option value="PENDING">Pending Only</option>
              <option value="REJECTED">Rejected Only</option>
            </select>

            <select
              aria-label="Filter by vault book"
              value={bookFilter}
              onChange={(e) => setBookFilter(e.target.value as VaultMovementBookType)}
              className="h-9 px-2.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-100"
            >
              <option value="ALL">All Vault Books (Combined)</option>
              {VAULT_BOOKS.map((b) => (
                <option key={b.type} value={b.type}>
                  {b.label}
                </option>
              ))}
            </select>

            <select
              aria-label="Filter by transaction category"
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="h-9 px-2.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-100"
            >
              <option value="ALL">All Transaction Categories ({filterDropdownOptions.categories.length})</option>
              {filterDropdownOptions.categories.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>

            <select
              aria-label="Filter by teller number"
              value={tellerFilter}
              onChange={(e) => setTellerFilter(e.target.value)}
              className="h-9 px-2.5 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-100"
            >
              <option value="ALL">All Teller Numbers ({filterDropdownOptions.tellers.length})</option>
              {filterDropdownOptions.tellers.map((t) => (
                <option key={t} value={t}>
                  Teller {t}
                </option>
              ))}
            </select>

            {filterDropdownOptions.branches.length > 1 && (
              <select
                aria-label="Filter by specific branch"
                value={branchFilter}
                onChange={(e) => setBranchFilter(e.target.value)}
                className="h-9 px-2.5 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-100"
              >
                <option value="ALL">All Loaded Branches ({filterDropdownOptions.branches.length})</option>
                {filterDropdownOptions.branches.map((b) => (
                  <option key={b.code} value={b.code}>
                    {b.code} — {b.name}
                  </option>
                ))}
              </select>
            )}

            {hasActiveGranularFilters && (
              <button
                type="button"
                onClick={handleResetFilters}
                className="h-9 inline-flex items-center justify-center gap-1.5 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer whitespace-nowrap"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Reset Filters</span>
              </button>
            )}
          </div>
        </div>

        {/* What to Export Selector */}
        <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">
              Select What to Include in Export ({selectedExportCount}/8 Sections)
            </span>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => applyExportPreset('ALL')}
                className="px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 hover:bg-slate-100 dark:hover:bg-slate-800 text-[11px] font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
              >
                Complete Report
              </button>
              <button
                type="button"
                onClick={() => applyExportPreset('MOVEMENTS')}
                className="px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 hover:bg-slate-100 dark:hover:bg-slate-800 text-[11px] font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
              >
                Lodging &amp; Issuing Only
              </button>
              <button
                type="button"
                onClick={() => applyExportPreset('EOD')}
                className="px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 hover:bg-slate-100 dark:hover:bg-slate-800 text-[11px] font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
              >
                EOD &amp; Custody Only
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {EXPORT_SECTION_META.map((item) => {
              const checked = exportSections[item.key];
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => toggleExportSection(item.key)}
                  aria-pressed={checked}
                  className={`flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg border text-left transition cursor-pointer ${
                    checked
                      ? 'bg-teal-50/80 dark:bg-teal-950/40 border-teal-300 dark:border-teal-800 text-slate-900 dark:text-white'
                      : 'bg-white dark:bg-slate-950 border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-900'
                  }`}
                >
                  <span className="flex items-center gap-1.5 min-w-0">
                    {checked ? (
                      <CheckSquare className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400 shrink-0" />
                    ) : (
                      <Square className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    )}
                    <span className="text-[11px] font-semibold truncate">{item.label}</span>
                  </span>
                  <span className="text-[10px] font-mono opacity-80 shrink-0">
                    {sectionCountMap[item.key]}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Download Export Formats Toolbar */}
        <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div className="text-[11px] text-slate-500 dark:text-slate-400">
            <strong className="text-slate-700 dark:text-slate-200">Active Period:</strong>{' '}
            <span className="font-mono">{activeRange.label}</span> ·{' '}
            <strong className="text-slate-700 dark:text-slate-200">Scope:</strong>{' '}
            {branchFilter === 'ALL' ? scopeLabel : branchFilter}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {EXPORT_BUTTONS.map((btn) => {
              const Icon = btn.icon;
              const isBusy = exportingFormat === btn.format;
              return (
                <button
                  key={btn.format}
                  type="button"
                  disabled={loading || Boolean(exportingFormat) || selectedExportCount === 0}
                  onClick={() => requestExportDownload(btn.format)}
                  title={`Download filtered report as ${btn.label} (${btn.sub})`}
                  className={`min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-semibold transition cursor-pointer whitespace-nowrap disabled:opacity-50 ${btn.toneClass}`}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" />
                  <span>{isBusy ? `Exporting...` : btn.label}</span>
                  <span className="hidden sm:inline opacity-75 text-[10px] font-normal">
                    {btn.sub}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {errorMsg && (
        <div className="no-print p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 text-xs text-rose-800 dark:text-rose-200 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {rawData.truncatedWarnings.length > 0 && (
        <div className="no-print p-3 rounded-xl bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 text-xs text-amber-800 dark:text-amber-200 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>
            Query note: {rawData.truncatedWarnings.join(' · ')}. Narrow the Custom date range if needed.
          </span>
        </div>
      )}

      {/* Printable Report Header */}
      <div className="hidden print:block border-b-2 border-slate-900 pb-3 mb-4">
        <h1 className="text-lg font-extrabold text-slate-950">
          Digital Cash Position — Vault &amp; Cash Movement Period Report
        </h1>
        <div className="text-xs text-slate-700 mt-1">
          <strong>Scope:</strong> {branchFilter === 'ALL' ? scopeLabel : branchFilter} ·{' '}
          <strong>Period:</strong> {activeRange.label} · <strong>Prepared By:</strong>{' '}
          {user.fullName} ({user.employeeId}) · <strong>Generated:</strong>{' '}
          {computedReport.meta.generatedAt}
        </div>
      </div>

      {/* Executive KPI Cards */}
      {loading ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
          {[0, 1, 2, 3].map((idx) => (
            <div
              key={idx}
              className="h-28 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 animate-pulse space-y-3"
            >
              <div className="h-3 w-28 bg-slate-200 dark:bg-slate-800 rounded" />
              <div className="h-6 w-40 bg-slate-200 dark:bg-slate-800 rounded" />
              <div className="h-3 w-36 bg-slate-200 dark:bg-slate-800 rounded" />
            </div>
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-1">
            <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
              <span>Cash Lodging (+)</span>
              <ArrowDownLeft className="w-4 h-4" />
            </div>
            <div className="text-lg font-extrabold font-mono tabular-nums text-slate-900 dark:text-white">
              {formatLkr(totals.totalLodgedLkr)}
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
              {totals.lodgedCount} txn(s) · Approved: {formatLkr(totals.approvedLodgedLkr, false)}
            </div>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-1">
            <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-amber-700 dark:text-amber-400">
              <span>Cash Issuing (-)</span>
              <ArrowUpRight className="w-4 h-4" />
            </div>
            <div className="text-lg font-extrabold font-mono tabular-nums text-slate-900 dark:text-white">
              {formatLkr(totals.totalIssuedLkr)}
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
              {totals.issuedCount} txn(s) · Approved: {formatLkr(totals.approvedIssuedLkr, false)}
            </div>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-1">
            <div className="text-[11px] font-bold uppercase tracking-wider text-indigo-700 dark:text-indigo-400">
              Net Vault Cash Flow
            </div>
            <div
              className={`text-lg font-extrabold font-mono tabular-nums ${
                totals.netFlowLkr >= 0
                  ? 'text-emerald-700 dark:text-emerald-400'
                  : 'text-rose-700 dark:text-rose-400'
              }`}
            >
              {totals.netFlowLkr > 0
                ? `+${formatLkr(totals.netFlowLkr)}`
                : formatLkr(totals.netFlowLkr)}
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
              Approved Net: {totals.approvedNetFlowLkr > 0 ? '+' : ''}
              {formatLkr(totals.approvedNetFlowLkr, false)}
            </div>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-1">
            <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Total Transactions &amp; Custody
            </div>
            <div className="text-lg font-extrabold font-mono tabular-nums text-slate-900 dark:text-white">
              {totals.totalTransactions} Txns · {eodSummary.closedCount} EOD Closed
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
              Turnover: {formatLkr(totals.grossTurnoverLkr, false)} · Bags Held:{' '}
              {formatLkr(cashBagSummary.heldTotalLkr, false)}
            </div>
          </div>
        </div>
      )}

      {/* Report Section Tabs */}
      <div className="no-print flex flex-wrap items-center justify-between gap-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-2">
        <div className="flex flex-wrap items-center gap-1">
          {[
            { id: 'overview' as const, label: 'Summary & Breakdowns' },
            { id: 'ledger' as const, label: `Lodging & Issuing Ledger (${computedReport.filteredMovements.length})` },
            { id: 'daily' as const, label: `Daily EOD History (${computedReport.dailyTrend.length})` },
            {
              id: 'custody' as const,
              label: `Cash Bags & Extensions (${computedReport.tellerCashBags.length + computedReport.extensionBalances.length})`,
            },
            { id: 'audit' as const, label: `Audit Trail (${computedReport.auditLogCount})` },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setReportSubTab(t.id)}
              className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer whitespace-nowrap ${
                reportSubTab === t.id
                  ? 'bg-slate-900 dark:bg-indigo-600 text-white'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
        <div className="px-2 text-[11px] font-mono text-slate-500 dark:text-slate-400">
          Avg Txn: {formatLkr(totals.avgTransactionLkr)}
        </div>
      </div>

      {/* Sub-tab: Summary & Breakdowns */}
      {reportSubTab === 'overview' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800 dark:text-slate-100">
                  Four-Book Cash Movement Breakdown
                </h3>
                <span className="text-[11px] text-slate-500 dark:text-slate-400 font-mono">LKR</span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 text-[11px] text-slate-500 dark:text-slate-400">
                      <th className="py-2 px-3.5 text-left">Vault Book</th>
                      <th className="py-2 px-2 text-right">Txns</th>
                      <th className="py-2 px-2.5 text-right">Lodged (+)</th>
                      <th className="py-2 px-2.5 text-right">Issued (-)</th>
                      <th className="py-2 px-3.5 text-right">Net Flow</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-mono tabular-nums">
                    {computedReport.bookBreakdown.map((b) => (
                      <tr key={b.bookType} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                        <td className="py-2.5 px-3.5 font-sans font-semibold text-slate-900 dark:text-white">
                          {b.label}
                        </td>
                        <td className="py-2.5 px-2 text-right text-slate-600 dark:text-slate-300">
                          {b.movementCount}
                        </td>
                        <td className="py-2.5 px-2.5 text-right text-emerald-700 dark:text-emerald-400 whitespace-nowrap">
                          {formatLkr(b.lodgedLkr)}
                        </td>
                        <td className="py-2.5 px-2.5 text-right text-amber-700 dark:text-amber-400 whitespace-nowrap">
                          {formatLkr(b.issuedLkr)}
                        </td>
                        <td className="py-2.5 px-3.5 text-right font-bold text-slate-900 dark:text-white whitespace-nowrap">
                          {b.netLkr > 0 ? `+${formatLkr(b.netLkr)}` : formatLkr(b.netLkr)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800 dark:text-slate-100">
                  Approval Workflow Status Breakdown
                </h3>
                <span className="text-[11px] text-slate-500 dark:text-slate-400 font-mono">
                  EOD: {eodSummary.closedCount} Closed / {eodSummary.openCount} Open
                </span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 text-[11px] text-slate-500 dark:text-slate-400">
                      <th className="py-2 px-3.5 text-left">Status</th>
                      <th className="py-2 px-2 text-right">Count</th>
                      <th className="py-2 px-2.5 text-right">Lodged (+)</th>
                      <th className="py-2 px-2.5 text-right">Issued (-)</th>
                      <th className="py-2 px-3.5 text-right">Gross Volume</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-mono tabular-nums">
                    {computedReport.statusBreakdown.map((s) => (
                      <tr key={s.status} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                        <td className="py-2.5 px-3.5 font-sans">
                          <span
                            className={`inline-flex px-2 py-0.5 rounded border text-[10px] font-bold uppercase ${STATUS_STYLE[s.status]}`}
                          >
                            {s.label}
                          </span>
                        </td>
                        <td className="py-2.5 px-2 text-right font-semibold text-slate-700 dark:text-slate-200">
                          {s.count}
                        </td>
                        <td className="py-2.5 px-2.5 text-right text-emerald-700 dark:text-emerald-400 whitespace-nowrap">
                          {formatLkr(s.lodgedLkr)}
                        </td>
                        <td className="py-2.5 px-2.5 text-right text-amber-700 dark:text-amber-400 whitespace-nowrap">
                          {formatLkr(s.issuedLkr)}
                        </td>
                        <td className="py-2.5 px-3.5 text-right font-bold text-slate-900 dark:text-white whitespace-nowrap">
                          {formatLkr(s.grossLkr)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800 dark:text-slate-100">
                  Category-Wise Summary ({computedReport.categoryBreakdown.length})
                </h3>
              </div>
              {computedReport.categoryBreakdown.length === 0 ? (
                <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
                  No category transactions found for this period and filter.
                </div>
              ) : (
                <div className="overflow-x-auto max-h-[380px]">
                  <table className="w-full text-xs border-collapse">
                    <thead className="sticky top-0 bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 text-[11px] text-slate-500 dark:text-slate-400">
                      <tr>
                        <th className="py-2 px-3.5 text-left">Category</th>
                        <th className="py-2 px-2 text-left">Dir</th>
                        <th className="py-2 px-2 text-right">Txns</th>
                        <th className="py-2 px-2.5 text-right">Total (LKR)</th>
                        <th className="py-2 px-3.5 text-right">Share</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {computedReport.categoryBreakdown.map((c) => (
                        <tr key={c.key} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                          <td className="py-2 px-3.5 font-medium text-slate-900 dark:text-slate-100">
                            {c.category}
                          </td>
                          <td className="py-2 px-2">
                            <span
                              className={`text-[10px] font-bold uppercase ${
                                c.direction === 'LODGED'
                                  ? 'text-emerald-700 dark:text-emerald-400'
                                  : 'text-amber-700 dark:text-amber-400'
                              }`}
                            >
                              {c.direction}
                            </span>
                          </td>
                          <td className="py-2 px-2 text-right font-mono tabular-nums">{c.count}</td>
                          <td className="py-2 px-2.5 text-right font-mono tabular-nums font-semibold whitespace-nowrap">
                            {formatLkr(c.totalLkr)}
                          </td>
                          <td className="py-2 px-3.5 text-right font-mono tabular-nums text-slate-500 dark:text-slate-400">
                            {c.sharePct.toFixed(1)}%
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800 dark:text-slate-100">
                  Teller Activity &amp; Cash Bags Summary ({computedReport.tellerBreakdown.length})
                </h3>
              </div>
              {computedReport.tellerBreakdown.length === 0 ? (
                <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
                  No teller activity recorded in this period.
                </div>
              ) : (
                <div className="overflow-x-auto max-h-[380px]">
                  <table className="w-full text-xs border-collapse">
                    <thead className="sticky top-0 bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 text-[11px] text-slate-500 dark:text-slate-400">
                      <tr>
                        <th className="py-2 px-3.5 text-left">Teller No</th>
                        <th className="py-2 px-2 text-right">Txns</th>
                        <th className="py-2 px-2.5 text-right">Lodged (+)</th>
                        <th className="py-2 px-2.5 text-right">Issued (-)</th>
                        <th className="py-2 px-3.5 text-right">Bags Held</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-mono tabular-nums">
                      {computedReport.tellerBreakdown.map((t) => (
                        <tr key={t.tellerKey} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                          <td className="py-2 px-3.5 font-bold text-slate-900 dark:text-white whitespace-nowrap">
                            {t.tellerNumber}
                          </td>
                          <td className="py-2 px-2 text-right">{t.movementCount}</td>
                          <td className="py-2 px-2.5 text-right text-emerald-700 dark:text-emerald-400 whitespace-nowrap">
                            {formatLkr(t.lodgedLkr, false)}
                          </td>
                          <td className="py-2 px-2.5 text-right text-amber-700 dark:text-amber-400 whitespace-nowrap">
                            {formatLkr(t.issuedLkr, false)}
                          </td>
                          <td className="py-2 px-3.5 text-right font-semibold text-indigo-700 dark:text-indigo-400 whitespace-nowrap">
                            {formatLkr(t.bagsHeldLkr, false)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
            <div className="space-y-1">
              <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                EOD Closing Progression
              </div>
              <div className="font-mono tabular-nums text-slate-900 dark:text-white font-semibold">
                Latest ({eodSummary.latestDate || 'N/A'}):{' '}
                {eodSummary.latestClosingTotalLkr !== null
                  ? formatLkr(eodSummary.latestClosingTotalLkr)
                  : '—'}
              </div>
              <div className="font-mono tabular-nums text-[11px] text-slate-500 dark:text-slate-400">
                Earliest Open ({eodSummary.earliestDate || 'N/A'}):{' '}
                {eodSummary.earliestOpeningTotalLkr !== null
                  ? formatLkr(eodSummary.earliestOpeningTotalLkr)
                  : '—'}
              </div>
            </div>

            <div className="space-y-1 md:border-l md:border-slate-200 dark:md:border-slate-800 md:pl-4">
              <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Teller Cash Bags in Period
              </div>
              <div className="font-mono tabular-nums text-slate-900 dark:text-white font-semibold">
                Lodged: {formatLkr(cashBagSummary.lodgedInPeriodLkr)} ({cashBagSummary.lodgedInPeriodCount})
              </div>
              <div className="font-mono tabular-nums text-[11px] text-slate-500 dark:text-slate-400">
                Issued: {formatLkr(cashBagSummary.issuedInPeriodLkr)} ({cashBagSummary.issuedInPeriodCount}) · Held: {formatLkr(cashBagSummary.heldTotalLkr)}
              </div>
            </div>

            <div className="space-y-1 md:border-l md:border-slate-200 dark:md:border-slate-800 md:pl-4">
              <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Extension Branch Authorizations
              </div>
              <div className="font-mono tabular-nums text-slate-900 dark:text-white font-semibold">
                Authorized: {formatLkr(extensionSummary.approvedTotalLkr)} ({extensionSummary.approvedCount})
              </div>
              <div className="font-mono tabular-nums text-[11px] text-slate-500 dark:text-slate-400">
                Pending/Rec: {extensionSummary.pendingCount} ({formatLkr(extensionSummary.pendingTotalLkr, false)}) · Rejected: {extensionSummary.rejectedCount}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Sub-tab: Itemized Cash Lodging & Cash Issuing Ledger */}
      {reportSubTab === 'ledger' && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="font-bold text-slate-900 dark:text-white">
              Filtered Transactions Ledger ({computedReport.filteredMovements.length})
            </div>
            <div className="flex flex-wrap items-center gap-3 font-mono tabular-nums text-[11px]">
              <span className="text-emerald-700 dark:text-emerald-400 font-semibold">
                Lodging ({totals.lodgedCount}): {formatLkr(totals.totalLodgedLkr)}
              </span>
              <span className="text-amber-700 dark:text-amber-400 font-semibold">
                Issuing ({totals.issuedCount}): {formatLkr(totals.totalIssuedLkr)}
              </span>
              <span className="text-slate-900 dark:text-white font-bold">
                Net: {totals.netFlowLkr > 0 ? `+${formatLkr(totals.netFlowLkr)}` : formatLkr(totals.netFlowLkr)}
              </span>
            </div>
          </div>
          {computedReport.filteredMovements.length === 0 ? (
            <div className="p-10 text-center space-y-2">
              <div className="text-sm font-semibold text-slate-800 dark:text-slate-200">
                No transactions found for the selected period and filters
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Try switching the period preset to Last 03 Months or Lifetime, or resetting filters.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 text-[11px] text-slate-500 dark:text-slate-400">
                    <th className="py-2.5 px-3.5">Date / Br</th>
                    <th className="py-2.5 px-2.5">Ref No</th>
                    <th className="py-2.5 px-2.5">Direction</th>
                    <th className="py-2.5 px-2.5">Books</th>
                    <th className="py-2.5 px-2.5">Category &amp; Teller</th>
                    <th className="py-2.5 px-2.5">Status &amp; Sign-Off</th>
                    <th className="py-2.5 px-3.5 text-right">Amount (LKR)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {computedReport.filteredMovements.map((m) => (
                    <tr key={m.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                      <td className="py-2.5 px-3.5 whitespace-nowrap">
                        <div className="font-mono font-semibold text-slate-900 dark:text-white">
                          {m.date}
                        </div>
                        <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                          {m.branchCode}
                        </div>
                      </td>
                      <td className="py-2.5 px-2.5 font-mono font-semibold text-slate-800 dark:text-slate-200 whitespace-nowrap">
                        {m.referenceNo}
                      </td>
                      <td className="py-2.5 px-2.5 whitespace-nowrap">
                        <span
                          className={`font-bold text-[11px] ${
                            m.direction === 'LODGED'
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-amber-700 dark:text-amber-400'
                          }`}
                        >
                          {m.direction === 'LODGED' ? 'LODGED (+)' : 'ISSUED (-)'}
                        </span>
                      </td>
                      <td className="py-2.5 px-2.5 text-slate-700 dark:text-slate-300 whitespace-nowrap">
                        {getMovementBookShortLabel(m)}
                      </td>
                      <td className="py-2.5 px-2.5 max-w-xs">
                        <div className="font-semibold text-slate-900 dark:text-white truncate">
                          {m.category} · <span className="font-mono">{m.counterparty}</span>
                        </div>
                        {m.remarks && (
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                            {m.remarks}
                          </div>
                        )}
                      </td>
                      <td className="py-2.5 px-2.5 whitespace-nowrap">
                        <span
                          className={`inline-flex px-2 py-0.5 rounded border text-[10px] font-bold uppercase ${STATUS_STYLE[m.status]}`}
                        >
                          {m.status}
                        </span>
                        <div className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5">
                          {m.makerName}
                          {m.checkerName ? ` → ${m.checkerName}` : ''}
                        </div>
                      </td>
                      <td className="py-2.5 px-3.5 text-right font-mono tabular-nums font-bold text-slate-900 dark:text-white whitespace-nowrap">
                        {formatLkr(m.totalAmount)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Sub-tab: Daily EOD History */}
      {reportSubTab === 'daily' && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          {computedReport.dailyTrend.length === 0 ? (
            <div className="p-10 text-center text-xs text-slate-500 dark:text-slate-400">
              No daily movement or EOD register records found for this period.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 text-[11px] text-slate-500 dark:text-slate-400">
                    <th className="py-2.5 px-3.5">Date</th>
                    <th className="py-2.5 px-2 text-right">Txns</th>
                    <th className="py-2.5 px-2.5 text-right">Approved Lodged (+)</th>
                    <th className="py-2.5 px-2.5 text-right">Approved Issued (-)</th>
                    <th className="py-2.5 px-2.5 text-right">Net Flow</th>
                    <th className="py-2.5 px-2.5 text-right">EOD Closing</th>
                    <th className="py-2.5 px-3.5">EOD Status / Hash</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-mono tabular-nums">
                  {computedReport.dailyTrend.map((d) => (
                    <tr key={d.date} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                      <td className="py-2.5 px-3.5 font-bold text-slate-900 dark:text-white whitespace-nowrap">
                        {d.date}
                      </td>
                      <td className="py-2.5 px-2 text-right">{d.movementCount}</td>
                      <td className="py-2.5 px-2.5 text-right text-emerald-700 dark:text-emerald-400 whitespace-nowrap">
                        {formatLkr(d.approvedLodgedLkr)}
                      </td>
                      <td className="py-2.5 px-2.5 text-right text-amber-700 dark:text-amber-400 whitespace-nowrap">
                        {formatLkr(d.approvedIssuedLkr)}
                      </td>
                      <td className="py-2.5 px-2.5 text-right font-semibold whitespace-nowrap">
                        {d.netFlowLkr > 0 ? `+${formatLkr(d.netFlowLkr)}` : formatLkr(d.netFlowLkr)}
                      </td>
                      <td className="py-2.5 px-2.5 text-right font-bold text-slate-900 dark:text-white whitespace-nowrap">
                        {d.closingTotalLkr !== null ? formatLkr(d.closingTotalLkr) : '—'}
                      </td>
                      <td className="py-2.5 px-3.5 font-sans text-[11px] text-slate-700 dark:text-slate-300">
                        <span className="font-semibold">{d.eodStatus}</span>
                        {d.verificationHash !== '—' && (
                          <span className="font-mono text-slate-500 dark:text-slate-400">
                            {' '}
                            · {d.verificationHash}
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Sub-tab: Cash Bags & Extensions */}
      {reportSubTab === 'custody' && (
        <div className="space-y-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800 dark:text-slate-100">
                Teller Cash Bags ({computedReport.tellerCashBags.length})
              </h3>
              <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                Held: {formatLkr(cashBagSummary.heldTotalLkr)}
              </span>
            </div>
            {computedReport.tellerCashBags.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
                No teller cash bags recorded in this period.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 text-[11px] text-slate-500 dark:text-slate-400">
                      <th className="py-2 px-3.5">Teller No</th>
                      <th className="py-2 px-2.5">Branch</th>
                      <th className="py-2 px-2.5">Lodge Date</th>
                      <th className="py-2 px-2.5">Issued Date</th>
                      <th className="py-2 px-2.5">Status</th>
                      <th className="py-2 px-2.5">Custody</th>
                      <th className="py-2 px-3.5 text-right">Amount (LKR)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {computedReport.tellerCashBags.map((bag) => (
                      <tr key={bag.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                        <td className="py-2 px-3.5 font-mono font-bold text-slate-900 dark:text-white whitespace-nowrap">
                          {bag.tellerNumber}
                        </td>
                        <td className="py-2 px-2.5 font-mono">{bag.branchCode}</td>
                        <td className="py-2 px-2.5 font-mono whitespace-nowrap">{bag.lodgeDate}</td>
                        <td className="py-2 px-2.5 font-mono whitespace-nowrap">{bag.issuedDate || '—'}</td>
                        <td className="py-2 px-2.5">
                          <span
                            className={`inline-flex px-2 py-0.5 rounded border text-[10px] font-bold uppercase ${
                              bag.status === 'HELD'
                                ? 'text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/60 border-indigo-200 dark:border-indigo-800'
                                : 'text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/60 border-emerald-200 dark:border-emerald-800'
                            }`}
                          >
                            {bag.status}
                          </span>
                        </td>
                        <td className="py-2 px-2.5 text-[11px] text-slate-600 dark:text-slate-400">
                          In: {bag.lodgedByName}
                          {bag.issuedByName ? ` · Out: ${bag.issuedByName}` : ''}
                        </td>
                        <td className="py-2 px-3.5 text-right font-mono tabular-nums font-bold text-slate-900 dark:text-white whitespace-nowrap">
                          {formatLkr(bag.amountLkr)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800 dark:text-slate-100">
                Extension Branch Balance Submissions ({computedReport.extensionBalances.length})
              </h3>
              <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                Authorized: {formatLkr(extensionSummary.approvedTotalLkr)}
              </span>
            </div>
            {computedReport.extensionBalances.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
                No extension branch submissions recorded for this period.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 text-[11px] text-slate-500 dark:text-slate-400">
                      <th className="py-2 px-3.5">Date</th>
                      <th className="py-2 px-2.5">Extension Branch</th>
                      <th className="py-2 px-2.5">Parent</th>
                      <th className="py-2 px-2.5">Status</th>
                      <th className="py-2 px-2.5">Authorizers</th>
                      <th className="py-2 px-3.5 text-right">Balance (LKR)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {computedReport.extensionBalances.map((ext) => (
                      <tr key={ext.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                        <td className="py-2 px-3.5 font-mono whitespace-nowrap">{ext.date}</td>
                        <td className="py-2 px-2.5 font-semibold text-slate-900 dark:text-white">
                          <span className="font-mono">{ext.branchCode}</span> — {ext.branchName}
                        </td>
                        <td className="py-2 px-2.5 font-mono">{ext.parentBranchCode}</td>
                        <td className="py-2 px-2.5">
                          <span
                            className={`inline-flex px-2 py-0.5 rounded border text-[10px] font-bold uppercase ${STATUS_STYLE[ext.status]}`}
                          >
                            {ext.status}
                          </span>
                        </td>
                        <td className="py-2 px-2.5 text-[11px] text-slate-600 dark:text-slate-400">
                          Teller: {ext.submittedByName}
                          {ext.checkerName ? ` · Mgr: ${ext.checkerName}` : ''}
                        </td>
                        <td className="py-2 px-3.5 text-right font-mono tabular-nums font-bold text-slate-900 dark:text-white whitespace-nowrap">
                          {formatLkr(ext.totalLkr)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Sub-tab: Audit Trail */}
      {reportSubTab === 'audit' && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800 dark:text-slate-100">
              Filtered Audit Trail Events ({computedReport.filteredAuditLogs.length})
            </h3>
          </div>
          {computedReport.filteredAuditLogs.length === 0 ? (
            <div className="p-10 text-center text-xs text-slate-500 dark:text-slate-400">
              No audit events matched the selected period and filters.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 text-[11px] text-slate-500 dark:text-slate-400">
                    <th className="py-2.5 px-3.5">Date / Br</th>
                    <th className="py-2.5 px-2.5">Action</th>
                    <th className="py-2.5 px-2.5">Actor</th>
                    <th className="py-2.5 px-2.5">Summary</th>
                    <th className="py-2.5 px-3.5 text-right">Amount (LKR)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {computedReport.filteredAuditLogs.map((a) => (
                    <tr key={a.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                      <td className="py-2.5 px-3.5 font-mono whitespace-nowrap">
                        <div className="font-semibold text-slate-900 dark:text-white">{a.date}</div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">{a.branchCode}</div>
                      </td>
                      <td className="py-2.5 px-2.5 font-mono font-semibold text-indigo-700 dark:text-indigo-400 whitespace-nowrap">
                        {a.action}
                      </td>
                      <td className="py-2.5 px-2.5 whitespace-nowrap">
                        <div className="font-medium text-slate-900 dark:text-white">{a.actorName}</div>
                        <div className="text-[10px] font-mono text-slate-500 dark:text-slate-400">
                          {a.actorEmployeeId} · {a.actedAsRole || a.actorRole}
                        </div>
                      </td>
                      <td className="py-2.5 px-2.5 text-slate-700 dark:text-slate-300 max-w-md">
                        {a.summary}
                      </td>
                      <td className="py-2.5 px-3.5 text-right font-mono tabular-nums font-semibold whitespace-nowrap">
                        {typeof a.amountLkr === 'number' ? formatLkr(a.amountLkr) : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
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
