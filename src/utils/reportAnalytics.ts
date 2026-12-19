import {
  BranchPeriodReportData,
  DailyBalanceRecord,
  ExtensionBranchBalance,
  MovementDirection,
  MovementStatus,
  ReportBranchScope,
  ReportExportSections,
  ReportPeriodPreset,
  ReportTypeCategory,
  TellerCashBag,
  VaultAuditLog,
  VaultBookType,
  VaultMovement,
  VaultMovementBookType,
} from '../types/vault';
import {
  getMovementBookAmounts,
  getMovementBookShortLabel,
  normalizeTellerNumber,
  VAULT_BOOKS,
} from './vaultMath';

export const DEFAULT_EXPORT_SECTIONS: ReportExportSections = {
  summary: true,
  lodging: true,
  issuing: true,
  booksAndCategories: true,
  tellersAndBags: true,
  dailyEod: true,
  extensions: true,
  auditLogs: true,
};

export interface ReportFilterOptions {
  preset: ReportPeriodPreset;
  periodLabel: string;
  fromDate: string;
  toDate: string;
  isLifetime: boolean;
  scope: ReportBranchScope;
  branchCode: string;
  branchName: string;
  scopeLabel: string;
  branchFilter: string;
  reportType?: ReportTypeCategory;
  directionFilter: 'ALL' | MovementDirection;
  selectedDirections?: MovementDirection[];
  statusFilter: 'ALL' | MovementStatus;
  bookFilter: VaultMovementBookType;
  selectedBooks?: VaultBookType[];
  categoryFilter: string;
  tellerFilter: string;
  searchQuery: string;
  preparedBy: string;
  exportSections: ReportExportSections;
}

export interface ReportStatusRow {
  status: MovementStatus;
  label: string;
  count: number;
  lodgedLkr: number;
  issuedLkr: number;
  netLkr: number;
  grossLkr: number;
}

export interface ReportBookRow {
  bookType: VaultBookType;
  label: string;
  movementCount: number;
  lodgedLkr: number;
  issuedLkr: number;
  netLkr: number;
  latestClosingLkr: number;
}

export interface ReportCategoryRow {
  key: string;
  category: string;
  direction: MovementDirection;
  count: number;
  totalLkr: number;
  avgLkr: number;
  sharePct: number;
}

export interface ReportTellerRow {
  tellerKey: string;
  tellerNumber: string;
  movementCount: number;
  lodgedCount: number;
  lodgedLkr: number;
  issuedCount: number;
  issuedLkr: number;
  netLkr: number;
  bagsLodgedLkr: number;
  bagsIssuedLkr: number;
  bagsHeldLkr: number;
}

export interface ReportDailyRow {
  date: string;
  movementCount: number;
  approvedLodgedLkr: number;
  approvedIssuedLkr: number;
  netFlowLkr: number;
  totalLodgedAllStatusesLkr: number;
  totalIssuedAllStatusesLkr: number;
  openingTotalLkr: number | null;
  closingTotalLkr: number | null;
  eodStatus: string;
  verificationHash: string;
  branchesCount: number;
}

