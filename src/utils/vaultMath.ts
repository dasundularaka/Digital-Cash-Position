import {
  BookReconciliationRow,
  BookReconciliationSummary,
  CoinPackConfigMap,
  DenominationCounts,
  FourBookCounts,
  TellerCashBag,
  TellerCashBagGroup,
  TellerCashBagSummary,
  TransactionCategory,
  VaultBookType,
  VaultMovement,
  VaultMovementBookType,
  VaultRole,
} from '../types/vault';

export const VAULT_ROLES_ORDER: VaultRole[] = [
  'USER',
  'SUPERVISOR',
  'MANAGER',
  'ADMIN',
  'SUPER_ADMIN',
];

export function getRoleLabel(role?: string | null): string {
  switch (role) {
    case 'USER':
    case 'MAKER':
      return 'User';
    case 'SUPERVISOR':
      return 'Supervisor';
    case 'MANAGER':
    case 'CHECKER':
      return 'Manager';
    case 'ADMIN':
      return 'Admin';
    case 'SUPER_ADMIN':
      return 'Super Admin';
    default:
      return String(role || 'User');
  }
}

export function getRoleCapabilitySummary(role: VaultRole): string {
  switch (role) {
    case 'USER':
      return 'Submit vault cash movements & opening stock';
    case 'SUPERVISOR':
      return 'Review & recommend submitted vault entries';
    case 'MANAGER':
      return 'Final approval & immutable EOD day-lock';
    case 'ADMIN':
      return 'Manage branches & operational staff';
    case 'SUPER_ADMIN':
      return 'System owner · Full control & View-As';
  }
}

export const LKR_NOTE_DENOMINATIONS = [5000, 2000, 1000, 500, 100, 50, 20] as const;
export const LKR_COIN_DENOMINATIONS = [20, 10, 5, 2, 1] as const;
export const LKR_SUNDRY_DENOMINATIONS = [5000, 2000, 1000, 500, 100, 50, 20, 10, 5, 2, 1] as const;

export const VAULT_BOOKS: Array<{
  type: VaultBookType;
  label: string;
  shortLabel: string;
  description: string;
  denominations: readonly number[];
  kind: 'notes' | 'coins' | 'mixed';
}> = [
  {
    type: 'RUNNING_CASH',
    label: 'Running Cash Book',
    shortLabel: 'Running Cash',
    description: 'Circulating fit LKR currency notes for teller & ATM operations',
    denominations: LKR_NOTE_DENOMINATIONS,
    kind: 'notes',
  },
  {
    type: 'NEW_NOTES',
    label: 'New Notes Book',
    shortLabel: 'New Notes',
    description: 'Fresh mint CBSL currency note bundles held in reserve',
    denominations: LKR_NOTE_DENOMINATIONS,
    kind: 'notes',
  },
  {
    type: 'COINS',
    label: 'Coins Book',
    shortLabel: 'Coins',
    description: 'LKR metallic coins tracked by bags, rolls, and loose pieces',
    denominations: LKR_COIN_DENOMINATIONS,
    kind: 'coins',
  },
  {
    type: 'SUNDRIES',
    label: 'Sundries & Unserviceable Book',
    shortLabel: 'Sundries & Unserviceable',
    description: 'Mutilated, soiled, and unserviceable notes/coins awaiting CBSL remittance',
    denominations: LKR_SUNDRY_DENOMINATIONS,
    kind: 'mixed',
  },
];

export const DEFAULT_COIN_PACK_CONFIG: CoinPackConfigMap = {
  '20': { bagSize: 500, rollSize: 50 },
  '10': { bagSize: 500, rollSize: 50 },
  '5': { bagSize: 500, rollSize: 50 },
  '2': { bagSize: 500, rollSize: 50 },
  '1': { bagSize: 500, rollSize: 50 },
};

