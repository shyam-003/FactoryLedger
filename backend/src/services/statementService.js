const ExcelJS = require('exceljs');
const { toExcelDate, formatExcelDate, formatExcelDateTime } = require('../utils/exportDates');
const { sortInvoices, toDayKey } = require('../utils/invoiceSort');

const FONT_NAME = 'Segoe UI';
const COLOR_PRIMARY = '004D40'; // Zoho deep teal green
const COLOR_GREY_LIGHT = 'F5F5F5';
const COLOR_INCOME = '1D4ED8';
const COLOR_OUTGOING = 'DC2626';

const BORDER_THIN = {
  top: { style: 'thin', color: { argb: 'FFE0E0E0' } },
  left: { style: 'thin', color: { argb: 'FFE0E0E0' } },
  bottom: { style: 'thin', color: { argb: 'FFE0E0E0' } },
  right: { style: 'thin', color: { argb: 'FFE0E0E0' } }
};

const CURRENCY_FORMAT = '"₹"#,##,##0.00';
const DATE_FORMAT = 'dd/mm/yyyy';
const round2 = (n) => Math.round(n * 100) / 100;

function parseHeaderFields(headerFieldsParam) {
  if (headerFieldsParam === undefined || headerFieldsParam === null || headerFieldsParam === '') {
    return null;
  }
  if (Array.isArray(headerFieldsParam)) {
    const cleaned = headerFieldsParam.map((f) => String(f).trim()).filter(Boolean);
    if (cleaned.length === 1 && cleaned[0].toLowerCase() === 'none') return new Set();
    return cleaned.length > 0 ? new Set(cleaned) : new Set();
  }
  const raw = String(headerFieldsParam).trim();
  if (!raw) return null;
  if (raw.toLowerCase() === 'none') return new Set();
  const cleaned = raw.split(',').map((f) => f.trim()).filter(Boolean);
  return cleaned.length > 0 ? new Set(cleaned) : null;
}

function parseSelectedColumns(columnsParam) {
  if (!columnsParam) return null;
  if (Array.isArray(columnsParam)) {
    const cleaned = columnsParam.map((c) => String(c).trim()).filter(Boolean);
    return cleaned.length > 0 ? cleaned : null;
  }
  const cleaned = String(columnsParam)
    .split(',')
    .map((c) => c.trim())
    .filter(Boolean);
  return cleaned.length > 0 ? cleaned : null;
}

function selectActiveColumns(allColumns, selectedColumns) {
  const keys = parseSelectedColumns(selectedColumns);
  if (!keys) return allColumns;
  const keySet = new Set(keys);
  const filtered = allColumns.filter((col) => keySet.has(col.key));
  return filtered.length > 0 ? filtered : allColumns;
}

function colLetter(colNumber) {
  let n = Math.max(1, colNumber);
  let result = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    result = String.fromCharCode(65 + rem) + result;
    n = Math.floor((n - 1) / 26);
  }
  return result;
}

function safeMergeRow(sheet, rowNumber, startColIdx, endColIdx) {
  if (endColIdx > startColIdx) {
    sheet.mergeCells(`${colLetter(startColIdx)}${rowNumber}:${colLetter(endColIdx)}${rowNumber}`);
  }
}

function applyColumnWidths(sheet, columns) {
  columns.forEach((col, idx) => {
    sheet.getColumn(idx + 1).width = col.width || 16;
  });
}

function styleTotalRow(sheet, totalRow, columns, numericKeySet) {
  let firstNumericIdx = columns.findIndex((c) => numericKeySet.has(c.key));
  if (firstNumericIdx === -1) firstNumericIdx = columns.length;

  if (firstNumericIdx >= 2) {
    safeMergeRow(sheet, totalRow.number, 1, firstNumericIdx);
    totalRow.getCell(1).value = 'TOTAL';
    totalRow.getCell(1).alignment = { horizontal: 'center', vertical: 'middle' };
  } else if (firstNumericIdx === 1) {
    totalRow.getCell(1).value = 'TOTAL';
    totalRow.getCell(1).alignment = { horizontal: 'center', vertical: 'middle' };
  }

  columns.forEach((col, idx) => {
    const cell = totalRow.getCell(idx + 1);
    if (numericKeySet.has(col.key)) {
      cell.numFmt = CURRENCY_FORMAT;
      cell.alignment = { horizontal: 'right', vertical: 'middle' };
    }
  });
  applyTotalRowStyle(totalRow, columns.length);
}

function findLabelColIndex(columns, preferredKeys, numericKeySet) {
  for (const key of preferredKeys) {
    const idx = columns.findIndex((c) => c.key === key);
    if (idx !== -1) return idx;
  }
  const fallback = columns.findIndex((c) => !numericKeySet.has(c.key));
  return fallback !== -1 ? fallback : -1;
}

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
    bg = 'FFDBEAFE'; // Soft blue pill (#DBEAFE)
    fg = 'FF1D4ED8'; // Blue text (#1D4ED8)
  } else if (s === 'PARTIAL') {
    bg = 'FFFEF3C7'; // Soft amber pill (#FEF3C7)
    fg = 'FFB45309'; // Dark amber text (#B45309)
  } else if (s === 'PENDING') {
    bg = 'FFFEE2E2'; // Soft red pill (#FEE2E2)
    fg = 'FFB91C1C'; // Dark red text (#B91C1C)
  } else if (s === 'CREDIT_NOTE' || s === 'CREDIT NOTE' || s === 'DEBIT_NOTE' || s === 'DEBIT NOTE') {
    bg = 'FFDBEAFE'; // Soft blue pill (#DBEAFE)
    fg = 'FF1D4ED8'; // Blue text (#1D4ED8)
  }
  cell.value = (s === 'DEBIT_NOTE' || s === 'DEBIT NOTE')
    ? 'DEBIT NOTE'
    : (s === 'CREDIT_NOTE' || s === 'CREDIT NOTE')
      ? 'CREDIT NOTE'
      : s;
  cell.font = { name: FONT_NAME, bold: true, size: 9, color: { argb: fg } };
  cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: bg } };
  cell.alignment = { horizontal: 'center', vertical: 'middle' };
}

function drawSummaryCard(sheet, startColIdx, endColIdx, title, value, colorType, startRow = 12) {
  const titleRow = startRow;
  const valueRow = startRow + 1;
  sheet.getRow(titleRow).height = 18;
  sheet.getRow(valueRow).height = 24;

  // Title row
  safeMergeRow(sheet, titleRow, startColIdx, endColIdx);
  const titleCell = sheet.getCell(titleRow, startColIdx);
  titleCell.value = title;
  titleCell.font = { name: FONT_NAME, bold: true, size: 9, color: { argb: 'FF4B5563' } };
  titleCell.alignment = { horizontal: 'center', vertical: 'middle' };

  // Value row
  safeMergeRow(sheet, valueRow, startColIdx, endColIdx);
  const valueCell = sheet.getCell(valueRow, startColIdx);
  valueCell.value = value;
  const valueColors = {
    positive: 'FF1D4ED8',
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

  const bgColors = {
    positive: 'FFDBEAFE', // Soft Blue background
    negative: 'FFFEE2E2', // Soft Red background
    neutral: 'FFF3F4F6'   // Soft Grey background
  };
  const borderColors = {
    positive: 'FF93C5FD', // Soft Blue border (#93C5FD)
    negative: 'FFFCA5A5', // Soft Red border (#FCA5A5)
    neutral: 'FFD1D5DB'   // Neutral Grey border (#D1D5DB)
  };
  const bgColor = bgColors[colorType] || 'FFF9F9F9';
  const borderColor = borderColors[colorType] || borderColors.neutral;

  for (let r = titleRow; r <= valueRow; r++) {
    for (let c = startColIdx; c <= endColIdx; c++) {
      const cell = sheet.getCell(r, c);
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: bgColor } };

      const border = {};
      if (r === titleRow) border.top = { style: 'medium', color: { argb: borderColor } };
      if (r === valueRow) border.bottom = { style: 'medium', color: { argb: borderColor } };
      if (c === startColIdx) border.left = { style: 'medium', color: { argb: borderColor } };
      if (c === endColIdx) border.right = { style: 'medium', color: { argb: borderColor } };
      cell.border = border;
    }
  }
}

function drawSectionHeader(sheet, rowNumber, title, columnCount) {
  const totalCols = Math.max(columnCount, 1);
  safeMergeRow(sheet, rowNumber, 1, totalCols);
  const cell = sheet.getCell(rowNumber, 1);
  cell.value = title;
  cell.font = { name: FONT_NAME, bold: true, size: 11, color: { argb: COLOR_PRIMARY } };
  cell.alignment = { horizontal: 'left', vertical: 'middle', indent: 1 };
  cell.border = { bottom: { style: 'medium', color: { argb: COLOR_PRIMARY } } };
  sheet.getRow(rowNumber).height = 22;
  return rowNumber + 1;
}

function filterSummaryCards(cards, headerFieldsParam) {
  const selectedSet = parseHeaderFields(headerFieldsParam);
  if (selectedSet === null) return cards;
  return cards.filter((card) => selectedSet.has(card.key));
}

function drawSummaryCards(sheet, cards, columnCount, startRow = 12) {
  if (!cards || cards.length === 0) return null;
  const totalCols = Math.max(columnCount, 1);
  const cardsPerRow = Math.min(cards.length, totalCols);
  let currentStartRow = startRow;

  for (let offset = 0; offset < cards.length; offset += cardsPerRow) {
    const rowCards = cards.slice(offset, offset + cardsPerRow);
    const n = rowCards.length;
    const spanBudget = n === 1
      ? Math.min(totalCols, 3)
      : Math.min(totalCols, n * 2);
    const baseWidth = Math.floor(spanBudget / n);
    const remainder = spanBudget % n;

    let colCursor = 1;
    rowCards.forEach((card, idx) => {
      const width = baseWidth + (idx < remainder ? 1 : 0);
      drawSummaryCard(
        sheet,
        colCursor,
        colCursor + width - 1,
        card.title,
        card.value,
        card.colorType,
        currentStartRow
      );
      colCursor += width;
    });

    currentStartRow += 2;
  }

  return currentStartRow - 1;
}

function drawDetailBlock(sheet, startRow, totalCols, blockTitle, rows) {
  const boxCols = Math.min(Math.max(totalCols, 1), 4);

  sheet.getRow(startRow).height = Math.max(sheet.getRow(startRow).height || 0, 20);
  safeMergeRow(sheet, startRow, 1, boxCols);
  const headerCell = sheet.getCell(startRow, 1);
  headerCell.value = blockTitle;
  headerCell.font = { name: FONT_NAME, bold: true, size: 9, color: { argb: 'FF555555' } };
  headerCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLOR_GREY_LIGHT } };
  headerCell.alignment = { horizontal: 'left', vertical: 'middle', indent: 1 };
  for (let c = 1; c <= boxCols; c++) {
    sheet.getCell(startRow, c).border = BORDER_THIN;
  }

  let rNum = startRow + 1;
  for (const item of rows) {
    sheet.getRow(rNum).height = Math.max(sheet.getRow(rNum).height || 0, 18);
    if (boxCols === 1) {
      const cell = sheet.getCell(rNum, 1);
      cell.value = `${item.label}: ${cleanText(item.value)}`;
      cell.font = { name: FONT_NAME, size: 9 };
      cell.alignment = { horizontal: 'left', vertical: 'middle', indent: 1 };
      cell.border = BORDER_THIN;
    } else {
      const labelEndCol = boxCols >= 4 ? 2 : 1;
      const valStartCol = labelEndCol + 1;

      safeMergeRow(sheet, rNum, 1, labelEndCol);
      const lCell = sheet.getCell(rNum, 1);
      lCell.value = item.label;
      lCell.font = { name: FONT_NAME, bold: true, size: 9 };
      lCell.alignment = { horizontal: 'left', vertical: 'middle', indent: 1 };

      safeMergeRow(sheet, rNum, valStartCol, boxCols);
      const vCell = sheet.getCell(rNum, valStartCol);
      vCell.value = cleanText(item.value);
      vCell.font = { name: FONT_NAME, size: 9 };
      vCell.alignment = { horizontal: 'left', vertical: 'middle' };

      for (let c = 1; c <= boxCols; c++) {
        sheet.getCell(rNum, c).border = BORDER_THIN;
      }
    }
    rNum++;
  }

  return rNum;
}