export interface ComputedPeriodReport {
  meta: ReportFilterOptions & { generatedAt: string };
  exportSections: ReportExportSections;
  filteredMovements: VaultMovement[];
  lodgingMovements: VaultMovement[];
  issuingMovements: VaultMovement[];
  dailyBalances: DailyBalanceRecord[];
  extensionBalances: ExtensionBranchBalance[];
  tellerCashBags: TellerCashBag[];
  filteredAuditLogs: VaultAuditLog[];
  auditLogCount: number;
  totals: {
    totalTransactions: number;
    lodgedCount: number;
    totalLodgedLkr: number;
    issuedCount: number;
    totalIssuedLkr: number;
    netFlowLkr: number;
    grossTurnoverLkr: number;
    avgTransactionLkr: number;
    approvedTransactions: number;
    approvedLodgedCount: number;
    approvedLodgedLkr: number;
    approvedIssuedCount: number;
    approvedIssuedLkr: number;
    approvedNetFlowLkr: number;
    pendingTransactions: number;
    recommendedTransactions: number;
    rejectedTransactions: number;
  };
  eodSummary: {
    totalRecords: number;
    closedCount: number;
    openCount: number;
    earliestDate: string | null;
    earliestOpeningTotalLkr: number | null;
    latestDate: string | null;
    latestClosingTotalLkr: number | null;
  };
  cashBagSummary: {
    totalRecords: number;
    heldCount: number;
    heldTotalLkr: number;
    lodgedInPeriodCount: number;
    lodgedInPeriodLkr: number;
    issuedInPeriodCount: number;
    issuedInPeriodLkr: number;
  };
  extensionSummary: {
    totalRecords: number;
    approvedCount: number;
    approvedTotalLkr: number;
    pendingCount: number;
    pendingTotalLkr: number;
    rejectedCount: number;
  };
  statusBreakdown: ReportStatusRow[];
  bookBreakdown: ReportBookRow[];
  categoryBreakdown: ReportCategoryRow[];
  tellerBreakdown: ReportTellerRow[];
  dailyTrend: ReportDailyRow[];
}

export function extractReportFilterOptions(data: BranchPeriodReportData): {
  branches: Array<{ code: string; name: string }>;
  categories: string[];
  tellers: string[];
} {
  const branchMap = new Map<string, string>();
  const categorySet = new Set<string>();
  const tellerMap = new Map<string, string>();

  for (const m of data.movements) {
    if (m.branchCode) {
      branchMap.set(m.branchCode, m.branchName || m.branchCode);
    }
    if (m.category && m.category.trim()) {
      categorySet.add(m.category.trim());
    }
    const rawTeller = (m.counterparty || '').trim();
    if (rawTeller) {
      const key = normalizeTellerNumber(rawTeller);
      if (key && !tellerMap.has(key)) {
        tellerMap.set(key, rawTeller.toUpperCase());
      }
    }
  }

  for (const d of data.dailyBalances) {
    if (d.branchCode && !branchMap.has(d.branchCode)) {
      branchMap.set(d.branchCode, d.branchName || d.branchCode);
    }
  }

  for (const b of data.tellerCashBags) {
    if (b.branchCode && !branchMap.has(b.branchCode)) {
      branchMap.set(b.branchCode, b.branchName || b.branchCode);
    }
    const rawTeller = (b.tellerNumber || '').trim();
    if (rawTeller) {
      const key = normalizeTellerNumber(rawTeller);
      if (key && !tellerMap.has(key)) {
        tellerMap.set(key, rawTeller.toUpperCase());
      }
    }
  }

  return {
    branches: Array.from(branchMap.entries())
      .map(([code, name]) => ({ code, name }))
      .sort((a, b) => a.code.localeCompare(b.code, undefined, { numeric: true })),
    categories: Array.from(categorySet).sort((a, b) =>
      a.localeCompare(b, undefined, { sensitivity: 'base' })
    ),
    tellers: Array.from(tellerMap.values()).sort((a, b) =>
      a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' })
    ),
  };
}