export const DEFAULT_TRANSACTION_CATEGORIES: TransactionCategory[] = [
  {
    id: 'cat_teller_opening_till_issue',
    name: 'Teller Opening Till Issue',
    direction: 'ISSUED',
    defaultRemark: 'Morning teller till float issued from branch vault',
    active: true,
    sortOrder: 1,
  },
  {
    id: 'cat_teller_intraday_replenishment',
    name: 'Teller Intraday Replenishment',
    direction: 'ISSUED',
    defaultRemark: 'Intraday teller counter cash replenishment',
    active: true,
    sortOrder: 2,
  },
  {
    id: 'cat_atm_cash_replenishment',
    name: 'ATM Cash Replenishment',
    direction: 'ISSUED',
    defaultRemark: 'ATM cassette loading & replenishment',
    active: true,
    sortOrder: 3,
  },
  {
    id: 'cat_cit_outbound_consignment',
    name: 'CIT Outbound Consignment',
    direction: 'ISSUED',
    defaultRemark: 'Sealed CIT outbound cash consignment',
    active: true,
    sortOrder: 4,
  },
  {
    id: 'cat_cbsl_unserviceable_out',
    name: 'CBSL Unserviceable Remittance Out',
    direction: 'ISSUED',
    defaultRemark: 'Soiled / unserviceable cash remitted to CBSL',
    active: true,
    sortOrder: 5,
  },
  {
    id: 'cat_branch_transfer_out',
    name: 'Branch Vault Transfer Out',
    direction: 'ISSUED',
    defaultRemark: 'Inter-branch vault cash transfer out',
    active: true,
    sortOrder: 6,
  },
  {
    id: 'cat_teller_eod_surrender',
    name: 'Teller EOD Cash Surrender',
    direction: 'LODGED',
    defaultRemark: 'End-of-day teller cash surrender into vault',
    active: true,
    sortOrder: 7,
  },
  {
    id: 'cat_cit_inbound_consignment',
    name: 'CIT Inbound Consignment',
    direction: 'LODGED',
    defaultRemark: 'Sealed CIT inbound cash consignment received',
    active: true,
    sortOrder: 8,
  },
  {
    id: 'cat_cbsl_remittance_in',
    name: 'CBSL Currency Remittance In',
    direction: 'LODGED',
    defaultRemark: 'Fresh / fit currency remittance received from CBSL',
    active: true,
    sortOrder: 9,
  },
  {
    id: 'cat_atm_residual_return',
    name: 'ATM Residual Cash Return',
    direction: 'LODGED',
    defaultRemark: 'Residual cash returned from ATM purge bin / cassettes',
    active: true,
    sortOrder: 10,
  },
  {
    id: 'cat_branch_transfer_in',
    name: 'Branch Vault Transfer In',
    direction: 'LODGED',
    defaultRemark: 'Inter-branch vault cash transfer received',
    active: true,
    sortOrder: 11,
  },
  {
    id: 'cat_mutilated_soiled_receipt',
    name: 'Mutilated / Soiled Note Receipt',
    direction: 'LODGED',
    defaultRemark: 'Mutilated or soiled notes lodged to Sundries book',
    active: true,
    sortOrder: 12,
  },
];

export function getBookMeta(bookType: VaultMovementBookType) {
  if (bookType === 'ALL') {
    return {
      type: 'ALL' as const,
      label: 'All Vault Books',
      shortLabel: 'All Books',
      description: 'Combined movement across Running Cash, New Notes, Coins, and Sundries',
      denominations: LKR_SUNDRY_DENOMINATIONS,
      kind: 'mixed' as const,
    };
  }
  return VAULT_BOOKS.find((b) => b.type === bookType) || VAULT_BOOKS[0];
}

export interface MovementBookSection {
  bookType: VaultBookType;
  label: string;
  shortLabel: string;
  totalLkr: number;
  counts: DenominationCounts;
}

export function getMovementBookBreakdown(movement: VaultMovement): MovementBookSection[] {
  if (movement.books) {
    const sections: MovementBookSection[] = [];
    for (const book of VAULT_BOOKS) {
      const counts = normalizeDenominationCounts(book.type, movement.books[book.type]);
      const totalLkr = calculateBookTotalLkr(book.type, counts);
      if (totalLkr > 0) {
        sections.push({
          bookType: book.type,
          label: book.label,
          shortLabel: book.shortLabel,
          totalLkr,
          counts,
        });
      }
    }
    if (sections.length > 0) return sections;
  }

  if (movement.bookType !== 'ALL') {
    const meta = getBookMeta(movement.bookType);
    const counts = normalizeDenominationCounts(movement.bookType, movement.denominations);
    return [
      {
        bookType: movement.bookType,
        label: meta.label,
        shortLabel: meta.shortLabel,
        totalLkr: calculateBookTotalLkr(movement.bookType, counts),
        counts,
      },
    ];
  }

  return [];
}

