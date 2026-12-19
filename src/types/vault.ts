export type VaultRole = 'USER' | 'SUPERVISOR' | 'MANAGER' | 'ADMIN' | 'SUPER_ADMIN';

export type VaultBookType = 'RUNNING_CASH' | 'NEW_NOTES' | 'COINS' | 'SUNDRIES';

export type VaultMovementBookType = VaultBookType | 'ALL';

export type MovementDirection = 'ISSUED' | 'LODGED';

export type TransactionCategoryDirection = MovementDirection | 'BOTH';

export type MovementStatus = 'PENDING' | 'RECOMMENDED' | 'APPROVED' | 'REJECTED';

export type DailyBalanceStatus = 'OPEN' | 'COUNT_SUBMITTED' | 'RECOMMENDED' | 'CLOSED';

export interface ThemePreferences {
  mode: 'system' | 'light' | 'dark' | 'high-contrast';
  highContrastVariant: 'hc-dark' | 'hc-light' | 'hc-amber';
  highContrastAccent: string;
  borderStrength: 'standard' | 'strong';
  focusRingStyle: 'standard' | 'thick';
  reduceTransparency: boolean;
  underlineLinks: boolean;
  updatedAt?: string;
}

export interface VaultUserProfile {
  uid: string;
  docId?: string;
  employeeId: string;
  fullName: string;
  email: string;
  branchCode: string;
  branchName: string;
  role: VaultRole;
  /** Real database role preserved in client memory when a Super Admin uses View-As */
  actualRole?: VaultRole;
  active: boolean;
  themePreference?: ThemePreferences;
  createdAt?: string;
  updatedAt?: string;
  /** Optional legacy fields preserved from existing database records */
  legacyRole?: string;
  /** True when pre-provisioned by email and awaiting the user's first verified sign-in */
  pendingLink?: boolean;
}

export interface VaultBranch {
  id: string;
  docId?: string;
  branchCode: string;
  name: string;
  address?: string;
  telephone?: string;
  email?: string;
  notes?: string;
  active?: boolean;
  isExtension?: boolean;
  parentBranchCode?: string | null;
  createdAt?: string;
  updatedAt?: string;
}

