const ExcelJS = require('exceljs');
const { toExcelDate, formatExcelDate, formatExcelDateTime } = require('../utils/exportDates');

const FONT_NAME = 'Segoe UI';
const COLOR_PRIMARY = '004D40'; // Zoho deep teal green
const COLOR_GREY_LIGHT = 'F5F5F5';
const COLOR_INCOME = '047857';
const COLOR_OUTGOING = 'DC2626';

const BORDER_THIN = {
  top: { style: 'thin', color: { argb: 'FFE0E0E0' } },
  left: { style: 'thin', color: { argb: 'FFE0E0E0' } },
  bottom: { style: 'thin', color: { argb: 'FFE0E0E0' } },
  right: { style: 'thin', color: { argb: 'FFE0E0E0' } }
};

const CURRENCY_FORMAT = '"₹"#,##,##0';
const DATE_FORMAT = 'dd mmm yyyy';
const round2 = (n) => Math.round(n * 100) / 100;

function cleanText(val, fallback = '—') {
  if (val === null || val === undefined) return fallback;
  let str = String(val).trim();
  if (!str) return fallback;
  if (/^cleint\s*\d+/i.test(str)) {
    str = str.replace(/^cleint/i, 'Client');
  }
  if (/^(cmsdmc|jlkmlmf|asdf|qwerty)$/i.test(str)) {
    return fallback;
  }
  return str;
}

function formatCompanyAddress(company) {
  return [
    company.address_line1,
    company.address_line2,
    [company.city, company.state, company.pincode].filter(Boolean).join(', '),
    company.country
  ].filter(Boolean).join(', ');
}

function shortRef(prefix, id) {
  return `${prefix}-${String(id).slice(0, 8).toUpperCase()}`;
}

function applyStatusBadgeStyle(cell, statusText) {
  if (!statusText) {
    cell.alignment = { horizontal: 'center', vertical: 'middle' };
    return;
  }
  const s = String(statusText).toUpperCase().trim();
  let bg = 'FFF3F4F6';
  let fg = 'FF374151';
  if (s === 'PAID') {
    bg = 'FFDCFCE7'; // Light green pill (#DCFCE7)
    fg = 'FF15803D'; // Dark green text (#15803D)
  } else if (s === 'PARTIAL') {
    bg = 'FFFEF3C7'; // Soft amber pill (#FEF3C7)
    fg = 'FFB45309'; // Dark amber text (#B45309)
  } else if (s === 'PENDING') {
    bg = 'FFFEE2E2'; // Soft red pill (#FEE2E2)
    fg = 'FFB91C1C'; // Dark red text (#B91C1C)
  }
  cell.value = s;
  cell.font = { name: FONT_NAME, bold: true, size: 9, color: { argb: fg } };
  cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: bg } };
  cell.alignment = { horizontal: 'center', vertical: 'middle' };
}

function drawSummaryCard(sheet, startCol, endCol, title, value, colorType) {
  // Title row
  const titleRange = `${startCol}12:${endCol}12`;
  sheet.mergeCells(titleRange);
  const titleCell = sheet.getCell(`${startCol}12`);
  titleCell.value = title;
  titleCell.font = { name: FONT_NAME, bold: true, size: 9, color: { argb: 'FF4B5563' } };
  titleCell.alignment = { horizontal: 'center', vertical: 'middle' };

  // Value row
  const valueRange = `${startCol}13:${endCol}13`;
  sheet.mergeCells(valueRange);
  const valueCell = sheet.getCell(`${startCol}13`);
  valueCell.value = value;
  const valueColors = {
    positive: 'FF15803D',
    negative: 'FFB91C1C',
    neutral: 'FF374151'
  };
  valueCell.font = {
    name: FONT_NAME,
    bold: true,
    size: 14,
    color: { argb: valueColors[colorType] || valueColors.neutral }
  };
  valueCell.numFmt = CURRENCY_FORMAT;
  valueCell.alignment = { horizontal: 'center', vertical: 'middle' };

  const startColIndex = startCol.charCodeAt(0) - 64;
  const endColIndex = endCol.charCodeAt(0) - 64;

  const bgColors = {
    positive: 'FFDCFCE7', // Soft Green background
    negative: 'FFFEE2E2', // Soft Red background
    neutral: 'FFF3F4F6'   // Soft Grey background
  };
  const borderColors = {
    positive: 'FF86EFAC', // Soft Green border (#86EFAC)
    negative: 'FFFCA5A5', // Soft Red border (#FCA5A5)
    neutral: 'FFD1D5DB'   // Neutral Grey border (#D1D5DB)
  };
  const bgColor = bgColors[colorType] || 'FFF9F9F9';
  const borderColor = borderColors[colorType] || borderColors.neutral;

  for (let r = 12; r <= 13; r++) {
    for (let c = startColIndex; c <= endColIndex; c++) {
      const cell = sheet.getCell(r, c);
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: bgColor } };
      
      const border = {};
      if (r === 12) border.top = { style: 'medium', color: { argb: borderColor } };
      if (r === 13) border.bottom = { style: 'medium', color: { argb: borderColor } };
      if (c === startColIndex) border.left = { style: 'medium', color: { argb: borderColor } };
      if (c === endColIndex) border.right = { style: 'medium', color: { argb: borderColor } };
      cell.border = border;
    }
  }
}

function drawSectionHeader(sheet, rowNumber, title, columnCount) {
  const lastCol = String.fromCharCode(64 + columnCount);
  sheet.mergeCells(`A${rowNumber}:${lastCol}${rowNumber}`);
  const cell = sheet.getCell(`A${rowNumber}`);
  cell.value = title;
  cell.font = { name: FONT_NAME, bold: true, size: 11, color: { argb: COLOR_PRIMARY } };
  cell.alignment = { horizontal: 'left', vertical: 'middle', indent: 1 };
  cell.border = { bottom: { style: 'medium', color: { argb: COLOR_PRIMARY } } };
  sheet.getRow(rowNumber).height = 22;
  return rowNumber + 1;
}