export function getMovementBookShortLabel(movement: VaultMovement): string {
  const sections = getMovementBookBreakdown(movement);
  if (sections.length === 0) {
    return getBookMeta(movement.bookType).shortLabel;
  }
  if (sections.length === 1) {
    return sections[0].shortLabel;
  }
  return sections.map((s) => s.shortLabel).join(' + ');
}

export function getDenominationsForBook(bookType: VaultBookType): readonly number[] {
  return getBookMeta(bookType).denominations;
}

export function isCoinDenominationForBook(bookType: VaultBookType, denom: number): boolean {
  if (bookType === 'COINS') return true;
  if (bookType === 'SUNDRIES') return denom <= 10;
  return false;
}

export function createEmptyDenominationCounts(bookType: VaultBookType): DenominationCounts {
  const counts: DenominationCounts = {};
  for (const d of getDenominationsForBook(bookType)) {
    counts[String(d)] = 0;
  }
  return counts;
}

export function createEmptyFourBookCounts(): FourBookCounts {
  return {
    RUNNING_CASH: createEmptyDenominationCounts('RUNNING_CASH'),
    NEW_NOTES: createEmptyDenominationCounts('NEW_NOTES'),
    COINS: createEmptyDenominationCounts('COINS'),
    SUNDRIES: createEmptyDenominationCounts('SUNDRIES'),
  };
}

export function normalizeDenominationCounts(
  bookType: VaultBookType,
  raw?: Partial<DenominationCounts> | null
): DenominationCounts {
  const out = createEmptyDenominationCounts(bookType);
  if (!raw) return out;
  for (const d of getDenominationsForBook(bookType)) {
    const key = String(d);
    const val = Number(raw[key] ?? 0);
    out[key] = Number.isFinite(val) && val >= 0 ? Math.floor(val) : 0;
  }
  return out;
}

export function normalizeFourBookCounts(raw?: Partial<FourBookCounts> | null): FourBookCounts {
  return {
    RUNNING_CASH: normalizeDenominationCounts('RUNNING_CASH', raw?.RUNNING_CASH),
    NEW_NOTES: normalizeDenominationCounts('NEW_NOTES', raw?.NEW_NOTES),
    COINS: normalizeDenominationCounts('COINS', raw?.COINS),
    SUNDRIES: normalizeDenominationCounts('SUNDRIES', raw?.SUNDRIES),
  };
}

export function calculateBookTotalLkr(
  bookType: VaultBookType,
  counts?: Partial<DenominationCounts> | null
): number {
  if (!counts) return 0;
  let total = 0;
  for (const d of getDenominationsForBook(bookType)) {
    const qty = Number(counts[String(d)] ?? 0);
    if (Number.isFinite(qty) && qty > 0) {
      total += d * Math.floor(qty);
    }
  }
  return total;
}

export function calculateFourBooksTotalLkr(books?: Partial<FourBookCounts> | null): number {
  if (!books) return 0;
  return VAULT_BOOKS.reduce(
    (sum, book) => sum + calculateBookTotalLkr(book.type, books[book.type]),
    0
  );
}

export function formatLkr(amount: number, showDecimals = true): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  const absFormatted = Math.abs(safe).toLocaleString('en-LK', {
    minimumFractionDigits: showDecimals ? 2 : 0,
    maximumFractionDigits: showDecimals ? 2 : 0,
  });
  return safe < 0 ? `-LKR ${absFormatted}` : `LKR ${absFormatted}`;
}

export function formatPieces(count: number): string {
  const safe = Number.isFinite(count) ? Math.round(count) : 0;
  return safe.toLocaleString('en-US');
}

