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
import { ReportExportFormat } from '../types/vault';
import { formatLkr, getMovementBookShortLabel } from './vaultMath';
import { ComputedPeriodReport } from './reportAnalytics';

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
  const rangeSlug = report.meta.isLifetime
    ? `LIFETIME_TO_${report.meta.toDate}`
    : `${report.meta.fromDate}_TO_${report.meta.toDate}`;
  return `DCP_Vault_Report_${scopeSlug}_${rangeSlug}.${ext}`;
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

/**
 * Standard PDF fonts (Helvetica, Courier) only support WinAnsi (Latin-1 / 0x20-0xFF).
 * Normalize common punctuation and strip unsupported glyphs so pdf-lib never throws encoding errors.
 */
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

export async function generatePeriodReportPdf(report: ComputedPeriodReport): Promise<Blob> {
  const pdfDoc = await PDFDocument.create();
  const fontRegular = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  const fontMono = await pdfDoc.embedFont(StandardFonts.Courier);

  // A4 Landscape (841.89 x 595.28 pt) gives spacious tabular columns for bank ledgers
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
    page.drawText(pdfText('DIGITAL CASH POSITION - PERIOD VAULT & CASH MOVEMENT REPORT'), {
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
    y: cursorY - 58,
    width: CONTENT_W,
    height: 58,
    color: rgb(0.06, 0.09, 0.16),
  });
  page.drawText(pdfText('DIGITAL CASH POSITION'), {
    x: MARGIN + 14,
    y: cursorY - 20,
    size: 13,
    font: fontBold,
    color: rgb(1, 1, 1),
  });
  page.drawText(pdfText('TREASURY & BRANCH VAULT PERIOD REPORT'), {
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
    x: PAGE_W - MARGIN - 240,
    y: cursorY - 22,
    size: 7.5,
    font: fontRegular,
    color: rgb(0.88, 0.92, 0.97),
  });
  page.drawText(pdfText(`Generated: ${report.meta.generatedAt}`), {
    x: PAGE_W - MARGIN - 240,
    y: cursorY - 35,
    size: 7.5,
    font: fontMono,
    color: rgb(0.88, 0.92, 0.97),
  });
  page.drawText(
    pdfText(
      `Filters: Dir=${report.meta.directionFilter} | Status=${report.meta.statusFilter} | Book=${report.meta.bookFilter}`
    ),
    {
      x: PAGE_W - MARGIN - 240,
      y: cursorY - 48,
      size: 7,
      font: fontMono,
      color: rgb(0.75, 0.82, 0.92),
    }
  );
  cursorY -= 72;

  // Executive KPI Summary Row (4 cards)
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

  // Helper to draw clean PDF tables with automatic page breaks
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

  // Section 1: 4-Book Breakdown
  drawPdfTable(
    '1. Four-Book Vault Breakdown',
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

  // Section 2: Approval Status Breakdown & Secondary Highlights
  drawPdfTable(
    '2. Workflow Status Breakdown',
    [
      { header: 'Approval Status', width: 197.89 },
      { header: 'Transactions', width: 100, align: 'right', mono: true },
      { header: 'Cash Lodged (+)', width: 160, align: 'right', mono: true },
      { header: 'Cash Issued (-)', width: 160, align: 'right', mono: true },
      { header: 'Gross Volume', width: 160, align: 'right', mono: true },
    ],
    report.statusBreakdown.map((s) => [
      s.label,
      String(s.count),
      formatLkr(s.lodgedLkr),
      formatLkr(s.issuedLkr),
      formatLkr(s.grossLkr),
    ]),
    'No workflow statuses recorded.'
  );

  // Section 3: Category Summary
  drawPdfTable(
    `3. Transaction Category Summary (${report.categoryBreakdown.length})`,
    [
      { header: 'Category', width: 277.89 },
      { header: 'Direction', width: 90 },
      { header: 'Count', width: 70, align: 'right', mono: true },
      { header: 'Total Amount', width: 150, align: 'right', mono: true },
      { header: 'Average Txn', width: 120, align: 'right', mono: true },
      { header: 'Share', width: 70, align: 'right', mono: true },
    ],
    report.categoryBreakdown.slice(0, 60).map((c) => [
      c.category,
      c.direction,
      String(c.count),
      formatLkr(c.totalLkr),
      formatLkr(c.avgLkr),
      `${c.sharePct.toFixed(1)}%`,
    ]),
    'No category activity found.'
  );

  // Section 4: Teller Summary
  drawPdfTable(
    `4. Teller Activity & Cash Bags Summary (${report.tellerBreakdown.length})`,
    [
      { header: 'Teller Number', width: 127.89, mono: true },
      { header: 'Txns', width: 55, align: 'right', mono: true },
      { header: 'Lodged (+)', width: 125, align: 'right', mono: true },
      { header: 'Issued (-)', width: 125, align: 'right', mono: true },
      { header: 'Net Flow', width: 125, align: 'right', mono: true },
      { header: 'Bags Held', width: 110, align: 'right', mono: true },
      { header: 'Bags Issued', width: 110, align: 'right', mono: true },
    ],
    report.tellerBreakdown.slice(0, 80).map((t) => [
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

  // Section 5: Daily EOD Trend
  drawPdfTable(
    `5. Daily Cash Flow & EOD Register History (${report.dailyTrend.length} Days)`,
    [
      { header: 'Date', width: 80, mono: true },
      { header: 'Txns', width: 45, align: 'right', mono: true },
      { header: 'Approved Lodged (+)', width: 125, align: 'right', mono: true },
      { header: 'Approved Issued (-)', width: 125, align: 'right', mono: true },
      { header: 'Net Flow', width: 115, align: 'right', mono: true },
      { header: 'EOD Closing', width: 125, align: 'right', mono: true },
      { header: 'EOD Status / Seal', width: 162.89 },
    ],
    report.dailyTrend.slice(0, 120).map((d) => [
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

  // Section 6: Teller Cash Bags Schedule
  if (report.tellerCashBags.length > 0) {
    drawPdfTable(
      `6. Teller Cash Bags Schedule (${report.tellerCashBags.length})`,
      [
        { header: 'Teller No', width: 95, mono: true },
        { header: 'Branch', width: 65, mono: true },
        { header: 'Lodge Date', width: 85, mono: true },
        { header: 'Issued Date', width: 85, mono: true },
        { header: 'Status', width: 70 },
        { header: 'Amount (LKR)', width: 130, align: 'right', mono: true },
        { header: 'Custody & Remarks', width: 247.89 },
      ],
      report.tellerCashBags.slice(0, 150).map((b) => [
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

  // Section 7: Full Itemized Transactions Ledger
  drawPdfTable(
    `7. Itemized Cash Movements Ledger (${report.filteredMovements.length} Transactions)`,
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
    report.filteredMovements.map((m) => [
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
    ]),
    'No cash movements matched the selected filters.'
  );

  // Stamp Page X of Y footer on all pages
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
  const wb = XLSX.utils.book_new();

  // Sheet 1: Executive Summary
  const summaryRows: Array<Array<string | number>> = [
    ['Digital Cash Position - Vault Period Report'],
    ['Generated At', report.meta.generatedAt],
    ['Prepared By', report.meta.preparedBy],
    ['Branch Scope', report.meta.scopeLabel],
    ['Period Preset', report.meta.preset],
    ['Period Range', report.meta.periodLabel],
    ['From Date', report.meta.fromDate],
    ['To Date', report.meta.toDate],
    ['Direction Filter', report.meta.directionFilter],
    ['Status Filter', report.meta.statusFilter],
    ['Book Filter', report.meta.bookFilter],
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

  // Sheet 2: 4-Book & Status
  const bookStatusRows: Array<Array<string | number>> = [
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
    ['Workflow Status Breakdown'],
    ['Status', 'Transactions', 'Lodged (LKR)', 'Issued (LKR)', 'Net Flow (LKR)', 'Gross Volume (LKR)'],
    ...report.statusBreakdown.map((s) => [
      s.label,
      s.count,
      s.lodgedLkr,
      s.issuedLkr,
      s.netLkr,
      s.grossLkr,
    ]),
  ];
  const wsBooks = XLSX.utils.aoa_to_sheet(bookStatusRows);
  wsBooks['!cols'] = [{ wch: 28 }, { wch: 14 }, { wch: 18 }, { wch: 18 }, { wch: 18 }, { wch: 20 }];
  XLSX.utils.book_append_sheet(wb, wsBooks, '4-Book & Status');

  // Sheet 3: Category & Teller
  const catTellerRows: Array<Array<string | number>> = [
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
    [],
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
  ];
  const wsCat = XLSX.utils.aoa_to_sheet(catTellerRows);
  wsCat['!cols'] = [{ wch: 32 }, { wch: 14 }, { wch: 18 }, { wch: 18 }, { wch: 18 }, { wch: 20 }, { wch: 20 }];
  XLSX.utils.book_append_sheet(wb, wsCat, 'Category & Teller');

  // Sheet 4: Daily EOD History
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

  // Sheet 5: Transactions Ledger
  const txnRows: Array<Array<string | number>> = [
    ['Date', 'Branch Code', 'Branch Name', 'Reference No', 'Direction', 'Books', 'Category', 'Teller Number', 'Status', 'Amount (LKR)', 'Submitted By', 'Supervisor', 'Manager / Checker', 'Remarks', 'Rejection Reason'],
    ...report.filteredMovements.map((m) => [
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
  const wsTxns = XLSX.utils.aoa_to_sheet(txnRows);
  wsTxns['!cols'] = [
    { wch: 12 }, { wch: 12 }, { wch: 22 }, { wch: 20 }, { wch: 10 }, { wch: 22 },
    { wch: 26 }, { wch: 14 }, { wch: 14 }, { wch: 18 }, { wch: 24 }, { wch: 22 },
    { wch: 22 }, { wch: 32 }, { wch: 24 },
  ];
  XLSX.utils.book_append_sheet(wb, wsTxns, 'Transactions Ledger');

  // Sheet 6: Cash Bags & Extensions
  const bagExtRows: Array<Array<string | number>> = [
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
    [],
    ['Extension Branch Balances'],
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
  const wsBagExt = XLSX.utils.aoa_to_sheet(bagExtRows);
  wsBagExt['!cols'] = [
    { wch: 16 }, { wch: 14 }, { wch: 18 }, { wch: 14 }, { wch: 14 }, { wch: 18 },
    { wch: 24 }, { wch: 24 }, { wch: 28 },
  ];
  XLSX.utils.book_append_sheet(wb, wsBagExt, 'Cash Bags & Extensions');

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
  const sectionsChildren: Array<Paragraph | Table> = [
    new Paragraph({
      heading: HeadingLevel.HEADING_1,
      spacing: { after: 60 },
      children: [
        new TextRun({
          text: 'Digital Cash Position — Vault & Cash Movement Report',
          bold: true,
          size: 32,
          color: '0F172A',
        }),
      ],
    }),
    new Paragraph({
      spacing: { after: 180 },
      children: [
        new TextRun({
          text: `Scope: ${report.meta.scopeLabel}  |  Period: ${report.meta.periodLabel}  |  Generated: ${report.meta.generatedAt}  |  Prepared By: ${report.meta.preparedBy}`,
          size: 18,
          color: '475569',
        }),
      ],
    }),
    new Paragraph({
      heading: HeadingLevel.HEADING_2,
      spacing: { before: 120, after: 80 },
      children: [new TextRun({ text: '1. Executive Cash Flow Summary', bold: true, size: 24, color: '0F172A' })],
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
    ),
    new Paragraph({
      heading: HeadingLevel.HEADING_2,
      spacing: { before: 200, after: 80 },
      children: [new TextRun({ text: '2. Four-Book Vault Breakdown', bold: true, size: 24, color: '0F172A' })],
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
      children: [new TextRun({ text: '3. Transaction Category Summary', bold: true, size: 24, color: '0F172A' })],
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
    ),
    new Paragraph({
      heading: HeadingLevel.HEADING_2,
      spacing: { before: 200, after: 80 },
      children: [new TextRun({ text: '4. Teller Activity & Cash Bags Summary', bold: true, size: 24, color: '0F172A' })],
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
      spacing: { before: 200, after: 80 },
      children: [new TextRun({ text: '5. Daily Cash Flow & EOD History', bold: true, size: 24, color: '0F172A' })],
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
    ),
    new Paragraph({
      heading: HeadingLevel.HEADING_2,
      spacing: { before: 200, after: 80 },
      children: [
        new TextRun({
          text: `6. Itemized Cash Movements Schedule (${report.filteredMovements.length})`,
          bold: true,
          size: 24,
          color: '0F172A',
        }),
      ],
    }),
    buildDocxTable(
      ['Date', 'Branch', 'Ref No', 'Direction', 'Category', 'Teller', 'Status', 'Amount (LKR)'],
      report.filteredMovements.length > 0
        ? report.filteredMovements.slice(0, 600).map((m) => [
            m.date,
            m.branchCode,
            m.referenceNo,
            m.direction,
            m.category,
            m.counterparty,
            m.status,
            formatLkr(m.totalAmount),
          ])
        : [['No movements matched filter', '-', '-', '-', '-', '-', '-', formatLkr(0)]],
      new Set([7])
    ),
  ];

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
  const lines: string[] = [];
  const pushRow = (cols: Array<string | number | null | undefined>) => {
    lines.push(cols.map(escapeCsvField).join(','));
  };

  pushRow(['Digital Cash Position - Period Report']);
  pushRow(['Scope', report.meta.scopeLabel, 'Period', report.meta.periodLabel, 'Generated', report.meta.generatedAt]);
  pushRow(['Total Cash Lodging (LKR)', report.totals.totalLodgedLkr, 'Total Cash Issuing (LKR)', report.totals.totalIssuedLkr, 'Net Flow (LKR)', report.totals.netFlowLkr]);
  pushRow(['Total Transactions', report.totals.totalTransactions, 'Approved Lodged (LKR)', report.totals.approvedLodgedLkr, 'Approved Issued (LKR)', report.totals.approvedIssuedLkr]);
  lines.push('');

  pushRow(['Date', 'Branch Code', 'Branch Name', 'Reference No', 'Direction', 'Books', 'Category', 'Teller Number', 'Status', 'Amount (LKR)', 'Submitted By', 'Supervisor', 'Manager', 'Remarks']);
  for (const m of report.filteredMovements) {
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

  return new Blob([`\uFEFF${lines.join('\r\n')}`], { type: 'text/csv;charset=utf-8' });
}

export function generatePeriodReportJson(report: ComputedPeriodReport): Blob {
  const payload = {
    meta: report.meta,
    totals: report.totals,
    eodSummary: report.eodSummary,
    cashBagSummary: report.cashBagSummary,
    extensionSummary: report.extensionSummary,
    bookBreakdown: report.bookBreakdown,
    statusBreakdown: report.statusBreakdown,
    categoryBreakdown: report.categoryBreakdown,
    tellerBreakdown: report.tellerBreakdown,
    dailyTrend: report.dailyTrend,
    movements: report.filteredMovements,
    dailyBalances: report.dailyBalances,
    extensionBalances: report.extensionBalances,
    tellerCashBags: report.tellerCashBags,
  };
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
  <h1>Digital Cash Position — Period Vault &amp; Cash Movement Report</h1>
  <div class="meta">
    <strong>Scope:</strong> ${escapeHtml(report.meta.scopeLabel)} &middot;
    <strong>Period:</strong> ${escapeHtml(report.meta.periodLabel)} &middot;
    <strong>Prepared By:</strong> ${escapeHtml(report.meta.preparedBy)} &middot;
    <strong>Generated:</strong> ${escapeHtml(report.meta.generatedAt)}
  </div>

  <div class="kpis">
    <div class="kpi"><div class="kpi-label">Total Cash Lodging (+)</div><div class="kpi-val">${escapeHtml(formatLkr(report.totals.totalLodgedLkr))}</div><div>${report.totals.lodgedCount} txns</div></div>
    <div class="kpi"><div class="kpi-label">Total Cash Issuing (-)</div><div class="kpi-val">${escapeHtml(formatLkr(report.totals.totalIssuedLkr))}</div><div>${report.totals.issuedCount} txns</div></div>
    <div class="kpi"><div class="kpi-label">Net Vault Flow</div><div class="kpi-val">${escapeHtml(fmtLkrSigned(report.totals.netFlowLkr))}</div><div>Approved: ${escapeHtml(fmtLkrSigned(report.totals.approvedNetFlowLkr))}</div></div>
    <div class="kpi"><div class="kpi-label">Transactions &amp; Turnover</div><div class="kpi-val">${report.totals.totalTransactions} Txns</div><div>${escapeHtml(formatLkr(report.totals.grossTurnoverLkr))}</div></div>
  </div>

  <h2>1. Four-Book Breakdown</h2>
  <table>
    <thead><tr><th>Vault Book</th><th class="num">Txns</th><th class="num">Lodged (+)</th><th class="num">Issued (-)</th><th class="num">Net Flow</th></tr></thead>
    <tbody>
      ${report.bookBreakdown.map((b) => `<tr><td>${escapeHtml(b.label)}</td><td class="num">${b.movementCount}</td><td class="num">${escapeHtml(formatLkr(b.lodgedLkr))}</td><td class="num">${escapeHtml(formatLkr(b.issuedLkr))}</td><td class="num">${escapeHtml(fmtLkrSigned(b.netLkr))}</td></tr>`).join('')}
    </tbody>
  </table>

  <h2>2. Daily Cash Flow &amp; EOD History (${report.dailyTrend.length})</h2>
  <table>
    <thead><tr><th>Date</th><th class="num">Txns</th><th class="num">Approved Lodged (+)</th><th class="num">Approved Issued (-)</th><th class="num">EOD Closing</th><th>Status</th></tr></thead>
    <tbody>
      ${report.dailyTrend.map((d) => `<tr><td class="num" style="text-align:left">${escapeHtml(d.date)}</td><td class="num">${d.movementCount}</td><td class="num">${escapeHtml(formatLkr(d.approvedLodgedLkr))}</td><td class="num">${escapeHtml(formatLkr(d.approvedIssuedLkr))}</td><td class="num">${d.closingTotalLkr !== null ? escapeHtml(formatLkr(d.closingTotalLkr)) : '—'}</td><td>${escapeHtml(d.eodStatus)}</td></tr>`).join('')}
    </tbody>
  </table>

  <h2>3. Itemized Cash Movements (${report.filteredMovements.length})</h2>
  <table>
    <thead><tr><th>Date</th><th>Branch</th><th>Ref No</th><th>Direction</th><th>Books</th><th>Category</th><th>Teller</th><th>Status</th><th class="num">Amount (LKR)</th><th>Remarks</th></tr></thead>
    <tbody>
      ${report.filteredMovements.map((m) => `<tr><td>${escapeHtml(m.date)}</td><td>${escapeHtml(m.branchCode)}</td><td>${escapeHtml(m.referenceNo)}</td><td>${escapeHtml(m.direction)}</td><td>${escapeHtml(getMovementBookShortLabel(m))}</td><td>${escapeHtml(m.category)}</td><td>${escapeHtml(m.counterparty)}</td><td>${escapeHtml(m.status)}</td><td class="num">${escapeHtml(formatLkr(m.totalAmount))}</td><td>${escapeHtml(m.remarks || '—')}</td></tr>`).join('')}
    </tbody>
  </table>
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
