const ExcelJS = require('exceljs');
const { toExcelDate, formatExcelDateTime, buildPeriodLabel } = require('../utils/exportDates');

const AMOUNT_FMT = '#,##0.00';
const DATE_FMT = 'dd/mm/yyyy';

const HEADER_FILL = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1F2937' } };
const HEADER_FONT = { bold: true, color: { argb: 'FFFFFFFF' }, size: 10 };
const SECTION_FILL = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF3F4F6' } };
const SECTION_FONT = { bold: true, color: { argb: 'FF111827' }, size: 11 };
const TOTAL_FILL = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE5E7EB' } };
const TOTAL_FONT = { bold: true, color: { argb: 'FF111827' }, size: 10 };
const THIN_BORDER = {
  top: { style: 'thin', color: { argb: 'FFD1D5DB' } },
  left: { style: 'thin', color: { argb: 'FFD1D5DB' } },
  bottom: { style: 'thin', color: { argb: 'FFD1D5DB' } },
  right: { style: 'thin', color: { argb: 'FFD1D5DB' } },
};

function styleHeaderRow(row) {
  row.height = 22;
  row.eachCell((cell) => {
    cell.fill = HEADER_FILL;
    cell.font = HEADER_FONT;
    cell.alignment = { vertical: 'middle', horizontal: cell.alignment?.horizontal || 'left', wrapText: true };
    cell.border = THIN_BORDER;
  });
}

function styleTotalRow(row, amountCols = []) {
  row.height = 21;
  row.eachCell((cell, colNumber) => {
    cell.fill = TOTAL_FILL;
    cell.font = TOTAL_FONT;
    cell.border = THIN_BORDER;
    if (amountCols.includes(colNumber)) {
      cell.numFmt = AMOUNT_FMT;
      cell.alignment = { vertical: 'middle', horizontal: 'right' };
    }
  });
}

function addTitleBlock(sheet, title, summary, periodLabel, generatedOn, colSpan) {
  const companyName = summary.company?.name || 'FactoryLedger';
  const gstin = summary.company?.gst_number || 'Not Set';
  const state = summary.company?.state || '—';

  const r1 = sheet.addRow([`${companyName} — ${title}`]);
  sheet.mergeCells(r1.number, 1, r1.number, colSpan);
  r1.getCell(1).font = { bold: true, size: 14, color: { argb: 'FF111827' } };
  r1.height = 24;

  const r2 = sheet.addRow([`GSTIN: ${gstin}   |   State: ${state}   |   Period: ${periodLabel}`]);
  sheet.mergeCells(r2.number, 1, r2.number, colSpan);
  r2.getCell(1).font = { size: 10, color: { argb: 'FF4B5563' } };

  const r3 = sheet.addRow([`Generated On: ${generatedOn}`]);
  sheet.mergeCells(r3.number, 1, r3.number, colSpan);
  r3.getCell(1).font = { italic: true, size: 9, color: { argb: 'FF6B7280' } };

  sheet.addRow([]);
}

function addSectionHeader(sheet, text, colSpan) {
  const row = sheet.addRow([text]);
  sheet.mergeCells(row.number, 1, row.number, colSpan);
  row.height = 22;
  row.getCell(1).fill = SECTION_FILL;
  row.getCell(1).font = SECTION_FONT;
  row.getCell(1).alignment = { vertical: 'middle', horizontal: 'left' };
  return row;
}

