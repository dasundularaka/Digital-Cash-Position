import { PDFDocument, rgb, StandardFonts, type PDFFont, type PDFPage } from 'pdf-lib';
import {
  BookReconciliationSummary,
  DailyBalanceRecord,
  ExtensionBranchBalance,
  TellerCashBagSummary,
  VaultBranch,
  VaultMovement,
  VaultUserProfile,
} from '../types/vault';
import {
  formatFirestoreTimestamp,
  formatLkr,
  formatPieces,
  getDayOfWeekName,
  getMovementBookShortLabel,
} from './vaultMath';
import { triggerBlobDownload } from './reportExport';

function pdfSafe(input: unknown): string {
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

function fitText(text: string, maxWidth: number, font: PDFFont, size: number): string {
  const safe = pdfSafe(text);
  if (font.widthOfTextAtSize(safe, size) <= maxWidth) return safe;
  let trimmed = safe;
  while (trimmed.length > 1 && font.widthOfTextAtSize(`${trimmed}...`, size) > maxWidth) {
    trimmed = trimmed.slice(0, -1);
  }
  return trimmed.length > 0 ? `${trimmed}...` : '';
}

function fmtSigned(val: number): string {
  return val > 0 ? `+${formatLkr(val)}` : formatLkr(val);
}

export interface EodRegisterPdfParams {
  user: VaultUserProfile;
  branchCode: string;
  branchName: string;
  activeBranch?: VaultBranch | null;
  parentMainBranch?: VaultBranch | null;
  extensionBalances: ExtensionBranchBalance[];
  bagSummary: TellerCashBagSummary;
  selectedDate: string;
  openingSourceLabel: string;
  reconciliations: BookReconciliationSummary[];
  approvedMovements: VaultMovement[];
  dailyBalance: DailyBalanceRecord | null;
  orientation: 'landscape' | 'portrait';
  showZeroDenoms: boolean;
  includeMovements: boolean;
  printTimestamp: string;
  registerRef: string;
}

export async function generateEodRegisterPdf(params: EodRegisterPdfParams): Promise<Blob> {
  const {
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
  } = params;

  const pdfDoc = await PDFDocument.create();
  const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  const fontMono = await pdfDoc.embedFont(StandardFonts.Courier);

  const pageWidth = orientation === 'landscape' ? 841.89 : 595.28;
  const pageHeight = orientation === 'landscape' ? 595.28 : 841.89;
  const margin = 28;
  const contentWidth = pageWidth - margin * 2;
  const footerReserve = 26;

  const slate950 = rgb(0.06, 0.09, 0.16);
  const slate700 = rgb(0.2, 0.25, 0.33);
  const slate500 = rgb(0.39, 0.45, 0.55);
  const slate200 = rgb(0.89, 0.91, 0.94);
  const slate100 = rgb(0.95, 0.96, 0.98);
  const slate50 = rgb(0.97, 0.98, 0.99);
  const emerald700 = rgb(0.02, 0.47, 0.34);
  const amber700 = rgb(0.71, 0.33, 0.04);
  const rose700 = rgb(0.75, 0.07, 0.24);
  const white = rgb(1, 1, 1);

  const pages: PDFPage[] = [];
  let page = pdfDoc.addPage([pageWidth, pageHeight]);
  pages.push(page);
  let y = pageHeight - margin;

  const isClosed = dailyBalance?.status === 'CLOSED';
  const dayOfWeek = getDayOfWeekName(selectedDate);
  const isExtensionView = Boolean(activeBranch?.isExtension && activeBranch?.parentBranchCode);

  const grandOpening = reconciliations.reduce((s, r) => s + r.openingTotalLkr, 0);
  const grandIssued = reconciliations.reduce((s, r) => s + r.issuedTotalLkr, 0);
  const grandLodged = reconciliations.reduce((s, r) => s + r.lodgedTotalLkr, 0);
  const grandClosing = reconciliations.reduce((s, r) => s + r.expectedTotalLkr, 0);
  const grandNet = grandLodged - grandIssued;
  const hasTellerBagActivity =
    bagSummary.heldClosingLkr > 0 ||
    bagSummary.openingCarriedOverLkr > 0 ||
    bagSummary.lodgedTodayLkr > 0 ||
    bagSummary.issuedTodayLkr > 0 ||
    bagSummary.heldGroups.length > 0 ||
    bagSummary.issuedTodayGroups.length > 0;
  const totalVaultWithBags = grandClosing + bagSummary.heldClosingLkr;

  const addPage = () => {
    page = pdfDoc.addPage([pageWidth, pageHeight]);
    pages.push(page);
    y = pageHeight - margin;
    // Compact continuation header
    page.drawText(
      pdfSafe(`Digital Cash Position - Official EOD Register | ${branchCode} ${branchName} | ${selectedDate} | Ref: ${registerRef}`),
      { x: margin, y: y - 9, size: 7.5, font: fontBold, color: slate500 }
    );
    y -= 16;
    page.drawLine({
      start: { x: margin, y },
      end: { x: pageWidth - margin, y },
      thickness: 0.75,
      color: slate200,
    });
    y -= 10;
  };

  const ensureSpace = (needed: number) => {
    if (y - needed < margin + footerReserve) {
      addPage();
    }
  };

  const drawSectionTitle = (title: string, subtitle?: string) => {
    ensureSpace(38);
    y -= 6;
    page.drawText(pdfSafe(title.toUpperCase()), {
      x: margin,
      y: y - 9,
      size: 8.5,
      font: fontBold,
      color: slate950,
    });
    if (subtitle) {
      const subW = font.widthOfTextAtSize(pdfSafe(subtitle), 7);
      if (subW < contentWidth * 0.55) {
        page.drawText(pdfSafe(subtitle), {
          x: pageWidth - margin - subW,
          y: y - 9,
          size: 7,
          font,
          color: slate500,
        });
      }
    }
    y -= 14;
  };

  const drawTable = (
    headers: string[],
    colFracs: number[],
    aligns: Array<'left' | 'right'>,
    rows: Array<{ cells: string[]; bold?: boolean; tint?: 'total' | 'none'; colorAt?: Record<number, ReturnType<typeof rgb>> }>
  ) => {
    const colWidths = colFracs.map((f) => f * contentWidth);
    const headerH = 16;
    const rowH = 13.5;

    const drawHeaderRow = () => {
      page.drawRectangle({
        x: margin,
        y: y - headerH,
        width: contentWidth,
        height: headerH,
        color: slate100,
        borderColor: slate200,
        borderWidth: 0.5,
      });
      let cx = margin;
      for (let i = 0; i < headers.length; i += 1) {
        const label = fitText(headers[i], colWidths[i] - 8, fontBold, 6.8);
        const tw = fontBold.widthOfTextAtSize(label, 6.8);
        const tx = aligns[i] === 'right' ? cx + colWidths[i] - tw - 4 : cx + 4;
        page.drawText(label, { x: tx, y: y - 10.5, size: 6.8, font: fontBold, color: slate700 });
        cx += colWidths[i];
      }
      y -= headerH;
    };

    ensureSpace(headerH + rowH * Math.min(rows.length, 2));
    drawHeaderRow();

    rows.forEach((row, rIdx) => {
      if (y - rowH < margin + footerReserve) {
        addPage();
        drawHeaderRow();
      }
      const bg = row.tint === 'total' ? slate100 : rIdx % 2 === 1 ? slate50 : white;
      page.drawRectangle({
        x: margin,
        y: y - rowH,
        width: contentWidth,
        height: rowH,
        color: bg,
        borderColor: slate200,
        borderWidth: 0.35,
      });
      let cx = margin;
      for (let i = 0; i < headers.length; i += 1) {
        const useFont = row.bold ? fontBold : aligns[i] === 'right' ? fontMono : font;
        const fSize = aligns[i] === 'right' ? 6.6 : 6.8;
        const txt = fitText(row.cells[i] ?? '', colWidths[i] - 8, useFont, fSize);
        const tw = useFont.widthOfTextAtSize(txt, fSize);
        const tx = aligns[i] === 'right' ? cx + colWidths[i] - tw - 4 : cx + 4;
        const color = row.colorAt?.[i] || slate950;
        page.drawText(txt, { x: tx, y: y - 9.3, size: fSize, font: useFont, color });
        cx += colWidths[i];
      }
      y -= rowH;
    });

    y -= 6;
  };

  // Institutional Header
  const metaBoxW = Math.min(230, contentWidth * 0.36);
  const metaBoxH = 56;
  page.drawRectangle({
    x: pageWidth - margin - metaBoxW,
    y: y - metaBoxH,
    width: metaBoxW,
    height: metaBoxH,
    color: slate50,
    borderColor: slate200,
    borderWidth: 0.75,
  });

  const leftMaxW = contentWidth - metaBoxW - 14;
  page.drawText('END-OF-DAY TREASURY & BRANCH VAULT REGISTER', {
    x: margin,
    y: y - 9,
    size: 7.5,
    font: fontBold,
    color: slate500,
  });
  page.drawText(fitText('Digital Cash Position - Daily Vault Register', leftMaxW, fontBold, 14), {
    x: margin,
    y: y - 26,
    size: 14,
    font: fontBold,
    color: slate950,
  });
  page.drawText(
    fitText(`Branch: ${branchCode} - ${branchName}   |   Date: ${selectedDate} (${dayOfWeek})`, leftMaxW, fontBold, 8),
    { x: margin, y: y - 40, size: 8, font: fontBold, color: slate700 }
  );
  let headerSub = openingSourceLabel;
  if (isExtensionView && activeBranch?.parentBranchCode) {
    headerSub = `Extension of ${activeBranch.parentBranchCode}${parentMainBranch ? ` (${parentMainBranch.name})` : ''} | ${openingSourceLabel}`;
  }
  page.drawText(fitText(headerSub, leftMaxW, font, 7), {
    x: margin,
    y: y - 52,
    size: 7,
    font,
    color: slate500,
  });

  const mx = pageWidth - margin - metaBoxW + 8;
  page.drawText(fitText(`Status: ${isClosed ? 'CLOSED & LOCKED' : 'LIVE POSITION (OPEN)'}`, metaBoxW - 16, fontBold, 7.2), {
    x: mx,
    y: y - 13,
    size: 7.2,
    font: fontBold,
    color: isClosed ? emerald700 : slate950,
  });
  page.drawText(fitText(`Ref: ${registerRef}`, metaBoxW - 16, fontMono, 6.8), {
    x: mx,
    y: y - 25,
    size: 6.8,
    font: fontMono,
    color: slate700,
  });
  page.drawText(fitText(`Prepared: ${user.fullName} (${user.employeeId})`, metaBoxW - 16, font, 6.8), {
    x: mx,
    y: y - 37,
    size: 6.8,
    font,
    color: slate700,
  });
  page.drawText(fitText(`Generated: ${printTimestamp}`, metaBoxW - 16, font, 6.6), {
    x: mx,
    y: y - 49,
    size: 6.6,
    font,
    color: slate500,
  });

  y -= metaBoxH + 8;
  page.drawLine({
    start: { x: margin, y },
    end: { x: pageWidth - margin, y },
    thickness: 1.5,
    color: slate950,
  });
  y -= 8;

  // Section 1: Consolidated 4-Book Summary
  drawSectionTitle(
    '1. Consolidated Vault Cash Position (LKR)',
    'Physical count equals expected closing across all four books'
  );
  drawTable(
    ['Vault Book', 'Opening Balance', 'Approved Lodged (+)', 'Approved Issued (-)', 'Net Movement', 'Closing / Physical'],
    [0.25, 0.15, 0.15, 0.15, 0.15, 0.15],
    ['left', 'right', 'right', 'right', 'right', 'right'],
    [
      ...reconciliations.map((book) => ({
        cells: [
          book.label,
          formatLkr(book.openingTotalLkr),
          formatLkr(book.lodgedTotalLkr),
          formatLkr(book.issuedTotalLkr),
          fmtSigned(book.lodgedTotalLkr - book.issuedTotalLkr),
          formatLkr(book.expectedTotalLkr),
        ],
        colorAt: { 2: emerald700, 3: amber700 },
      })),
      {
        cells: [
          'Total Vault Cash (4 Books)',
          formatLkr(grandOpening),
          formatLkr(grandLodged),
          formatLkr(grandIssued),
          fmtSigned(grandNet),
          formatLkr(grandClosing),
        ],
        bold: true,
        tint: 'total',
        colorAt: { 2: emerald700, 3: amber700 },
      },
      ...(hasTellerBagActivity
        ? [
            {
              cells: [
                'Held Teller Cash Bags (Non-Denom.)',
                formatLkr(bagSummary.openingCarriedOverLkr),
                formatLkr(bagSummary.lodgedTodayLkr),
                formatLkr(bagSummary.issuedTodayLkr),
                fmtSigned(bagSummary.lodgedTodayLkr - bagSummary.issuedTodayLkr),
                formatLkr(bagSummary.heldClosingLkr),
              ],
              colorAt: { 2: emerald700, 3: amber700 },
            },
            {
              cells: [
                'Grand Total (4 Books + Cash Bags)',
                formatLkr(grandOpening + bagSummary.openingCarriedOverLkr),
                formatLkr(grandLodged + bagSummary.lodgedTodayLkr),
                formatLkr(grandIssued + bagSummary.issuedTodayLkr),
                fmtSigned(grandNet + bagSummary.lodgedTodayLkr - bagSummary.issuedTodayLkr),
                formatLkr(totalVaultWithBags),
              ],
              bold: true,
              tint: 'total' as const,
            },
          ]
        : []),
    ]
  );

  // Section 2: Teller Cash Bags (if any activity)
  let nextSectionNo = 2;
  if (hasTellerBagActivity) {
    drawSectionTitle(
      `${nextSectionNo}. Teller Cash Bags Held & Issued (LKR)`,
      `${bagSummary.heldGroups.length} held teller(s) | ${bagSummary.issuedTodayGroups.length} issued on ${selectedDate}`
    );
    nextSectionNo += 1;

    const bagRows = [
      ...bagSummary.heldGroups.map((g) => ({
        cells: [
          g.tellerNumber,
          'HELD IN VAULT',
          g.lastLodgeDate,
          formatLkr(g.carriedOverAmountLkr),
          formatLkr(g.lodgedTodayAmountLkr),
          formatLkr(g.totalAmountLkr),
        ],
        colorAt: { 1: emerald700 },
      })),
      ...bagSummary.issuedTodayGroups.map((g) => ({
        cells: [
          g.tellerNumber,
          'ISSUED TODAY',
          g.lastLodgeDate,
          formatLkr(g.carriedOverAmountLkr),
          formatLkr(g.lodgedTodayAmountLkr),
          formatLkr(g.totalAmountLkr),
        ],
        colorAt: { 1: amber700 },
      })),
    ];

    if (bagRows.length > 0) {
      drawTable(
        ['Teller No', 'Status', 'Last Lodge Date', 'Carried Over', 'Lodged Today', 'Bag Value (LKR)'],
        [0.18, 0.16, 0.16, 0.16, 0.16, 0.18],
        ['left', 'left', 'left', 'right', 'right', 'right'],
        bagRows
      );
    }
  }

  // Extension Branch Balances (if main branch has extensions)
  if (!isExtensionView && extensionBalances.length > 0) {
    drawSectionTitle(
      `${nextSectionNo}. Extension Branch Balance Submissions`,
      `${extensionBalances.length} submission(s)`
    );
    nextSectionNo += 1;
    drawTable(
      ['Ext Branch', 'Name', 'Status', 'Submitted By', 'Total (LKR)'],
      [0.14, 0.28, 0.16, 0.24, 0.18],
      ['left', 'left', 'left', 'left', 'right'],
      extensionBalances.map((eb) => ({
        cells: [
          eb.branchCode,
          eb.branchName,
          eb.status,
          `${eb.submittedByName} (${eb.submittedByEmployeeId})`,
          formatLkr(eb.totalLkr),
        ],
        colorAt: {
          2: eb.status === 'APPROVED' ? emerald700 : eb.status === 'REJECTED' ? rose700 : amber700,
        },
      }))
    );
  }

  // Denomination Schedules (All 4 Books)
  drawSectionTitle(
    `${nextSectionNo}. Denomination-Wise Vault Schedules`,
    showZeroDenoms ? 'All denominations shown' : 'Active denominations only'
  );
  nextSectionNo += 1;

  for (const book of reconciliations) {
    const visibleRows = showZeroDenoms
      ? book.rows
      : book.rows.filter(
          (r) =>
            r.openingCount !== 0 ||
            r.lodgedCount !== 0 ||
            r.issuedCount !== 0 ||
            r.expectedCount !== 0
        );
    ensureSpace(44);
    page.drawText(pdfSafe(`${book.label} — Closing: ${formatLkr(book.expectedTotalLkr)}`), {
      x: margin,
      y: y - 8,
      size: 7.5,
      font: fontBold,
      color: slate700,
    });
    y -= 12;

    if (visibleRows.length === 0) {
      page.drawText('No non-zero denomination activity in this book.', {
        x: margin + 4,
        y: y - 8,
        size: 6.8,
        font,
        color: slate500,
      });
      y -= 14;
      continue;
    }

    drawTable(
      ['Denom (LKR)', 'Opening Pcs', 'Lodged (+)', 'Issued (-)', 'Closing Pcs', 'Closing Value (LKR)'],
      [0.14, 0.16, 0.15, 0.15, 0.16, 0.24],
      ['right', 'right', 'right', 'right', 'right', 'right'],
      [
        ...visibleRows.map((r) => ({
          cells: [
            `LKR ${r.denomination.toLocaleString('en-US')}`,
            formatPieces(r.openingCount),
            formatPieces(r.lodgedCount),
            formatPieces(r.issuedCount),
            formatPieces(r.expectedCount),
            formatLkr(r.expectedLkr),
          ],
          colorAt: r.expectedCount < 0 ? { 4: rose700, 5: rose700 } : undefined,
        })),
        {
          cells: [
            'Book Total',
            formatLkr(book.openingTotalLkr),
            formatLkr(book.lodgedTotalLkr),
            formatLkr(book.issuedTotalLkr),
            '',
            formatLkr(book.expectedTotalLkr),
          ],
          bold: true,
          tint: 'total',
        },
      ]
    );
  }

  // Approved Movement Schedule
  if (includeMovements) {
    drawSectionTitle(
      `${nextSectionNo}. Approved Vault Movement Schedule`,
      `${approvedMovements.length} approved movement(s)`
    );
    if (approvedMovements.length === 0) {
      ensureSpace(20);
      page.drawText(`No approved vault movements recorded for ${selectedDate}.`, {
        x: margin + 4,
        y: y - 8,
        size: 7,
        font,
        color: slate500,
      });
      y -= 16;
    } else {
      drawTable(
        ['Ref No', 'Direction', 'Book(s)', 'Category', 'Teller', 'Remarks', 'Amount (LKR)'],
        [0.15, 0.09, 0.14, 0.18, 0.09, 0.2, 0.15],
        ['left', 'left', 'left', 'left', 'left', 'left', 'right'],
        approvedMovements.map((m) => ({
          cells: [
            m.referenceNo,
            m.direction,
            getMovementBookShortLabel(m),
            m.category,
            m.counterparty,
            m.remarks || '-',
            formatLkr(m.totalAmount),
          ],
          colorAt: { 1: m.direction === 'LODGED' ? emerald700 : amber700 },
        }))
      );
    }
  }

  // Signature & Seal Block
  ensureSpace(78);
  y -= 8;
  page.drawLine({
    start: { x: margin, y },
    end: { x: pageWidth - margin, y },
    thickness: 1.2,
    color: slate950,
  });
  y -= 12;

  const boxGap = 14;
  const sigBoxW = (contentWidth - boxGap * 2) / 3;
  const sigCols = [
    {
      title: 'PREPARED / PRINTED BY',
      line1: `${user.fullName} (${user.employeeId})`,
      line2: `Date/Time: ${printTimestamp}`,
      sign: 'Custodian Signature',
    },
    {
      title: 'VERIFIED BY (SUPERVISOR)',
      line1: dailyBalance?.supervisorName
        ? `${dailyBalance.supervisorName} (${dailyBalance.supervisorEmployeeId || '-'})`
        : 'Pending / Direct Manager Lock',
      line2: dailyBalance?.recommendedAt ? formatFirestoreTimestamp(dailyBalance.recommendedAt) : 'Not applicable',
      sign: 'Supervisor Signature',
    },
    {
      title: 'AUTHORIZED / LOCKED BY (MANAGER)',
      line1: dailyBalance?.checkerName
        ? `${dailyBalance.checkerName} (${dailyBalance.checkerEmployeeId || '-'})`
        : isClosed
        ? 'Locked'
        : 'Open - Not Yet Locked',
      line2: dailyBalance?.verificationHash ? `Seal: ${dailyBalance.verificationHash}` : 'Vault Seal Pending',
      sign: 'Manager Signature & Vault Seal',
    },
  ];

  sigCols.forEach((col, idx) => {
    const bx = margin + idx * (sigBoxW + boxGap);
    page.drawText(col.title, { x: bx, y: y - 7, size: 6.8, font: fontBold, color: slate500 });
    page.drawText(fitText(col.line1, sigBoxW, fontBold, 7.2), {
      x: bx,
      y: y - 19,
      size: 7.2,
      font: fontBold,
      color: slate950,
    });
    page.drawText(fitText(col.line2, sigBoxW, font, 6.4), {
      x: bx,
      y: y - 30,
      size: 6.4,
      font,
      color: slate500,
    });
    page.drawLine({
      start: { x: bx, y: y - 50 },
      end: { x: bx + sigBoxW, y: y - 50 },
      thickness: 0.7,
      color: slate700,
    });
    page.drawText(col.sign, { x: bx, y: y - 60, size: 6.3, font, color: slate500 });
  });

  // Page footers
  pages.forEach((p, idx) => {
    const fy = margin - 10;
    p.drawText(
      pdfSafe(`Digital Cash Position | Branch ${branchCode} | Register ${selectedDate}`),
      { x: margin, y: fy, size: 6.5, font, color: slate500 }
    );
    const pageLabel = `Page ${idx + 1} of ${pages.length}`;
    const lw = font.widthOfTextAtSize(pageLabel, 6.5);
    p.drawText(pageLabel, { x: pageWidth - margin - lw, y: fy, size: 6.5, font, color: slate500 });
  });

  const bytes = await pdfDoc.save();
  return new Blob([bytes.buffer as ArrayBuffer], { type: 'application/pdf' });
}

export function triggerEodPdfDownload(blob: Blob, branchCode: string, selectedDate: string): void {
  const safeBranch = String(branchCode || 'BRANCH').replace(/[^a-zA-Z0-9_-]+/g, '_');
  const safeDate = String(selectedDate || 'EOD').replace(/[^0-9-]+/g, '');
  triggerBlobDownload(blob, `EOD_Vault_Register_${safeBranch}_${safeDate}.pdf`);
}