export interface ExtensionBranchBalance {
  id: string; // `${branchCode}_${date}`
  branchCode: string;
  branchName: string;
  parentBranchCode: string;
  date: string; // YYYY-MM-DD
  books: FourBookCounts;
  totalLkr: number;
  remarks?: string | null;
  status: MovementStatus; // PENDING | RECOMMENDED | APPROVED | REJECTED
  submittedByUid: string;
  submittedByName: string;
  submittedByEmployeeId: string;
  submittedByEmail?: string | null;
  submittedAt?: unknown;
  supervisorUid?: string | null;
  supervisorName?: string | null;
  supervisorEmployeeId?: string | null;
  recommendedAt?: unknown;
  checkerUid?: string | null;
  checkerName?: string | null;
  checkerEmployeeId?: string | null;
  rejectedByRole?: string | null;
  rejectionReason?: string | null;
  reviewedAt?: unknown;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type DenominationCounts = Record<string, number>;

export type FourBookCounts = Record<VaultBookType, DenominationCounts>;

export interface CoinPackMultiplier {
  bagSize: number;
  rollSize: number;
}

export type CoinPackConfigMap = Record<string, CoinPackMultiplier>;

export interface VaultOpeningBalance {
  branchCode: string;
  branchName: string;
  effectiveDate: string;
  books: FourBookCounts;
  totalLkr: number;
  updatedByUid: string;
  updatedByName: string;
  updatedAt?: unknown;
}

export interface VaultMovement {
  id: string;
  branchCode: string;
  branchName: string;
  date: string; // YYYY-MM-DD
  bookType: VaultMovementBookType;
  books?: FourBookCounts | null;
  direction: MovementDirection;
  category: string;
  referenceNo: string;
  counterparty: string;
  remarks?: string;
  denominations: DenominationCounts;
  totalAmount: number;
  status: MovementStatus;
  makerUid: string;
  makerName: string;
  makerEmployeeId: string;
  makerEmail?: string;
  makerRole?: string;
  actedAsRole?: string;
  supervisorUid?: string | null;
  supervisorName?: string | null;
  supervisorEmployeeId?: string | null;
  recommendedAt?: unknown;
  checkerUid: string | null;
  checkerName: string | null;
  checkerEmployeeId: string | null;
  rejectedByRole?: string | null;
  rejectionReason: string | null;
  createdAt?: unknown;
  updatedAt?: unknown;
  reviewedAt?: unknown;
}

export interface DailyBalanceRecord {
  id: string; // `${branchCode}_${date}`
  branchCode: string;
  branchName: string;
  date: string; // YYYY-MM-DD
  status: DailyBalanceStatus;
  openingBooks: FourBookCounts;
  approvedIssuedBooks: FourBookCounts;
  approvedLodgedBooks: FourBookCounts;
  expectedClosingBooks: FourBookCounts;
  physicalCountBooks: FourBookCounts;
  openingTotalLkr: number;
  expectedClosingTotalLkr: number;
  physicalCountTotalLkr: number;
  varianceTotalLkr: number;
  varianceRemarks: string | null;
  countedByUid: string | null;
  countedByName: string | null;
  countedByEmployeeId: string | null;
  countedAt?: unknown;
  supervisorUid?: string | null;
  supervisorName?: string | null;
  supervisorEmployeeId?: string | null;
  recommendedAt?: unknown;
  checkerUid: string | null;
  checkerName: string | null;
  checkerEmployeeId: string | null;
  closedAt?: unknown;
  verificationHash: string | null;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface VaultAuditLog {
  id: string;
  branchCode: string;
  date: string;
  action: string;
  actorUid: string;
  actorName: string;
  actorEmployeeId: string;
  actorEmail?: string;
  actorRole: string;
  actedAsRole?: string;
  targetType: string;
  targetId: string;
  summary: string;
  amountLkr?: number | null;
  createdAt?: unknown;
}

export interface BookReconciliationRow {
  denomination: number;
  openingCount: number;
  issuedCount: number;
  lodgedCount: number;
  expectedCount: number;
  physicalCount: number;
  varianceCount: number;
  openingLkr: number;
  issuedLkr: number;
  lodgedLkr: number;
  expectedLkr: number;
  physicalLkr: number;
  varianceLkr: number;
}

export interface BookReconciliationSummary {
  bookType: VaultBookType;
  label: string;
  rows: BookReconciliationRow[];
  openingTotalLkr: number;
  issuedTotalLkr: number;
  lodgedTotalLkr: number;
  expectedTotalLkr: number;
  physicalTotalLkr: number;
  varianceTotalLkr: number;
}

export type TellerCashBagStatus = 'HELD' | 'ISSUED';

export interface TellerCashBag {
  id: string;
  branchCode: string;
  branchName: string;
  tellerNumber: string;
  amountLkr: number;
  lodgeDate: string; // YYYY-MM-DD
  remarks?: string | null;
  status: TellerCashBagStatus;
  issuedDate?: string | null; // YYYY-MM-DD
  lodgedByUid: string;
  lodgedByName: string;
  lodgedByEmployeeId: string;
  issuedByUid?: string | null;
  issuedByName?: string | null;
  issuedByEmployeeId?: string | null;
  issuedAt?: unknown;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface TellerCashBagGroup {
  tellerKey: string;
  tellerNumber: string;
  totalAmountLkr: number;
  lastLodgeDate: string;
  carriedOverAmountLkr: number;
  lodgedTodayAmountLkr: number;
  bags: TellerCashBag[];
  canDeleteSameDay: boolean;
}

export interface TellerCashBagSummary {
  heldGroups: TellerCashBagGroup[];
  issuedTodayGroups: TellerCashBagGroup[];
  openingCarriedOverLkr: number;
  lodgedTodayLkr: number;
  issuedTodayLkr: number;
  heldClosingLkr: number;
}

export interface TransactionCategory {
  id: string;
  name: string;
  direction: TransactionCategoryDirection;
  defaultRemark: string;
  active: boolean;
  sortOrder?: number | null;
  createdByUid?: string | null;
  createdByName?: string | null;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type ReportPeriodPreset =
  | 'TODAY'
  | 'LAST_WEEK'
  | 'LAST_MONTH'
  | 'LAST_3_MONTHS'
  | 'LAST_YEAR'
  | 'LIFETIME'
  | 'CUSTOM';

export type ReportBranchScope = 'CURRENT' | 'CONSOLIDATED' | 'ALL';

export type ReportTypeCategory =
  | 'FULL_CASH'
  | 'CASH_MOVEMENT'
  | 'AUDIT_REPORT'
  | 'DAILY_EOD'
  | 'TELLERS_AND_BAGS';

export type ReportExportFormat = 'pdf' | 'xlsx' | 'docx' | 'csv' | 'json' | 'html';

export type ReportExportSectionKey =
  | 'summary'
  | 'lodging'
  | 'issuing'
  | 'booksAndCategories'
  | 'tellersAndBags'
  | 'dailyEod'
  | 'extensions'
  | 'auditLogs';

export type ReportExportSections = Record<ReportExportSectionKey, boolean>;

export interface BranchPeriodReportData {
  movements: VaultMovement[];
  dailyBalances: DailyBalanceRecord[];
  extensionBalances: ExtensionBranchBalance[];
  tellerCashBags: TellerCashBag[];
  auditLogs: VaultAuditLog[];
  fetchedAt: string;
  truncatedWarnings: string[];
}