function buildSummarySheet(workbook, summary, periodLabel, generatedOn) {
  const sheet = workbook.addWorksheet('Summary (GSTR-3B)');
  sheet.columns = [
    { width: 22 },
    { width: 16 },
    { width: 16 },
    { width: 18 },
    { width: 16 },
    { width: 16 },
    { width: 16 },
    { width: 16 },
    { width: 18 },
  ];

  addTitleBlock(sheet, 'GST Summary Report (GSTR-3B View)', summary, periodLabel, generatedOn, 9);

  // 1. Head-Wise Liability & Rule 88A Set-Off
  addSectionHeader(sheet, '1. Head-Wise GST Liability & ITC Set-Off (Rule 88A)', 6);
  const setOffHeader = sheet.addRow([
    'Tax Head',
    'Output GST (₹)',
    'Input ITC (₹)',
    'ITC Utilized (₹)',
    'Cash Payable (₹)',
    'ITC Carry-Forward (₹)',
  ]);
  styleHeaderRow(setOffHeader);

  const { output, input, setOff } = summary;
  const u = setOff.utilization;
  const headRows = [
    ['IGST', output.igst, input.igst, u.igst_on_igst + u.cgst_on_igst + u.sgst_on_igst, setOff.cash_payable.igst, setOff.carry_forward_itc.igst],
    ['CGST', output.cgst, input.cgst, u.igst_on_cgst + u.cgst_on_cgst, setOff.cash_payable.cgst, setOff.carry_forward_itc.cgst],
    ['SGST', output.sgst, input.sgst, u.igst_on_sgst + u.sgst_on_sgst, setOff.cash_payable.sgst, setOff.carry_forward_itc.sgst],
  ];

  for (const vals of headRows) {
    const row = sheet.addRow(vals);
    row.eachCell((cell, col) => {
      cell.border = THIN_BORDER;
      if (col >= 2) {
        cell.numFmt = AMOUNT_FMT;
        cell.alignment = { horizontal: 'right' };
      } else {
        cell.font = { bold: true };
      }
    });
  }

  const setOffTotal = sheet.addRow([
    'TOTAL',
    output.total_gst,
    input.total_gst,
    u.total_itc_utilized,
    setOff.cash_payable.total,
    setOff.carry_forward_itc.total,
  ]);
  styleTotalRow(setOffTotal, [2, 3, 4, 5, 6]);

  sheet.addRow([]);

  // 2. Sales Tax-Rate Slabs
  addSectionHeader(sheet, '2. Sales Tax-Rate Slab Summary (Net of Credit Notes)', 9);
  const salesSlabHeader = sheet.addRow([
    'GST Slab',
    'Invoices',
    'Credit Notes',
    'Net Taxable (₹)',
    'CGST (₹)',
    'SGST (₹)',
    'IGST (₹)',
    'Total GST (₹)',
    'Net Value (₹)',
  ]);
  styleHeaderRow(salesSlabHeader);

  for (const slab of summary.slabs?.sales || []) {
    const row = sheet.addRow([
      slab.rate === 0 ? '0% (Exempt/Nil)' : `${slab.rate}%`,
      slab.invoice_count,
      slab.note_count,
      slab.taxable_amount,
      slab.cgst,
      slab.sgst,
      slab.igst,
      slab.total_gst,
      slab.total_amount,
    ]);
    row.eachCell((cell, col) => {
      cell.border = THIN_BORDER;
      if (col >= 4) {
        cell.numFmt = AMOUNT_FMT;
        cell.alignment = { horizontal: 'right' };
      } else if (col >= 2) {
        cell.alignment = { horizontal: 'right' };
      }
    });
  }

  const salesSlabTotal = sheet.addRow([
    'TOTAL',
    output.invoice_count,
    output.credit_note_count,
    output.net_taxable,
    output.cgst,
    output.sgst,
    output.igst,
    output.total_gst,
    output.total_value,
  ]);
  styleTotalRow(salesSlabTotal, [4, 5, 6, 7, 8, 9]);

  sheet.addRow([]);

  // 3. Purchase Tax-Rate Slabs
  addSectionHeader(sheet, '3. Purchase Tax-Rate Slab Summary (Net of Debit/Credit Notes)', 9);
  const purchSlabHeader = sheet.addRow([
    'GST Slab',
    'Bills',
    'Notes',
    'Net Taxable (₹)',
    'CGST (₹)',
    'SGST (₹)',
    'IGST (₹)',
    'Total ITC (₹)',
    'Net Value (₹)',
  ]);
  styleHeaderRow(purchSlabHeader);

  for (const slab of summary.slabs?.purchases || []) {
    const row = sheet.addRow([
      slab.rate === 0 ? '0% (Exempt/Nil)' : `${slab.rate}%`,
      slab.invoice_count,
      slab.note_count,
      slab.taxable_amount,
      slab.cgst,
      slab.sgst,
      slab.igst,
      slab.total_gst,
      slab.total_amount,
    ]);
    row.eachCell((cell, col) => {
      cell.border = THIN_BORDER;
      if (col >= 4) {
        cell.numFmt = AMOUNT_FMT;
        cell.alignment = { horizontal: 'right' };
      } else if (col >= 2) {
        cell.alignment = { horizontal: 'right' };
      }
    });
  }

  const purchSlabTotal = sheet.addRow([
    'TOTAL',
    input.invoice_count,
    input.note_count,
    input.net_taxable,
    input.cgst,
    input.sgst,
    input.igst,
    input.total_gst,
    input.total_value,
  ]);
  styleTotalRow(purchSlabTotal, [4, 5, 6, 7, 8, 9]);

  // 4. Pre-Filing Warnings (if any)
  if (summary.warnings?.length > 0) {
    sheet.addRow([]);
    addSectionHeader(sheet, `4. Pre-Filing Data Checks (${summary.warnings.length} items to review)`, 9);
    const warnHeader = sheet.addRow(['Severity', 'Section', 'Party', 'Invoice / Note #', 'Issue Details']);
    sheet.mergeCells(warnHeader.number, 5, warnHeader.number, 9);
    styleHeaderRow(warnHeader);

    for (const w of summary.warnings) {
      const row = sheet.addRow([
        w.severity.toUpperCase(),
        w.side,
        w.party_name || '—',
        w.invoice_number || '—',
        w.message,
      ]);
      sheet.mergeCells(row.number, 5, row.number, 9);
      row.eachCell((cell) => {
        cell.border = THIN_BORDER;
      });
    }
  }
}