function drawSummaryCards(sheet, cards, columnCount) {
  const isSmall = columnCount < 10;
  const ranges = isSmall
    ? [ { start: 'A', end: 'B' }, { start: 'D', end: 'E' }, { start: 'G', end: 'H' } ]
    : [ { start: 'A', end: 'C' }, { start: 'E', end: 'G' }, { start: 'I', end: 'J' } ];

  cards.forEach((card, idx) => {
    if (idx >= ranges.length) return;
    const range = ranges[idx];
    drawSummaryCard(sheet, range.start, range.end, card.title, card.value, card.colorType);
  });
}

function drawHeaderAndDetails(sheet, titleText, company, partyLabel, party, periodLabel, columnCount, timezone) {
  const maxCols = Math.max(columnCount, 9);
  const lastCol = String.fromCharCode(64 + maxCols);

  sheet.views = [{ showGridLines: false }];

  // 1. Merged Title Block with Brand Identity
  sheet.mergeCells(`A1:${lastCol}1`);
  const title = sheet.getCell('A1');
  title.value = (company.name || 'FACTORYLEDGER').toUpperCase();
  title.font = { name: FONT_NAME, size: 16, bold: true, color: { argb: COLOR_PRIMARY } };
  title.alignment = { horizontal: 'center', vertical: 'middle' };
  sheet.getRow(1).height = 28;

  sheet.mergeCells(`A2:${lastCol}2`);
  const subtitle = sheet.getCell('A2');
  subtitle.value = titleText;
  subtitle.font = { name: FONT_NAME, size: 11, bold: true, color: { argb: 'FF555555' } };
  subtitle.alignment = { horizontal: 'center', vertical: 'middle' };
  sheet.getRow(2).height = 20;

  // 2. Details Box (Rows 4-8) - Sleek 2-column Key-Value Grid
  sheet.getRow(4).height = 20;
  for (let r = 5; r <= 8; r++) sheet.getRow(r).height = 18;

  if (party && party.name) {
    sheet.mergeCells('A4:D4');
    const fromH = sheet.getCell('A4');
    fromH.value = 'FROM (COMPANY DETAILS)';
    fromH.font = { name: FONT_NAME, bold: true, size: 9, color: { argb: 'FF555555' } };
    fromH.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLOR_GREY_LIGHT } };
    fromH.alignment = { horizontal: 'left', vertical: 'middle', indent: 1 };
    for (let c = 1; c <= 4; c++) sheet.getCell(4, c).border = BORDER_THIN;

    sheet.mergeCells('F4:I4');
    const toH = sheet.getCell('F4');
    toH.value = (partyLabel || 'PARTY').toUpperCase() + ' DETAILS';
    toH.font = { name: FONT_NAME, bold: true, size: 9, color: { argb: 'FF555555' } };
    toH.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLOR_GREY_LIGHT } };
    toH.alignment = { horizontal: 'left', vertical: 'middle', indent: 1 };
    for (let c = 6; c <= 9; c++) sheet.getCell(4, c).border = BORDER_THIN;

    const addDetailRow = (rNum, leftL, leftV, rightL, rightV) => {
      sheet.mergeCells(`A${rNum}:B${rNum}`);
      const lL = sheet.getCell(`A${rNum}`);
      lL.value = leftL;
      lL.font = { name: FONT_NAME, bold: true, size: 9 };
      lL.alignment = { horizontal: 'left', vertical: 'middle', indent: 1 };

      sheet.mergeCells(`C${rNum}:D${rNum}`);
      const lV = sheet.getCell(`C${rNum}`);
      lV.value = cleanText(leftV);
      lV.font = { name: FONT_NAME, size: 9 };
      lV.alignment = { horizontal: 'left', vertical: 'middle' };

      for (let c = 1; c <= 4; c++) sheet.getCell(rNum, c).border = BORDER_THIN;

      sheet.mergeCells(`F${rNum}:G${rNum}`);
      const rL = sheet.getCell(`F${rNum}`);
      rL.value = rightL;
      rL.font = { name: FONT_NAME, bold: true, size: 9 };
      rL.alignment = { horizontal: 'left', vertical: 'middle', indent: 1 };

      sheet.mergeCells(`H${rNum}:I${rNum}`);
      const rV = sheet.getCell(`H${rNum}`);
      rV.value = cleanText(rightV);
      rV.font = { name: FONT_NAME, size: 9 };
      rV.alignment = { horizontal: 'left', vertical: 'middle' };

      for (let c = 6; c <= 9; c++) sheet.getCell(rNum, c).border = BORDER_THIN;
    };

    addDetailRow(5, 'Company Name', company.name, partyLabel + ' Name', party.name);
    addDetailRow(6, 'GST Number', company.gst_number, 'Phone', party.phone);
    addDetailRow(7, 'Phone', company.phone, 'Address', party.address);
    addDetailRow(8, 'Address', formatCompanyAddress(company), 'Notes', party.notes);
  } else {
    // 2-column balanced grid for general reports
    sheet.mergeCells('A4:D4');
    const fromH = sheet.getCell('A4');
    fromH.value = 'COMPANY DETAILS';
    fromH.font = { name: FONT_NAME, bold: true, size: 9, color: { argb: 'FF555555' } };
    fromH.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLOR_GREY_LIGHT } };
    fromH.alignment = { horizontal: 'left', vertical: 'middle', indent: 1 };
    for (let c = 1; c <= 4; c++) sheet.getCell(4, c).border = BORDER_THIN;

    sheet.mergeCells('F4:I4');
    const infoH = sheet.getCell('F4');
    infoH.value = 'STATEMENT OVERVIEW';
    infoH.font = { name: FONT_NAME, bold: true, size: 9, color: { argb: 'FF555555' } };
    infoH.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLOR_GREY_LIGHT } };
    infoH.alignment = { horizontal: 'left', vertical: 'middle', indent: 1 };
    for (let c = 6; c <= 9; c++) sheet.getCell(4, c).border = BORDER_THIN;

    const addGridRow = (rNum, leftL, leftV, rightL, rightV) => {
      sheet.mergeCells(`A${rNum}:B${rNum}`);
      const lL = sheet.getCell(`A${rNum}`);
      lL.value = leftL;
      lL.font = { name: FONT_NAME, bold: true, size: 9 };
      lL.alignment = { horizontal: 'left', vertical: 'middle', indent: 1 };

      sheet.mergeCells(`C${rNum}:D${rNum}`);
      const lV = sheet.getCell(`C${rNum}`);
      lV.value = cleanText(leftV);
      lV.font = { name: FONT_NAME, size: 9 };
      lV.alignment = { horizontal: 'left', vertical: 'middle' };

      for (let c = 1; c <= 4; c++) sheet.getCell(rNum, c).border = BORDER_THIN;

      sheet.mergeCells(`F${rNum}:G${rNum}`);
      const rL = sheet.getCell(`F${rNum}`);
      rL.value = rightL;
      rL.font = { name: FONT_NAME, bold: true, size: 9 };
      rL.alignment = { horizontal: 'left', vertical: 'middle', indent: 1 };

      sheet.mergeCells(`H${rNum}:I${rNum}`);
      const rV = sheet.getCell(`H${rNum}`);
      rV.value = cleanText(rightV);
      rV.font = { name: FONT_NAME, size: 9 };
      rV.alignment = { horizontal: 'left', vertical: 'middle' };

      for (let c = 6; c <= 9; c++) sheet.getCell(rNum, c).border = BORDER_THIN;
    };

    addGridRow(5, 'Company Name', company.name, 'Report Type', titleText);
    addGridRow(6, 'GST Number', company.gst_number, 'Statement Period', periodLabel);
    addGridRow(7, 'Phone', company.phone, 'Generated On', formatExcelDate(new Date(), timezone));
    addGridRow(8, 'Address', formatCompanyAddress(company), 'Currency', 'INR (₹)');
  }

  // 3. Statement info row (Row 10)
  sheet.getRow(10).height = 18;
  sheet.mergeCells(`A10:${lastCol}10`);
  const infoCell = sheet.getCell('A10');
  infoCell.value = `Statement Period: ${periodLabel}   |   Generated On: ${formatExcelDateTime(new Date(), timezone)}   |   Currency: INR (₹)`;
  infoCell.font = { name: FONT_NAME, size: 9, italic: true, color: { argb: 'FF666666' } };
  infoCell.alignment = { horizontal: 'left', vertical: 'middle', indent: 1 };
}

