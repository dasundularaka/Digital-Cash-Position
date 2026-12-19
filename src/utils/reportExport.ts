import { PDFDocument, rgb, StandardFonts, type PDFFont, type PDFPage } from 'pdf-lib';
import * as XLSX from 'xlsx';
import {
  AlignmentType,
  BorderStyle,
  Document,
  HeadingLevel,
  Packer,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from 'docx';
import {
  ReportExportFormat,
  ReportTypeCategory,
  VaultBookType,
  VaultMovement,
} from '../types/vault';
import { formatLkr, getMovementBookShortLabel } from './vaultMath';
import { ComputedPeriodReport } from './reportAnalytics';

const REPORT_TYPE_LABEL_MAP: Record<ReportTypeCategory, string> = {
  FULL_CASH: 'Full Cash Report',
  CASH_MOVEMENT: 'Cash Movement',
  AUDIT_REPORT: 'Audit Report',
  DAILY_EOD: 'Daily EOD',
  TELLERS_AND_BAGS: 'Tellers & Cash Bags',
};

const REPORT_TYPE_SLUG_MAP: Record<ReportTypeCategory, string> = {
  FULL_CASH: 'Full_Cash',
  CASH_MOVEMENT: 'Cash_Movement',
  AUDIT_REPORT: 'Audit_Report',
  DAILY_EOD: 'Daily_EOD',
  TELLERS_AND_BAGS: 'Tellers_Cash_Bags',
};

const BOOK_SHORT_LABEL_MAP: Record<VaultBookType, string> = {
  RUNNING_CASH: 'Running',
  NEW_NOTES: 'Notes',
  COINS: 'Coins',
  SUNDRIES: 'Sundries',
};

export function formatReportTypeLabel(type?: ReportTypeCategory): string {
  return type ? REPORT_TYPE_LABEL_MAP[type] : 'Full Cash Report';
}

export function formatDirectionSelection(meta: ComputedPeriodReport['meta']): string {
  if (meta.selectedDirections !== undefined) {
    if (meta.selectedDirections.length === 0) return 'None';
    if (meta.selectedDirections.length === 2) return 'Both (Issuing & Lodging)';
    return meta.selectedDirections[0] === 'ISSUED' ? 'Issuing' : 'Lodging';
  }
  if (meta.directionFilter === 'ISSUED') return 'Issuing';
  if (meta.directionFilter === 'LODGED') return 'Lodging';
  return 'Both (Issuing & Lodging)';
}

export function formatBookSelection(meta: ComputedPeriodReport['meta']): string {
  if (meta.selectedBooks !== undefined) {
    if (meta.selectedBooks.length === 0) return 'None';
    if (meta.selectedBooks.length >= 4) return 'All Books';
    return meta.selectedBooks.map((b) => BOOK_SHORT_LABEL_MAP[b] || b).join(', ');
  }
  if (meta.bookFilter === 'ALL') return 'All Books';
  return BOOK_SHORT_LABEL_MAP[meta.bookFilter] || meta.bookFilter;
}

function sanitizeFileSlug(val: string): string {
  return String(val || 'Vault')
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40) || 'Vault';
}

export function buildReportFilename(report: ComputedPeriodReport, ext: ReportExportFormat): string {
  const scopeSlug =
    report.meta.scope === 'ALL'
      ? 'ALL_BRANCHES'
      : report.meta.scope === 'CONSOLIDATED'
      ? `${sanitizeFileSlug(report.meta.branchCode)}_CONSOLIDATED`
      : sanitizeFileSlug(report.meta.branchCode);
  const typeSlug = report.meta.reportType ? REPORT_TYPE_SLUG_MAP[report.meta.reportType] : 'Full_Cash';
  const rangeSlug = report.meta.isLifetime
    ? `LIFETIME_TO_${report.meta.toDate}`
    : `${report.meta.fromDate}_TO_${report.meta.toDate}`;
  return `DCP_${typeSlug}_${scopeSlug}_${rangeSlug}.${ext}`;
}

export function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

function pdfText(input: unknown): string {
  const str = String(input ?? '')
    .replace(/[\u2014\u2013]/g, '-')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\u00B7|\u2022/g, '|')
    .replace(/\u2026/g, '...')
    .replace(/\u00A0/g, ' ');
  let out = '';
  for (let i = 0; i < str.length; i += 1) {
    const code = str.charCodeAt(i);
    if ((code >= 32 && code <= 126) || (code >= 160 && code <= 255)) {
      out += str[i];
    } else if (code === 10 || code === 13 || code === 9) {
      out += ' ';
    } else {
      out += '?';
    }
  }
  return out;
}

function fitPdfCellText(text: string, maxWidth: number, font: PDFFont, size: number): string {
  const safe = pdfText(text);
  if (font.widthOfTextAtSize(safe, size) <= maxWidth) return safe;
  let trimmed = safe;
  while (trimmed.length > 1 && font.widthOfTextAtSize(`${trimmed}...`, size) > maxWidth) {
    trimmed = trimmed.slice(0, -1);
  }
  return trimmed.length > 0 ? `${trimmed}...` : '';
}

function fmtLkrSigned(val: number): string {
  return val > 0 ? `+${formatLkr(val)}` : formatLkr(val);
}

function formatFilterSummaryLine(report: ComputedPeriodReport): string {
  const m = report.meta;
  const parts = [
    `Type=${formatReportTypeLabel(m.reportType)}`,
    `Branch=${m.branchFilter === 'ALL' ? m.scopeLabel : m.branchFilter}`,
    `Dir=${formatDirectionSelection(m)}`,
    `Status=${m.statusFilter}`,
    `Books=${formatBookSelection(m)}`,
  ];
  if (m.categoryFilter !== 'ALL') parts.push(`Category=${m.categoryFilter}`);
  if (m.tellerFilter !== 'ALL') parts.push(`Teller=${m.tellerFilter}`);
  if (m.searchQuery.trim()) parts.push(`Search="${m.searchQuery.trim()}"`);
  return parts.join(' | ');
}

function movementToRow(m: VaultMovement): string[] {
  return [
    m.date,
    m.branchCode,
    m.referenceNo,
    m.direction,
    getMovementBookShortLabel(m),
    m.category,
    m.counterparty,
    m.status,
    formatLkr(m.totalAmount),
    m.remarks || '-',
  ];
}