function buildSalesRegisterSheet(workbook, sheetName, title, rows, summary, periodLabel, generatedOn, timeZone, includeGstin) {
  const sheet = workbook.addWorksheet(sheetName);
  const cols = includeGstin
    ? [
        { header: 'Date', width: 13 },
        { header: 'Invoice No', width: 16 },
        { header: 'Client GSTIN', width: 19 },
        { header: 'Client Name', width: 22 },
        { header: 'Company Name', width: 22 },
        { header: 'Description', width: 28 },
        { header: 'Rate (%)', width: 10 },
        { header: 'Taxable (₹)', width: 15 },
        { header: 'CGST (₹)', width: 14 },
        { header: 'SGST (₹)', width: 14 },
        { header: 'IGST (₹)', width: 14 },
        { header: 'Total GST (₹)', width: 15 },
        { header: 'Transport (₹)', width: 14 },
        { header: 'Round Off (₹)', width: 13 },
        { header: 'Invoice Total (₹)', width: 16 },
      ]
    : [
        { header: 'Date', width: 13 },
        { header: 'Invoice No', width: 16 },
        { header: 'Client Name', width: 22 },
        { header: 'Company Name', width: 22 },
        { header: 'Description', width: 28 },
        { header: 'Rate (%)', width: 10 },
        { header: 'Taxable (₹)', width: 15 },
        { header: 'CGST (₹)', width: 14 },
        { header: 'SGST (₹)', width: 14 },
        { header: 'IGST (₹)', width: 14 },
        { header: 'Total GST (₹)', width: 15 },
        { header: 'Transport (₹)', width: 14 },
        { header: 'Round Off (₹)', width: 13 },
        { header: 'Invoice Total (₹)', width: 16 },
      ];

  sheet.columns = cols.map((c) => ({ width: c.width }));
  addTitleBlock(sheet, title, summary, periodLabel, generatedOn, cols.length);

  const headerRow = sheet.addRow(cols.map((c) => c.header));
  styleHeaderRow(headerRow);
  sheet.views = [{ state: 'frozen', ySplit: headerRow.number }];

  const firstAmtCol = includeGstin ? 8 : 7;
  const amountCols = [];
  for (let c = firstAmtCol; c <= cols.length; c += 1) amountCols.push(c);

  const sums = { taxable: 0, cgst: 0, sgst: 0, igst: 0, gst: 0, transport: 0, roundOff: 0, total: 0 };

  for (const r of rows) {
    sums.taxable += r.taxable_amount;
    sums.cgst += r.cgst;
    sums.sgst += r.sgst;
    sums.igst += r.igst;
    sums.gst += r.total_gst;
    sums.transport += r.transport_amount;
    sums.roundOff += r.round_off;
    sums.total += r.total_amount;

    const values = includeGstin
      ? [
          r.date ? toExcelDate(r.date, timeZone) : '',
          r.invoice_number || '',
          r.gst_number || '',
          r.party_name,
          r.party_company_name || '',
          r.description || '',
          r.rate,
          r.taxable_amount,
          r.cgst,
          r.sgst,
          r.igst,
          r.total_gst,
          r.transport_amount,
          r.round_off,
          r.total_amount,
        ]
      : [
          r.date ? toExcelDate(r.date, timeZone) : '',
          r.invoice_number || '',
          r.party_name,
          r.party_company_name || '',
          r.description || '',
          r.rate,
          r.taxable_amount,
          r.cgst,
          r.sgst,
          r.igst,
          r.total_gst,
          r.transport_amount,
          r.round_off,
          r.total_amount,
        ];

    const row = sheet.addRow(values);
    row.eachCell((cell, col) => {
      cell.border = THIN_BORDER;
      if (col === 1 && cell.value instanceof Date) {
        cell.numFmt = DATE_FMT;
      } else if (amountCols.includes(col)) {
        cell.numFmt = AMOUNT_FMT;
        cell.alignment = { horizontal: 'right' };
      } else if (col === firstAmtCol - 1) {
        cell.alignment = { horizontal: 'right' };
      }
    });
  }

  const labelPad = includeGstin ? ['TOTAL', `${rows.length} invoices`, '', '', '', '', ''] : ['TOTAL', `${rows.length} invoices`, '', '', '', ''];
  const totalRow = sheet.addRow([
    ...labelPad,
    sums.taxable,
    sums.cgst,
    sums.sgst,
    sums.igst,
    sums.gst,
    sums.transport,
    sums.roundOff,
    sums.total,
  ]);
  styleTotalRow(totalRow, amountCols);
}