export interface PackBreakdown {
  majorCount: number;
  minorCount: number;
  looseCount: number;
  totalPieces: number;
  majorSize: number;
  minorSize: number;
  majorLabel: string;
  minorLabel: string;
  looseLabel: string;
}

export function computePackBreakdown(
  totalPieces: number,
  isCoin: boolean,
  bagSize = 500,
  rollSize = 50
): PackBreakdown {
  const safePieces = Number.isFinite(totalPieces) && totalPieces > 0 ? Math.floor(totalPieces) : 0;
  const majorSize = isCoin ? Math.max(1, Math.floor(bagSize || 500)) : 1000;
  const minorSize = isCoin ? Math.max(1, Math.floor(rollSize || 50)) : 100;

  const majorCount = Math.floor(safePieces / majorSize);
  const remAfterMajor = safePieces % majorSize;
  const minorCount = Math.floor(remAfterMajor / minorSize);
  const looseCount = remAfterMajor % minorSize;

  return {
    majorCount,
    minorCount,
    looseCount,
    totalPieces: safePieces,
    majorSize,
    minorSize,
    majorLabel: isCoin ? 'Bags' : 'Bundles',
    minorLabel: isCoin ? 'Rolls' : 'Packets',
    looseLabel: isCoin ? 'Coins' : 'Notes',
  };
}

export function formatPackBreakdownShort(
  totalPieces: number,
  isCoin: boolean,
  bagSize = 500,
  rollSize = 50
): string {
  const b = computePackBreakdown(totalPieces, isCoin, bagSize, rollSize);
  const parts: string[] = [];
  if (b.majorCount > 0) {
    parts.push(`${b.majorCount} ${isCoin ? (b.majorCount === 1 ? 'Bag' : 'Bags') : b.majorCount === 1 ? 'Bundle' : 'Bundles'}`);
  }
  if (b.minorCount > 0) {
    parts.push(`${b.minorCount} ${isCoin ? (b.minorCount === 1 ? 'Roll' : 'Rolls') : b.minorCount === 1 ? 'Packet' : 'Packets'}`);
  }
  if (b.looseCount > 0 || parts.length === 0) {
    parts.push(`${b.looseCount} ${isCoin ? (b.looseCount === 1 ? 'Coin' : 'Coins') : b.looseCount === 1 ? 'Note' : 'Notes'}`);
  }
  return parts.join(' · ');
}

export function aggregateApprovedMovementsByBook(
  movements: VaultMovement[]
): {
  issued: FourBookCounts;
  lodged: FourBookCounts;
} {
  const issued = createEmptyFourBookCounts();
  const lodged = createEmptyFourBookCounts();

  for (const m of movements) {
    if (m.status !== 'APPROVED') continue;
    if (m.books) {
      for (const book of VAULT_BOOKS) {
        const target = m.direction === 'ISSUED' ? issued[book.type] : lodged[book.type];
        const source = m.books[book.type];
        if (!source) continue;
        for (const d of book.denominations) {
          const key = String(d);
          const qty = Number(source[key] ?? 0);
          if (Number.isFinite(qty) && qty > 0) {
            target[key] = (target[key] || 0) + Math.floor(qty);
          }
        }
      }
      continue;
    }

    if (m.bookType === 'ALL') continue;
    const target = m.direction === 'ISSUED' ? issued[m.bookType] : lodged[m.bookType];
    if (!target) continue;
    for (const d of getDenominationsForBook(m.bookType)) {
      const key = String(d);
      const qty = Number(m.denominations?.[key] ?? 0);
      if (Number.isFinite(qty) && qty > 0) {
        target[key] = (target[key] || 0) + Math.floor(qty);
      }
    }
  }

  return { issued, lodged };
}

export function computeExpectedClosingBooks(
  openingBooks: FourBookCounts,
  issuedBooks: FourBookCounts,
  lodgedBooks: FourBookCounts
): FourBookCounts {
  const expected = createEmptyFourBookCounts();
  for (const book of VAULT_BOOKS) {
    for (const d of book.denominations) {
      const k = String(d);
      const openQty = openingBooks[book.type]?.[k] || 0;
      const inQty = lodgedBooks[book.type]?.[k] || 0;
      const outQty = issuedBooks[book.type]?.[k] || 0;
      expected[book.type][k] = openQty + inQty - outQty;
    }
  }
  return expected;
}