function applyPremiumTableStyle(sheet, headerRowNumber, columnCount, rowCount) {
  const headerRow = sheet.getRow(headerRowNumber);
  headerRow.height = 28;
  headerRow.eachCell(cell => {
    cell.font = { name: FONT_NAME, bold: true, size: 10, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLOR_PRIMARY } };
    cell.border = BORDER_THIN;
    cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
  });

  const startCol = 'A';
  const endCol = String.fromCharCode(64 + columnCount);
  if (rowCount > 0) {
    sheet.autoFilter = `${startCol}${headerRowNumber}:${endCol}${headerRowNumber + rowCount}`;
  }

  for (let r = headerRowNumber + 1; r <= headerRowNumber + rowCount; r++) {
    const row = sheet.getRow(r);
    if (!row.height) row.height = 20;
    const isEven = r % 2 === 0;
    const rowBgColor = isEven ? 'FFF9F9F9' : 'FFFFFFFF';

    row.eachCell({ includeEmpty: true }, (cell, colNumber) => {
      if (colNumber > columnCount) return;
      if (!cell.fill) {
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: rowBgColor } };
      }
      if (!cell.border) cell.border = BORDER_THIN;
      if (!cell.font) cell.font = { name: FONT_NAME, size: 10 };
      else cell.font = { ...cell.font, name: FONT_NAME, size: 10 };
    });
  }

  sheet.views = [{ state: 'frozen', ySplit: headerRowNumber, showGridLines: false }];
}

function applyTotalRowStyle(row, columnCount) {
  row.height = 22;
  const font = { name: FONT_NAME, bold: true, size: 10, color: { argb: 'FF111827' } };
  const fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE5E7EB' } };
  const border = {
    top: { style: 'thin', color: { argb: 'FF9CA3AF' } },
    bottom: { style: 'double', color: { argb: 'FF111827' } },
    left: BORDER_THIN.left,
    right: BORDER_THIN.right
  };

  for (let c = 1; c <= columnCount; c++) {
    const cell = row.getCell(c);
    cell.font = font;
    cell.fill = fill;
    cell.border = border;
  }
}

function applyPremiumPageSetupAndFooter(sheet, columnCount, dataEndRowNumber, reportTitle, timezone) {
  sheet.pageSetup = {
    orientation: 'landscape',
    fitToPage: true,
    fitToWidth: 1,
    fitToHeight: 0,
    margins: { left: 0.25, right: 0.25, top: 0.25, bottom: 0.25, header: 0.1, footer: 0.1 }
  };

  sheet.pageSetup.printTitlesRow = '15:15';

  const footerRowNumber = dataEndRowNumber + 3;
  const lastCol = String.fromCharCode(64 + Math.max(columnCount, 9));

  sheet.mergeCells(`A${footerRowNumber}:${lastCol}${footerRowNumber}`);
  const sepLine = sheet.getCell(`A${footerRowNumber}`);
  sepLine.border = { top: { style: 'thin', color: { argb: 'FFD0D0D0' } } };
  sheet.getRow(footerRowNumber).height = 10;

  const fTextRow1 = footerRowNumber + 1;
  sheet.mergeCells(`A${fTextRow1}:${lastCol}${fTextRow1}`);
  const footerCell1 = sheet.getCell(`A${fTextRow1}`);
  footerCell1.value = `Generated by FactoryLedger | Report: ${reportTitle}`;
  footerCell1.font = { name: FONT_NAME, size: 9, italic: true, color: { argb: 'FF888888' } };
  footerCell1.alignment = { horizontal: 'center', vertical: 'middle' };

  const fTextRow2 = fTextRow1 + 1;
  sheet.mergeCells(`A${fTextRow2}:${lastCol}${fTextRow2}`);
  const footerCell2 = sheet.getCell(`A${fTextRow2}`);
  footerCell2.value = `Generated On: ${formatExcelDateTime(new Date(), timezone)} | This is a computer-generated statement and does not require a signature.`;
  footerCell2.font = { name: FONT_NAME, size: 8, color: { argb: 'FF888888' } };
  footerCell2.alignment = { horizontal: 'center', vertical: 'middle' };
  
  sheet.getRow(fTextRow1).height = 18;
  sheet.getRow(fTextRow2).height = 18;
}