function buildNotesSheet(workbook, rows, summary, periodLabel, generatedOn, timeZone) {
  const sheet = workbook.addWorksheet('Credit & Debit Notes');
  const cols = [
    { header: 'Date', width: 13 },
    { header: 'Side', width: 12 },
    { header: 'Note Type', width: 15 },
    { header: 'Note No', width: 16 },
    { header: 'Party GSTIN', width: 19 },
    { header: 'Party Name', width: 22 },
    { header: 'Description', width: 28 },
    { header: 'Rate (%)', width: 10 },
    { header: 'Taxable (₹)', width: 15 },
    { header: 'CGST (₹)', width: 14 },
    { header: 'SGST (₹)', width: 14 },
    { header: 'IGST (₹)', width: 14 },
    { header: 'Total GST (₹)', width: 15 },
    { header: 'Note Total (₹)', width: 16 },
  ];

  sheet.columns = cols.map((c) => ({ width: c.width }));
  addTitleBlock(sheet, 'Credit & Debit Notes Register (CDNR)', summary, periodLabel, generatedOn, cols.length);

  const headerRow = sheet.addRow(cols.map((c) => c.header));
  styleHeaderRow(headerRow);
  sheet.views = [{ state: 'frozen', ySplit: headerRow.number }];

  const amountCols = [9, 10, 11, 12, 13, 14];
  for (const r of rows) {
    const row = sheet.addRow([
      r.date ? toExcelDate(r.date, timeZone) : '',
      r.side,
      r.document_type,
      r.invoice_number || '',
      r.gst_number || '',
      r.party_name,
      r.description || '',
      r.rate,
      r.taxable_amount,
      r.cgst,
      r.sgst,
      r.igst,
      r.total_gst,
      r.total_amount,
    ]);
    row.eachCell((cell, col) => {
      cell.border = THIN_BORDER;
      cell.font = { color: { argb: 'FF1D4ED8' } };
      if (col === 1 && cell.value instanceof Date) cell.numFmt = DATE_FMT;
      else if (amountCols.includes(col)) {
        cell.numFmt = AMOUNT_FMT;
        cell.alignment = { horizontal: 'right' };
      } else if (col === 8) {
        cell.alignment = { horizontal: 'right' };
      }
    });
  }

  const salesNotes = summary.registerTotals?.sales_notes || { count: 0, taxable_amount: 0, cgst: 0, sgst: 0, igst: 0, total_gst: 0, total_amount: 0 };
  const purchNotes = summary.registerTotals?.purchase_notes || { count: 0, taxable_amount: 0, cgst: 0, sgst: 0, igst: 0, total_gst: 0, total_amount: 0 };

  const sRow = sheet.addRow([
    'TOTAL',
    'SALES',
    `${salesNotes.count} CN`,
    '', '', '', '', '',
    salesNotes.taxable_amount,
    salesNotes.cgst,
    salesNotes.sgst,
    salesNotes.igst,
    salesNotes.total_gst,
    salesNotes.total_amount,
  ]);
  styleTotalRow(sRow, amountCols);

  const pRow = sheet.addRow([
    'TOTAL',
    'PURCHASES',
    `${purchNotes.count} DN/CN`,
    '', '', '', '', '',
    purchNotes.taxable_amount,
    purchNotes.cgst,
    purchNotes.sgst,
    purchNotes.igst,
    purchNotes.total_gst,
    purchNotes.total_amount,
  ]);
  styleTotalRow(pRow, amountCols);
}