export function computeBookReconciliation(
  bookType: VaultBookType,
  openingBooks: FourBookCounts,
  issuedBooks: FourBookCounts,
  lodgedBooks: FourBookCounts,
  physicalBooks: FourBookCounts
): BookReconciliationSummary {
  const meta = getBookMeta(bookType);
  const rows: BookReconciliationRow[] = [];

  let openingTotalLkr = 0;
  let issuedTotalLkr = 0;
  let lodgedTotalLkr = 0;
  let expectedTotalLkr = 0;
  let physicalTotalLkr = 0;

  for (const d of meta.denominations) {
    const k = String(d);
    const openingCount = Number(openingBooks[bookType]?.[k] ?? 0);
    const issuedCount = Number(issuedBooks[bookType]?.[k] ?? 0);
    const lodgedCount = Number(lodgedBooks[bookType]?.[k] ?? 0);
    const expectedCount = openingCount + lodgedCount - issuedCount;
    const physicalCount = Number(physicalBooks[bookType]?.[k] ?? 0);
    const varianceCount = physicalCount - expectedCount;

    const openingLkr = openingCount * d;
    const issuedLkr = issuedCount * d;
    const lodgedLkr = lodgedCount * d;
    const expectedLkr = expectedCount * d;
    const physicalLkr = physicalCount * d;
    const varianceLkr = varianceCount * d;

    openingTotalLkr += openingLkr;
    issuedTotalLkr += issuedLkr;
    lodgedTotalLkr += lodgedLkr;
    expectedTotalLkr += expectedLkr;
    physicalTotalLkr += physicalLkr;

    rows.push({
      denomination: d,
      openingCount,
      issuedCount,
      lodgedCount,
      expectedCount,
      physicalCount,
      varianceCount,
      openingLkr,
      issuedLkr,
      lodgedLkr,
      expectedLkr,
      physicalLkr,
      varianceLkr,
    });
  }

  return {
    bookType,
    label: meta.label,
    rows,
    openingTotalLkr,
    issuedTotalLkr,
    lodgedTotalLkr,
    expectedTotalLkr,
    physicalTotalLkr,
    varianceTotalLkr: physicalTotalLkr - expectedTotalLkr,
  };
}

export function getTodayDateStr(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getDayOfWeekName(dateStr: string): string {
  const parsed = new Date(`${dateStr}T12:00:00`);
  if (Number.isNaN(parsed.getTime())) return '';
  return parsed.toLocaleDateString('en-US', { weekday: 'long' });
}

export async function generateVerificationHash(payload: {
  branchCode: string;
  date: string;
  expectedClosingTotalLkr: number;
  physicalCountTotalLkr: number;
  varianceTotalLkr: number;
  countedByUid: string;
  checkerUid: string;
}): Promise<string> {
  const canonical = JSON.stringify(payload);
  if (typeof window !== 'undefined' && window.crypto?.subtle) {
    const buf = new TextEncoder().encode(canonical);
    const hashBuf = await window.crypto.subtle.digest('SHA-256', buf);
    const hex = Array.from(new Uint8Array(hashBuf))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('')
      .toUpperCase();
    return `DCP-${payload.branchCode}-${payload.date.replace(/-/g, '')}-${hex.slice(0, 12)}`;
  }
  let h = 2166136261;
  for (let i = 0; i < canonical.length; i += 1) {
    h ^= canonical.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return `DCP-${payload.branchCode}-${payload.date.replace(/-/g, '')}-${(h >>> 0)
    .toString(16)
    .toUpperCase()
    .padStart(8, '0')}`;
}

export function formatFirestoreTimestamp(ts: unknown): string {
  if (!ts) return '—';
  try {
    if (typeof ts === 'string') {
      const d = new Date(ts);
      return Number.isNaN(d.getTime()) ? ts : d.toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'medium' });
    }
    if (typeof ts === 'object' && ts !== null && 'toDate' in ts && typeof (ts as any).toDate === 'function') {
      return (ts as any).toDate().toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'medium' });
    }
    if (typeof ts === 'object' && ts !== null && 'seconds' in ts) {
      return new Date(Number((ts as any).seconds) * 1000).toLocaleString('en-GB', {
        dateStyle: 'medium',
        timeStyle: 'medium',
      });
    }
  } catch {
    return '—';
  }
  return '—';
}