function buildStatementRows(invoices, payments, openingBalance = 0) {
  const rows = [];

  for (const invoice of invoices) {
    rows.push({
      date: new Date(invoice.date),
      type: 'Invoice',
      reference: shortRef('INV', invoice.id),
      description: cleanText(invoice.work_description || invoice.description),
      payment_method: '',
      debit: invoice.total_amount,
      credit: null,
      status: invoice.status || '',
      notes: cleanText(invoice.notes, ''),
      sortTier: 0
    });
  }

  for (const payment of payments) {
    const saleIds = payment.sale_ids || (payment.sale_id ? [payment.sale_id] : []);
    const invoiceRefs = saleIds.map(saleId => shortRef('INV', saleId)).join(', ');
    rows.push({
      date: new Date(payment.payment_date),
      type: 'Payment',
      reference: payment.reference_number || shortRef('RCPT', payment.id),
      description: invoiceRefs ? `Payment against ${invoiceRefs}` : 'Payment received',
      payment_method: cleanText(payment.payment_method, ''),
      debit: null,
      credit: payment.amount,
      status: '',
      notes: cleanText(payment.notes, ''),
      sortTier: 1
    });
  }

  rows.sort((a, b) => (a.date - b.date) || (a.sortTier - b.sortTier));

  let balance = round2(openingBalance);
  for (const row of rows) {
    balance = round2(balance + (row.debit || 0) - (row.credit || 0));
    row.balance = balance;
    delete row.sortTier;
  }

  return rows;
}

function getStatementColumns() {
  return [
    { header: 'Date', key: 'date', width: 15 },
    { header: 'Type', key: 'type', width: 15 },
    { header: 'Reference', key: 'reference', width: 20 },
    { header: 'Description', key: 'description', width: 35 },
    { header: 'Payment Method', key: 'payment_method', width: 18 },
    { header: 'Debit (₹)', key: 'debit', width: 22 },
    { header: 'Credit (₹)', key: 'credit', width: 22 },
    { header: 'Running Balance (₹)', key: 'balance', width: 22 }
  ];
}

const CUSTOMER_LABELS = {
  title: 'CUSTOMER ACCOUNT STATEMENT',
  partyLabel: 'Customer',
  totalValue: 'Total Work Value',
  totalSettled: 'Total Received',
  outstanding: 'Outstanding Balance',
  settledColor: 'positive',
  includeNotes: false
};

const VENDOR_LABELS = {
  title: 'VENDOR ACCOUNT STATEMENT',
  partyLabel: 'Vendor',
  totalValue: 'Total Purchase Value',
  totalSettled: 'Total Paid',
  outstanding: 'Outstanding Balance',
  settledColor: 'positive',
  includeNotes: false
};