export function matchesMovementFilters(
  m: VaultMovement,
  filters: Pick<
    ReportFilterOptions,
    | 'branchFilter'
    | 'directionFilter'
    | 'selectedDirections'
    | 'statusFilter'
    | 'bookFilter'
    | 'selectedBooks'
    | 'categoryFilter'
    | 'tellerFilter'
    | 'searchQuery'
  >
): boolean {
  if (filters.branchFilter !== 'ALL' && m.branchCode !== filters.branchFilter) {
    return false;
  }
  if (filters.selectedDirections !== undefined) {
    if (filters.selectedDirections.length === 0) {
      return false;
    }
    if (!filters.selectedDirections.includes(m.direction)) {
      return false;
    }
  } else if (filters.directionFilter !== 'ALL' && m.direction !== filters.directionFilter) {
    return false;
  }
  if (filters.statusFilter !== 'ALL' && m.status !== filters.statusFilter) {
    return false;
  }
  if (filters.selectedBooks !== undefined) {
    if (filters.selectedBooks.length === 0) {
      return false;
    }
    if (filters.selectedBooks.length < 4) {
      const bookAmts = getMovementBookAmounts(m);
      const matchesAnyBook = filters.selectedBooks.some(
        (b) => (bookAmts[b] || 0) > 0 || m.bookType === b
      );
      if (!matchesAnyBook) {
        return false;
      }
    }
  } else if (filters.bookFilter !== 'ALL') {
    const bookAmts = getMovementBookAmounts(m);
    if ((bookAmts[filters.bookFilter] || 0) <= 0 && m.bookType !== filters.bookFilter) {
      return false;
    }
  }
  if (filters.categoryFilter !== 'ALL') {
    if ((m.category || '').trim().toLowerCase() !== filters.categoryFilter.trim().toLowerCase()) {
      return false;
    }
  }
  if (filters.tellerFilter !== 'ALL') {
    const targetKey = normalizeTellerNumber(filters.tellerFilter);
    const mKey = normalizeTellerNumber(m.counterparty || '');
    if (mKey !== targetKey) {
      return false;
    }
  }
  const q = filters.searchQuery.trim().toLowerCase();
  if (q) {
    const haystack = [
      m.referenceNo,
      m.category,
      m.counterparty,
      m.remarks || '',
      m.branchCode,
      m.branchName,
      m.makerName,
      m.makerEmployeeId,
      m.supervisorName || '',
      m.checkerName || '',
      getMovementBookShortLabel(m),
    ]
      .join(' ')
      .toLowerCase();
    if (!haystack.includes(q)) return false;
  }
  return true;
}