export async function generatePeriodReportPdf(report: ComputedPeriodReport): Promise<Blob> {
  const sec = report.exportSections;
  const pdfDoc = await PDFDocument.create();
  const fontRegular = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  const fontMono = await pdfDoc.embedFont(StandardFonts.Courier);

  const PAGE_W = 841.89;
  const PAGE_H = 595.28;
  const MARGIN = 32;
  const CONTENT_W = PAGE_W - MARGIN * 2;
  const BOTTOM_LIMIT = 40;

  let page: PDFPage = pdfDoc.addPage([PAGE_W, PAGE_H]);
  let cursorY = PAGE_H - MARGIN;

  const addPageWithHeader = (subtitle: string) => {
    page = pdfDoc.addPage([PAGE_W, PAGE_H]);
    cursorY = PAGE_H - MARGIN;
    page.drawText(pdfText('DIGITAL CASH POSITION - FILTERED VAULT & CASH MOVEMENT REPORT'), {
      x: MARGIN,
      y: cursorY - 10,
      size: 9,
      font: fontBold,
      color: rgb(0.06, 0.09, 0.16),
    });
    page.drawText(pdfText(subtitle), {
      x: MARGIN,
      y: cursorY - 22,
      size: 7.5,
      font: fontRegular,
      color: rgb(0.35, 0.4, 0.48),
    });
    page.drawLine({
      start: { x: MARGIN, y: cursorY - 28 },
      end: { x: PAGE_W - MARGIN, y: cursorY - 28 },
      thickness: 0.75,
      color: rgb(0.8, 0.84, 0.9),
    });
    cursorY -= 38;
  };

  const ensureSpace = (neededPt: number, continuationTitle?: string) => {
    if (cursorY - neededPt < BOTTOM_LIMIT) {
      addPageWithHeader(
        continuationTitle ||
          `${report.meta.scopeLabel} | ${report.meta.periodLabel} | Generated ${report.meta.generatedAt}`
      );
      return true;
    }
    return false;
  };

  // Page 1 Institutional Header
  page.drawRectangle({
    x: MARGIN,
    y: cursorY - 62,
    width: CONTENT_W,
    height: 62,
    color: rgb(0.06, 0.09, 0.16),
  });
  page.drawText(pdfText('DIGITAL CASH POSITION'), {
    x: MARGIN + 14,
    y: cursorY - 20,
    size: 13,
    font: fontBold,
    color: rgb(1, 1, 1),
  });
  page.drawText(pdfText(formatReportTypeLabel(report.meta.reportType).toUpperCase()), {
    x: MARGIN + 14,
    y: cursorY - 34,
    size: 8.5,
    font: fontBold,
    color: rgb(0.65, 0.78, 0.98),
  });
  page.drawText(pdfText(`Period: ${report.meta.periodLabel} | Scope: ${report.meta.scopeLabel}`), {
    x: MARGIN + 14,
    y: cursorY - 48,
    size: 7.5,
    font: fontRegular,
    color: rgb(0.85, 0.9, 0.96),
  });
  page.drawText(pdfText(`Prepared By: ${report.meta.preparedBy}`), {
    x: PAGE_W - MARGIN - 270,
    y: cursorY - 20,
    size: 7.5,
    font: fontRegular,
    color: rgb(0.88, 0.92, 0.97),
  });
  page.drawText(pdfText(`Generated: ${report.meta.generatedAt}`), {
    x: PAGE_W - MARGIN - 270,
    y: cursorY - 33,
    size: 7.5,
    font: fontMono,
    color: rgb(0.88, 0.92, 0.97),
  });
  page.drawText(fitPdfCellText(formatFilterSummaryLine(report), 262, fontMono, 6.8), {
    x: PAGE_W - MARGIN - 270,
    y: cursorY - 47,
    size: 6.8,
    font: fontMono,
    color: rgb(0.75, 0.82, 0.92),
  });
  cursorY -= 76;

  // Executive KPI Cards (included when Summary or Lodging/Issuing is selected)
  if (sec.summary || sec.lodging || sec.issuing) {
    const kpis = [
      {
        label: 'TOTAL CASH LODGING (+)',
        value: formatLkr(report.totals.totalLodgedLkr),
        sub: `${report.totals.lodgedCount} txn(s) | Approved: ${formatLkr(report.totals.approvedLodgedLkr)}`,
        accent: rgb(0.05, 0.45, 0.3),
      },
      {
        label: 'TOTAL CASH ISSUING (-)',
        value: formatLkr(report.totals.totalIssuedLkr),
        sub: `${report.totals.issuedCount} txn(s) | Approved: ${formatLkr(report.totals.approvedIssuedLkr)}`,
        accent: rgb(0.72, 0.42, 0.04),
      },
      {
        label: 'NET VAULT CASH FLOW',
        value: fmtLkrSigned(report.totals.netFlowLkr),
        sub: `Approved Net: ${fmtLkrSigned(report.totals.approvedNetFlowLkr)}`,
        accent: rgb(0.12, 0.25, 0.55),
      },
      {
        label: 'TRANSACTIONS & TURNOVER',
        value: `${report.totals.totalTransactions} Txns`,
        sub: `Gross: ${formatLkr(report.totals.grossTurnoverLkr)}`,
        accent: rgb(0.15, 0.18, 0.24),
      },
    ];

    const cardGap = 10;
    const cardW = (CONTENT_W - cardGap * 3) / 4;
    kpis.forEach((k, i) => {
      const cx = MARGIN + i * (cardW + cardGap);
      page.drawRectangle({
        x: cx,
        y: cursorY - 52,
        width: cardW,
        height: 52,
        borderColor: rgb(0.82, 0.85, 0.9),
        borderWidth: 0.75,
        color: rgb(0.98, 0.99, 1),
      });
      page.drawText(pdfText(k.label), {
        x: cx + 9,
        y: cursorY - 14,
        size: 6.5,
        font: fontBold,
        color: rgb(0.4, 0.45, 0.52),
      });
      page.drawText(fitPdfCellText(k.value, cardW - 18, fontBold, 10.5), {
        x: cx + 9,
        y: cursorY - 30,
        size: 10.5,
        font: fontBold,
        color: k.accent,
      });
      page.drawText(fitPdfCellText(k.sub, cardW - 18, fontRegular, 6.5), {
        x: cx + 9,
        y: cursorY - 44,
        size: 6.5,
        font: fontRegular,
        color: rgb(0.38, 0.42, 0.5),
      });
    });
    cursorY -= 66;
  }

  type PdfCol = { header: string; width: number; align?: 'left' | 'right'; mono?: boolean };
  const drawPdfTable = (
    title: string,
    cols: PdfCol[],
    rows: string[][],
    emptyMsg: string
  ) => {
    ensureSpace(54);
    page.drawText(pdfText(title), {
      x: MARGIN,
      y: cursorY - 11,
      size: 9.5,
      font: fontBold,
      color: rgb(0.08, 0.12, 0.2),
    });
    cursorY -= 18;

    const drawHeaderRow = () => {
      const hdrH = 18;
      page.drawRectangle({
        x: MARGIN,
        y: cursorY - hdrH,
        width: CONTENT_W,
        height: hdrH,
        color: rgb(0.93, 0.95, 0.98),
        borderColor: rgb(0.78, 0.82, 0.88),
        borderWidth: 0.6,
      });
      let colX = MARGIN;
      cols.forEach((c) => {
        const text = fitPdfCellText(c.header, c.width - 8, fontBold, 7);
        const tw = fontBold.widthOfTextAtSize(text, 7);
        const tx = c.align === 'right' ? colX + c.width - 4 - tw : colX + 4;
        page.drawText(text, {
          x: tx,
          y: cursorY - 12,
          size: 7,
          font: fontBold,
          color: rgb(0.2, 0.25, 0.35),
        });
        colX += c.width;
      });
      cursorY -= hdrH;
    };

    drawHeaderRow();

    if (rows.length === 0) {
      page.drawRectangle({
        x: MARGIN,
        y: cursorY - 20,
        width: CONTENT_W,
        height: 20,
        borderColor: rgb(0.85, 0.88, 0.92),
        borderWidth: 0.5,
      });
      page.drawText(pdfText(emptyMsg), {
        x: MARGIN + 8,
        y: cursorY - 13,
        size: 7.5,
        font: fontRegular,
        color: rgb(0.45, 0.5, 0.58),
      });
      cursorY -= 30;
      return;
    }

    const rowH = 16;
    rows.forEach((rowVals, idx) => {
      if (cursorY - rowH < BOTTOM_LIMIT) {
        addPageWithHeader(`${report.meta.scopeLabel} | ${report.meta.periodLabel} | ${title} (Cont.)`);
        drawHeaderRow();
      }
      page.drawRectangle({
        x: MARGIN,
        y: cursorY - rowH,
        width: CONTENT_W,
        height: rowH,
        color: idx % 2 === 1 ? rgb(0.985, 0.99, 0.996) : rgb(1, 1, 1),
        borderColor: rgb(0.88, 0.9, 0.94),
        borderWidth: 0.4,
      });
      let colX = MARGIN;
      cols.forEach((c, ci) => {
        const fontToUse = c.mono ? fontMono : fontRegular;
        const text = fitPdfCellText(rowVals[ci] ?? '', c.width - 8, fontToUse, 7);
        const tw = fontToUse.widthOfTextAtSize(text, 7);
        const tx = c.align === 'right' ? colX + c.width - 4 - tw : colX + 4;
        page.drawText(text, {
          x: tx,
          y: cursorY - 11,
          size: 7,
          font: fontToUse,
          color: rgb(0.1, 0.14, 0.2),
        });
        colX += c.width;
      });
      cursorY -= rowH;
    });
    cursorY -= 12;
  };

  if (sec.summary) {
    drawPdfTable(
      'Workflow Status & Overall Transaction Totals',
      [
        { header: 'Approval Status', width: 197.89 },
        { header: 'Transactions', width: 100, align: 'right', mono: true },
        { header: 'Cash Lodged (+)', width: 160, align: 'right', mono: true },
        { header: 'Cash Issued (-)', width: 160, align: 'right', mono: true },
        { header: 'Gross Volume', width: 160, align: 'right', mono: true },
      ],
      [
        ...report.statusBreakdown.map((s) => [
          s.label,
          String(s.count),
          formatLkr(s.lodgedLkr),
          formatLkr(s.issuedLkr),
          formatLkr(s.grossLkr),
        ]),
        [
          'TOTAL (ALL MATCHED)',
          String(report.totals.totalTransactions),
          formatLkr(report.totals.totalLodgedLkr),
          formatLkr(report.totals.totalIssuedLkr),
          formatLkr(report.totals.grossTurnoverLkr),
        ],
      ],
      'No workflow statuses recorded.'
    );
  }

  if (sec.booksAndCategories) {
    drawPdfTable(
      'Four-Book Vault Breakdown',
      [
        { header: 'Vault Book', width: 227.89 },
        { header: 'Txns', width: 70, align: 'right', mono: true },
        { header: 'Cash Lodged (+)', width: 160, align: 'right', mono: true },
        { header: 'Cash Issued (-)', width: 160, align: 'right', mono: true },
        { header: 'Net Flow', width: 160, align: 'right', mono: true },
      ],
      report.bookBreakdown.map((b) => [
        b.label,
        String(b.movementCount),
        formatLkr(b.lodgedLkr),
        formatLkr(b.issuedLkr),
        fmtLkrSigned(b.netLkr),
      ]),
      'No 4-book movements in selected period.'
    );

    drawPdfTable(
      `Transaction Category Summary (${report.categoryBreakdown.length})`,
      [
        { header: 'Category', width: 277.89 },
        { header: 'Direction', width: 90 },
        { header: 'Count', width: 70, align: 'right', mono: true },
        { header: 'Total Amount', width: 150, align: 'right', mono: true },
        { header: 'Average Txn', width: 120, align: 'right', mono: true },
        { header: 'Share', width: 70, align: 'right', mono: true },
      ],
      report.categoryBreakdown.slice(0, 80).map((c) => [
        c.category,
        c.direction,
        String(c.count),
        formatLkr(c.totalLkr),
        formatLkr(c.avgLkr),
        `${c.sharePct.toFixed(1)}%`,
      ]),
      'No category activity found.'
    );
  }

  if (sec.lodging) {
    drawPdfTable(
      `Cash Lodging (+) Schedule (${report.lodgingMovements.length} Txns | Total: ${formatLkr(report.totals.totalLodgedLkr)})`,
      [
        { header: 'Date', width: 68, mono: true },
        { header: 'Br', width: 42, mono: true },
        { header: 'Ref No', width: 95, mono: true },
        { header: 'Dir', width: 48 },
        { header: 'Books', width: 90 },
        { header: 'Category', width: 130 },
        { header: 'Teller', width: 65, mono: true },
        { header: 'Status', width: 65 },
        { header: 'Amount (LKR)', width: 95, align: 'right', mono: true },
        { header: 'Remarks', width: 79.89 },
      ],
      report.lodgingMovements.map(movementToRow),
      'No Cash Lodging (+) transactions matched the selected filters.'
    );
  }

  if (sec.issuing) {
    drawPdfTable(
      `Cash Issuing (-) Schedule (${report.issuingMovements.length} Txns | Total: ${formatLkr(report.totals.totalIssuedLkr)})`,
      [
        { header: 'Date', width: 68, mono: true },
        { header: 'Br', width: 42, mono: true },
        { header: 'Ref No', width: 95, mono: true },
        { header: 'Dir', width: 48 },
        { header: 'Books', width: 90 },
        { header: 'Category', width: 130 },
        { header: 'Teller', width: 65, mono: true },
        { header: 'Status', width: 65 },
        { header: 'Amount (LKR)', width: 95, align: 'right', mono: true },
        { header: 'Remarks', width: 79.89 },
      ],
      report.issuingMovements.map(movementToRow),
      'No Cash Issuing (-) transactions matched the selected filters.'
    );
  }

  if (sec.tellersAndBags) {
    drawPdfTable(
      `Teller Activity & Cash Bags Summary (${report.tellerBreakdown.length})`,
      [
        { header: 'Teller Number', width: 127.89, mono: true },
        { header: 'Txns', width: 55, align: 'right', mono: true },
        { header: 'Lodged (+)', width: 125, align: 'right', mono: true },
        { header: 'Issued (-)', width: 125, align: 'right', mono: true },
        { header: 'Net Flow', width: 125, align: 'right', mono: true },
        { header: 'Bags Held', width: 110, align: 'right', mono: true },
        { header: 'Bags Issued', width: 110, align: 'right', mono: true },
      ],
      report.tellerBreakdown.slice(0, 100).map((t) => [
        t.tellerNumber,
        String(t.movementCount),
        formatLkr(t.lodgedLkr),
        formatLkr(t.issuedLkr),
        fmtLkrSigned(t.netLkr),
        formatLkr(t.bagsHeldLkr),
        formatLkr(t.bagsIssuedLkr),
      ]),
      'No teller movements or cash bags recorded.'
    );

    drawPdfTable(
      `Teller Cash Bags Schedule (${report.tellerCashBags.length})`,
      [
        { header: 'Teller No', width: 95, mono: true },
        { header: 'Branch', width: 65, mono: true },
        { header: 'Lodge Date', width: 85, mono: true },
        { header: 'Issued Date', width: 85, mono: true },
        { header: 'Status', width: 70 },
        { header: 'Amount (LKR)', width: 130, align: 'right', mono: true },
        { header: 'Custody & Remarks', width: 247.89 },
      ],
      report.tellerCashBags.slice(0, 180).map((b) => [
        b.tellerNumber,
        b.branchCode,
        b.lodgeDate,
        b.issuedDate || '-',
        b.status,
        formatLkr(b.amountLkr),
        `${b.lodgedByName}${b.issuedByName ? ` -> ${b.issuedByName}` : ''}${b.remarks ? ` (${b.remarks})` : ''}`,
      ]),
      'No teller cash bags found.'
    );
  }

  if (sec.dailyEod) {
    drawPdfTable(
      `Daily Cash Flow & EOD Register History (${report.dailyTrend.length} Days)`,
      [
        { header: 'Date', width: 80, mono: true },
        { header: 'Txns', width: 45, align: 'right', mono: true },
        { header: 'Approved Lodged (+)', width: 125, align: 'right', mono: true },
        { header: 'Approved Issued (-)', width: 125, align: 'right', mono: true },
        { header: 'Net Flow', width: 115, align: 'right', mono: true },
        { header: 'EOD Closing', width: 125, align: 'right', mono: true },
        { header: 'EOD Status / Seal', width: 162.89 },
      ],
      report.dailyTrend.slice(0, 150).map((d) => [
        d.date,
        String(d.movementCount),
        formatLkr(d.approvedLodgedLkr),
        formatLkr(d.approvedIssuedLkr),
        fmtLkrSigned(d.netFlowLkr),
        d.closingTotalLkr !== null ? formatLkr(d.closingTotalLkr) : '-',
        d.verificationHash !== '—' ? `${d.eodStatus} (${d.verificationHash})` : d.eodStatus,
      ]),
      'No daily EOD records in range.'
    );
  }

  if (sec.extensions) {
    drawPdfTable(
      `Extension Branch Balances (${report.extensionBalances.length})`,
      [
        { header: 'Date', width: 75, mono: true },
        { header: 'Ext Code', width: 70, mono: true },
        { header: 'Extension Name', width: 165 },
        { header: 'Parent', width: 65, mono: true },
        { header: 'Status', width: 75 },
        { header: 'Submitted / Approved By', width: 197.89 },
        { header: 'Total Balance (LKR)', width: 130, align: 'right', mono: true },
      ],
      report.extensionBalances.slice(0, 150).map((e) => [
        e.date,
        e.branchCode,
        e.branchName,
        e.parentBranchCode,
        e.status,
        `${e.submittedByName}${e.checkerName ? ` -> ${e.checkerName}` : ''}`,
        formatLkr(e.totalLkr),
      ]),
      'No extension branch balance submissions found.'
    );
  }

  if (sec.auditLogs) {
    drawPdfTable(
      `Audit Trail Events (${report.filteredAuditLogs.length})`,
      [
        { header: 'Date', width: 72, mono: true },
        { header: 'Branch', width: 58, mono: true },
        { header: 'Action', width: 135, mono: true },
        { header: 'Actor & Role', width: 155 },
        { header: 'Summary', width: 257.89 },
        { header: 'Amount (LKR)', width: 100, align: 'right', mono: true },
      ],
      report.filteredAuditLogs.slice(0, 200).map((a) => [
        a.date,
        a.branchCode,
        a.action,
        `${a.actorName} (${a.actedAsRole || a.actorRole})`,
        a.summary,
        typeof a.amountLkr === 'number' ? formatLkr(a.amountLkr) : '-',
      ]),
      'No audit events matched the selected period/filters.'
    );
  }

  const pages = pdfDoc.getPages();
  const totalPages = pages.length;
  pages.forEach((p, idx) => {
    p.drawLine({
      start: { x: MARGIN, y: 26 },
      end: { x: PAGE_W - MARGIN, y: 26 },
      thickness: 0.5,
      color: rgb(0.82, 0.85, 0.9),
    });
    p.drawText(
      pdfText(`Digital Cash Position | Audit-Ready Vault Export | ${report.meta.scopeLabel}`),
      {
        x: MARGIN,
        y: 14,
        size: 7,
        font: fontRegular,
        color: rgb(0.45, 0.5, 0.58),
      }
    );
    const pageLabel = `Page ${idx + 1} of ${totalPages}`;
    const pw = fontMono.widthOfTextAtSize(pageLabel, 7.5);
    p.drawText(pageLabel, {
      x: PAGE_W - MARGIN - pw,
      y: 14,
      size: 7.5,
      font: fontMono,
      color: rgb(0.3, 0.35, 0.45),
    });
  });

  const bytes = await pdfDoc.save();
  return new Blob([bytes as unknown as BlobPart], { type: 'application/pdf' });
}