function drawHeaderAndDetails(sheet, titleText, company, partyLabel, party, periodLabel, columnCount, timezone, headerFields) {
  const totalCols = Math.max(columnCount, 1);
  const isParty = Boolean(party && party.name);
  const selectedSet = parseHeaderFields(headerFields);
  const isIncluded = (key, defaultOn = true) => (selectedSet === null ? defaultOn : selectedSet.has(key));

  sheet.views = [{ showGridLines: false }];

  // 1. Merged Title Block with Brand Identity (strictly within selected columns)
  safeMergeRow(sheet, 1, 1, totalCols);
  const title = sheet.getCell(1, 1);
  title.value = (company.name || 'FACTORYLEDGER').toUpperCase();
  title.font = { name: FONT_NAME, size: 16, bold: true, color: { argb: COLOR_PRIMARY } };
  title.alignment = { horizontal: 'center', vertical: 'middle' };
  sheet.getRow(1).height = 28;

  safeMergeRow(sheet, 2, 1, totalCols);
  const subtitle = sheet.getCell(2, 1);
  subtitle.value = titleText;
  subtitle.font = { name: FONT_NAME, size: 11, bold: true, color: { argb: 'FF555555' } };
  subtitle.alignment = { horizontal: 'center', vertical: 'middle' };
  sheet.getRow(2).height = 20;

  // 2. Configurable FROM & Party detail boxes (stacked vertically, strictly within selected columns)
  const companyRows = [
    { key: 'company_name', label: 'Company Name', value: company.name },
    { key: 'company_gst', label: 'GST Number', value: company.gst_number },
    { key: 'company_address', label: 'Address', value: formatCompanyAddress(company) }
  ].filter((item) => isIncluded(item.key, true));

  let partyRows = [];
  if (isParty) {
    const isEmployee = partyLabel === 'Employee';
    const rawPartyRows = isEmployee
      ? [
          { key: 'party_name', label: 'Employee Name', value: party.name },
          { key: 'party_address', label: 'Role & Salary', value: party.address }
        ]
      : [
          { key: 'party_name', label: `${partyLabel || 'Party'} Name`, value: party.name },
          { key: 'party_gst', label: 'GST Number', value: party.gst_number },
          { key: 'party_address', label: 'Address', value: party.address }
        ];
    partyRows = rawPartyRows.filter((item) => isIncluded(item.key, true));
  }

  let lastUsedRow = 2;
  const hasBoxes = companyRows.length > 0 || partyRows.length > 0;
  if (hasBoxes) {
    let cursor = 4;
    if (companyRows.length > 0) {
      cursor = drawDetailBlock(
        sheet,
        cursor,
        totalCols,
        isParty ? 'FROM (COMPANY DETAILS)' : 'COMPANY DETAILS',
        companyRows
      );
    }
    if (companyRows.length > 0 && partyRows.length > 0) {
      cursor += 1; // clean visual gap between FROM and Party Details
    }
    if (partyRows.length > 0) {
      cursor = drawDetailBlock(
        sheet,
        cursor,
        totalCols,
        `${(partyLabel || 'PARTY').toUpperCase()} DETAILS`,
        partyRows
      );
    }
    lastUsedRow = cursor - 1;
  }

  // 3. Simple horizontal statement info text below Vendor / Company (no box, no currency)
  const infoParts = [];
  if (isIncluded('statement_period', true)) {
    infoParts.push(`Statement Period: ${periodLabel}`);
  }
  if (isIncluded('generated_on', true)) {
    infoParts.push(`Generated On: ${formatExcelDateTime(new Date(), timezone)}`);
  }
  if (infoParts.length > 0) {
    const infoRowNumber = lastUsedRow + 2;
    sheet.getRow(infoRowNumber).height = 18;
    safeMergeRow(sheet, infoRowNumber, 1, totalCols);
    const infoCell = sheet.getCell(infoRowNumber, 1);
    infoCell.value = infoParts.join('   |   ');
    infoCell.font = { name: FONT_NAME, size: 9, italic: true, color: { argb: 'FF666666' } };
    infoCell.alignment = { horizontal: 'left', vertical: 'middle', indent: 1 };
    lastUsedRow = infoRowNumber;
  }

  return { summaryStartRow: lastUsedRow + 2 };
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
  const endCol = colLetter(columnCount);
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

function applyPremiumPageSetupAndFooter(sheet, columnCount, dataEndRowNumber, reportTitle, timezone, printHeaderRow = 15) {
  sheet.pageSetup = {
    orientation: 'landscape',
    fitToPage: true,
    fitToWidth: 1,
    fitToHeight: 0,
    margins: { left: 0.25, right: 0.25, top: 0.25, bottom: 0.25, header: 0.1, footer: 0.1 }
  };

  sheet.pageSetup.printTitlesRow = `${printHeaderRow}:${printHeaderRow}`;

  const footerRowNumber = dataEndRowNumber + 3;
  const totalCols = Math.max(columnCount, 1);

  safeMergeRow(sheet, footerRowNumber, 1, totalCols);
  const sepLine = sheet.getCell(footerRowNumber, 1);
  sepLine.border = { top: { style: 'thin', color: { argb: 'FFD0D0D0' } } };
  sheet.getRow(footerRowNumber).height = 10;

  const fTextRow1 = footerRowNumber + 1;
  safeMergeRow(sheet, fTextRow1, 1, totalCols);
  const footerCell1 = sheet.getCell(fTextRow1, 1);
  footerCell1.value = `Generated by FactoryLedger | Report: ${reportTitle}`;
  footerCell1.font = { name: FONT_NAME, size: 9, italic: true, color: { argb: 'FF888888' } };
  footerCell1.alignment = { horizontal: 'center', vertical: 'middle' };

  const fTextRow2 = fTextRow1 + 1;
  safeMergeRow(sheet, fTextRow2, 1, totalCols);
  const footerCell2 = sheet.getCell(fTextRow2, 1);
  footerCell2.value = `Generated On: ${formatExcelDateTime(new Date(), timezone)} | This is a computer-generated statement and does not require a signature.`;
  footerCell2.font = { name: FONT_NAME, size: 8, color: { argb: 'FF888888' } };
  footerCell2.alignment = { horizontal: 'center', vertical: 'middle' };

  sheet.getRow(fTextRow1).height = 18;
  sheet.getRow(fTextRow2).height = 18;
}

function buildStatementRows(invoices, payments, openingBalance = 0, options = {}) {
  const rows = [];
  const isVendor = typeof options === 'object' && options !== null
    ? Boolean(options.isVendor)
    : options === 'Debit Note';
  const noteLabel = 'Credit Note';
  const docPrefix = isVendor ? 'BILL' : 'INV';
  const paymentRefPrefix = isVendor ? 'PMT' : 'RCPT';
  const unallocatedPaymentDesc = isVendor ? 'Payment made' : 'Payment received';

  const invoiceById = new Map();
  for (const invoice of invoices) {
    if (invoice.id && invoice.invoice_number) {
      invoiceById.set(invoice.id, String(invoice.invoice_number).trim());
    }
  }

  for (const invoice of invoices) {
    const isNote = invoice.document_type === 'CREDIT_NOTE' || invoice.document_type === 'DEBIT_NOTE';
    const sign = isNote ? -1 : 1;
    const taxable = invoice.taxable_amount || invoice.total_amount || 0;
    rows.push({
      date: new Date(invoice.date),
      type: isNote ? noteLabel : 'Invoice',
      reference: invoice.invoice_number || shortRef(isNote ? 'CN' : docPrefix, invoice.id),
      description: cleanText(invoice.work_description || invoice.description),
      payment_method: '',
      taxable_amount: round2(sign * taxable),
      cgst_amount: round2(sign * (invoice.cgst_amount || 0)),
      sgst_amount: round2(sign * (invoice.sgst_amount || 0)),
      igst_amount: round2(sign * (invoice.igst_amount || 0)),
      transport_amount: round2(sign * (invoice.transport_amount || 0)),
      round_off: round2(sign * (invoice.round_off || 0)),
      debit: isNote ? null : invoice.total_amount,
      credit: isNote ? invoice.total_amount : null,
      status: invoice.status || '',
      notes: cleanText(invoice.notes, ''),
      created_at: invoice.created_at || null,
      sortTier: 0
    });
  }

  const buildPaymentReference = (payment, fallback) => {
    const methodText = cleanText(payment.payment_method, '');
    const refText = cleanText(payment.reference_number, '');
    const notesText = cleanText(payment.notes, '');
    const parts = [];
    if (methodText) parts.push(methodText);
    if (refText && refText.toLowerCase() !== methodText.toLowerCase()) parts.push(refText);
    if (
      notesText &&
      notesText.toLowerCase() !== methodText.toLowerCase() &&
      notesText.toLowerCase() !== refText.toLowerCase()
    ) {
      parts.push(notesText);
    }
    return parts.length > 0 ? parts.join(' — ') : fallback;
  };

  for (const payment of payments) {
    if (payment.transaction_type === 'REFUND') {
      rows.push({
        date: new Date(payment.payment_date),
        type: 'Refund',
        reference: buildPaymentReference(payment, shortRef('RFND', payment.id)),
        description: cleanText(payment.notes, 'Refund'),
        payment_method: cleanText(payment.payment_method, ''),
        taxable_amount: null,
        cgst_amount: null,
        sgst_amount: null,
        igst_amount: null,
        transport_amount: null,
        round_off: null,
        debit: payment.amount,
        credit: null,
        status: '',
        notes: cleanText(payment.notes, ''),
        created_at: payment.created_at || null,
        sortTier: 1
      });
      continue;
    }

    const saleIds = payment.sale_ids || (payment.sale_id ? [payment.sale_id] : []);
    const rawRefs = Array.isArray(payment.invoice_refs) && payment.invoice_refs.length > 0
      ? payment.invoice_refs.filter(Boolean)
      : saleIds.map(saleId => invoiceById.get(saleId) || shortRef(docPrefix, saleId));
    const invoiceRefs = [...new Set(rawRefs)].join(', ');
    rows.push({
      date: new Date(payment.payment_date),
      type: 'Payment',
      reference: buildPaymentReference(payment, shortRef(paymentRefPrefix, payment.id)),
      description: invoiceRefs ? `Payment against ${invoiceRefs}` : unallocatedPaymentDesc,
      payment_method: cleanText(payment.payment_method, ''),
      taxable_amount: null,
      cgst_amount: null,
      sgst_amount: null,
      igst_amount: null,
      transport_amount: null,
      round_off: null,
      debit: null,
      credit: payment.amount,
      status: '',
      notes: cleanText(payment.notes, ''),
      created_at: payment.created_at || null,
      sortTier: 1
    });
  }

  rows.sort((a, b) => {
    const dayDiff = toDayKey(a.date) - toDayKey(b.date);
    if (dayDiff !== 0) return dayDiff;
    if (a.sortTier !== b.sortTier) return a.sortTier - b.sortTier;
    const refDiff = String(a.reference || '').localeCompare(String(b.reference || ''), undefined, {
      numeric: true,
      sensitivity: 'base'
    });
    if (refDiff !== 0) return refDiff;
    return new Date(a.created_at || a.date || 0) - new Date(b.created_at || b.date || 0);
  });

  let balance = round2(openingBalance);
  for (const row of rows) {
    balance = round2(balance + (row.debit || 0) - (row.credit || 0));
    row.balance = balance;
    delete row.sortTier;
    delete row.created_at;
  }

  return rows;
}

function getStatementColumns() {
  return [
    { header: 'Date', key: 'date', width: 14 },
    { header: 'Type', key: 'type', width: 13 },
    { header: 'Reference', key: 'reference', width: 18 },
    { header: 'Description', key: 'description', width: 28 },
    { header: 'Payment Method', key: 'payment_method', width: 16 },
    { header: 'Taxable (₹)', key: 'taxable_amount', width: 16 },
    { header: 'CGST (₹)', key: 'cgst_amount', width: 14 },
    { header: 'SGST (₹)', key: 'sgst_amount', width: 14 },
    { header: 'IGST (₹)', key: 'igst_amount', width: 14 },
    { header: 'Transport (₹)', key: 'transport_amount', width: 15 },
    { header: 'Round Off (₹)', key: 'round_off', width: 14 },
    { header: 'Debit (₹)', key: 'debit', width: 18 },
    { header: 'Credit (₹)', key: 'credit', width: 18 },
    { header: 'Running Balance (₹)', key: 'balance', width: 20 }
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

function generateStatement({ company, client, invoices, payments, openingBalance = 0, periodLabel, timezone, labels = CUSTOMER_LABELS, columns: selectedColumns, headerFields }) {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'FactoryLedger';
  workbook.created = new Date();

  const sheet = workbook.addWorksheet(labels.partyLabel + ' Statement');

  const openingBal = round2(openingBalance || 0);
  const isVendor = labels.partyLabel === 'Vendor';
  const ledgerRows = buildStatementRows(invoices, payments, openingBal, { isVendor });
  const invSign = (inv) => (inv.document_type === 'CREDIT_NOTE' || inv.document_type === 'DEBIT_NOTE' ? -1 : 1);
  const totalTaxable = round2(invoices.reduce((sum, inv) => sum + invSign(inv) * (inv.taxable_amount || inv.total_amount || 0), 0));
  const totalCgst = round2(invoices.reduce((sum, inv) => sum + invSign(inv) * (inv.cgst_amount || 0), 0));
  const totalSgst = round2(invoices.reduce((sum, inv) => sum + invSign(inv) * (inv.sgst_amount || 0), 0));
  const totalIgst = round2(invoices.reduce((sum, inv) => sum + invSign(inv) * (inv.igst_amount || 0), 0));
  const totalGst = round2(totalCgst + totalSgst + totalIgst);
  const totalTransport = round2(invoices.reduce((sum, inv) => sum + invSign(inv) * (inv.transport_amount || 0), 0));
  const totalRoundOff = round2(invoices.reduce((sum, inv) => sum + invSign(inv) * (inv.round_off || 0), 0));
  const totalWorkValue = round2(invoices.reduce((sum, inv) => sum + invSign(inv) * (inv.total_amount || 0), 0));
  const totalReceived = round2(
    payments.reduce((sum, p) => sum + (p.transaction_type === 'REFUND' ? -(p.amount || 0) : (p.amount || 0)), 0)
  );
  const outstanding = round2(openingBal + totalWorkValue - totalReceived);

  const TAX_KEYS = new Set(['taxable_amount', 'cgst_amount', 'sgst_amount', 'igst_amount', 'transport_amount', 'round_off']);
  const NUMERIC_KEYS = new Set([...TAX_KEYS, 'debit', 'credit', 'balance']);
  const columns = selectActiveColumns(getStatementColumns(), selectedColumns);
  const layoutCols = columns.length;
  applyColumnWidths(sheet, columns);

  const { summaryStartRow } = drawHeaderAndDetails(
    sheet, labels.title, company, labels.partyLabel, client, periodLabel, layoutCols, timezone, headerFields
  );

  // Summary Cards
  const summaryCards = filterSummaryCards([
    { key: 'summary_taxable', title: 'Taxable Value', value: totalTaxable, colorType: 'neutral' },
    { key: 'summary_gst', title: 'Total GST', value: totalGst, colorType: 'neutral' },
    { key: 'summary_total_value', title: labels.totalValue, value: totalWorkValue, colorType: 'neutral' },
    { key: 'summary_total_settled', title: labels.totalSettled, value: totalReceived, colorType: labels.settledColor },
    { key: 'summary_outstanding', title: labels.outstanding, value: outstanding, colorType: outstanding > 0 ? 'negative' : 'positive' }
  ], headerFields);
  const summaryEndRow = drawSummaryCards(sheet, summaryCards, layoutCols, summaryStartRow);

  // Table Headers
  const headerRowNumber = summaryEndRow !== null ? summaryEndRow + 2 : summaryStartRow;
  const headerRow = sheet.getRow(headerRowNumber);
  columns.forEach((c, idx) => {
    headerRow.getCell(idx + 1).value = c.header;
  });

  let currentRawRow = headerRowNumber + 1;

  // Opening Balance Row
  const openingRowNumber = currentRawRow;
  const openingLabelIdx = findLabelColIndex(columns, ['description', 'reference', 'type', 'date'], NUMERIC_KEYS);
  const balanceColIdx = columns.findIndex((c) => c.key === 'balance');
  const openingRowValues = columns.map((col, idx) => {
    if (idx === openingLabelIdx) return 'Balance Brought Forward';
    if (TAX_KEYS.has(col.key)) return '—';
    if (col.key === 'balance') return openingBal;
    if (col.key === 'debit' || col.key === 'credit') return null;
    return '';
  });
  const openingRow = sheet.addRow(openingRowValues);
  if (openingLabelIdx !== -1) {
    openingRow.getCell(openingLabelIdx + 1).font = { name: FONT_NAME, italic: true, bold: true, size: 10 };
  }
  columns.forEach((col, idx) => {
    if (TAX_KEYS.has(col.key)) {
      openingRow.getCell(idx + 1).alignment = { horizontal: 'center', vertical: 'middle' };
    } else if (col.key === 'balance') {
      openingRow.getCell(idx + 1).numFmt = CURRENCY_FORMAT;
      openingRow.getCell(idx + 1).alignment = { horizontal: 'right', vertical: 'middle' };
    }
  });
  currentRawRow++;

  if (ledgerRows.length === 0) {
    const emptyRow = sheet.addRow(['No transactions found for this period']);
    if (columns.length > 1) {
      sheet.mergeCells(`A${emptyRow.number}:${String.fromCharCode(64 + columns.length)}${emptyRow.number}`);
    }
    emptyRow.getCell(1).alignment = { horizontal: 'center' };
    emptyRow.getCell(1).font = { name: FONT_NAME, italic: true, color: { argb: 'FF6B7280' } };
    currentRawRow++;
  } else {
    for (const entry of ledgerRows) {
      const isInvoice = entry.type === 'Invoice' || entry.type === 'Credit Note' || entry.type === 'Debit Note';
      const valueByKey = {
        date: toExcelDate(entry.date, timezone),
        type: entry.type,
        reference: entry.reference,
        description: entry.description,
        payment_method: entry.payment_method,
        taxable_amount: isInvoice ? entry.taxable_amount : '—',
        cgst_amount: isInvoice ? entry.cgst_amount : '—',
        sgst_amount: isInvoice ? entry.sgst_amount : '—',
        igst_amount: isInvoice ? entry.igst_amount : '—',
        transport_amount: isInvoice ? entry.transport_amount : '—',
        round_off: isInvoice ? entry.round_off : '—',
        debit: entry.debit,
        credit: entry.credit,
        balance: entry.balance
      };
      const row = sheet.addRow(columns.map((col) => valueByKey[col.key]));
      const isNoteEntry = entry.type === 'Credit Note' || entry.type === 'Debit Note';

      columns.forEach((col, idx) => {
        const cell = row.getCell(idx + 1);
        if (col.key === 'date') {
          cell.numFmt = DATE_FORMAT;
        } else if (TAX_KEYS.has(col.key)) {
          if (isInvoice) {
            cell.numFmt = CURRENCY_FORMAT;
            cell.alignment = { horizontal: 'right', vertical: 'middle' };
          } else {
            cell.alignment = { horizontal: 'center', vertical: 'middle' };
            cell.font = { size: 10, color: { argb: 'FF9CA3AF' } };
          }
        } else if (col.key === 'debit' || col.key === 'credit' || col.key === 'balance') {
          cell.numFmt = CURRENCY_FORMAT;
          cell.alignment = { horizontal: 'right', vertical: 'middle' };
          if (col.key === 'credit' && entry.type === 'Payment') {
            cell.font = { size: 10, color: { argb: 'FF' + COLOR_INCOME } };
          } else if (col.key === 'debit' && entry.type === 'Refund') {
            cell.font = { size: 10, color: { argb: 'FF' + COLOR_OUTGOING } };
          }
        } else {
          cell.alignment = { horizontal: 'left', vertical: 'middle' };
        }
        if (isNoteEntry && col.key !== 'balance') {
          cell.font = { size: 10, color: { argb: 'FF' + COLOR_INCOME } };
        }
      });
      currentRawRow++;
    }

    // Table Footer Summary Row (TOTAL)
    const totalDebit = round2(ledgerRows.reduce((sum, r) => sum + (r.debit || 0), 0));
    const totalCredit = round2(ledgerRows.reduce((sum, r) => sum + (r.credit || 0), 0));
    const totalByKey = {
      taxable_amount: totalTaxable,
      cgst_amount: totalCgst,
      sgst_amount: totalSgst,
      igst_amount: totalIgst,
      transport_amount: totalTransport,
      round_off: totalRoundOff,
      debit: totalDebit,
      credit: totalCredit,
      balance: outstanding
    };
    const totalRow = sheet.addRow(columns.map((col) => (col.key in totalByKey ? totalByKey[col.key] : '')));
    styleTotalRow(sheet, totalRow, columns, NUMERIC_KEYS);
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
  if (balanceColIdx !== -1) {
    refreshedOpeningRow.getCell(balanceColIdx + 1).font = {
      name: FONT_NAME, bold: true, size: 10,
      color: { argb: openingBal < 0 ? 'FF' + COLOR_OUTGOING : 'FF' + COLOR_PRIMARY }
    };
  }

  applyPremiumPageSetupAndFooter(sheet, layoutCols, currentRawRow - 1, labels.title, timezone, headerRowNumber);

  return workbook;
}

const generateCustomerStatement = (params) => generateStatement({ ...params, labels: CUSTOMER_LABELS });
const generateVendorStatement = (params) => generateStatement({ ...params, labels: VENDOR_LABELS });

function generateLedgerStatement({ company, entries, summary, periodLabel, timezone, columns: selectedColumns, headerFields }) {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'FactoryLedger';
  workbook.created = new Date();

  const sheet = workbook.addWorksheet('Master Daybook');

  const ALL_LEDGER_COLUMNS = [
    { header: 'Date', key: 'date', width: 14 },
    { header: 'Type', key: 'type', width: 17 },
    { header: 'Reference #', key: 'reference', width: 16 },
    { header: 'Party / Payee', key: 'party', width: 22 },
    { header: 'Description / Particulars', key: 'description', width: 28 },
    { header: 'Taxable (₹)', key: 'taxable_amount', width: 16 },
    { header: 'CGST (₹)', key: 'cgst_amount', width: 14 },
    { header: 'SGST (₹)', key: 'sgst_amount', width: 14 },
    { header: 'IGST (₹)', key: 'igst_amount', width: 14 },
    { header: 'Transport (₹)', key: 'transport_amount', width: 15 },
    { header: 'Round Off (₹)', key: 'round_off', width: 14 },
    { header: 'Doc Value (₹)', key: 'doc_value', width: 18 },
    { header: 'Debit / Out (₹)', key: 'debit', width: 18 },
    { header: 'Credit / In (₹)', key: 'credit', width: 18 },
    { header: 'Mode / Status', key: 'status_mode', width: 18 },
    { header: 'Running Balance (₹)', key: 'balance', width: 20 }
  ];

  const TAX_KEYS = new Set(['taxable_amount', 'cgst_amount', 'sgst_amount', 'igst_amount', 'transport_amount', 'round_off']);
  const NUMERIC_KEYS = new Set([...TAX_KEYS, 'doc_value', 'debit', 'credit', 'balance']);
  const LEDGER_COLUMNS = selectActiveColumns(ALL_LEDGER_COLUMNS, selectedColumns);
  const layoutCols = LEDGER_COLUMNS.length;
  applyColumnWidths(sheet, LEDGER_COLUMNS);

  const { summaryStartRow } = drawHeaderAndDetails(
    sheet, 'MASTER BUSINESS LEDGER & DAYBOOK', company, null, null, periodLabel, layoutCols, timezone, headerFields
  );

  const sortedEntries = [...entries].sort((a, b) => new Date(a.date) - new Date(b.date));

  const openingBalance = round2(summary.openingBalance || 0);
  const closingBalance = round2(summary.closingBalance ?? (openingBalance + (summary.moneyIn || 0) - (summary.moneyOut || 0)));

  // Summary Cards across the columns
  const summaryCards = filterSummaryCards([
    { key: 'summary_total_sales', title: 'Total Sales (Invoices)', value: round2(summary.totalSales || 0), colorType: 'neutral' },
    { key: 'summary_total_purchases', title: 'Total Purchases (Bills)', value: round2(summary.totalPurchased || summary.totalPurchases || 0), colorType: 'neutral' },
    { key: 'summary_money_in', title: 'Total Money In', value: round2(summary.moneyIn || 0), colorType: 'positive' },
    { key: 'summary_money_out', title: 'Total Money Out', value: round2(summary.moneyOut || 0), colorType: 'negative' },
    { key: 'summary_closing_balance', title: 'Closing Cash Balance', value: closingBalance, colorType: closingBalance >= 0 ? 'positive' : 'negative' }
  ], headerFields);
  const summaryEndRow = drawSummaryCards(sheet, summaryCards, layoutCols, summaryStartRow);

  const headerRowNumber = summaryEndRow !== null ? summaryEndRow + 2 : summaryStartRow;
  const headerRow = sheet.getRow(headerRowNumber);
  LEDGER_COLUMNS.forEach((c, idx) => {
    headerRow.getCell(idx + 1).value = c.header;
  });

  let currentRawRow = headerRowNumber + 1;

  // Opening Balance Row
  const openingRowNumber = currentRawRow;
  const openingLabelIdx = findLabelColIndex(LEDGER_COLUMNS, ['description', 'party', 'reference', 'type', 'date'], NUMERIC_KEYS);
  const balanceColIdx = LEDGER_COLUMNS.findIndex((c) => c.key === 'balance');
  const openingRow = sheet.addRow(
    LEDGER_COLUMNS.map((col, idx) => {
      if (idx === openingLabelIdx) return 'Balance Brought Forward';
      if (TAX_KEYS.has(col.key)) return '—';
      if (col.key === 'balance') return openingBalance;
      if (col.key === 'doc_value' || col.key === 'debit' || col.key === 'credit') return null;
      return '';
    })
  );
  if (openingLabelIdx !== -1) {
    openingRow.getCell(openingLabelIdx + 1).font = { name: FONT_NAME, italic: true, bold: true, size: 10 };
  }
  LEDGER_COLUMNS.forEach((col, idx) => {
    if (TAX_KEYS.has(col.key)) {
      openingRow.getCell(idx + 1).alignment = { horizontal: 'center', vertical: 'middle' };
    } else if (col.key === 'balance') {
      openingRow.getCell(idx + 1).numFmt = CURRENCY_FORMAT;
      openingRow.getCell(idx + 1).alignment = { horizontal: 'right', vertical: 'middle' };
    }
  });
  currentRawRow++;

  if (sortedEntries.length === 0) {
    const emptyRow = sheet.addRow(['No transactions found for this period']);
    if (LEDGER_COLUMNS.length > 1) {
      sheet.mergeCells(`A${emptyRow.number}:${String.fromCharCode(64 + LEDGER_COLUMNS.length)}${emptyRow.number}`);
    }
    emptyRow.getCell(1).alignment = { horizontal: 'center' };
    emptyRow.getCell(1).font = { name: FONT_NAME, italic: true, color: { argb: 'FF6B7280' } };
    currentRawRow++;
  } else {
    let totalTaxable = 0;
    let totalCgst = 0;
    let totalSgst = 0;
    let totalIgst = 0;
    let totalTransport = 0;
    let totalRoundOff = 0;

    for (const entry of sortedEntries) {
      const isTaxableEntry = entry.type === 'SALE' || entry.type === 'PURCHASE';
      const modeParts = [
        entry.payment_method && entry.payment_method !== '—' ? entry.payment_method : null,
        entry.status
      ].filter(Boolean);
      const modeStatusStr = modeParts.length > 0 ? modeParts.join(' • ') : '—';

      let taxableVal = '—';
      let cgstVal = '—';
      let sgstVal = '—';
      let igstVal = '—';
      let transportVal = '—';
      let roundOffVal = '—';

      if (isTaxableEntry) {
        taxableVal = round2(entry.taxable_amount ?? entry.doc_value ?? 0);
        cgstVal = round2(entry.cgst_amount || 0);
        sgstVal = round2(entry.sgst_amount || 0);
        igstVal = round2(entry.igst_amount || 0);
        transportVal = round2(entry.transport_amount || 0);
        roundOffVal = round2(entry.round_off || 0);

        totalTaxable = round2(totalTaxable + taxableVal);
        totalCgst = round2(totalCgst + cgstVal);
        totalSgst = round2(totalSgst + sgstVal);
        totalIgst = round2(totalIgst + igstVal);
        totalTransport = round2(totalTransport + transportVal);
        totalRoundOff = round2(totalRoundOff + roundOffVal);
      }

      const valueByKey = {
        date: toExcelDate(entry.date || entry.transaction_date, timezone),
        type: cleanText(entry.type_label || entry.type),
        reference: cleanText(entry.reference || entry.reference_type),
        party: cleanText(entry.party || entry.category),
        description: cleanText(entry.description),
        taxable_amount: taxableVal,
        cgst_amount: cgstVal,
        sgst_amount: sgstVal,
        igst_amount: igstVal,
        transport_amount: transportVal,
        round_off: roundOffVal,
        doc_value: entry.doc_value ?? null,
        debit: entry.debit ?? (entry.transaction_type === 'OUTGOING' ? entry.amount : null),
        credit: entry.credit ?? (entry.transaction_type === 'INCOME' ? entry.amount : null),
        status_mode: cleanText(modeStatusStr),
        balance: entry.balance
      };
      const row = sheet.addRow(LEDGER_COLUMNS.map((col) => valueByKey[col.key]));
      const isNoteEntry =
        String(entry.type || '').toUpperCase().includes('NOTE') ||
        /credit note|debit note/i.test(String(entry.type_label || ''));

      LEDGER_COLUMNS.forEach((col, idx) => {
        const cell = row.getCell(idx + 1);
        if (col.key === 'date') {
          cell.numFmt = DATE_FORMAT;
        } else if (TAX_KEYS.has(col.key)) {
          if (isTaxableEntry) {
            cell.numFmt = CURRENCY_FORMAT;
            cell.alignment = { horizontal: 'right', vertical: 'middle' };
          } else {
            cell.alignment = { horizontal: 'center', vertical: 'middle' };
            cell.font = { size: 10, color: { argb: 'FF9CA3AF' } };
          }
        } else if (col.key === 'doc_value' || col.key === 'debit' || col.key === 'credit' || col.key === 'balance') {
          cell.numFmt = CURRENCY_FORMAT;
          cell.alignment = { horizontal: 'right', vertical: 'middle' };
          if (col.key === 'credit' && (entry.credit || entry.transaction_type === 'INCOME')) {
            cell.font = { size: 10, color: { argb: 'FF' + COLOR_INCOME } };
          } else if (col.key === 'debit' && (entry.debit || entry.transaction_type === 'OUTGOING')) {
            cell.font = { size: 10, color: { argb: 'FF' + COLOR_OUTGOING } };
          } else if (col.key === 'balance' && entry.balance < 0) {
            cell.font = { size: 10, color: { argb: 'FF' + COLOR_OUTGOING } };
          }
        } else if (col.key === 'status_mode') {
          cell.alignment = { horizontal: 'center', vertical: 'middle' };
        } else {
          cell.alignment = { horizontal: 'left', vertical: 'middle' };
        }
        if (isNoteEntry && col.key !== 'balance') {
          cell.font = { size: 10, color: { argb: 'FF' + COLOR_INCOME } };
        }
      });
      currentRawRow++;
    }

    // Table Footer Summary Row (TOTAL)
    const totalDocValue = round2(
      (summary.totalSales || 0) + (summary.totalPurchased || summary.totalPurchases || 0)
    );
    const totalByKey = {
      taxable_amount: totalTaxable,
      cgst_amount: totalCgst,
      sgst_amount: totalSgst,
      igst_amount: totalIgst,
      transport_amount: totalTransport,
      round_off: totalRoundOff,
      doc_value: totalDocValue > 0 ? totalDocValue : null,
      debit: round2(summary.moneyOut || 0),
      credit: round2(summary.moneyIn || 0),
      balance: closingBalance
    };
    const totalRow = sheet.addRow(LEDGER_COLUMNS.map((col) => (col.key in totalByKey ? totalByKey[col.key] : '')));
    styleTotalRow(sheet, totalRow, LEDGER_COLUMNS, NUMERIC_KEYS);
    currentRawRow++;
  }

  const rowCount = currentRawRow - (headerRowNumber + 1);
  applyPremiumTableStyle(sheet, headerRowNumber, LEDGER_COLUMNS.length, rowCount);

  const refreshedOpeningRow = sheet.getRow(openingRowNumber);
  refreshedOpeningRow.eachCell({ includeEmpty: true }, (cell, colNumber) => {
    if (colNumber > LEDGER_COLUMNS.length) return;
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLOR_GREY_LIGHT } };
  });
  if (balanceColIdx !== -1) {
    refreshedOpeningRow.getCell(balanceColIdx + 1).font = {
      name: FONT_NAME, bold: true, size: 10,
      color: { argb: openingBalance < 0 ? 'FF' + COLOR_OUTGOING : 'FF' + COLOR_PRIMARY }
    };
  }

  applyPremiumPageSetupAndFooter(sheet, layoutCols, currentRawRow - 1, 'MASTER BUSINESS LEDGER', timezone, headerRowNumber);

  return workbook;
}

function generateSalesStatement({ company, sales: rawSales, summary, periodLabel, timezone, columns: selectedColumns, headerFields }) {
  const sales = sortInvoices(rawSales || [], 'asc');
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'FactoryLedger';
  workbook.created = new Date();

  const sheet = workbook.addWorksheet('Sales Report');

  const parsedSelected = parseSelectedColumns(selectedColumns);
  const hasNotes = sales.some(s => s.notes && String(s.notes).trim() !== '');
  const ALL_SALES_COLUMNS = [
    { header: 'Date', key: 'date', width: 14 },
    { header: 'Invoice #', key: 'invoice_number', width: 16 },
    { header: 'Client Name', key: 'client', width: 22 },
    { header: 'Description', key: 'work_description', width: 28 },
    { header: 'Taxable (₹)', key: 'taxable_amount', width: 16 },
    { header: 'CGST (₹)', key: 'cgst_amount', width: 14 },
    { header: 'SGST (₹)', key: 'sgst_amount', width: 14 },
    { header: 'IGST (₹)', key: 'igst_amount', width: 14 },
    { header: 'Transport (₹)', key: 'transport_amount', width: 15 },
    { header: 'Round Off (₹)', key: 'round_off', width: 14 },
    { header: 'Total Amount (₹)', key: 'total_amount', width: 18 },
    { header: 'Received (₹)', key: 'received_amount', width: 16 },
    { header: 'Pending (₹)', key: 'pending_amount', width: 16 },
    { header: 'Payment Method', key: 'payment_method', width: 16 },
    { header: 'Status', key: 'status', width: 13 }
  ];
  if (hasNotes || (parsedSelected && parsedSelected.includes('notes'))) {
    ALL_SALES_COLUMNS.push({ header: 'Notes', key: 'notes', width: 26 });
  }

  const NUMERIC_KEYS = new Set([
    'taxable_amount', 'cgst_amount', 'sgst_amount', 'igst_amount',
    'transport_amount', 'round_off', 'total_amount', 'received_amount', 'pending_amount'
  ]);
  const SALES_COLUMNS = selectActiveColumns(ALL_SALES_COLUMNS, selectedColumns);
  const layoutCols = SALES_COLUMNS.length;
  applyColumnWidths(sheet, SALES_COLUMNS);

  const totals = sales.reduce((acc, sale) => {
    const sign = sale.document_type === 'CREDIT_NOTE' ? -1 : 1;
    const taxable = sale.taxable_amount || sale.total_amount || 0;
    const cgst = sale.cgst_amount || 0;
    const sgst = sale.sgst_amount || 0;
    const igst = sale.igst_amount || 0;
    acc.taxable = round2(acc.taxable + sign * taxable);
    acc.cgst = round2(acc.cgst + sign * cgst);
    acc.sgst = round2(acc.sgst + sign * sgst);
    acc.igst = round2(acc.igst + sign * igst);
    acc.gst = round2(acc.gst + sign * (cgst + sgst + igst));
    acc.transport = round2(acc.transport + sign * (sale.transport_amount || 0));
    acc.roundOff = round2(acc.roundOff + sign * (sale.round_off || 0));
    return acc;
  }, { taxable: 0, cgst: 0, sgst: 0, igst: 0, gst: 0, transport: 0, roundOff: 0 });

  const totalTaxable = summary?.totalTaxable ?? totals.taxable;
  const totalGst = summary?.totalGst ?? totals.gst;
  const totalSales = summary?.totalSales ?? 0;
  const totalReceived = summary?.totalReceived ?? 0;
  const totalPending = summary?.totalPending ?? 0;

  const { summaryStartRow } = drawHeaderAndDetails(
    sheet, 'SALES & WORK REPORT', company, null, null, periodLabel, layoutCols, timezone, headerFields
  );

  const summaryCards = filterSummaryCards([
    { key: 'summary_taxable', title: 'Taxable Value', value: round2(totalTaxable), colorType: 'neutral' },
    { key: 'summary_gst', title: 'Total GST', value: round2(totalGst), colorType: 'neutral' },
    { key: 'summary_total_value', title: 'Total Sales', value: round2(totalSales), colorType: 'neutral' },
    { key: 'summary_total_settled', title: 'Total Received', value: round2(totalReceived), colorType: 'positive' },
    { key: 'summary_outstanding', title: 'Total Pending', value: round2(totalPending), colorType: totalPending > 0 ? 'negative' : 'positive' }
  ], headerFields);
  const summaryEndRow = drawSummaryCards(sheet, summaryCards, layoutCols, summaryStartRow);

  const headerRowNumber = summaryEndRow !== null ? summaryEndRow + 2 : summaryStartRow;
  const headerRow = sheet.getRow(headerRowNumber);
  SALES_COLUMNS.forEach((c, idx) => {
    headerRow.getCell(idx + 1).value = c.header;
  });

  let currentRawRow = headerRowNumber + 1;
  if (sales.length === 0) {
    const emptyRow = sheet.addRow(['No sales entries found for this period']);
    if (SALES_COLUMNS.length > 1) {
      sheet.mergeCells(`A${emptyRow.number}:${String.fromCharCode(64 + SALES_COLUMNS.length)}${emptyRow.number}`);
    }
    emptyRow.getCell(1).alignment = { horizontal: 'center' };
    emptyRow.getCell(1).font = { name: FONT_NAME, italic: true, color: { argb: 'FF6B7280' } };
    currentRawRow++;
  } else {
    for (const sale of sales) {
      const isCN = sale.document_type === 'CREDIT_NOTE';
      const sign = isCN ? -1 : 1;
      const taxable = sale.taxable_amount || sale.total_amount || 0;
      const valueByKey = {
        date: toExcelDate(sale.date, timezone),
        invoice_number: cleanText(sale.invoice_number),
        client: cleanText(sale.client?.name),
        work_description: cleanText(sale.work_description),
        taxable_amount: round2(sign * taxable),
        cgst_amount: round2(sign * (sale.cgst_amount || 0)),
        sgst_amount: round2(sign * (sale.sgst_amount || 0)),
        igst_amount: round2(sign * (sale.igst_amount || 0)),
        transport_amount: round2(sign * (sale.transport_amount || 0)),
        round_off: round2(sign * (sale.round_off || 0)),
        total_amount: round2(sign * (sale.total_amount || 0)),
        received_amount: isCN ? 0 : round2(sale.received_amount || 0),
        pending_amount: isCN ? 0 : round2(sale.pending_amount || 0),
        payment_method: cleanText(sale.payment_method),
        status: isCN ? 'CREDIT_NOTE' : sale.status,
        notes: cleanText(sale.notes, '')
      };

      const row = sheet.addRow(SALES_COLUMNS.map((col) => valueByKey[col.key]));

      SALES_COLUMNS.forEach((col, idx) => {
        const cell = row.getCell(idx + 1);
        if (col.key === 'date') {
          cell.numFmt = DATE_FORMAT;
        } else if (NUMERIC_KEYS.has(col.key)) {
          cell.numFmt = CURRENCY_FORMAT;
          cell.alignment = { horizontal: 'right', vertical: 'middle' };
          if (!isCN && col.key === 'received_amount' && valueByKey.received_amount > 0) {
            cell.font = { size: 10, color: { argb: 'FF' + COLOR_INCOME } };
          }
        } else if (col.key === 'status') {
          applyStatusBadgeStyle(cell, valueByKey.status);
        } else {
          cell.alignment = { horizontal: 'left', vertical: 'middle' };
        }
        if (isCN && col.key !== 'status') {
          cell.font = { size: 10, color: { argb: 'FF' + COLOR_INCOME } };
        }
      });

      currentRawRow++;
    }

    // Table Footer Summary Row (TOTAL)
    const totalByKey = {
      taxable_amount: round2(summary?.totalTaxable ?? totals.taxable),
      cgst_amount: round2(summary?.totalCgst ?? totals.cgst),
      sgst_amount: round2(summary?.totalSgst ?? totals.sgst),
      igst_amount: round2(summary?.totalIgst ?? totals.igst),
      transport_amount: round2(summary?.totalTransport ?? totals.transport),
      round_off: round2(summary?.totalRoundOff ?? totals.roundOff),
      total_amount: round2(totalSales),
      received_amount: round2(totalReceived),
      pending_amount: round2(totalPending)
    };
    const totalRow = sheet.addRow(SALES_COLUMNS.map((col) => (col.key in totalByKey ? totalByKey[col.key] : '')));
    styleTotalRow(sheet, totalRow, SALES_COLUMNS, NUMERIC_KEYS);
    currentRawRow++;
  }

  const rowCount = currentRawRow - (headerRowNumber + 1);
  applyPremiumTableStyle(sheet, headerRowNumber, SALES_COLUMNS.length, rowCount);
  applyPremiumPageSetupAndFooter(sheet, layoutCols, currentRawRow - 1, 'SALES REPORT', timezone, headerRowNumber);

  return workbook;
}

function generatePurchasesStatement({ company, purchases: rawPurchases, summary, periodLabel, timezone, columns: selectedColumns, headerFields }) {
  const purchases = sortInvoices(rawPurchases || [], 'asc');
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'FactoryLedger';
  workbook.created = new Date();

  const sheet = workbook.addWorksheet('Purchases Report');

  const parsedSelected = parseSelectedColumns(selectedColumns);
  const hasNotes = purchases.some(p => p.notes && String(p.notes).trim() !== '');
  const ALL_PURCHASES_COLUMNS = [
    { header: 'Date', key: 'date', width: 14 },
    { header: 'Invoice #', key: 'invoice_number', width: 16 },
    { header: 'Vendor Name', key: 'vendor', width: 22 },
    { header: 'Category', key: 'category', width: 18 },
    { header: 'Description', key: 'description', width: 26 },
    { header: 'Taxable (₹)', key: 'taxable_amount', width: 16 },
    { header: 'CGST (₹)', key: 'cgst_amount', width: 14 },
    { header: 'SGST (₹)', key: 'sgst_amount', width: 14 },
    { header: 'IGST (₹)', key: 'igst_amount', width: 14 },
    { header: 'Transport (₹)', key: 'transport_amount', width: 15 },
    { header: 'Round Off (₹)', key: 'round_off', width: 14 },
    { header: 'Total Amount (₹)', key: 'total_amount', width: 18 },
    { header: 'Paid (₹)', key: 'paid_amount', width: 16 },
    { header: 'Pending (₹)', key: 'pending_amount', width: 16 },
    { header: 'Status', key: 'status', width: 13 }
  ];
  if (hasNotes || (parsedSelected && parsedSelected.includes('notes'))) {
    ALL_PURCHASES_COLUMNS.push({ header: 'Notes', key: 'notes', width: 26 });
  }

  const NUMERIC_KEYS = new Set([
    'taxable_amount', 'cgst_amount', 'sgst_amount', 'igst_amount',
    'transport_amount', 'round_off', 'total_amount', 'paid_amount', 'pending_amount'
  ]);
  const PURCHASES_COLUMNS = selectActiveColumns(ALL_PURCHASES_COLUMNS, selectedColumns);
  const layoutCols = PURCHASES_COLUMNS.length;
  applyColumnWidths(sheet, PURCHASES_COLUMNS);

  const totals = purchases.reduce((acc, p) => {
    const sign = p.document_type === 'DEBIT_NOTE' || p.document_type === 'CREDIT_NOTE' ? -1 : 1;
    const taxable = p.taxable_amount || p.total_amount || 0;
    const cgst = p.cgst_amount || 0;
    const sgst = p.sgst_amount || 0;
    const igst = p.igst_amount || 0;
    acc.taxable = round2(acc.taxable + sign * taxable);
    acc.cgst = round2(acc.cgst + sign * cgst);
    acc.sgst = round2(acc.sgst + sign * sgst);
    acc.igst = round2(acc.igst + sign * igst);
    acc.gst = round2(acc.gst + sign * (cgst + sgst + igst));
    acc.transport = round2(acc.transport + sign * (p.transport_amount || 0));
    acc.roundOff = round2(acc.roundOff + sign * (p.round_off || 0));
    return acc;
  }, { taxable: 0, cgst: 0, sgst: 0, igst: 0, gst: 0, transport: 0, roundOff: 0 });

  const totalTaxable = summary?.totalTaxable ?? totals.taxable;
  const totalGst = summary?.totalGst ?? totals.gst;
  const totalPurchased = summary?.totalPurchased ?? 0;
  const totalPaid = summary?.totalPaid ?? 0;
  const totalPending = summary?.totalPending ?? 0;

  const { summaryStartRow } = drawHeaderAndDetails(
    sheet, 'PURCHASES REPORT', company, null, null, periodLabel, layoutCols, timezone, headerFields
  );

  const summaryCards = filterSummaryCards([
    { key: 'summary_taxable', title: 'Taxable Value', value: round2(totalTaxable), colorType: 'neutral' },
    { key: 'summary_gst', title: 'Total GST', value: round2(totalGst), colorType: 'neutral' },
    { key: 'summary_total_value', title: 'Total Purchases', value: round2(totalPurchased), colorType: 'neutral' },
    { key: 'summary_total_settled', title: 'Total Paid', value: round2(totalPaid), colorType: 'positive' },
    { key: 'summary_outstanding', title: 'Total Pending', value: round2(totalPending), colorType: totalPending > 0 ? 'negative' : 'positive' }
  ], headerFields);
  const summaryEndRow = drawSummaryCards(sheet, summaryCards, layoutCols, summaryStartRow);

  const headerRowNumber = summaryEndRow !== null ? summaryEndRow + 2 : summaryStartRow;
  const headerRow = sheet.getRow(headerRowNumber);
  PURCHASES_COLUMNS.forEach((c, idx) => {
    headerRow.getCell(idx + 1).value = c.header;
  });

  let currentRawRow = headerRowNumber + 1;
  if (purchases.length === 0) {
    const emptyRow = sheet.addRow(['No purchase entries found for this period']);
    if (PURCHASES_COLUMNS.length > 1) {
      sheet.mergeCells(`A${emptyRow.number}:${String.fromCharCode(64 + PURCHASES_COLUMNS.length)}${emptyRow.number}`);
    }
    emptyRow.getCell(1).alignment = { horizontal: 'center' };
    emptyRow.getCell(1).font = { name: FONT_NAME, italic: true, color: { argb: 'FF6B7280' } };
    currentRawRow++;
  } else {
    for (const p of purchases) {
      const isNote = p.document_type === 'DEBIT_NOTE' || p.document_type === 'CREDIT_NOTE';
      const sign = isNote ? -1 : 1;
      const taxable = p.taxable_amount || p.total_amount || 0;
      const valueByKey = {
        date: toExcelDate(p.date, timezone),
        invoice_number: cleanText(p.invoice_number),
        vendor: cleanText(p.vendor?.name),
        category: cleanText(p.category),
        description: cleanText(p.description),
        taxable_amount: round2(sign * taxable),
        cgst_amount: round2(sign * (p.cgst_amount || 0)),
        sgst_amount: round2(sign * (p.sgst_amount || 0)),
        igst_amount: round2(sign * (p.igst_amount || 0)),
        transport_amount: round2(sign * (p.transport_amount || 0)),
        round_off: round2(sign * (p.round_off || 0)),
        total_amount: round2(sign * (p.total_amount || 0)),
        paid_amount: isNote ? 0 : round2(p.paid_amount || 0),
        pending_amount: isNote ? 0 : round2(p.pending_amount || 0),
        status: isNote ? (p.document_type === 'DEBIT_NOTE' ? 'DEBIT_NOTE' : 'CREDIT_NOTE') : p.status,
        notes: cleanText(p.notes, '')
      };

      const row = sheet.addRow(PURCHASES_COLUMNS.map((col) => valueByKey[col.key]));

      PURCHASES_COLUMNS.forEach((col, idx) => {
        const cell = row.getCell(idx + 1);
        if (col.key === 'date') {
          cell.numFmt = DATE_FORMAT;
        } else if (NUMERIC_KEYS.has(col.key)) {
          cell.numFmt = CURRENCY_FORMAT;
          cell.alignment = { horizontal: 'right', vertical: 'middle' };
          if (!isNote && col.key === 'paid_amount' && valueByKey.paid_amount > 0) {
            cell.font = { size: 10, color: { argb: 'FF' + COLOR_INCOME } };
          }
        } else if (col.key === 'status') {
          applyStatusBadgeStyle(cell, valueByKey.status);
        } else {
          cell.alignment = { horizontal: 'left', vertical: 'middle' };
        }
        if (isNote && col.key !== 'status') {
          cell.font = { size: 10, color: { argb: 'FF' + COLOR_INCOME } };
        }
      });

      currentRawRow++;
    }

    // Table Footer Summary Row (TOTAL)
    const totalByKey = {
      taxable_amount: round2(summary?.totalTaxable ?? totals.taxable),
      cgst_amount: round2(summary?.totalCgst ?? totals.cgst),
      sgst_amount: round2(summary?.totalSgst ?? totals.sgst),
      igst_amount: round2(summary?.totalIgst ?? totals.igst),
      transport_amount: round2(summary?.totalTransport ?? totals.transport),
      round_off: round2(summary?.totalRoundOff ?? totals.roundOff),
      total_amount: round2(totalPurchased),
      paid_amount: round2(totalPaid),
      pending_amount: round2(totalPending)
    };
    const totalRow = sheet.addRow(PURCHASES_COLUMNS.map((col) => (col.key in totalByKey ? totalByKey[col.key] : '')));
    styleTotalRow(sheet, totalRow, PURCHASES_COLUMNS, NUMERIC_KEYS);
    currentRawRow++;
  }

  const rowCount = currentRawRow - (headerRowNumber + 1);
  applyPremiumTableStyle(sheet, headerRowNumber, PURCHASES_COLUMNS.length, rowCount);
  applyPremiumPageSetupAndFooter(sheet, layoutCols, currentRawRow - 1, 'PURCHASES REPORT', timezone, headerRowNumber);

  return workbook;
}

function generateEmployeeStatement({
  company,
  employee,
  startDate = null,
  endDate = null,
  periodLabel = 'All Time',
  timezone,
  columns: selectedColumns,
  headerFields
}) {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'FactoryLedger';
  workbook.created = new Date();

  const sheet = workbook.addWorksheet('Employee Statement');
  sheet.views = [{ showGridLines: false }];

  const ALL_EMP_COLUMNS = [
    { header: 'Date', key: 'date', width: 13 },
    { header: 'Type', key: 'type', width: 16 },
    { header: 'Particulars / Mode', key: 'particulars', width: 28 },
    { header: 'Working Days', key: 'working_days', width: 13 },
    { header: 'Present', key: 'present', width: 10 },
    { header: 'Absent', key: 'absent', width: 10 },
    { header: 'Half Day', key: 'half_day', width: 10 },
    { header: 'Daily Wage (₹)', key: 'daily_wage', width: 15 },
    { header: 'OT (hrs)', key: 'overtime_hours', width: 11 },
    { header: 'Overtime (₹)', key: 'overtime_earned', width: 15 },
    { header: 'Earned (₹)', key: 'earned', width: 16 },
    { header: 'Paid (₹)', key: 'paid', width: 16 },
    { header: 'Running Balance (₹)', key: 'balance', width: 19 }
  ];
  const EMP_COLUMNS = selectActiveColumns(ALL_EMP_COLUMNS, selectedColumns);
  const layoutCols = Math.max(EMP_COLUMNS.length, 6);

  EMP_COLUMNS.forEach((col, idx) => {
    sheet.getColumn(idx + 1).width = col.width;
  });

  const formatDayKeyUtc = (val) => {
    if (!val) return null;
    if (typeof val === 'string' && /^\d{4}-\d{2}-\d{2}/.test(val.trim())) {
      return val.trim().slice(0, 10);
    }
    const d = val instanceof Date ? val : new Date(val);
    if (Number.isNaN(d.getTime())) return null;
    return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
  };

  const formatLocalDayKey = (val) => {
    if (!val) return null;
    const d = val instanceof Date ? val : new Date(val);
    if (Number.isNaN(d.getTime())) return null;
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };

  const formatPaymentParticulars = (p) => {
    const method = cleanText(p.payment_method, '');
    const notes = cleanText(p.notes, '');
    const parts = [];
    if (method) parts.push(method);
    if (notes && notes.toLowerCase() !== method.toLowerCase()) parts.push(notes);
    return parts.length > 0 ? parts.join(' — ') : 'Payment';
  };

  // Build unified chronological ledger: Monthly Salary dated 1st of month, Salary Paid on payment_date
  const allEvents = [];
  for (const m of (employee.monthly_payroll || [])) {
    const earned = round2(m.earnedSalary || 0);
    const hasActivity = (m.workingDays || 0) > 0 || earned > 0;
    if (!hasActivity || !m.monthKey) continue;
    const dayKey = `${m.monthKey}-01`;
    const leaveNote = m.sanctionedLeaveDays > 0 ? ` · ${m.sanctionedLeaveDays} Paid Leave` : '';
    const [mYear, mMon] = String(m.monthKey).split('-').map(Number);
    const totalDaysInMonth = Number(
      m.daysInMonth ?? (mYear && mMon ? new Date(Date.UTC(mYear, mMon, 0)).getUTCDate() : 0)
    );
    const workedUnits = Number(m.present ?? 0) + 0.5 * Number(m.halfDay ?? 0);
    const dailyWage =
      m.dailyRate !== undefined && m.dailyRate !== null
        ? round2(m.dailyRate)
        : workedUnits > 0
          ? round2(Number(m.baseEarned ?? earned) / workedUnits)
          : 0;
    allEvents.push({
      dayKey,
      date: new Date(`${dayKey}T00:00:00.000Z`),
      tier: 1,
      isSalary: true,
      type: 'Monthly Salary',
      particulars: `${m.monthLabel || m.monthKey}${leaveNote}`,
      working_days: totalDaysInMonth,
      present: Number(m.present ?? 0),
      absent: Number(m.absent ?? 0),
      half_day: Number(m.halfDay ?? 0),
      daily_wage: dailyWage,
      overtime_hours: round2(m.overtimeHours ?? 0),
      overtime_earned: round2(m.overtimeEarned ?? 0),
      earned,
      paid: 0
    });
  }

  for (const p of (employee.salary_payments || [])) {
    const dayKey = formatDayKeyUtc(p.payment_date);
    if (!dayKey) continue;
    allEvents.push({
      dayKey,
      date: new Date(p.payment_date),
      tier: 2,
      isSalary: false,
      type: 'Salary Paid',
      particulars: formatPaymentParticulars(p),
      working_days: null,
      present: null,
      absent: null,
      half_day: null,
      daily_wage: null,
      overtime_hours: null,
      overtime_earned: null,
      earned: 0,
      paid: round2(p.amount_paid || 0)
    });
  }

  allEvents.sort((a, b) => {
    if (a.dayKey !== b.dayKey) return a.dayKey.localeCompare(b.dayKey);
    return a.tier - b.tier;
  });

  const startDayKey = formatLocalDayKey(startDate);
  const endDayKey = formatLocalDayKey(endDate);

  let openingBalance = 0;
  const visibleEvents = [];
  for (const ev of allEvents) {
    if (startDayKey && ev.dayKey < startDayKey) {
      openingBalance = round2(openingBalance + ev.earned - ev.paid);
      continue;
    }
    if (endDayKey && ev.dayKey > endDayKey) continue;
    visibleEvents.push(ev);
  }

  let running = openingBalance;
  const sums = {
    present: 0,
    absent: 0,
    half_day: 0,
    overtime_hours: 0,
    overtime_earned: 0,
    earned: 0,
    paid: 0
  };
  for (const ev of visibleEvents) {
    running = round2(running + ev.earned - ev.paid);
    ev.balance = running;
    if (ev.isSalary) {
      sums.present += ev.present;
      sums.absent += ev.absent;
      sums.half_day += ev.half_day;
      sums.overtime_hours = round2(sums.overtime_hours + ev.overtime_hours);
      sums.overtime_earned = round2(sums.overtime_earned + ev.overtime_earned);
    }
    sums.earned = round2(sums.earned + ev.earned);
    sums.paid = round2(sums.paid + ev.paid);
  }

  const employeeDetails = {
    name: cleanText(employee.name),
    address: [
      employee.role ? `Role: ${cleanText(employee.role)}` : null,
      employee.phone ? `Phone: ${cleanText(employee.phone)}` : null,
      `Base Salary: ₹${round2(employee.base_salary || 0).toLocaleString('en-IN')} / ${employee.salary_type || 'MONTHLY'}`
    ].filter(Boolean).join('  •  ')
  };

  const { summaryStartRow } = drawHeaderAndDetails(
    sheet, 'EMPLOYEE SALARY STATEMENT', company, 'Employee', employeeDetails, periodLabel || 'All Time', layoutCols, timezone, headerFields
  );

  const summaryCards = filterSummaryCards([
    { key: 'summary_base_salary', title: 'Base Salary', value: round2(employee.base_salary || 0), colorType: 'neutral' },
    { key: 'summary_total_earned', title: 'Total Earned', value: sums.earned, colorType: 'neutral' },
    { key: 'summary_total_paid', title: 'Total Paid', value: sums.paid, colorType: 'positive' },
    {
      key: 'summary_net_balance',
      title: running >= 0 ? 'Closing Due' : 'Advance Balance',
      value: Math.abs(running),
      colorType: running > 0 ? 'negative' : 'positive'
    }
  ], headerFields);
  const summaryEndRow = drawSummaryCards(sheet, summaryCards, layoutCols, summaryStartRow);

  let cursor = summaryEndRow !== null ? summaryEndRow + 2 : summaryStartRow;

  const CURRENCY_KEYS = new Set(['daily_wage', 'overtime_earned', 'earned', 'paid', 'balance']);
  const COUNT_KEYS = new Set(['working_days', 'present', 'absent', 'half_day', 'overtime_hours']);

  const headerRowNumber = cursor;
  const headerRow = sheet.getRow(headerRowNumber);
  EMP_COLUMNS.forEach((c, idx) => {
    headerRow.getCell(idx + 1).value = c.header;
  });
  cursor++;

  if (startDayKey && EMP_COLUMNS.some((c) => c.key === 'balance')) {
    const openRow = sheet.getRow(cursor);
    EMP_COLUMNS.forEach((col, idx) => {
      const cell = openRow.getCell(idx + 1);
      if (idx === 0) {
        cell.value = `Opening Balance Brought Forward (before ${formatExcelDate(startDate, timezone)})`;
      } else if (col.key === 'balance') {
        cell.value = openingBalance;
        cell.numFmt = CURRENCY_FORMAT;
        cell.alignment = { horizontal: 'right', vertical: 'middle' };
        cell.font = { size: 10, bold: true, color: { argb: openingBalance > 0 ? 'FF' + COLOR_OUTGOING : 'FF' + COLOR_INCOME } };
      } else {
        cell.value = '';
      }
    });
    const balIdx = EMP_COLUMNS.findIndex((c) => c.key === 'balance');
    if (balIdx > 1) {
      safeMergeRow(sheet, cursor, 1, balIdx);
    }
    openRow.eachCell({ includeEmpty: true }, (cell, colNumber) => {
      if (colNumber <= EMP_COLUMNS.length) {
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEFF6FF' } };
        if (!cell.font) cell.font = { name: FONT_NAME, bold: true, size: 10 };
      }
    });
    cursor++;
  }

  if (visibleEvents.length === 0) {
    const emptyRow = sheet.getRow(cursor);
    if (EMP_COLUMNS.length > 1) {
      safeMergeRow(sheet, cursor, 1, EMP_COLUMNS.length);
    }
    emptyRow.getCell(1).value = 'No salary or payment entries in this period';
    emptyRow.getCell(1).alignment = { horizontal: 'center' };
    emptyRow.getCell(1).font = { name: FONT_NAME, italic: true, color: { argb: 'FF6B7280' } };
    cursor++;
  } else {
    for (const ev of visibleEvents) {
      const valueByKey = {
        date: toExcelDate(ev.date, timezone),
        type: ev.type,
        particulars: ev.particulars,
        working_days: ev.working_days === null ? '—' : ev.working_days,
        present: ev.present === null ? '—' : ev.present,
        absent: ev.absent === null ? '—' : ev.absent,
        half_day: ev.half_day === null ? '—' : ev.half_day,
        daily_wage: ev.daily_wage === null ? '—' : ev.daily_wage,
        overtime_hours: ev.overtime_hours === null ? '—' : ev.overtime_hours,
        overtime_earned: ev.overtime_earned === null ? '—' : ev.overtime_earned,
        earned: ev.earned > 0 ? ev.earned : '—',
        paid: ev.paid > 0 ? ev.paid : '—',
        balance: ev.balance
      };

      const row = sheet.getRow(cursor);
      EMP_COLUMNS.forEach((col, idx) => {
        const cell = row.getCell(idx + 1);
        const val = valueByKey[col.key];
        cell.value = val;

        if (col.key === 'date') {
          cell.numFmt = DATE_FORMAT;
          cell.alignment = { horizontal: 'left', vertical: 'middle' };
        } else if (COUNT_KEYS.has(col.key)) {
          if (typeof val === 'number') {
            cell.alignment = { horizontal: 'right', vertical: 'middle' };
          } else {
            cell.alignment = { horizontal: 'center', vertical: 'middle' };
            cell.font = { size: 10, color: { argb: 'FF9CA3AF' } };
          }
        } else if (CURRENCY_KEYS.has(col.key)) {
          if (typeof val === 'number') {
            cell.numFmt = CURRENCY_FORMAT;
            cell.alignment = { horizontal: 'right', vertical: 'middle' };
            if (col.key === 'paid') {
              cell.font = { size: 10, bold: true, color: { argb: 'FF' + COLOR_INCOME } };
            } else if (col.key === 'balance') {
              cell.font = {
                size: 10,
                bold: true,
                color: { argb: val > 0 ? 'FF' + COLOR_OUTGOING : val < 0 ? 'FF' + COLOR_INCOME : 'FF111827' }
              };
            }
          } else {
            cell.alignment = { horizontal: 'center', vertical: 'middle' };
            cell.font = { size: 10, color: { argb: 'FF9CA3AF' } };
          }
        } else {
          cell.alignment = { horizontal: 'left', vertical: 'middle' };
        }
      });
      cursor++;
    }

    const totalByKey = {
      present: sums.present,
      absent: sums.absent,
      half_day: sums.half_day,
      overtime_hours: sums.overtime_hours,
      overtime_earned: sums.overtime_earned,
      earned: sums.earned,
      paid: sums.paid,
      balance: running
    };
    const totalRow = sheet.getRow(cursor);
    EMP_COLUMNS.forEach((col, idx) => {
      totalRow.getCell(idx + 1).value = col.key in totalByKey ? totalByKey[col.key] : '';
    });
    styleTotalRow(sheet, totalRow, EMP_COLUMNS, CURRENCY_KEYS);
    EMP_COLUMNS.forEach((col, idx) => {
      if (COUNT_KEYS.has(col.key)) {
        totalRow.getCell(idx + 1).alignment = { horizontal: 'right', vertical: 'middle' };
      }
    });
    cursor++;
  }

  const rowCount = cursor - headerRowNumber - 1;
  applyPremiumTableStyle(sheet, headerRowNumber, EMP_COLUMNS.length, rowCount);

  // Optional Salary History Timeline section (chronological ASC)
  const parsedHeaders = parseHeaderFields(headerFields);
  const showSalaryHistory = parsedHeaders === null || parsedHeaders.has('salary_history');
  const salaryTimelineAsc = [...(employee.salary_history || [])]
    .map((rev) => ({
      ...rev,
      dayKey: formatDayKeyUtc(rev.effective_date)
    }))
    .filter((rev) => Boolean(rev.dayKey))
    .sort((a, b) => {
      if (a.dayKey !== b.dayKey) return a.dayKey.localeCompare(b.dayKey);
      return new Date(a.created_at || 0).getTime() - new Date(b.created_at || 0).getTime();
    });

  if (showSalaryHistory && salaryTimelineAsc.length > 0) {
    cursor += 2;
    const HIST_COLS = [
      { header: 'Effective Date', key: 'effective_date' },
      { header: 'Salary Type', key: 'salary_type' },
      { header: 'Base Salary (₹)', key: 'base_salary' },
      { header: 'Monthly Equivalent (₹)', key: 'monthly_equivalent' },
      { header: 'Revision / Change', key: 'change' },
      { header: 'Reason / Notes', key: 'reason' }
    ];
    cursor = drawSectionHeader(sheet, cursor, `SALARY HISTORY TIMELINE (${salaryTimelineAsc.length})`, Math.max(HIST_COLS.length, EMP_COLUMNS.length));
    const histHeaderRowNumber = cursor;
    const histHeaderRow = sheet.getRow(histHeaderRowNumber);
    HIST_COLS.forEach((c, idx) => {
      histHeaderRow.getCell(idx + 1).value = c.header;
    });
    cursor++;

    salaryTimelineAsc.forEach((rev, idx) => {
      const prev = idx > 0 ? salaryTimelineAsc[idx - 1] : null;
      const isDaily = String(rev.salary_type || '').toUpperCase() === 'DAILY';
      const approxMonthly = isDaily
        ? Math.round(Number(rev.base_salary || 0) * 30)
        : round2(rev.base_salary || 0);
      let changeText = 'Initial Salary';
      let changeColor = 'FF6B7280';
      if (prev) {
        if (prev.salary_type !== rev.salary_type) {
          changeText = `Switched from ${prev.salary_type === 'DAILY' ? 'Daily' : 'Monthly'}`;
          changeColor = 'FF' + COLOR_INCOME;
        } else {
          const delta = round2(Number(rev.base_salary || 0) - Number(prev.base_salary || 0));
          if (delta === 0) {
            changeText = 'No Change';
          } else {
            const pct = Number(prev.base_salary || 0) > 0
              ? Math.round((delta / Number(prev.base_salary)) * 1000) / 10
              : null;
            changeText = `${delta > 0 ? '+' : '-'}₹${Math.abs(delta).toLocaleString('en-IN')}${pct !== null ? ` (${delta > 0 ? '+' : ''}${pct}%)` : ''}`;
            changeColor = delta > 0 ? 'FF' + COLOR_INCOME : 'FF' + COLOR_OUTGOING;
          }
        }
      }

      const row = sheet.getRow(cursor);
      const cDate = row.getCell(1);
      cDate.value = toExcelDate(rev.effective_date, timezone);
      cDate.numFmt = DATE_FORMAT;
      cDate.alignment = { horizontal: 'left', vertical: 'middle' };

      const cType = row.getCell(2);
      cType.value = isDaily ? 'Daily' : 'Monthly';
      cType.alignment = { horizontal: 'left', vertical: 'middle' };

      const cBase = row.getCell(3);
      cBase.value = round2(rev.base_salary || 0);
      cBase.numFmt = CURRENCY_FORMAT;
      cBase.alignment = { horizontal: 'right', vertical: 'middle' };
      cBase.font = { size: 10, bold: true };

      const cMonthly = row.getCell(4);
      cMonthly.value = approxMonthly;
      cMonthly.numFmt = CURRENCY_FORMAT;
      cMonthly.alignment = { horizontal: 'right', vertical: 'middle' };
      cMonthly.font = { size: 10, bold: true };

      const cChange = row.getCell(5);
      cChange.value = changeText;
      cChange.alignment = { horizontal: 'left', vertical: 'middle' };
      cChange.font = { size: 10, bold: true, color: { argb: changeColor } };

      const cReason = row.getCell(6);
      cReason.value = cleanText(rev.reason, '—');
      cReason.alignment = { horizontal: 'left', vertical: 'middle' };

      cursor++;
    });

    const histRowCount = cursor - histHeaderRowNumber - 1;
    // Style history table without overriding the primary ledger's autoFilter or frozen pane
    const hHeader = sheet.getRow(histHeaderRowNumber);
    hHeader.height = 24;
    for (let c = 1; c <= HIST_COLS.length; c++) {
      const cell = hHeader.getCell(c);
      cell.font = { name: FONT_NAME, bold: true, size: 10, color: { argb: 'FFFFFFFF' } };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLOR_PRIMARY } };
      cell.border = BORDER_THIN;
      cell.alignment = { horizontal: 'center', vertical: 'middle' };
    }
    for (let r = histHeaderRowNumber + 1; r <= histHeaderRowNumber + histRowCount; r++) {
      const row = sheet.getRow(r);
      row.height = 20;
      const bg = r % 2 === 0 ? 'FFF9F9F9' : 'FFFFFFFF';
      for (let c = 1; c <= HIST_COLS.length; c++) {
        const cell = row.getCell(c);
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: bg } };
        cell.border = BORDER_THIN;
        cell.font = { ...(cell.font || {}), name: FONT_NAME, size: 10 };
      }
    }
  }

  applyPremiumPageSetupAndFooter(sheet, layoutCols, cursor - 1, 'EMPLOYEE SALARY STATEMENT', timezone, headerRowNumber);

  return workbook;
}