function buildPurchasesSheet(workbook, rows, summary, periodLabel, generatedOn, timeZone) {
  const sheet = workbook.addWorksheet('Purchases (ITC - 2B)');
  const cols = [
    { header: 'Date', width: 13 },
    { header: 'Bill / Invoice No', width: 17 },
    { header: 'Vendor GSTIN', width: 19 },
    { header: 'GSTIN Status', width: 14 },
    { header: 'Vendor Name', width: 22 },
    { header: 'Company Name', width: 22 },
    { header: 'Category', width: 16 },
    { header: 'Description', width: 26 },
    { header: 'Rate (%)', width: 10 },
    { header: 'Taxable (₹)', width: 15 },
    { header: 'CGST (₹)', width: 14 },
    { header: 'SGST (₹)', width: 14 },
    { header: 'IGST (₹)', width: 14 },
    { header: 'Total ITC (₹)', width: 15 },
    { header: 'Transport (₹)', width: 14 },
    { header: 'Round Off (₹)', width: 13 },
    { header: 'Bill Total (₹)', width: 16 },
  ];

  sheet.columns = cols.map((c) => ({ width: c.width }));
  addTitleBlock(sheet, 'Purchase Register (Input Tax Credit / GSTR-2B Reconciliation)', summary, periodLabel, generatedOn, cols.length);

  const headerRow = sheet.addRow(cols.map((c) => c.header));
  styleHeaderRow(headerRow);
  sheet.views = [{ state: 'frozen', ySplit: headerRow.number }];

  const amountCols = [10, 11, 12, 13, 14, 15, 16, 17];
  const sums = { taxable: 0, cgst: 0, sgst: 0, igst: 0, gst: 0, transport: 0, roundOff: 0, total: 0 };

  for (const r of rows) {
    sums.taxable += r.taxable_amount;
    sums.cgst += r.cgst;
    sums.sgst += r.sgst;
    sums.igst += r.igst;
    sums.gst += r.total_gst;
    sums.transport += r.transport_amount;
    sums.roundOff += r.round_off;
    sums.total += r.total_amount;

    const gstinStatus = !r.gst_number
      ? 'Missing'
      : r.gst_valid
        ? 'Valid'
        : 'Invalid';

    const row = sheet.addRow([
      r.date ? toExcelDate(r.date, timeZone) : '',
      r.invoice_number || '',
      r.gst_number || '',
      gstinStatus,
      r.party_name,
      r.party_company_name || '',
      r.category || '',
      r.description || '',
      r.rate,
      r.taxable_amount,
      r.cgst,
      r.sgst,
      r.igst,
      r.total_gst,
      r.transport_amount,
      r.round_off,
      r.total_amount,
    ]);
    row.eachCell((cell, col) => {
      cell.border = THIN_BORDER;
      if (col === 1 && cell.value instanceof Date) cell.numFmt = DATE_FMT;
      else if (amountCols.includes(col)) {
        cell.numFmt = AMOUNT_FMT;
        cell.alignment = { horizontal: 'right' };
      } else if (col === 9) {
        cell.alignment = { horizontal: 'right' };
      }
    });
  }

  const totalRow = sheet.addRow([
    'TOTAL',
    `${rows.length} bills`,
    '', '', '', '', '', '', '',
    sums.taxable,
    sums.cgst,
    sums.sgst,
    sums.igst,
    sums.gst,
    sums.transport,
    sums.roundOff,
    sums.total,
  ]);
  styleTotalRow(totalRow, amountCols);
}

/**
 * Generates a 5-sheet CA-ready Excel workbook from a buildGstSummary() payload.
 */
async function buildGstWorkbook(summary, { timeZone = null } = {}) {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'FactoryLedger';
  workbook.created = new Date();

  const period = summary.period || {};
  const periodLabel = buildPeriodLabel(period.mode, period.startDate, period.endDate, timeZone);
  const generatedOn = formatExcelDateTime(new Date(), timeZone);

  buildSummarySheet(workbook, summary, periodLabel, generatedOn);
  buildSalesRegisterSheet(
    workbook,
    'B2B Sales (GSTR-1)',
    'B2B Sales Register (Clients with GSTIN — GSTR-1)',
    summary.registers?.b2b_sales || [],
    summary,
    periodLabel,
    generatedOn,
    timeZone,
    true
  );
  buildSalesRegisterSheet(
    workbook,
    'B2C Sales',
    'B2C Sales Register (Unregistered Clients)',
    summary.registers?.b2c_sales || [],
    summary,
    periodLabel,
    generatedOn,
    timeZone,
    false
  );
  buildNotesSheet(workbook, summary.registers?.notes || [], summary, periodLabel, generatedOn, timeZone);
  buildPurchasesSheet(workbook, summary.registers?.purchases || [], summary, periodLabel, generatedOn, timeZone);

  return workbook;
}

module.exports = {
  buildGstWorkbook,
};