export function generatePeriodReportExcel(report: ComputedPeriodReport): Blob {
  const sec = report.exportSections;
  const wb = XLSX.utils.book_new();

  if (sec.summary || (!sec.lodging && !sec.issuing && !sec.booksAndCategories && !sec.tellersAndBags && !sec.dailyEod && !sec.extensions && !sec.auditLogs)) {
    const summaryRows: Array<Array<string | number>> = [
      ['Digital Cash Position - Vault Period Report'],
      ['Generated At', report.meta.generatedAt],
      ['Prepared By', report.meta.preparedBy],
      ['Branch Scope', report.meta.scopeLabel],
      ['Branch Filter', report.meta.branchFilter],
      ['Report Type', formatReportTypeLabel(report.meta.reportType)],
      ['Period Preset', report.meta.preset],
      ['Period Range', report.meta.periodLabel],
      ['From Date', report.meta.fromDate],
      ['To Date', report.meta.toDate],
      ['Movement Direction', formatDirectionSelection(report.meta)],
      ['Status Filter', report.meta.statusFilter],
      ['Vault Books', formatBookSelection(report.meta)],
      ['Category Filter', report.meta.categoryFilter],
      ['Teller Filter', report.meta.tellerFilter],
      ['Search Filter', report.meta.searchQuery || 'None'],
      [],
      ['Key Cash Flow Metric', 'Count / Ref', 'Amount (LKR)'],
      ['Total Cash Lodging (+)', report.totals.lodgedCount, report.totals.totalLodgedLkr],
      ['Total Cash Issuing (-)', report.totals.issuedCount, report.totals.totalIssuedLkr],
      ['Net Vault Cash Flow (Lodged - Issued)', report.totals.totalTransactions, report.totals.netFlowLkr],
      ['Gross Transaction Turnover (Lodged + Issued)', report.totals.totalTransactions, report.totals.grossTurnoverLkr],
      ['Average Transaction Size', report.totals.totalTransactions, Math.round(report.totals.avgTransactionLkr * 100) / 100],
      ['Approved Cash Lodging (+)', report.totals.approvedLodgedCount, report.totals.approvedLodgedLkr],
      ['Approved Cash Issuing (-)', report.totals.approvedIssuedCount, report.totals.approvedIssuedLkr],
      ['Approved Net Vault Flow', report.totals.approvedTransactions, report.totals.approvedNetFlowLkr],
      ['Pending Movements', report.totals.pendingTransactions, 0],
      ['Recommended Movements', report.totals.recommendedTransactions, 0],
      ['Rejected Movements', report.totals.rejectedTransactions, 0],
      [],
      ['EOD & Custody Summary', 'Count / Date', 'Amount (LKR)'],
      ['Closed EOD Registers in Period', report.eodSummary.closedCount, report.eodSummary.latestClosingTotalLkr ?? 0],
      ['Latest EOD Closing Date & Balance', report.eodSummary.latestDate || 'N/A', report.eodSummary.latestClosingTotalLkr ?? 0],
      ['Earliest EOD Opening Date & Balance', report.eodSummary.earliestDate || 'N/A', report.eodSummary.earliestOpeningTotalLkr ?? 0],
      ['Teller Cash Bags Currently Held', report.cashBagSummary.heldCount, report.cashBagSummary.heldTotalLkr],
      ['Teller Cash Bags Lodged in Period', report.cashBagSummary.lodgedInPeriodCount, report.cashBagSummary.lodgedInPeriodLkr],
      ['Teller Cash Bags Issued in Period', report.cashBagSummary.issuedInPeriodCount, report.cashBagSummary.issuedInPeriodLkr],
      ['Authorized Extension Balances', report.extensionSummary.approvedCount, report.extensionSummary.approvedTotalLkr],
      ['Audit Trail Events in Period', report.auditLogCount, 0],
    ];
    const wsSummary = XLSX.utils.aoa_to_sheet(summaryRows);
    wsSummary['!cols'] = [{ wch: 42 }, { wch: 24 }, { wch: 22 }];
    XLSX.utils.book_append_sheet(wb, wsSummary, 'Executive Summary');
  }

  const buildMovementSheet = (list: VaultMovement[], title: string, totalLkr: number) => {
    const rows: Array<Array<string | number>> = [
      [title, 'Count', list.length, 'Total Amount (LKR)', totalLkr],
      [],
      ['Date', 'Branch Code', 'Branch Name', 'Reference No', 'Direction', 'Books', 'Category', 'Teller Number', 'Status', 'Amount (LKR)', 'Submitted By', 'Supervisor', 'Manager / Checker', 'Remarks', 'Rejection Reason'],
      ...list.map((m) => [
        m.date,
        m.branchCode,
        m.branchName,
        m.referenceNo,
        m.direction,
        getMovementBookShortLabel(m),
        m.category,
        m.counterparty,
        m.status,
        m.totalAmount,
        `${m.makerName} (${m.makerEmployeeId})`,
        m.supervisorName ? `${m.supervisorName} (${m.supervisorEmployeeId || ''})` : '',
        m.checkerName ? `${m.checkerName} (${m.checkerEmployeeId || ''})` : '',
        m.remarks || '',
        m.rejectionReason || '',
      ]),
    ];
    const ws = XLSX.utils.aoa_to_sheet(rows);
    ws['!cols'] = [
      { wch: 12 }, { wch: 12 }, { wch: 22 }, { wch: 20 }, { wch: 10 }, { wch: 22 },
      { wch: 26 }, { wch: 14 }, { wch: 14 }, { wch: 18 }, { wch: 24 }, { wch: 22 },
      { wch: 22 }, { wch: 32 }, { wch: 24 },
    ];
    return ws;
  };

  if (sec.lodging) {
    XLSX.utils.book_append_sheet(
      wb,
      buildMovementSheet(report.lodgingMovements, 'Cash Lodging (+) Transactions', report.totals.totalLodgedLkr),
      'Cash Lodging (+)'
    );
  }
  if (sec.issuing) {
    XLSX.utils.book_append_sheet(
      wb,
      buildMovementSheet(report.issuingMovements, 'Cash Issuing (-) Transactions', report.totals.totalIssuedLkr),
      'Cash Issuing (-)'
    );
  }

  if (sec.booksAndCategories) {
    const bookCatRows: Array<Array<string | number>> = [
      ['Four-Book Vault Breakdown'],
      ['Book', 'Movements', 'Lodged (LKR)', 'Issued (LKR)', 'Net Flow (LKR)', 'Latest Closing (LKR)'],
      ...report.bookBreakdown.map((b) => [
        b.label,
        b.movementCount,
        b.lodgedLkr,
        b.issuedLkr,
        b.netLkr,
        b.latestClosingLkr,
      ]),
      [],
      ['Transaction Category Summary'],
      ['Category', 'Direction', 'Count', 'Total Amount (LKR)', 'Average (LKR)', 'Direction Share %'],
      ...report.categoryBreakdown.map((c) => [
        c.category,
        c.direction,
        c.count,
        c.totalLkr,
        Math.round(c.avgLkr * 100) / 100,
        c.sharePct,
      ]),
    ];
    const wsBooks = XLSX.utils.aoa_to_sheet(bookCatRows);
    wsBooks['!cols'] = [{ wch: 30 }, { wch: 14 }, { wch: 18 }, { wch: 18 }, { wch: 18 }, { wch: 20 }];
    XLSX.utils.book_append_sheet(wb, wsBooks, '4-Book & Categories');
  }

  if (sec.tellersAndBags) {
    const tellerBagRows: Array<Array<string | number>> = [
      ['Teller Activity Summary (A-Z)'],
      ['Teller Number', 'Txns', 'Lodged (LKR)', 'Issued (LKR)', 'Net Flow (LKR)', 'Cash Bags Held (LKR)', 'Cash Bags Issued (LKR)'],
      ...report.tellerBreakdown.map((t) => [
        t.tellerNumber,
        t.movementCount,
        t.lodgedLkr,
        t.issuedLkr,
        t.netLkr,
        t.bagsHeldLkr,
        t.bagsIssuedLkr,
      ]),
      [],
      ['Teller Cash Bags Schedule'],
      ['Teller Number', 'Branch Code', 'Lodge Date', 'Issued Date', 'Status', 'Amount (LKR)', 'Lodged By', 'Issued By', 'Remarks'],
      ...report.tellerCashBags.map((b) => [
        b.tellerNumber,
        b.branchCode,
        b.lodgeDate,
        b.issuedDate || '',
        b.status,
        b.amountLkr,
        `${b.lodgedByName} (${b.lodgedByEmployeeId})`,
        b.issuedByName ? `${b.issuedByName} (${b.issuedByEmployeeId || ''})` : '',
        b.remarks || '',
      ]),
    ];
    const wsTellers = XLSX.utils.aoa_to_sheet(tellerBagRows);
    wsTellers['!cols'] = [
      { wch: 18 }, { wch: 14 }, { wch: 18 }, { wch: 18 }, { wch: 18 }, { wch: 20 }, { wch: 22 }, { wch: 22 }, { wch: 26 },
    ];
    XLSX.utils.book_append_sheet(wb, wsTellers, 'Tellers & Cash Bags');
  }

  if (sec.dailyEod) {
    const dailyRows: Array<Array<string | number>> = [
      ['Date', 'Branches', 'Txns', 'Approved Lodged (LKR)', 'Approved Issued (LKR)', 'Approved Net (LKR)', 'All-Status Lodged (LKR)', 'All-Status Issued (LKR)', 'Opening Balance (LKR)', 'Closing Balance (LKR)', 'EOD Status', 'Verification Hash'],
      ...report.dailyTrend.map((d) => [
        d.date,
        d.branchesCount,
        d.movementCount,
        d.approvedLodgedLkr,
        d.approvedIssuedLkr,
        d.netFlowLkr,
        d.totalLodgedAllStatusesLkr,
        d.totalIssuedAllStatusesLkr,
        d.openingTotalLkr ?? '',
        d.closingTotalLkr ?? '',
        d.eodStatus,
        d.verificationHash,
      ]),
    ];
    const wsDaily = XLSX.utils.aoa_to_sheet(dailyRows);
    wsDaily['!cols'] = [
      { wch: 12 }, { wch: 10 }, { wch: 8 }, { wch: 20 }, { wch: 20 }, { wch: 18 },
      { wch: 20 }, { wch: 20 }, { wch: 20 }, { wch: 20 }, { wch: 18 }, { wch: 28 },
    ];
    XLSX.utils.book_append_sheet(wb, wsDaily, 'Daily EOD History');
  }

  if (sec.extensions) {
    const extRows: Array<Array<string | number>> = [
      ['Date', 'Extension Code', 'Extension Name', 'Parent Branch', 'Status', 'Total (LKR)', 'Submitted By', 'Supervisor', 'Manager'],
      ...report.extensionBalances.map((e) => [
        e.date,
        e.branchCode,
        e.branchName,
        e.parentBranchCode,
        e.status,
        e.totalLkr,
        `${e.submittedByName} (${e.submittedByEmployeeId})`,
        e.supervisorName || '',
        e.checkerName || '',
      ]),
    ];
    const wsExt = XLSX.utils.aoa_to_sheet(extRows);
    wsExt['!cols'] = [
      { wch: 12 }, { wch: 16 }, { wch: 24 }, { wch: 14 }, { wch: 14 }, { wch: 18 }, { wch: 24 }, { wch: 22 }, { wch: 22 },
    ];
    XLSX.utils.book_append_sheet(wb, wsExt, 'Extension Balances');
  }

  if (sec.auditLogs) {
    const auditRows: Array<Array<string | number>> = [
      ['Date', 'Branch', 'Action', 'Actor Name', 'Employee ID', 'Role', 'Target Type', 'Target ID', 'Amount (LKR)', 'Summary'],
      ...report.filteredAuditLogs.map((a) => [
        a.date,
        a.branchCode,
        a.action,
        a.actorName,
        a.actorEmployeeId,
        a.actedAsRole || a.actorRole,
        a.targetType,
        a.targetId,
        typeof a.amountLkr === 'number' ? a.amountLkr : '',
        a.summary,
      ]),
    ];
    const wsAudit = XLSX.utils.aoa_to_sheet(auditRows);
    wsAudit['!cols'] = [
      { wch: 12 }, { wch: 12 }, { wch: 22 }, { wch: 22 }, { wch: 14 }, { wch: 16 }, { wch: 18 }, { wch: 24 }, { wch: 16 }, { wch: 48 },
    ];
    XLSX.utils.book_append_sheet(wb, wsAudit, 'Audit Trail');
  }

  const arrayBuffer = XLSX.write(wb, { bookType: 'xlsx', type: 'array' }) as ArrayBuffer;
  return new Blob([arrayBuffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
}

function buildDocxTable(headers: string[], rows: string[][], rightAlignCols: Set<number> = new Set()): Table {
  const thinBorder = { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' };
  const headerRow = new TableRow({
    tableHeader: true,
    children: headers.map(
      (h, idx) =>
        new TableCell({
          shading: { fill: 'F1F5F9', type: ShadingType.CLEAR, color: 'auto' },
          borders: { top: thinBorder, bottom: thinBorder, left: thinBorder, right: thinBorder },
          children: [
            new Paragraph({
              alignment: rightAlignCols.has(idx) ? AlignmentType.RIGHT : AlignmentType.LEFT,
              spacing: { before: 40, after: 40 },
              children: [new TextRun({ text: h, bold: true, size: 17, font: 'Calibri', color: '0F172A' })],
            }),
          ],
        })
    ),
  });

  const bodyRows = rows.map(
    (r, rIdx) =>
      new TableRow({
        children: r.map(
          (val, cIdx) =>
            new TableCell({
              shading:
                rIdx % 2 === 1
                  ? { fill: 'F8FAFC', type: ShadingType.CLEAR, color: 'auto' }
                  : undefined,
              borders: { top: thinBorder, bottom: thinBorder, left: thinBorder, right: thinBorder },
              children: [
                new Paragraph({
                  alignment: rightAlignCols.has(cIdx) ? AlignmentType.RIGHT : AlignmentType.LEFT,
                  spacing: { before: 30, after: 30 },
                  children: [
                    new TextRun({
                      text: String(val ?? ''),
                      size: 16,
                      font: rightAlignCols.has(cIdx) ? 'Consolas' : 'Calibri',
                      color: '1E293B',
                    }),
                  ],
                }),
              ],
            })
        ),
      })
  );

  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: [headerRow, ...bodyRows],
  });
}

export async function generatePeriodReportWord(report: ComputedPeriodReport): Promise<Blob> {
  const sec = report.exportSections;
  const sectionsChildren: Array<Paragraph | Table> = [
    new Paragraph({
      heading: HeadingLevel.HEADING_1,
      spacing: { after: 60 },
      children: [
        new TextRun({
          text: `Digital Cash Position — ${formatReportTypeLabel(report.meta.reportType)}`,
          bold: true,
          size: 32,
          color: '0F172A',
        }),
      ],
    }),
    new Paragraph({
      spacing: { after: 160 },
      children: [
        new TextRun({
          text: `Scope: ${report.meta.scopeLabel}  |  Period: ${report.meta.periodLabel}  |  Filters: ${formatFilterSummaryLine(report)}  |  Generated: ${report.meta.generatedAt}  |  Prepared By: ${report.meta.preparedBy}`,
          size: 17,
          color: '475569',
        }),
      ],
    }),
  ];

  if (sec.summary) {
    sectionsChildren.push(
      new Paragraph({
        heading: HeadingLevel.HEADING_2,
        spacing: { before: 120, after: 80 },
        children: [new TextRun({ text: 'Executive Cash Flow & Transaction Totals', bold: true, size: 24, color: '0F172A' })],
      }),
      buildDocxTable(
        ['Summary Metric', 'Count / Reference', 'Amount (LKR)'],
        [
          ['Total Cash Lodging (+)', `${report.totals.lodgedCount} transaction(s)`, formatLkr(report.totals.totalLodgedLkr)],
          ['Total Cash Issuing (-)', `${report.totals.issuedCount} transaction(s)`, formatLkr(report.totals.totalIssuedLkr)],
          ['Net Vault Cash Flow', `${report.totals.totalTransactions} total txns`, fmtLkrSigned(report.totals.netFlowLkr)],
          ['Gross Transaction Turnover', `${report.totals.totalTransactions} total txns`, formatLkr(report.totals.grossTurnoverLkr)],
          ['Approved Cash Lodging (+)', `${report.totals.approvedLodgedCount} approved`, formatLkr(report.totals.approvedLodgedLkr)],
          ['Approved Cash Issuing (-)', `${report.totals.approvedIssuedCount} approved`, formatLkr(report.totals.approvedIssuedLkr)],
          ['Pending / Recommended / Rejected', `${report.totals.pendingTransactions} / ${report.totals.recommendedTransactions} / ${report.totals.rejectedTransactions}`, '-'],
          ['EOD Registers Closed in Period', `${report.eodSummary.closedCount} of ${report.eodSummary.totalRecords}`, report.eodSummary.latestClosingTotalLkr !== null ? formatLkr(report.eodSummary.latestClosingTotalLkr) : '-'],
          ['Teller Cash Bags Currently Held', `${report.cashBagSummary.heldCount} bag(s)`, formatLkr(report.cashBagSummary.heldTotalLkr)],
          ['Authorized Extension Balances', `${report.extensionSummary.approvedCount} submission(s)`, formatLkr(report.extensionSummary.approvedTotalLkr)],
        ],
        new Set([2])
      )
    );
  }

  if (sec.lodging) {
    sectionsChildren.push(
      new Paragraph({
        heading: HeadingLevel.HEADING_2,
        spacing: { before: 200, after: 80 },
        children: [new TextRun({ text: `Cash Lodging (+) Transactions (${report.lodgingMovements.length} · ${formatLkr(report.totals.totalLodgedLkr)})`, bold: true, size: 24, color: '0F172A' })],
      }),
      buildDocxTable(
        ['Date', 'Branch', 'Ref No', 'Books', 'Category', 'Teller', 'Status', 'Amount (LKR)'],
        report.lodgingMovements.length > 0
          ? report.lodgingMovements.slice(0, 600).map((m) => [
              m.date,
              m.branchCode,
              m.referenceNo,
              getMovementBookShortLabel(m),
              m.category,
              m.counterparty,
              m.status,
              formatLkr(m.totalAmount),
            ])
          : [['No cash lodging transactions matched filters', '-', '-', '-', '-', '-', '-', formatLkr(0)]],
        new Set([7])
      )
    );
  }

  if (sec.issuing) {
    sectionsChildren.push(
      new Paragraph({
        heading: HeadingLevel.HEADING_2,
        spacing: { before: 200, after: 80 },
        children: [new TextRun({ text: `Cash Issuing (-) Transactions (${report.issuingMovements.length} · ${formatLkr(report.totals.totalIssuedLkr)})`, bold: true, size: 24, color: '0F172A' })],
      }),
      buildDocxTable(
        ['Date', 'Branch', 'Ref No', 'Books', 'Category', 'Teller', 'Status', 'Amount (LKR)'],
        report.issuingMovements.length > 0
          ? report.issuingMovements.slice(0, 600).map((m) => [
              m.date,
              m.branchCode,
              m.referenceNo,
              getMovementBookShortLabel(m),
              m.category,
              m.counterparty,
              m.status,
              formatLkr(m.totalAmount),
            ])
          : [['No cash issuing transactions matched filters', '-', '-', '-', '-', '-', '-', formatLkr(0)]],
        new Set([7])
      )
    );
  }

  if (sec.booksAndCategories) {
    sectionsChildren.push(
      new Paragraph({
        heading: HeadingLevel.HEADING_2,
        spacing: { before: 200, after: 80 },
        children: [new TextRun({ text: 'Four-Book Vault Breakdown', bold: true, size: 24, color: '0F172A' })],
      }),
      buildDocxTable(
        ['Vault Book', 'Movements', 'Lodged (+)', 'Issued (-)', 'Net Flow'],
        report.bookBreakdown.map((b) => [
          b.label,
          String(b.movementCount),
          formatLkr(b.lodgedLkr),
          formatLkr(b.issuedLkr),
          fmtLkrSigned(b.netLkr),
        ]),
        new Set([1, 2, 3, 4])
      ),
      new Paragraph({
        heading: HeadingLevel.HEADING_2,
        spacing: { before: 200, after: 80 },
        children: [new TextRun({ text: 'Transaction Category Summary', bold: true, size: 24, color: '0F172A' })],
      }),
      buildDocxTable(
        ['Category', 'Direction', 'Count', 'Total Amount', 'Share'],
        report.categoryBreakdown.length > 0
          ? report.categoryBreakdown.map((c) => [
              c.category,
              c.direction,
              String(c.count),
              formatLkr(c.totalLkr),
              `${c.sharePct.toFixed(1)}%`,
            ])
          : [['No category transactions in period', '-', '0', formatLkr(0), '0%']],
        new Set([2, 3, 4])
      )
    );
  }

  if (sec.tellersAndBags) {
    sectionsChildren.push(
      new Paragraph({
        heading: HeadingLevel.HEADING_2,
        spacing: { before: 200, after: 80 },
        children: [new TextRun({ text: 'Teller Activity & Cash Bags Summary', bold: true, size: 24, color: '0F172A' })],
      }),
      buildDocxTable(
        ['Teller No', 'Txns', 'Lodged (+)', 'Issued (-)', 'Net Flow', 'Bags Held'],
        report.tellerBreakdown.length > 0
          ? report.tellerBreakdown.map((t) => [
              t.tellerNumber,
              String(t.movementCount),
              formatLkr(t.lodgedLkr),
              formatLkr(t.issuedLkr),
              fmtLkrSigned(t.netLkr),
              formatLkr(t.bagsHeldLkr),
            ])
          : [['No teller activity recorded', '0', formatLkr(0), formatLkr(0), formatLkr(0), formatLkr(0)]],
        new Set([1, 2, 3, 4, 5])
      ),
      new Paragraph({
        heading: HeadingLevel.HEADING_2,
        spacing: { before: 180, after: 80 },
        children: [new TextRun({ text: `Teller Cash Bags Schedule (${report.tellerCashBags.length})`, bold: true, size: 24, color: '0F172A' })],
      }),
      buildDocxTable(
        ['Teller No', 'Branch', 'Lodge Date', 'Issued Date', 'Status', 'Amount (LKR)'],
        report.tellerCashBags.length > 0
          ? report.tellerCashBags.slice(0, 400).map((b) => [
              b.tellerNumber,
              b.branchCode,
              b.lodgeDate,
              b.issuedDate || '-',
              b.status,
              formatLkr(b.amountLkr),
            ])
          : [['No teller cash bags found', '-', '-', '-', '-', formatLkr(0)]],
        new Set([5])
      )
    );
  }

  if (sec.dailyEod) {
    sectionsChildren.push(
      new Paragraph({
        heading: HeadingLevel.HEADING_2,
        spacing: { before: 200, after: 80 },
        children: [new TextRun({ text: 'Daily Cash Flow & EOD Register History', bold: true, size: 24, color: '0F172A' })],
      }),
      buildDocxTable(
        ['Date', 'Txns', 'Approved Lodged', 'Approved Issued', 'EOD Closing', 'Status'],
        report.dailyTrend.length > 0
          ? report.dailyTrend.map((d) => [
              d.date,
              String(d.movementCount),
              formatLkr(d.approvedLodgedLkr),
              formatLkr(d.approvedIssuedLkr),
              d.closingTotalLkr !== null ? formatLkr(d.closingTotalLkr) : '-',
              d.eodStatus,
            ])
          : [['No daily records in period', '0', formatLkr(0), formatLkr(0), '-', '-']],
        new Set([1, 2, 3, 4])
      )
    );
  }

  if (sec.extensions) {
    sectionsChildren.push(
      new Paragraph({
        heading: HeadingLevel.HEADING_2,
        spacing: { before: 200, after: 80 },
        children: [new TextRun({ text: `Extension Branch Balances (${report.extensionBalances.length})`, bold: true, size: 24, color: '0F172A' })],
      }),
      buildDocxTable(
        ['Date', 'Extension', 'Parent', 'Status', 'Submitted By', 'Balance (LKR)'],
        report.extensionBalances.length > 0
          ? report.extensionBalances.slice(0, 300).map((e) => [
              e.date,
              `${e.branchCode} - ${e.branchName}`,
              e.parentBranchCode,
              e.status,
              e.submittedByName,
              formatLkr(e.totalLkr),
            ])
          : [['No extension branch balances found', '-', '-', '-', '-', formatLkr(0)]],
        new Set([5])
      )
    );
  }

  if (sec.auditLogs) {
    sectionsChildren.push(
      new Paragraph({
        heading: HeadingLevel.HEADING_2,
        spacing: { before: 200, after: 80 },
        children: [new TextRun({ text: `Audit Trail Events (${report.filteredAuditLogs.length})`, bold: true, size: 24, color: '0F172A' })],
      }),
      buildDocxTable(
        ['Date', 'Branch', 'Action', 'Actor', 'Summary', 'Amount (LKR)'],
        report.filteredAuditLogs.length > 0
          ? report.filteredAuditLogs.slice(0, 300).map((a) => [
              a.date,
              a.branchCode,
              a.action,
              `${a.actorName} (${a.actedAsRole || a.actorRole})`,
              a.summary,
              typeof a.amountLkr === 'number' ? formatLkr(a.amountLkr) : '-',
            ])
          : [['No audit events found', '-', '-', '-', '-', '-']],
        new Set([5])
      )
    );
  }

  const doc = new Document({
    creator: 'Digital Cash Position',
    title: `Vault Report ${report.meta.scopeLabel} ${report.meta.fromDate} to ${report.meta.toDate}`,
    sections: [
      {
        properties: {
          page: {
            margin: { top: 720, right: 720, bottom: 720, left: 720 },
          },
        },
        children: sectionsChildren,
      },
    ],
  });

  return Packer.toBlob(doc);
}

function escapeCsvField(val: unknown): string {
  const s = String(val ?? '');
  if (/[",\r\n]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function generatePeriodReportCsv(report: ComputedPeriodReport): Blob {
  const sec = report.exportSections;
  const lines: string[] = [];
  const pushRow = (cols: Array<string | number | null | undefined>) => {
    lines.push(cols.map(escapeCsvField).join(','));
  };

  pushRow([`Digital Cash Position - ${formatReportTypeLabel(report.meta.reportType)}`]);
  pushRow(['Report Type', formatReportTypeLabel(report.meta.reportType), 'Scope', report.meta.scopeLabel, 'Period', report.meta.periodLabel, 'Filters', formatFilterSummaryLine(report), 'Generated', report.meta.generatedAt]);
  lines.push('');

  if (sec.summary) {
    pushRow(['SUMMARY TOTALS']);
    pushRow(['Total Cash Lodging (LKR)', report.totals.totalLodgedLkr, 'Lodging Count', report.totals.lodgedCount]);
    pushRow(['Total Cash Issuing (LKR)', report.totals.totalIssuedLkr, 'Issuing Count', report.totals.issuedCount]);
    pushRow(['Net Flow (LKR)', report.totals.netFlowLkr, 'Total Transactions', report.totals.totalTransactions]);
    pushRow(['Gross Turnover (LKR)', report.totals.grossTurnoverLkr, 'Closed EOD Registers', report.eodSummary.closedCount]);
    lines.push('');
  }

  const appendMovementCsv = (label: string, list: VaultMovement[]) => {
    pushRow([label]);
    pushRow(['Date', 'Branch Code', 'Branch Name', 'Reference No', 'Direction', 'Books', 'Category', 'Teller Number', 'Status', 'Amount (LKR)', 'Submitted By', 'Supervisor', 'Manager', 'Remarks']);
    for (const m of list) {
      pushRow([
        m.date,
        m.branchCode,
        m.branchName,
        m.referenceNo,
        m.direction,
        getMovementBookShortLabel(m),
        m.category,
        m.counterparty,
        m.status,
        m.totalAmount,
        `${m.makerName} (${m.makerEmployeeId})`,
        m.supervisorName || '',
        m.checkerName || '',
        m.remarks || '',
      ]);
    }
    lines.push('');
  };

  if (sec.lodging) appendMovementCsv('CASH LODGING (+) TRANSACTIONS', report.lodgingMovements);
  if (sec.issuing) appendMovementCsv('CASH ISSUING (-) TRANSACTIONS', report.issuingMovements);

  if (sec.booksAndCategories) {
    pushRow(['FOUR-BOOK BREAKDOWN']);
    pushRow(['Book', 'Movements', 'Lodged (LKR)', 'Issued (LKR)', 'Net Flow (LKR)']);
    for (const b of report.bookBreakdown) {
      pushRow([b.label, b.movementCount, b.lodgedLkr, b.issuedLkr, b.netLkr]);
    }
    lines.push('');
    pushRow(['CATEGORY BREAKDOWN']);
    pushRow(['Category', 'Direction', 'Count', 'Total (LKR)', 'Share %']);
    for (const c of report.categoryBreakdown) {
      pushRow([c.category, c.direction, c.count, c.totalLkr, c.sharePct]);
    }
    lines.push('');
  }

  if (sec.tellersAndBags) {
    pushRow(['TELLER CASH BAGS']);
    pushRow(['Teller No', 'Branch', 'Lodge Date', 'Issued Date', 'Status', 'Amount (LKR)', 'Lodged By', 'Issued By']);
    for (const b of report.tellerCashBags) {
      pushRow([b.tellerNumber, b.branchCode, b.lodgeDate, b.issuedDate || '', b.status, b.amountLkr, b.lodgedByName, b.issuedByName || '']);
    }
    lines.push('');
  }

  if (sec.dailyEod) {
    pushRow(['DAILY EOD HISTORY']);
    pushRow(['Date', 'Txns', 'Approved Lodged (LKR)', 'Approved Issued (LKR)', 'Net Flow (LKR)', 'EOD Closing (LKR)', 'Status']);
    for (const d of report.dailyTrend) {
      pushRow([d.date, d.movementCount, d.approvedLodgedLkr, d.approvedIssuedLkr, d.netFlowLkr, d.closingTotalLkr ?? '', d.eodStatus]);
    }
    lines.push('');
  }

  if (sec.extensions) {
    pushRow(['EXTENSION BRANCH BALANCES']);
    pushRow(['Date', 'Ext Code', 'Ext Name', 'Parent', 'Status', 'Balance (LKR)']);
    for (const e of report.extensionBalances) {
      pushRow([e.date, e.branchCode, e.branchName, e.parentBranchCode, e.status, e.totalLkr]);
    }
    lines.push('');
  }

  if (sec.auditLogs) {
    pushRow(['AUDIT TRAIL EVENTS']);
    pushRow(['Date', 'Branch', 'Action', 'Actor', 'Role', 'Amount (LKR)', 'Summary']);
    for (const a of report.filteredAuditLogs) {
      pushRow([a.date, a.branchCode, a.action, a.actorName, a.actedAsRole || a.actorRole, a.amountLkr ?? '', a.summary]);
    }
  }

  return new Blob([`\uFEFF${lines.join('\r\n')}`], { type: 'text/csv;charset=utf-8' });
}

export function generatePeriodReportJson(report: ComputedPeriodReport): Blob {
  const sec = report.exportSections;
  const payload: Record<string, unknown> = {
    meta: report.meta,
    exportSections: sec,
  };
  if (sec.summary) {
    payload.totals = report.totals;
    payload.statusBreakdown = report.statusBreakdown;
    payload.eodSummary = report.eodSummary;
    payload.cashBagSummary = report.cashBagSummary;
    payload.extensionSummary = report.extensionSummary;
  }
  if (sec.lodging) payload.cashLodgingMovements = report.lodgingMovements;
  if (sec.issuing) payload.cashIssuingMovements = report.issuingMovements;
  if (sec.booksAndCategories) {
    payload.bookBreakdown = report.bookBreakdown;
    payload.categoryBreakdown = report.categoryBreakdown;
  }
  if (sec.tellersAndBags) {
    payload.tellerBreakdown = report.tellerBreakdown;
    payload.tellerCashBags = report.tellerCashBags;
  }
  if (sec.dailyEod) {
    payload.dailyTrend = report.dailyTrend;
    payload.dailyBalances = report.dailyBalances;
  }
  if (sec.extensions) payload.extensionBalances = report.extensionBalances;
  if (sec.auditLogs) payload.auditLogs = report.filteredAuditLogs;

  return new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json;charset=utf-8' });
}

function escapeHtml(val: unknown): string {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function generatePeriodReportHtml(report: ComputedPeriodReport): Blob {
  const sec = report.exportSections;

  const renderMovementTableHtml = (title: string, list: VaultMovement[]) => `
    <h2>${escapeHtml(title)} (${list.length})</h2>
    <table>
      <thead><tr><th>Date</th><th>Branch</th><th>Ref No</th><th>Direction</th><th>Books</th><th>Category</th><th>Teller</th><th>Status</th><th class="num">Amount (LKR)</th><th>Remarks</th></tr></thead>
      <tbody>
        ${
          list.length > 0
            ? list.map((m) => `<tr><td>${escapeHtml(m.date)}</td><td>${escapeHtml(m.branchCode)}</td><td>${escapeHtml(m.referenceNo)}</td><td>${escapeHtml(m.direction)}</td><td>${escapeHtml(getMovementBookShortLabel(m))}</td><td>${escapeHtml(m.category)}</td><td>${escapeHtml(m.counterparty)}</td><td>${escapeHtml(m.status)}</td><td class="num">${escapeHtml(formatLkr(m.totalAmount))}</td><td>${escapeHtml(m.remarks || '—')}</td></tr>`).join('')
            : '<tr><td colspan="10">No matching transactions.</td></tr>'
        }
      </tbody>
    </table>
  `;

  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>Digital Cash Position — Vault Report (${escapeHtml(report.meta.fromDate)} to ${escapeHtml(report.meta.toDate)})</title>
<style>
  body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; color: #0f172a; background: #fff; margin: 24px; font-size: 12px; }
  h1 { margin: 0 0 4px; font-size: 20px; }
  h2 { margin: 22px 0 8px; font-size: 13px; text-transform: uppercase; letter-spacing: 0.04em; color: #334155; }
  .meta { color: #475569; font-size: 11px; margin-bottom: 16px; padding-bottom: 12px; border-bottom: 2px solid #0f172a; }
  .kpis { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 10px; margin-bottom: 16px; }
  .kpi { border: 1px solid #cbd5e1; border-radius: 6px; padding: 10px; background: #f8fafc; }
  .kpi-label { font-size: 10px; text-transform: uppercase; color: #64748b; font-weight: 700; }
  .kpi-val { font-size: 15px; font-weight: 800; margin-top: 4px; font-family: ui-monospace, monospace; }
  table { width: 100%; border-collapse: collapse; margin-bottom: 12px; }
  th, td { border: 1px solid #cbd5e1; padding: 6px 8px; text-align: left; font-size: 11px; }
  th { background: #f1f5f9; font-weight: 700; color: #334155; }
  tr:nth-child(even) td { background: #f8fafc; }
  .num { text-align: right; font-family: ui-monospace, monospace; white-space: nowrap; }
  @media print { body { margin: 8mm; } }
</style>
</head>
<body>
  <h1>Digital Cash Position — ${escapeHtml(formatReportTypeLabel(report.meta.reportType))}</h1>
  <div class="meta">
    <strong>Report Type:</strong> ${escapeHtml(formatReportTypeLabel(report.meta.reportType))} &middot;
    <strong>Scope:</strong> ${escapeHtml(report.meta.scopeLabel)} &middot;
    <strong>Period:</strong> ${escapeHtml(report.meta.periodLabel)} &middot;
    <strong>Filters:</strong> ${escapeHtml(formatFilterSummaryLine(report))} &middot;
    <strong>Prepared By:</strong> ${escapeHtml(report.meta.preparedBy)} &middot;
    <strong>Generated:</strong> ${escapeHtml(report.meta.generatedAt)}
  </div>

  ${
    sec.summary
      ? `<div class="kpis">
          <div class="kpi"><div class="kpi-label">Total Cash Lodging (+)</div><div class="kpi-val">${escapeHtml(formatLkr(report.totals.totalLodgedLkr))}</div><div>${report.totals.lodgedCount} txns</div></div>
          <div class="kpi"><div class="kpi-label">Total Cash Issuing (-)</div><div class="kpi-val">${escapeHtml(formatLkr(report.totals.totalIssuedLkr))}</div><div>${report.totals.issuedCount} txns</div></div>
          <div class="kpi"><div class="kpi-label">Net Vault Flow</div><div class="kpi-val">${escapeHtml(fmtLkrSigned(report.totals.netFlowLkr))}</div><div>Approved: ${escapeHtml(fmtLkrSigned(report.totals.approvedNetFlowLkr))}</div></div>
          <div class="kpi"><div class="kpi-label">Transactions &amp; Turnover</div><div class="kpi-val">${report.totals.totalTransactions} Txns</div><div>${escapeHtml(formatLkr(report.totals.grossTurnoverLkr))}</div></div>
        </div>`
      : ''
  }

  ${sec.lodging ? renderMovementTableHtml(`Cash Lodging (+) Schedule — ${formatLkr(report.totals.totalLodgedLkr)}`, report.lodgingMovements) : ''}
  ${sec.issuing ? renderMovementTableHtml(`Cash Issuing (-) Schedule — ${formatLkr(report.totals.totalIssuedLkr)}`, report.issuingMovements) : ''}

  ${
    sec.booksAndCategories
      ? `<h2>Four-Book Breakdown</h2>
         <table>
           <thead><tr><th>Vault Book</th><th class="num">Txns</th><th class="num">Lodged (+)</th><th class="num">Issued (-)</th><th class="num">Net Flow</th></tr></thead>
           <tbody>
             ${report.bookBreakdown.map((b) => `<tr><td>${escapeHtml(b.label)}</td><td class="num">${b.movementCount}</td><td class="num">${escapeHtml(formatLkr(b.lodgedLkr))}</td><td class="num">${escapeHtml(formatLkr(b.issuedLkr))}</td><td class="num">${escapeHtml(fmtLkrSigned(b.netLkr))}</td></tr>`).join('')}
           </tbody>
         </table>`
      : ''
  }

  ${
    sec.dailyEod
      ? `<h2>Daily Cash Flow &amp; EOD History (${report.dailyTrend.length})</h2>
         <table>
           <thead><tr><th>Date</th><th class="num">Txns</th><th class="num">Approved Lodged (+)</th><th class="num">Approved Issued (-)</th><th class="num">EOD Closing</th><th>Status</th></tr></thead>
           <tbody>
             ${report.dailyTrend.map((d) => `<tr><td class="num" style="text-align:left">${escapeHtml(d.date)}</td><td class="num">${d.movementCount}</td><td class="num">${escapeHtml(formatLkr(d.approvedLodgedLkr))}</td><td class="num">${escapeHtml(formatLkr(d.approvedIssuedLkr))}</td><td class="num">${d.closingTotalLkr !== null ? escapeHtml(formatLkr(d.closingTotalLkr)) : '—'}</td><td>${escapeHtml(d.eodStatus)}</td></tr>`).join('')}
           </tbody>
         </table>`
      : ''
  }

  ${
    sec.auditLogs
      ? `<h2>Audit Trail Events (${report.filteredAuditLogs.length})</h2>
         <table>
           <thead><tr><th>Date</th><th>Branch</th><th>Action</th><th>Actor</th><th>Summary</th><th class="num">Amount (LKR)</th></tr></thead>
           <tbody>
             ${report.filteredAuditLogs.map((a) => `<tr><td>${escapeHtml(a.date)}</td><td>${escapeHtml(a.branchCode)}</td><td>${escapeHtml(a.action)}</td><td>${escapeHtml(a.actorName)}</td><td>${escapeHtml(a.summary)}</td><td class="num">${typeof a.amountLkr === 'number' ? escapeHtml(formatLkr(a.amountLkr)) : '—'}</td></tr>`).join('')}
           </tbody>
         </table>`
      : ''
  }
</body>
</html>`;
  return new Blob([html], { type: 'text/html;charset=utf-8' });
}

export async function exportPeriodReport(
  report: ComputedPeriodReport,
  format: ReportExportFormat
): Promise<string> {
  const filename = buildReportFilename(report, format);
  let blob: Blob;
  switch (format) {
    case 'pdf':
      blob = await generatePeriodReportPdf(report);
      break;
    case 'xlsx':
      blob = generatePeriodReportExcel(report);
      break;
    case 'docx':
      blob = await generatePeriodReportWord(report);
      break;
    case 'csv':
      blob = generatePeriodReportCsv(report);
      break;
    case 'json':
      blob = generatePeriodReportJson(report);
      break;
    case 'html':
      blob = generatePeriodReportHtml(report);
      break;
  }
  triggerBlobDownload(blob, filename);
  return filename;
}