function generateStatement({ company, client, invoices, payments, openingBalance = 0, periodLabel, timezone, labels = CUSTOMER_LABELS }) {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'FactoryLedger';
  workbook.created = new Date();

  const sheet = workbook.addWorksheet(labels.partyLabel + ' Statement');

  const openingBal = round2(openingBalance || 0);
  const ledgerRows = buildStatementRows(invoices, payments, openingBal);
  const totalWorkValue = round2(invoices.reduce((sum, inv) => sum + (inv.total_amount || 0), 0));
  const totalReceived = round2(payments.reduce((sum, p) => sum + (p.amount || 0), 0));
  const outstanding = round2(openingBal + totalWorkValue - totalReceived);

  const columns = getStatementColumns();
  columns.forEach((col, idx) => {
    sheet.getColumn(idx + 1).width = col.width;
  });

  drawHeaderAndDetails(sheet, labels.title, company, labels.partyLabel, client, periodLabel, columns.length, timezone);

  // Summary Cards (Row 12-13)
  drawSummaryCards(sheet, [
    { title: labels.totalValue, value: totalWorkValue, colorType: 'neutral' },
    { title: labels.totalSettled, value: totalReceived, colorType: labels.settledColor },
    { title: labels.outstanding, value: outstanding, colorType: outstanding > 0 ? 'negative' : 'positive' }
  ], columns.length);

  // Table row 15 (Headers)
  const headerRowNumber = 15;
  const headerRow = sheet.getRow(headerRowNumber);
  columns.forEach((c, idx) => {
    headerRow.getCell(idx + 1).value = c.header;
  });

  let currentRawRow = headerRowNumber + 1;

  // Opening Balance Row
  const openingRowNumber = currentRawRow;
  const openingRowValues = ['', '', '', 'Balance Brought Forward', '', null, null, openingBal];
  const openingRow = sheet.addRow(openingRowValues);
  openingRow.getCell(4).font = { name: FONT_NAME, italic: true, bold: true, size: 10 };
  openingRow.getCell(8).numFmt = CURRENCY_FORMAT;
  openingRow.getCell(8).alignment = { horizontal: 'right', vertical: 'middle' };
  currentRawRow++;

  if (ledgerRows.length === 0) {
    const emptyRow = sheet.addRow(['No transactions found for this period']);
    sheet.mergeCells(`A${emptyRow.number}:${String.fromCharCode(64 + columns.length)}${emptyRow.number}`);
    emptyRow.getCell(1).alignment = { horizontal: 'center' };
    emptyRow.getCell(1).font = { name: FONT_NAME, italic: true, color: { argb: 'FF6B7280' } };
    currentRawRow++;
  } else {
    for (const entry of ledgerRows) {
      const rowValues = [
        toExcelDate(entry.date, timezone), entry.type, entry.reference, entry.description,
        entry.payment_method, entry.debit, entry.credit, entry.balance
      ];
      const row = sheet.addRow(rowValues);

      row.getCell(1).numFmt = DATE_FORMAT;
      [6, 7, 8].forEach(colIndex => {
        row.getCell(colIndex).numFmt = CURRENCY_FORMAT;
        row.getCell(colIndex).alignment = { horizontal: 'right', vertical: 'middle' };
      });
      [2, 3, 4, 5].forEach(colIndex => {
        row.getCell(colIndex).alignment = { horizontal: 'left', vertical: 'middle' };
      });

      if (entry.type === 'Payment') {
        row.getCell(7).font = { size: 10, color: { argb: 'FF' + COLOR_INCOME } };
      }
      currentRawRow++;
    }

    // Table Footer Summary Row (TOTAL)
    const totalDebit = round2(ledgerRows.reduce((sum, r) => sum + (r.debit || 0), 0));
    const totalCredit = round2(ledgerRows.reduce((sum, r) => sum + (r.credit || 0), 0));
    const totalRowValues = ['TOTAL', '', '', '', '', totalDebit, totalCredit, outstanding];
    const totalRow = sheet.addRow(totalRowValues);
    sheet.mergeCells(`A${totalRow.number}:E${totalRow.number}`);
    totalRow.getCell(1).value = 'TOTAL';
    totalRow.getCell(1).alignment = { horizontal: 'center', vertical: 'middle' };
    [6, 7, 8].forEach(colIdx => {
      totalRow.getCell(colIdx).numFmt = CURRENCY_FORMAT;
      totalRow.getCell(colIdx).alignment = { horizontal: 'right', vertical: 'middle' };
    });
    applyTotalRowStyle(totalRow, columns.length);
    currentRawRow++;
  }

  const rowCount = currentRawRow - (headerRowNumber + 1);
  applyPremiumTableStyle(sheet, headerRowNumber, columns.length, rowCount);

  // Re-apply opening row background highlight
  const refreshedOpeningRow = sheet.getRow(openingRowNumber);
  refreshedOpeningRow.eachCell({ includeEmpty: true }, (cell, colNumber) => {
    if (colNumber > columns.length) return;
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLOR_GREY_LIGHT } };
  });
  refreshedOpeningRow.getCell(8).font = {
    name: FONT_NAME, bold: true, size: 10,
    color: { argb: openingBal < 0 ? 'FF' + COLOR_OUTGOING : 'FF' + COLOR_PRIMARY }
  };

  applyPremiumPageSetupAndFooter(sheet, columns.length, currentRawRow - 1, labels.title, timezone);

  return workbook;
}

const generateCustomerStatement = (params) => generateStatement({ ...params, labels: CUSTOMER_LABELS });
const generateVendorStatement = (params) => generateStatement({ ...params, labels: VENDOR_LABELS });