function generateBankBookStatement({ company, entries, summary, periodLabel, timezone, columns: selectedColumns, headerFields }) {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'FactoryLedger';
  workbook.created = new Date();

  const sheet = workbook.addWorksheet('Bank Book');

  const ALL_BANK_COLUMNS = [
    { header: 'Date', key: 'date', width: 14 },
    { header: 'Type', key: 'type', width: 18 },
    { header: 'Reference / UTR', key: 'reference', width: 18 },
    { header: 'Party / Payee', key: 'party', width: 24 },
    { header: 'Description', key: 'description', width: 32 },
    { header: 'Mode', key: 'payment_method', width: 15 },
    { header: 'Debit / Out (₹)', key: 'debit', width: 18 },
    { header: 'Credit / In (₹)', key: 'credit', width: 18 },
    { header: 'Bank Balance (₹)', key: 'balance', width: 20 }
  ];

  const NUMERIC_KEYS = new Set(['debit', 'credit', 'balance']);
  const BANK_COLUMNS = selectActiveColumns(ALL_BANK_COLUMNS, selectedColumns);
  const layoutCols = BANK_COLUMNS.length;
  applyColumnWidths(sheet, BANK_COLUMNS);

  const { summaryStartRow } = drawHeaderAndDetails(
    sheet, 'BANK BOOK STATEMENT', company, null, null, periodLabel, layoutCols, timezone, headerFields
  );

  const openingBalance = round2(summary?.openingBalance || 0);
  const totalIn = round2(summary?.totalIn || 0);
  const totalOut = round2(summary?.totalOut || 0);
  const closingBalance = round2(summary?.closingBalance ?? (openingBalance + totalIn - totalOut));

  const summaryCards = filterSummaryCards([
    { key: 'summary_money_in', title: 'Total Money In', value: totalIn, colorType: 'positive' },
    { key: 'summary_money_out', title: 'Total Money Out', value: totalOut, colorType: 'negative' },
    { key: 'summary_closing_balance', title: 'Closing Bank Balance', value: closingBalance, colorType: closingBalance >= 0 ? 'positive' : 'negative' }
  ], headerFields);
  const summaryEndRow = drawSummaryCards(sheet, summaryCards, layoutCols, summaryStartRow);

  const headerRowNumber = summaryEndRow !== null ? summaryEndRow + 2 : summaryStartRow;
  const headerRow = sheet.getRow(headerRowNumber);
  BANK_COLUMNS.forEach((c, idx) => {
    headerRow.getCell(idx + 1).value = c.header;
  });

  let currentRawRow = headerRowNumber + 1;

  // Opening Balance Row
  const openingRowNumber = currentRawRow;
  const openingLabelIdx = findLabelColIndex(BANK_COLUMNS, ['description', 'party', 'reference', 'type', 'date'], NUMERIC_KEYS);
  const balanceColIdx = BANK_COLUMNS.findIndex((c) => c.key === 'balance');
  const openingRow = sheet.addRow(
    BANK_COLUMNS.map((col, idx) => {
      if (idx === openingLabelIdx) return 'Opening Bank Balance';
      if (col.key === 'balance') return openingBalance;
      if (col.key === 'debit' || col.key === 'credit') return null;
      return '';
    })
  );
  if (openingLabelIdx !== -1) {
    openingRow.getCell(openingLabelIdx + 1).font = { name: FONT_NAME, italic: true, bold: true, size: 10 };
  }
  if (balanceColIdx !== -1) {
    openingRow.getCell(balanceColIdx + 1).numFmt = CURRENCY_FORMAT;
    openingRow.getCell(balanceColIdx + 1).alignment = { horizontal: 'right', vertical: 'middle' };
  }
  currentRawRow++;

  if (entries.length === 0) {
    const emptyRow = sheet.addRow(['No bank transactions found for this period']);
    if (BANK_COLUMNS.length > 1) {
      sheet.mergeCells(`A${emptyRow.number}:${String.fromCharCode(64 + BANK_COLUMNS.length)}${emptyRow.number}`);
    }
    emptyRow.getCell(1).alignment = { horizontal: 'center' };
    emptyRow.getCell(1).font = { name: FONT_NAME, italic: true, color: { argb: 'FF6B7280' } };
    currentRawRow++;
  } else {
    for (const entry of entries) {
      const valueByKey = {
        date: toExcelDate(entry.date, timezone),
        type: cleanText(entry.type_label || entry.category),
        reference: cleanText(entry.reference),
        party: cleanText(entry.party),
        description: cleanText(entry.description),
        payment_method: cleanText(entry.payment_method),
        debit: entry.debit != null ? round2(entry.debit) : null,
        credit: entry.credit != null ? round2(entry.credit) : null,
        balance: round2(entry.balance || 0)
      };
      const row = sheet.addRow(BANK_COLUMNS.map((col) => valueByKey[col.key]));

      BANK_COLUMNS.forEach((col, idx) => {
        const cell = row.getCell(idx + 1);
        if (col.key === 'date') {
          cell.numFmt = DATE_FORMAT;
        } else if (col.key === 'payment_method') {
          cell.alignment = { horizontal: 'center', vertical: 'middle' };
        } else if (NUMERIC_KEYS.has(col.key)) {
          cell.numFmt = CURRENCY_FORMAT;
          cell.alignment = { horizontal: 'right', vertical: 'middle' };
          if (col.key === 'debit' && entry.debit) {
            cell.font = { size: 10, color: { argb: 'FF' + COLOR_OUTGOING } };
          } else if (col.key === 'credit' && entry.credit) {
            cell.font = { size: 10, color: { argb: 'FF' + COLOR_INCOME } };
          } else if (col.key === 'balance' && (entry.balance || 0) < 0) {
            cell.font = { size: 10, color: { argb: 'FF' + COLOR_OUTGOING } };
          }
        } else {
          cell.alignment = { horizontal: 'left', vertical: 'middle' };
        }
      });
      currentRawRow++;
    }

    const totalByKey = {
      debit: totalOut,
      credit: totalIn,
      balance: closingBalance
    };
    const totalRow = sheet.addRow(BANK_COLUMNS.map((col) => (col.key in totalByKey ? totalByKey[col.key] : '')));
    styleTotalRow(sheet, totalRow, BANK_COLUMNS, NUMERIC_KEYS);
    currentRawRow++;
  }

  const rowCount = currentRawRow - (headerRowNumber + 1);
  applyPremiumTableStyle(sheet, headerRowNumber, BANK_COLUMNS.length, rowCount);

  const refreshedOpeningRow = sheet.getRow(openingRowNumber);
  refreshedOpeningRow.eachCell({ includeEmpty: true }, (cell, colNumber) => {
    if (colNumber > BANK_COLUMNS.length) return;
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLOR_GREY_LIGHT } };
  });
  if (balanceColIdx !== -1) {
    refreshedOpeningRow.getCell(balanceColIdx + 1).font = {
      name: FONT_NAME, bold: true, size: 10,
      color: { argb: openingBalance < 0 ? 'FF' + COLOR_OUTGOING : 'FF' + COLOR_PRIMARY }
    };
  }

  applyPremiumPageSetupAndFooter(sheet, layoutCols, currentRawRow - 1, 'BANK BOOK STATEMENT', timezone, headerRowNumber);

  return workbook;
}

module.exports = {
  buildStatementRows,
  generateCustomerStatement,
  generateVendorStatement,
  generateLedgerStatement,
  generateSalesStatement,
  generatePurchasesStatement,
  generateEmployeeStatement,
  generateBankBookStatement
};