export function buildComputedPeriodReport(
  data: BranchPeriodReportData,
  options: ReportFilterOptions
): ComputedPeriodReport {
  const filteredMovements = data.movements.filter((m) => matchesMovementFilters(m, options));
  const lodgingMovements = filteredMovements.filter((m) => m.direction === 'LODGED');
  const issuingMovements = filteredMovements.filter((m) => m.direction === 'ISSUED');

  const filteredDailyBalances = data.dailyBalances.filter((d) =>
    options.branchFilter === 'ALL' ? true : d.branchCode === options.branchFilter
  );

  const filteredExtensions = data.extensionBalances.filter((e) => {
    if (options.branchFilter !== 'ALL' && e.branchCode !== options.branchFilter && e.parentBranchCode !== options.branchFilter) {
      return false;
    }
    if (options.statusFilter !== 'ALL' && e.status !== options.statusFilter) {
      return false;
    }
    const q = options.searchQuery.trim().toLowerCase();
    if (q) {
      const hay = `${e.branchCode} ${e.branchName} ${e.parentBranchCode} ${e.submittedByName} ${e.checkerName || ''}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const searchLower = options.searchQuery.trim().toLowerCase();
  const filteredAuditLogs = data.auditLogs.filter((a) => {
    if (options.branchFilter !== 'ALL' && a.branchCode !== options.branchFilter) {
      return false;
    }
    if (searchLower) {
      const hay = `${a.action} ${a.branchCode} ${a.actorName} ${a.actorEmployeeId} ${a.summary} ${a.targetType}`.toLowerCase();
      if (!hay.includes(searchLower)) return false;
    }
    return true;
  });

  let lodgedCount = 0;
  let totalLodgedLkr = 0;
  let issuedCount = 0;
  let totalIssuedLkr = 0;
  let approvedTransactions = 0;
  let approvedLodgedCount = 0;
  let approvedLodgedLkr = 0;
  let approvedIssuedCount = 0;
  let approvedIssuedLkr = 0;
  let pendingTransactions = 0;
  let recommendedTransactions = 0;
  let rejectedTransactions = 0;

  const statusMap: Record<MovementStatus, ReportStatusRow> = {
    APPROVED: { status: 'APPROVED', label: 'Approved', count: 0, lodgedLkr: 0, issuedLkr: 0, netLkr: 0, grossLkr: 0 },
    RECOMMENDED: { status: 'RECOMMENDED', label: 'Recommended', count: 0, lodgedLkr: 0, issuedLkr: 0, netLkr: 0, grossLkr: 0 },
    PENDING: { status: 'PENDING', label: 'Pending', count: 0, lodgedLkr: 0, issuedLkr: 0, netLkr: 0, grossLkr: 0 },
    REJECTED: { status: 'REJECTED', label: 'Rejected', count: 0, lodgedLkr: 0, issuedLkr: 0, netLkr: 0, grossLkr: 0 },
  };

  const bookMap: Record<VaultBookType, ReportBookRow> = {
    RUNNING_CASH: { bookType: 'RUNNING_CASH', label: 'Running Cash Book', movementCount: 0, lodgedLkr: 0, issuedLkr: 0, netLkr: 0, latestClosingLkr: 0 },
    NEW_NOTES: { bookType: 'NEW_NOTES', label: 'New Notes Book', movementCount: 0, lodgedLkr: 0, issuedLkr: 0, netLkr: 0, latestClosingLkr: 0 },
    COINS: { bookType: 'COINS', label: 'Coins Book', movementCount: 0, lodgedLkr: 0, issuedLkr: 0, netLkr: 0, latestClosingLkr: 0 },
    SUNDRIES: { bookType: 'SUNDRIES', label: 'Sundries & Unserviceable', movementCount: 0, lodgedLkr: 0, issuedLkr: 0, netLkr: 0, latestClosingLkr: 0 },
  };

  const categoryMap = new Map<string, ReportCategoryRow>();
  const tellerMap = new Map<string, ReportTellerRow>();
  const dailyAccMap = new Map<
    string,
    {
      date: string;
      movementCount: number;
      approvedLodgedLkr: number;
      approvedIssuedLkr: number;
      totalLodgedAllStatusesLkr: number;
      totalIssuedAllStatusesLkr: number;
      branches: Set<string>;
      eodRecords: DailyBalanceRecord[];
    }
  >();

  const ensureDaily = (date: string) => {
    let entry = dailyAccMap.get(date);
    if (!entry) {
      entry = {
        date,
        movementCount: 0,
        approvedLodgedLkr: 0,
        approvedIssuedLkr: 0,
        totalLodgedAllStatusesLkr: 0,
        totalIssuedAllStatusesLkr: 0,
        branches: new Set(),
        eodRecords: [],
      };
      dailyAccMap.set(date, entry);
    }
    return entry;
  };

  const ensureTeller = (rawTeller: string) => {
    const clean = normalizeTellerNumber(rawTeller || 'UNSPECIFIED') || 'UNSPECIFIED';
    let row = tellerMap.get(clean);
    if (!row) {
      row = {
        tellerKey: clean,
        tellerNumber: rawTeller?.trim() || clean,
        movementCount: 0,
        lodgedCount: 0,
        lodgedLkr: 0,
        issuedCount: 0,
        issuedLkr: 0,
        netLkr: 0,
        bagsLodgedLkr: 0,
        bagsIssuedLkr: 0,
        bagsHeldLkr: 0,
      };
      tellerMap.set(clean, row);
    }
    return row;
  };

  for (const m of filteredMovements) {
    const amt = Number(m.totalAmount || 0);
    if (!Number.isFinite(amt) || amt <= 0) continue;

    if (m.direction === 'LODGED') {
      lodgedCount += 1;
      totalLodgedLkr += amt;
    } else {
      issuedCount += 1;
      totalIssuedLkr += amt;
    }

    if (m.status === 'APPROVED') {
      approvedTransactions += 1;
      if (m.direction === 'LODGED') {
        approvedLodgedCount += 1;
        approvedLodgedLkr += amt;
      } else {
        approvedIssuedCount += 1;
        approvedIssuedLkr += amt;
      }
    } else if (m.status === 'PENDING') {
      pendingTransactions += 1;
    } else if (m.status === 'RECOMMENDED') {
      recommendedTransactions += 1;
    } else if (m.status === 'REJECTED') {
      rejectedTransactions += 1;
    }

    const stRow = statusMap[m.status];
    if (stRow) {
      stRow.count += 1;
      if (m.direction === 'LODGED') stRow.lodgedLkr += amt;
      else stRow.issuedLkr += amt;
      stRow.grossLkr += amt;
      stRow.netLkr = stRow.lodgedLkr - stRow.issuedLkr;
    }

    const bookAmts = getMovementBookAmounts(m);
    for (const book of VAULT_BOOKS) {
      const bAmt = bookAmts[book.type] || 0;
      if (bAmt > 0) {
        const bRow = bookMap[book.type];
        bRow.movementCount += 1;
        if (m.direction === 'LODGED') bRow.lodgedLkr += bAmt;
        else bRow.issuedLkr += bAmt;
        bRow.netLkr = bRow.lodgedLkr - bRow.issuedLkr;
      }
    }

    const catName = (m.category || 'Uncategorized').trim();
    const catKey = `${m.direction}::${catName.toLowerCase()}`;
    const existingCat = categoryMap.get(catKey);
    if (existingCat) {
      existingCat.count += 1;
      existingCat.totalLkr += amt;
      existingCat.avgLkr = existingCat.totalLkr / existingCat.count;
    } else {
      categoryMap.set(catKey, {
        key: catKey,
        category: catName,
        direction: m.direction,
        count: 1,
        totalLkr: amt,
        avgLkr: amt,
        sharePct: 0,
      });
    }

    const tRow = ensureTeller(m.counterparty || 'UNSPECIFIED');
    tRow.movementCount += 1;
    if (m.direction === 'LODGED') {
      tRow.lodgedCount += 1;
      tRow.lodgedLkr += amt;
    } else {
      tRow.issuedCount += 1;
      tRow.issuedLkr += amt;
    }
    tRow.netLkr = tRow.lodgedLkr - tRow.issuedLkr;

    const dAcc = ensureDaily(m.date);
    dAcc.movementCount += 1;
    dAcc.branches.add(m.branchCode);
    if (m.direction === 'LODGED') {
      dAcc.totalLodgedAllStatusesLkr += amt;
      if (m.status === 'APPROVED') dAcc.approvedLodgedLkr += amt;
    } else {
      dAcc.totalIssuedAllStatusesLkr += amt;
      if (m.status === 'APPROVED') dAcc.approvedIssuedLkr += amt;
    }
  }

  for (const b of filteredDailyBalances) {
    const dAcc = ensureDaily(b.date);
    dAcc.branches.add(b.branchCode);
    dAcc.eodRecords.push(b);
  }

  const latestDaily = filteredDailyBalances[0];
  if (latestDaily?.expectedClosingBooks) {
    for (const book of VAULT_BOOKS) {
      const counts = latestDaily.expectedClosingBooks[book.type];
      if (counts) {
        let sum = 0;
        for (const denom of book.denominations) {
          sum += denom * Number(counts[String(denom)] || 0);
        }
        bookMap[book.type].latestClosingLkr = sum;
      }
    }
  }

  // Teller cash bag summaries within range & filters
  const filteredBags = data.tellerCashBags.filter((bag) => {
    if (options.branchFilter !== 'ALL' && bag.branchCode !== options.branchFilter) {
      return false;
    }
    if (options.tellerFilter !== 'ALL') {
      if (normalizeTellerNumber(bag.tellerNumber) !== normalizeTellerNumber(options.tellerFilter)) {
        return false;
      }
    }
    if (!searchLower) return true;
    return [
      bag.tellerNumber,
      bag.branchCode,
      bag.branchName,
      bag.remarks || '',
      bag.lodgedByName,
      bag.issuedByName || '',
      bag.status,
    ]
      .join(' ')
      .toLowerCase()
      .includes(searchLower);
  });

  let heldCount = 0;
  let heldTotalLkr = 0;
  let lodgedInPeriodCount = 0;
  let lodgedInPeriodLkr = 0;
  let issuedInPeriodCount = 0;
  let issuedInPeriodLkr = 0;

  for (const bag of filteredBags) {
    const amt = Number(bag.amountLkr || 0);
    if (!Number.isFinite(amt) || amt <= 0) continue;
    const tRow = ensureTeller(bag.tellerNumber);
    const lodgedInRange =
      options.isLifetime || (bag.lodgeDate >= options.fromDate && bag.lodgeDate <= options.toDate);
    const issuedInRange =
      bag.status === 'ISSUED' &&
      Boolean(bag.issuedDate) &&
      (options.isLifetime ||
        (String(bag.issuedDate) >= options.fromDate && String(bag.issuedDate) <= options.toDate));

    if (bag.status === 'HELD') {
      heldCount += 1;
      heldTotalLkr += amt;
      tRow.bagsHeldLkr += amt;
    }
    if (lodgedInRange) {
      lodgedInPeriodCount += 1;
      lodgedInPeriodLkr += amt;
      tRow.bagsLodgedLkr += amt;
    }
    if (issuedInRange) {
      issuedInPeriodCount += 1;
      issuedInPeriodLkr += amt;
      tRow.bagsIssuedLkr += amt;
    }
  }

  const categoryBreakdown = Array.from(categoryMap.values())
    .map((c) => {
      const denom = c.direction === 'LODGED' ? totalLodgedLkr : totalIssuedLkr;
      return {
        ...c,
        sharePct: denom > 0 ? Math.round((c.totalLkr / denom) * 1000) / 10 : 0,
      };
    })
    .sort((a, b) => b.totalLkr - a.totalLkr);

  const tellerBreakdown = Array.from(tellerMap.values()).sort((a, b) =>
    a.tellerNumber.localeCompare(b.tellerNumber, undefined, { numeric: true, sensitivity: 'base' })
  );

  const dailyTrend: ReportDailyRow[] = Array.from(dailyAccMap.values())
    .sort((a, b) => b.date.localeCompare(a.date))
    .map((d) => {
      const closedList = d.eodRecords.filter((r) => r.status === 'CLOSED');
      const hasEod = d.eodRecords.length > 0;
      const openingSum = hasEod
        ? d.eodRecords.reduce((s, r) => s + Number(r.openingTotalLkr || 0), 0)
        : null;
      const closingSum = hasEod
        ? d.eodRecords.reduce(
            (s, r) => s + Number(r.physicalCountTotalLkr ?? r.expectedClosingTotalLkr ?? 0),
            0
          )
        : null;
      const eodStatus =
        closedList.length === d.eodRecords.length && hasEod
          ? 'CLOSED'
          : hasEod
          ? d.eodRecords[0].status
          : 'OPEN (No EOD Doc)';
      const verificationHash =
        closedList.length === 1 && closedList[0].verificationHash
          ? closedList[0].verificationHash
          : closedList.length > 1
          ? `${closedList.length} Branches Sealed`
          : '—';

      return {
        date: d.date,
        movementCount: d.movementCount,
        approvedLodgedLkr: d.approvedLodgedLkr,
        approvedIssuedLkr: d.approvedIssuedLkr,
        netFlowLkr: d.approvedLodgedLkr - d.approvedIssuedLkr,
        totalLodgedAllStatusesLkr: d.totalLodgedAllStatusesLkr,
        totalIssuedAllStatusesLkr: d.totalIssuedAllStatusesLkr,
        openingTotalLkr: openingSum,
        closingTotalLkr: closingSum,
        eodStatus,
        verificationHash,
        branchesCount: d.branches.size || 1,
      };
    });

  const sortedBalancesAsc = [...filteredDailyBalances].sort((a, b) =>
    (a.date || '').localeCompare(b.date || '')
  );
  const earliestRecord = sortedBalancesAsc[0] || null;
  const latestRecord = sortedBalancesAsc[sortedBalancesAsc.length - 1] || null;
  const closedBalancesCount = filteredDailyBalances.filter((b) => b.status === 'CLOSED').length;

  const approvedExts = filteredExtensions.filter((e) => e.status === 'APPROVED');
  const pendingExts = filteredExtensions.filter(
    (e) => e.status === 'PENDING' || e.status === 'RECOMMENDED'
  );
  const rejectedExts = filteredExtensions.filter((e) => e.status === 'REJECTED');

  const totalTransactions = filteredMovements.length;
  const grossTurnoverLkr = totalLodgedLkr + totalIssuedLkr;

  return {
    meta: {
      ...options,
      generatedAt: new Date().toLocaleString('en-GB', {
        dateStyle: 'medium',
        timeStyle: 'medium',
      }),
    },
    exportSections: options.exportSections,
    filteredMovements,
    lodgingMovements,
    issuingMovements,
    dailyBalances: filteredDailyBalances,
    extensionBalances: filteredExtensions,
    tellerCashBags: filteredBags,
    filteredAuditLogs,
    auditLogCount: filteredAuditLogs.length,
    totals: {
      totalTransactions,
      lodgedCount,
      totalLodgedLkr,
      issuedCount,
      totalIssuedLkr,
      netFlowLkr: totalLodgedLkr - totalIssuedLkr,
      grossTurnoverLkr,
      avgTransactionLkr: totalTransactions > 0 ? grossTurnoverLkr / totalTransactions : 0,
      approvedTransactions,
      approvedLodgedCount,
      approvedLodgedLkr,
      approvedIssuedCount,
      approvedIssuedLkr,
      approvedNetFlowLkr: approvedLodgedLkr - approvedIssuedLkr,
      pendingTransactions,
      recommendedTransactions,
      rejectedTransactions,
    },
    eodSummary: {
      totalRecords: filteredDailyBalances.length,
      closedCount: closedBalancesCount,
      openCount: filteredDailyBalances.length - closedBalancesCount,
      earliestDate: earliestRecord?.date || null,
      earliestOpeningTotalLkr: earliestRecord ? Number(earliestRecord.openingTotalLkr || 0) : null,
      latestDate: latestRecord?.date || null,
      latestClosingTotalLkr: latestRecord
        ? Number(latestRecord.physicalCountTotalLkr ?? latestRecord.expectedClosingTotalLkr ?? 0)
        : null,
    },
    cashBagSummary: {
      totalRecords: filteredBags.length,
      heldCount,
      heldTotalLkr,
      lodgedInPeriodCount,
      lodgedInPeriodLkr,
      issuedInPeriodCount,
      issuedInPeriodLkr,
    },
    extensionSummary: {
      totalRecords: filteredExtensions.length,
      approvedCount: approvedExts.length,
      approvedTotalLkr: approvedExts.reduce((s, e) => s + Number(e.totalLkr || 0), 0),
      pendingCount: pendingExts.length,
      pendingTotalLkr: pendingExts.reduce((s, e) => s + Number(e.totalLkr || 0), 0),
      rejectedCount: rejectedExts.length,
    },
    statusBreakdown: [
      statusMap.APPROVED,
      statusMap.RECOMMENDED,
      statusMap.PENDING,
      statusMap.REJECTED,
    ],
    bookBreakdown: VAULT_BOOKS.map((b) => bookMap[b.type]),
    categoryBreakdown,
    tellerBreakdown,
    dailyTrend,
  };
}