export function normalizeTellerNumber(raw: string): string {
  return String(raw || '')
    .trim()
    .replace(/\s+/g, ' ')
    .toUpperCase()
    .slice(0, 32);
}

export function computeTellerCashBagSummary(
  bags: TellerCashBag[],
  selectedDate: string
): TellerCashBagSummary {
  const heldByTeller = new Map<string, TellerCashBag[]>();
  const issuedTodayByTeller = new Map<string, TellerCashBag[]>();

  let openingCarriedOverLkr = 0;
  let lodgedTodayLkr = 0;
  let issuedTodayLkr = 0;
  let heldClosingLkr = 0;

  for (const bag of bags) {
    if (!bag || !bag.lodgeDate || bag.lodgeDate > selectedDate) continue;
    const amt = Number(bag.amountLkr || 0);
    if (!Number.isFinite(amt) || amt <= 0) continue;

    const isHeldAsOfDate =
      bag.status === 'HELD' || (Boolean(bag.issuedDate) && String(bag.issuedDate) > selectedDate);
    const isIssuedOnDate = bag.status === 'ISSUED' && bag.issuedDate === selectedDate;
    const isLodgedBeforeDate = bag.lodgeDate < selectedDate;
    const isLodgedOnDate = bag.lodgeDate === selectedDate;

    if (isLodgedBeforeDate && (bag.status === 'HELD' || (Boolean(bag.issuedDate) && String(bag.issuedDate) >= selectedDate))) {
      openingCarriedOverLkr += amt;
    }
    if (isLodgedOnDate) {
      lodgedTodayLkr += amt;
    }
    if (isIssuedOnDate) {
      issuedTodayLkr += amt;
      const key = normalizeTellerNumber(bag.tellerNumber);
      const list = issuedTodayByTeller.get(key) || [];
      list.push(bag);
      issuedTodayByTeller.set(key, list);
    }
    if (isHeldAsOfDate) {
      heldClosingLkr += amt;
      const key = normalizeTellerNumber(bag.tellerNumber);
      const list = heldByTeller.get(key) || [];
      list.push(bag);
      heldByTeller.set(key, list);
    }
  }

  const buildGroups = (map: Map<string, TellerCashBag[]>): TellerCashBagGroup[] =>
    Array.from(map.entries())
      .map(([tellerKey, groupBags]) => {
        let totalAmountLkr = 0;
        let carriedOverAmountLkr = 0;
        let lodgedTodayAmountLkr = 0;
        let lastLodgeDate = '';
        let displayLabel = groupBags[0]?.tellerNumber || tellerKey;

        for (const b of groupBags) {
          const amt = Number(b.amountLkr || 0);
          totalAmountLkr += amt;
          if (b.lodgeDate < selectedDate) {
            carriedOverAmountLkr += amt;
          } else if (b.lodgeDate === selectedDate) {
            lodgedTodayAmountLkr += amt;
          }
          if (!lastLodgeDate || b.lodgeDate >= lastLodgeDate) {
            lastLodgeDate = b.lodgeDate;
            displayLabel = b.tellerNumber || displayLabel;
          }
        }

        const canDeleteSameDay =
          groupBags.length === 1 &&
          groupBags[0].status === 'HELD' &&
          groupBags[0].lodgeDate === selectedDate;

        return {
          tellerKey,
          tellerNumber: displayLabel,
          totalAmountLkr,
          lastLodgeDate,
          carriedOverAmountLkr,
          lodgedTodayAmountLkr,
          bags: [...groupBags].sort((a, b) => a.lodgeDate.localeCompare(b.lodgeDate)),
          canDeleteSameDay,
        };
      })
      .sort((a, b) =>
        a.tellerNumber.localeCompare(b.tellerNumber, undefined, {
          numeric: true,
          sensitivity: 'base',
        })
      );

  return {
    heldGroups: buildGroups(heldByTeller),
    issuedTodayGroups: buildGroups(issuedTodayByTeller),
    openingCarriedOverLkr,
    lodgedTodayLkr,
    issuedTodayLkr,
    heldClosingLkr,
  };
}