function generateLedgerStatement({ company, entries, summary, periodLabel, timezone }) {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'FactoryLedger';
  workbook.created = new Date();

  const sheet = workbook.addWorksheet('Ledger Statement');
  
  const LEDGER_COLUMNS = [
    { header: 'Date', key: 'date', width: 15 },
    { header: 'Type', key: 'type', width: 15 },
    { header: 'Category', key: 'category', width: 20 },
    { header: 'Description', key: 'description', width: 35 },
    { header: 'Reference', key: 'reference_type', width: 20 },
    { header: 'Money In / Income (₹)', key: 'money_in', width: 22 },
    { header: 'Money Out / Outgoing (₹)', key: 'money_out', width: 22 },
    { header: 'Running Position (₹)', key: 'balance', width: 22 }
  ];

  LEDGER_COLUMNS.forEach((col, idx) => {
    sheet.getColumn(idx + 1).width = col.width;
  });

  drawHeaderAndDetails(sheet, 'GENERAL LEDGER STATEMENT (CASHBOOK)', company, null, null, periodLabel, LEDGER_COLUMNS.length, timezone);

  const sortedEntries = [...entries].sort((a, b) => new Date(a.transaction_date) - new Date(b.transaction_date));

  const openingBalance = round2(summary.openingBalance || 0);
  let runningBalance = openingBalance;
  const ledgerRows = sortedEntries.map(entry => {
    const isIncome = entry.transaction_type === 'INCOME';
    const amt = round2(entry.amount);
    runningBalance = round2(runningBalance + (isIncome ? amt : -amt));

    return {
      date: toExcelDate(entry.transaction_date, timezone),
      type: entry.transaction_type,
      category: cleanText(entry.category),
      description: cleanText(entry.description),
      reference_type: cleanText(entry.reference_type),
      money_in: isIncome ? amt : null,
      money_out: !isIncome ? amt : null,
      balance: runningBalance
    };
  });

  const closingBalance = round2(summary.closingBalance ?? (openingBalance + summary.moneyIn - summary.moneyOut));

  // Summary Cards
  drawSummaryCards(sheet, [
    { title: 'Total Money In', value: round2(summary.moneyIn), colorType: 'positive' },
    { title: 'Total Money Out', value: round2(summary.moneyOut), colorType: 'negative' },
    { title: 'Closing Balance', value: closingBalance, colorType: closingBalance >= 0 ? 'positive' : 'negative' }
  ], LEDGER_COLUMNS.length);

  const headerRowNumber = 15;
  const headerRow = sheet.getRow(headerRowNumber);
  LEDGER_COLUMNS.forEach((c, idx) => {
    headerRow.getCell(idx + 1).value = c.header;
  });

  let currentRawRow = headerRowNumber + 1;

  const openingRowNumber = currentRawRow;
  const openingRow = sheet.addRow(['', '', '', 'Balance Brought Forward', '', null, null, openingBalance]);
  openingRow.getCell(4).font = { name: FONT_NAME, italic: true, bold: true, size: 10 };
  openingRow.getCell(8).numFmt = CURRENCY_FORMAT;
  openingRow.getCell(8).alignment = { horizontal: 'right', vertical: 'middle' };
  currentRawRow++;

  if (ledgerRows.length === 0) {
    const emptyRow = sheet.addRow(['No transactions found for this period']);
    sheet.mergeCells(`A${emptyRow.number}:${String.fromCharCode(64 + LEDGER_COLUMNS.length)}${emptyRow.number}`);
    emptyRow.getCell(1).alignment = { horizontal: 'center' };
    emptyRow.getCell(1).font = { name: FONT_NAME, italic: true, color: { argb: 'FF6B7280' } };
    currentRawRow++;
  } else {
    for (const entry of ledgerRows) {
      const row = sheet.addRow([
        entry.date,
        entry.type,
        entry.category,
        entry.description,
        entry.reference_type,
        entry.money_in,
        entry.money_out,
        entry.balance
      ]);

      row.getCell(1).numFmt = DATE_FORMAT;
      [6, 7, 8].forEach(colIndex => {
        row.getCell(colIndex).numFmt = CURRENCY_FORMAT;
        row.getCell(colIndex).alignment = { horizontal: 'right', vertical: 'middle' };
      });
      [2, 3, 4, 5].forEach(colIndex => {
        row.getCell(colIndex).alignment = { horizontal: 'left', vertical: 'middle' };
      });

      if (entry.type === 'INCOME') {
        row.getCell(6).font = { size: 10, color: { argb: 'FF' + COLOR_INCOME } };
      } else {
        row.getCell(7).font = { size: 10, color: { argb: 'FF' + COLOR_OUTGOING } };
      }
      if (entry.balance < 0) {
        row.getCell(8).font = { size: 10, color: { argb: 'FF' + COLOR_OUTGOING } };
      }
      currentRawRow++;
    }

    // Table Footer Summary Row (TOTAL)
    const totalRow = sheet.addRow(['TOTAL', '', '', '', '', round2(summary.moneyIn), round2(summary.moneyOut), closingBalance]);
    sheet.mergeCells(`A${totalRow.number}:E${totalRow.number}`);
    totalRow.getCell(1).value = 'TOTAL';
    totalRow.getCell(1).alignment = { horizontal: 'center', vertical: 'middle' };
    [6, 7, 8].forEach(colIdx => {
      totalRow.getCell(colIdx).numFmt = CURRENCY_FORMAT;
      totalRow.getCell(colIdx).alignment = { horizontal: 'right', vertical: 'middle' };
    });
    applyTotalRowStyle(totalRow, LEDGER_COLUMNS.length);
    currentRawRow++;
  }

  const rowCount = currentRawRow - (headerRowNumber + 1);
  applyPremiumTableStyle(sheet, headerRowNumber, LEDGER_COLUMNS.length, rowCount);

  const refreshedOpeningRow = sheet.getRow(openingRowNumber);
  refreshedOpeningRow.eachCell({ includeEmpty: true }, (cell, colNumber) => {
    if (colNumber > LEDGER_COLUMNS.length) return;
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLOR_GREY_LIGHT } };
  });
  refreshedOpeningRow.getCell(8).font = {
    name: FONT_NAME, bold: true, size: 10,
    color: { argb: openingBalance < 0 ? 'FF' + COLOR_OUTGOING : 'FF' + COLOR_PRIMARY }
  };

  applyPremiumPageSetupAndFooter(sheet, LEDGER_COLUMNS.length, currentRawRow - 1, 'GENERAL LEDGER STATEMENT', timezone);

  return workbook;
}

function generateSalesStatement({ company, sales, summary, periodLabel, timezone }) {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'FactoryLedger';
  workbook.created = new Date();

  const sheet = workbook.addWorksheet('Sales Report');

  const hasNotes = sales.some(s => s.notes && String(s.notes).trim() !== '');
  const SALES_COLUMNS = [
    { header: 'Date', key: 'date', width: 15 },
    { header: 'Client Name', key: 'client', width: 25 },
    { header: 'Description', key: 'work_description', width: 35 },
    { header: 'Total Amount (₹)', key: 'total_amount', width: 22 },
    { header: 'Received Amount (₹)', key: 'received_amount', width: 22 },
    { header: 'Pending Amount (₹)', key: 'pending_amount', width: 22 },
    { header: 'Payment Method', key: 'payment_method', width: 18 },
    { header: 'Status', key: 'status', width: 14 }
  ];
  if (hasNotes) {
    SALES_COLUMNS.push({ header: 'Notes', key: 'notes', width: 30 });
  }

  SALES_COLUMNS.forEach((col, idx) => {
    sheet.getColumn(idx + 1).width = col.width;
  });

  drawHeaderAndDetails(sheet, 'SALES & WORK REPORT', company, null, null, periodLabel, SALES_COLUMNS.length, timezone);

  drawSummaryCards(sheet, [
    { title: 'Total Sales', value: round2(summary.totalSales), colorType: 'neutral' },
    { title: 'Total Received', value: round2(summary.totalReceived), colorType: 'positive' },
    { title: 'Total Pending', value: round2(summary.totalPending), colorType: summary.totalPending > 0 ? 'negative' : 'positive' }
  ], SALES_COLUMNS.length);

  const headerRowNumber = 15;
  const headerRow = sheet.getRow(headerRowNumber);
  SALES_COLUMNS.forEach((c, idx) => {
    headerRow.getCell(idx + 1).value = c.header;
  });

  let currentRawRow = headerRowNumber + 1;
  if (sales.length === 0) {
    const emptyRow = sheet.addRow(['No sales entries found for this period']);
    sheet.mergeCells(`A${emptyRow.number}:${String.fromCharCode(64 + SALES_COLUMNS.length)}${emptyRow.number}`);
    emptyRow.getCell(1).alignment = { horizontal: 'center' };
    emptyRow.getCell(1).font = { name: FONT_NAME, italic: true, color: { argb: 'FF6B7280' } };
    currentRawRow++;
  } else {
    for (const sale of sales) {
      const rowValues = [
        toExcelDate(sale.date, timezone),
        cleanText(sale.client?.name),
        cleanText(sale.work_description),
        sale.total_amount,
        sale.received_amount,
        sale.pending_amount,
        cleanText(sale.payment_method),
        sale.status
      ];
      if (hasNotes) rowValues.push(cleanText(sale.notes, ''));

      const row = sheet.addRow(rowValues);

      row.getCell(1).numFmt = DATE_FORMAT;
      [4, 5, 6].forEach(colIndex => {
        row.getCell(colIndex).numFmt = CURRENCY_FORMAT;
        row.getCell(colIndex).alignment = { horizontal: 'right', vertical: 'middle' };
      });
      [2, 3, 7].forEach(colIndex => {
        row.getCell(colIndex).alignment = { horizontal: 'left', vertical: 'middle' };
      });
      applyStatusBadgeStyle(row.getCell(8), sale.status);
      if (hasNotes) {
        row.getCell(9).alignment = { horizontal: 'left', vertical: 'middle' };
      }

      currentRawRow++;
    }

    // Table Footer Summary Row (TOTAL)
    const totalRowValues = ['TOTAL', '', '', summary.totalSales, summary.totalReceived, summary.totalPending, '', ''];
    if (hasNotes) totalRowValues.push('');
    const totalRow = sheet.addRow(totalRowValues);
    sheet.mergeCells(`A${totalRow.number}:C${totalRow.number}`);
    totalRow.getCell(1).value = 'TOTAL';
    totalRow.getCell(1).alignment = { horizontal: 'center', vertical: 'middle' };
    [4, 5, 6].forEach(colIdx => {
      totalRow.getCell(colIdx).numFmt = CURRENCY_FORMAT;
      totalRow.getCell(colIdx).alignment = { horizontal: 'right', vertical: 'middle' };
    });
    applyTotalRowStyle(totalRow, SALES_COLUMNS.length);
    currentRawRow++;
  }

  const rowCount = currentRawRow - (headerRowNumber + 1);
  applyPremiumTableStyle(sheet, headerRowNumber, SALES_COLUMNS.length, rowCount);
  applyPremiumPageSetupAndFooter(sheet, SALES_COLUMNS.length, currentRawRow - 1, 'SALES REPORT', timezone);

  return workbook;
}

function generatePurchasesStatement({ company, purchases, summary, periodLabel, timezone }) {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'FactoryLedger';
  workbook.created = new Date();

  const sheet = workbook.addWorksheet('Purchases Report');

  const hasNotes = purchases.some(p => p.notes && String(p.notes).trim() !== '');
  const PURCHASES_COLUMNS = [
    { header: 'Date', key: 'date', width: 15 },
    { header: 'Vendor Name', key: 'vendor', width: 25 },
    { header: 'Category', key: 'category', width: 20 },
    { header: 'Description', key: 'description', width: 35 },
    { header: 'Total Amount (₹)', key: 'total_amount', width: 22 },
    { header: 'Paid Amount (₹)', key: 'paid_amount', width: 22 },
    { header: 'Pending Amount (₹)', key: 'pending_amount', width: 22 },
    { header: 'Status', key: 'status', width: 14 }
  ];
  if (hasNotes) {
    PURCHASES_COLUMNS.push({ header: 'Notes', key: 'notes', width: 30 });
  }

  PURCHASES_COLUMNS.forEach((col, idx) => {
    sheet.getColumn(idx + 1).width = col.width;
  });

  drawHeaderAndDetails(sheet, 'PURCHASES REPORT', company, null, null, periodLabel, PURCHASES_COLUMNS.length, timezone);

  drawSummaryCards(sheet, [
    { title: 'Total Purchases', value: round2(summary.totalPurchased), colorType: 'neutral' },
    { title: 'Total Paid', value: round2(summary.totalPaid), colorType: 'positive' },
    { title: 'Total Pending', value: round2(summary.totalPending), colorType: summary.totalPending > 0 ? 'negative' : 'positive' }
  ], PURCHASES_COLUMNS.length);

  const headerRowNumber = 15;
  const headerRow = sheet.getRow(headerRowNumber);
  PURCHASES_COLUMNS.forEach((c, idx) => {
    headerRow.getCell(idx + 1).value = c.header;
  });

  let currentRawRow = headerRowNumber + 1;
  if (purchases.length === 0) {
    const emptyRow = sheet.addRow(['No purchase entries found for this period']);
    sheet.mergeCells(`A${emptyRow.number}:${String.fromCharCode(64 + PURCHASES_COLUMNS.length)}${emptyRow.number}`);
    emptyRow.getCell(1).alignment = { horizontal: 'center' };
    emptyRow.getCell(1).font = { name: FONT_NAME, italic: true, color: { argb: 'FF6B7280' } };
    currentRawRow++;
  } else {
    for (const p of purchases) {
      const rowValues = [
        toExcelDate(p.date, timezone),
        cleanText(p.vendor?.name),
        cleanText(p.category),
        cleanText(p.description),
        p.total_amount,
        p.paid_amount,
        p.pending_amount,
        p.status
      ];
      if (hasNotes) rowValues.push(cleanText(p.notes, ''));

      const row = sheet.addRow(rowValues);

      row.getCell(1).numFmt = DATE_FORMAT;
      [5, 6, 7].forEach(colIndex => {
        row.getCell(colIndex).numFmt = CURRENCY_FORMAT;
        row.getCell(colIndex).alignment = { horizontal: 'right', vertical: 'middle' };
      });
      [2, 3, 4].forEach(colIndex => {
        row.getCell(colIndex).alignment = { horizontal: 'left', vertical: 'middle' };
      });
      applyStatusBadgeStyle(row.getCell(8), p.status);
      if (hasNotes) {
        row.getCell(9).alignment = { horizontal: 'left', vertical: 'middle' };
      }

      currentRawRow++;
    }

    // Table Footer Summary Row (TOTAL)
    const totalRowValues = ['TOTAL', '', '', '', summary.totalPurchased, summary.totalPaid, summary.totalPending, ''];
    if (hasNotes) totalRowValues.push('');
    const totalRow = sheet.addRow(totalRowValues);
    sheet.mergeCells(`A${totalRow.number}:D${totalRow.number}`);
    totalRow.getCell(1).value = 'TOTAL';
    totalRow.getCell(1).alignment = { horizontal: 'center', vertical: 'middle' };
    [5, 6, 7].forEach(colIdx => {
      totalRow.getCell(colIdx).numFmt = CURRENCY_FORMAT;
      totalRow.getCell(colIdx).alignment = { horizontal: 'right', vertical: 'middle' };
    });
    applyTotalRowStyle(totalRow, PURCHASES_COLUMNS.length);
    currentRawRow++;
  }

  const rowCount = currentRawRow - (headerRowNumber + 1);
  applyPremiumTableStyle(sheet, headerRowNumber, PURCHASES_COLUMNS.length, rowCount);
  applyPremiumPageSetupAndFooter(sheet, PURCHASES_COLUMNS.length, currentRawRow - 1, 'PURCHASES REPORT', timezone);

  return workbook;
}