export function addDaysToDateStr(dateStr: string, deltaDays: number): string {
  const parts = dateStr.split('-').map((n) => Number(n));
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) {
    return getTodayDateStr();
  }
  const dt = new Date(parts[0], parts[1] - 1, parts[2], 12, 0, 0);
  dt.setDate(dt.getDate() + deltaDays);
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const d = String(dt.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function addMonthsToDateStr(dateStr: string, deltaMonths: number): string {
  const parts = dateStr.split('-').map((n) => Number(n));
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) {
    return getTodayDateStr();
  }
  const dt = new Date(parts[0], parts[1] - 1, parts[2], 12, 0, 0);
  dt.setMonth(dt.getMonth() + deltaMonths);
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const d = String(dt.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function resolveReportDateRange(
  preset: import('../types/vault').ReportPeriodPreset,
  anchorDate: string = getTodayDateStr(),
  customFrom?: string,
  customTo?: string
): {
  fromDate: string;
  toDate: string;
  label: string;
  isLifetime: boolean;
} {
  const today = anchorDate || getTodayDateStr();
  switch (preset) {
    case 'TODAY':
      return {
        fromDate: today,
        toDate: today,
        label: `Today (${today})`,
        isLifetime: false,
      };
    case 'LAST_WEEK': {
      const from = addDaysToDateStr(today, -6);
      return {
        fromDate: from,
        toDate: today,
        label: `Last Week (${from} to ${today})`,
        isLifetime: false,
      };
    }
    case 'LAST_MONTH': {
      const from = addMonthsToDateStr(today, -1);
      return {
        fromDate: from,
        toDate: today,
        label: `Last Month (${from} to ${today})`,
        isLifetime: false,
      };
    }
    case 'LAST_3_MONTHS': {
      const from = addMonthsToDateStr(today, -3);
      return {
        fromDate: from,
        toDate: today,
        label: `Last 03 Months (${from} to ${today})`,
        isLifetime: false,
      };
    }
    case 'LAST_YEAR': {
      const from = addMonthsToDateStr(today, -12);
      return {
        fromDate: from,
        toDate: today,
        label: `Last Year (${from} to ${today})`,
        isLifetime: false,
      };
    }
    case 'LIFETIME':
      return {
        fromDate: '2000-01-01',
        toDate: today,
        label: `Lifetime (All History through ${today})`,
        isLifetime: true,
      };
    case 'CUSTOM': {
      const rawFrom = customFrom && /^\d{4}-\d{2}-\d{2}$/.test(customFrom) ? customFrom : today;
      const rawTo = customTo && /^\d{4}-\d{2}-\d{2}$/.test(customTo) ? customTo : today;
      const from = rawFrom <= rawTo ? rawFrom : rawTo;
      const to = rawFrom <= rawTo ? rawTo : rawFrom;
      return {
        fromDate: from,
        toDate: to,
        label: `Custom Range (${from} to ${to})`,
        isLifetime: false,
      };
    }
  }
}

export function getMovementBookAmounts(movement: VaultMovement): Record<VaultBookType, number> {
  const out: Record<VaultBookType, number> = {
    RUNNING_CASH: 0,
    NEW_NOTES: 0,
    COINS: 0,
    SUNDRIES: 0,
  };
  if (movement.books) {
    for (const book of VAULT_BOOKS) {
      out[book.type] = calculateBookTotalLkr(book.type, movement.books[book.type]);
    }
    const sumBooks = out.RUNNING_CASH + out.NEW_NOTES + out.COINS + out.SUNDRIES;
    if (sumBooks > 0) return out;
  }
  if (movement.bookType !== 'ALL' && out[movement.bookType] !== undefined) {
    const calc = calculateBookTotalLkr(movement.bookType, movement.denominations);
    out[movement.bookType] = calc > 0 ? calc : Number(movement.totalAmount || 0);
  }
  return out;
}