function generateEmployeeStatement({ company, employee, timezone }) {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'FactoryLedger';
  workbook.created = new Date();

  const sheet = workbook.addWorksheet('Employee Report');
  sheet.views = [{ showGridLines: false }];

  const SHEET_COLUMN_WIDTHS = [15, 22, 18, 18, 35, 14, 14, 14, 25]; // A..I
  SHEET_COLUMN_WIDTHS.forEach((w, idx) => {
    sheet.getColumn(idx + 1).width = w;
  });

  const employeeDetails = {
    name: cleanText(employee.name),
    phone: cleanText(employee.phone),
    address: `Role: ${cleanText(employee.role)}  •  Salary Type: ${employee.salary_type || '—'}`,
    notes: `Joining Date: ${employee.joining_date ? formatExcelDate(employee.joining_date, timezone) : '—'} • Base: ₹${employee.base_salary?.toLocaleString() || 0}`
  };

  drawHeaderAndDetails(sheet, 'EMPLOYEE STATEMENT', company, 'Employee', employeeDetails, 'All Time', 9, timezone);

  drawSummaryCards(sheet, [
    { title: 'Total Salary Earned', value: round2(employee.total_earned || 0), colorType: 'neutral' },
    { title: 'Total Salary Paid', value: round2(employee.total_paid || 0), colorType: 'positive' },
    { title: 'Pending Salary Balance', value: round2(employee.pending_salary || 0), colorType: (employee.pending_salary || 0) > 0 ? 'negative' : 'positive' }
  ], 9);

  let cursor = 15;

  // --- Salary Payment History ---
  const SAL_COLUMNS = [
    { header: 'Month', key: 'month' },
    { header: 'Amount Paid (₹)', key: 'amount_paid' },
    { header: 'Method', key: 'payment_method' },
    { header: 'Date Paid', key: 'payment_date' },
    { header: 'Notes', key: 'notes' }
  ];

  cursor = drawSectionHeader(sheet, cursor, 'SALARY PAYMENT HISTORY', SAL_COLUMNS.length);
  const salHeaderRowNumber = cursor;
  const salHeaderRow = sheet.getRow(salHeaderRowNumber);
  SAL_COLUMNS.forEach((c, idx) => {
    salHeaderRow.getCell(idx + 1).value = c.header;
  });
  cursor++;

  const payments = employee.salary_payments || [];
  let totalSalaryPaid = 0;
  if (payments.length === 0) {
    const emptyRow = sheet.getRow(cursor);
    sheet.mergeCells(`A${cursor}:${String.fromCharCode(64 + SAL_COLUMNS.length)}${cursor}`);
    emptyRow.getCell(1).value = 'No salary payments recorded';
    emptyRow.getCell(1).alignment = { horizontal: 'center' };
    emptyRow.getCell(1).font = { name: FONT_NAME, italic: true, color: { argb: 'FF6B7280' } };
    cursor++;
  } else {
    for (const p of payments) {
      const row = sheet.getRow(cursor);
      row.getCell(1).value = cleanText(p.month);
      row.getCell(2).value = p.amount_paid;
      row.getCell(3).value = cleanText(p.payment_method);
      row.getCell(4).value = toExcelDate(p.payment_date, timezone);
      row.getCell(5).value = cleanText(p.notes, '');

      totalSalaryPaid += p.amount_paid || 0;

      row.getCell(4).numFmt = DATE_FORMAT;
      row.getCell(2).numFmt = CURRENCY_FORMAT;
      row.getCell(2).alignment = { horizontal: 'right', vertical: 'middle' };
      [1, 3, 5].forEach(colIndex => {
        row.getCell(colIndex).alignment = { horizontal: 'left', vertical: 'middle' };
      });
      cursor++;
    }

    // Salary Payment Totals Row
    const totalRow = sheet.getRow(cursor);
    totalRow.getCell(1).value = 'TOTAL';
    totalRow.getCell(2).value = round2(totalSalaryPaid);
    totalRow.getCell(2).numFmt = CURRENCY_FORMAT;
    totalRow.getCell(2).alignment = { horizontal: 'right', vertical: 'middle' };
    totalRow.getCell(1).alignment = { horizontal: 'center', vertical: 'middle' };
    applyTotalRowStyle(totalRow, SAL_COLUMNS.length);
    cursor++;
  }

  const tableRowCount = cursor - salHeaderRowNumber - 1;
  applyPremiumTableStyle(sheet, salHeaderRowNumber, SAL_COLUMNS.length, tableRowCount);

  applyPremiumPageSetupAndFooter(sheet, 9, cursor - 1, 'EMPLOYEE STATEMENT', timezone);

  return workbook;
}

module.exports = {
  buildStatementRows,
  generateCustomerStatement,
  generateVendorStatement,
  generateLedgerStatement,
  generateSalesStatement,
  generatePurchasesStatement,
  generateEmployeeStatement
};
