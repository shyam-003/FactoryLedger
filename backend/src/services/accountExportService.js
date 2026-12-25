const ExcelJS = require('exceljs');
const { round2 } = require('../utils/amount');
const { formatDateOnlyYmd } = require('../utils/dateFilter');
const { toExcelDate } = require('../utils/exportDates');

const AMOUNT_FMT = '0.00';
const DATE_FMT = 'dd/mm/yyyy';

const BLACK = 'FF000000';
const RED = 'FFFF0000';
const MUTED = 'FF4B5563';

const THIN_BLACK = { style: 'thin', color: { argb: BLACK } };
const MEDIUM_BLACK = { style: 'medium', color: { argb: BLACK } };

const COLUMN_DEFS = {
  sr_no: { key: 'sr_no', header: 'Sr. No', width: 9, align: 'center' },
  date: { key: 'date', header: 'Date', width: 13, align: 'center' },
  mode: { key: 'mode', header: 'Mode of\npayment', width: 13, align: 'center', mergeHeaderRows: true },
  description: { key: 'description', header: 'Description', width: 32, align: 'left' },
  project: { key: 'project', header: 'Project', width: 18, align: 'left' },
  debit: { key: 'debit', header: 'Debit', width: 15, align: 'right', isNumeric: true },
  credit: { key: 'credit', header: 'Credit', width: 15, align: 'right', isNumeric: true },
  balance: { key: 'balance', header: 'Bal.', width: 15, align: 'right', isNumeric: true },
  remarks: { key: 'remarks', header: 'Remarks', width: 22, align: 'left' },
};

const DEFAULT_COLUMNS = ['sr_no', 'date', 'mode', 'description', 'project', 'debit', 'credit', 'balance', 'remarks'];

function resolveColumns(selectedColumns, omitBalancesAndTotals) {
  const base =
    Array.isArray(selectedColumns) && selectedColumns.length > 0
      ? selectedColumns.filter((k) => Boolean(COLUMN_DEFS[k]))
      : DEFAULT_COLUMNS;
  const filtered = omitBalancesAndTotals ? base.filter((k) => k !== 'balance') : base;
  return (filtered.length > 0 ? filtered : DEFAULT_COLUMNS.filter((k) => !omitBalancesAndTotals || k !== 'balance'))
    .map((k) => COLUMN_DEFS[k]);
}

function getColumnIndex(cols, key) {
  const idx = cols.findIndex((c) => c.key === key);
  return idx >= 0 ? idx + 1 : null;
}

/**
 * Generates the Accounts profile Excel workbook in the exact company Expense Sheet layout:
 * - Row 1: Centered bold underlined Company Name (uppercase)
 * - Row 2: Centered bold underlined "EXPENSE SHEET OF <Account Name>"
 * - Row 3: Centered Period label (exact selected dates / All Time)
 * - Row 4: Column headers (Sr. No, Date, Mode of payment, Description, Project, Debit, Credit, Bal., Remarks)
 * - Row 5: Totals row directly inside the header block (Debit total, Credit total, Bal.) when not mode-filtered
 * - Row 6: Bold red "Carry forward" row (when opening balance carries forward)
 * - Data rows: Entries in requested sort order with crisp black grid borders and 0.00 number formatting
 */
async function buildAccountExpenseSheetWorkbook({
  companyName = 'FactoryLedger',
  accountName = 'Account',
  periodLabel = 'All Time',
  entries = [],
  summary = null,
  selectedColumns = null,
  omitBalancesAndTotals = false,
  hasSubFilter = false,
  isFilteredPeriod = false,
}) {
  const cols = resolveColumns(selectedColumns, omitBalancesAndTotals);
  const colCount = cols.length;

  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'FactoryLedger';
  workbook.created = new Date();

  const sheet = workbook.addWorksheet('Expense Sheet', {
    views: [{ state: 'frozen', ySplit: omitBalancesAndTotals ? 4 : 5 }],
  });

  sheet.columns = cols.map((c) => ({ width: c.width }));

  // Row 1: Company Name (centered, bold, underlined, uppercase)
  const r1 = sheet.addRow([String(companyName || 'FactoryLedger').trim().toUpperCase()]);
  if (colCount > 1) sheet.mergeCells(1, 1, 1, colCount);
  r1.height = 24;
  const c1 = r1.getCell(1);
  c1.font = { name: 'Arial', size: 13, bold: true, underline: true, color: { argb: BLACK } };
  c1.alignment = { horizontal: 'center', vertical: 'middle' };

  // Row 2: EXPENSE SHEET OF <Account Name> (centered, bold, underlined)
  const r2 = sheet.addRow([`EXPENSE SHEET OF ${String(accountName || 'Account').trim()}`]);
  if (colCount > 1) sheet.mergeCells(2, 1, 2, colCount);
  r2.height = 22;
  const c2 = r2.getCell(1);
  c2.font = { name: 'Arial', size: 12, bold: true, underline: true, color: { argb: BLACK } };
  c2.alignment = { horizontal: 'center', vertical: 'middle' };

  // Row 3: Exact period label (centered, subtle)
  const r3 = sheet.addRow([periodLabel ? `Period: ${periodLabel}` : '']);
  if (colCount > 1) sheet.mergeCells(3, 1, 3, colCount);
  r3.height = 18;
  const c3 = r3.getCell(1);
  c3.font = { name: 'Arial', size: 9.5, italic: true, color: { argb: MUTED } };
  c3.alignment = { horizontal: 'center', vertical: 'middle' };

  // Row 4: Column headers
  const r4 = sheet.addRow(cols.map((c) => c.header));
  r4.height = 22;
  cols.forEach((col, i) => {
    const cell = r4.getCell(i + 1);
    cell.font = { name: 'Arial', size: 10.5, bold: true, color: { argb: BLACK } };
    cell.alignment = {
      horizontal: col.key === 'sr_no' || col.key === 'date' || col.key === 'mode' ? 'center' : 'left',
      vertical: 'middle',
      wrapText: true,
    };
    cell.border = {
      top: MEDIUM_BLACK,
      left: THIN_BLACK,
      right: THIN_BLACK,
      bottom: omitBalancesAndTotals ? MEDIUM_BLACK : THIN_BLACK,
    };
  });

  // Row 5: Summary totals row inside the header block (unless mode-filtered)
  if (!omitBalancesAndTotals) {
    const totalDebit =
      summary?.totalDebit != null
        ? round2(summary.totalDebit)
        : round2(entries.reduce((s, e) => s + Number(e.debit || 0), 0));
    const totalCredit =
      summary?.totalCredit != null
        ? round2(summary.totalCredit)
        : round2(entries.reduce((s, e) => s + Number(e.credit || 0), 0));
    const finalBalance = hasSubFilter
      ? round2(summary?.netChange ?? (totalCredit - totalDebit))
      : round2(summary?.closingBalance ?? ((summary?.openingBalance || 0) + totalCredit - totalDebit));

    const r5Values = cols.map((col) => {
      if (col.key === 'debit') return totalDebit;
      if (col.key === 'credit') return totalCredit;
      if (col.key === 'balance') return finalBalance;
      return '';
    });
    const r5 = sheet.addRow(r5Values);
    r5.height = 21;

    cols.forEach((col, i) => {
      const colIdx = i + 1;
      const cell = r5.getCell(colIdx);
      if (col.mergeHeaderRows) {
        // Merge "Mode of payment" cleanly across rows 4 and 5 like the reference sheet
        sheet.mergeCells(4, colIdx, 5, colIdx);
        r4.getCell(colIdx).alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
      }
      cell.font = {
        name: 'Arial',
        size: 10.5,
        bold: col.key === 'debit' || col.key === 'credit',
        color: { argb: BLACK },
      };
      if (col.isNumeric) {
        cell.numFmt = AMOUNT_FMT;
        cell.alignment = { horizontal: 'right', vertical: 'middle' };
      } else {
        cell.alignment = { horizontal: col.align || 'left', vertical: 'middle' };
      }
      cell.border = {
        top: col.mergeHeaderRows ? MEDIUM_BLACK : THIN_BLACK,
        left: THIN_BLACK,
        right: THIN_BLACK,
        bottom: MEDIUM_BLACK,
      };
    });
  }

  // Row 6: Bold red "Carry forward" row when opening balance is non-zero or a date filter is active
  const openingBalance = round2(summary?.openingBalance || 0);
  const showCarryForward =
    !omitBalancesAndTotals &&
    !hasSubFilter &&
    (openingBalance !== 0 || isFilteredPeriod);

  if (showCarryForward) {
    const cfValues = cols.map((col) => {
      if (col.key === 'description') return 'Carry forward';
      if (col.key === 'credit' && openingBalance > 0) return openingBalance;
      if (col.key === 'debit' && openingBalance < 0) return Math.abs(openingBalance);
      if (col.key === 'balance') return openingBalance;
      return '';
    });
    const cfRow = sheet.addRow(cfValues);
    cfRow.height = 20;

    cols.forEach((col, i) => {
      const cell = cfRow.getCell(i + 1);
      const isRedHighlight =
        col.key === 'description' ||
        (col.key === 'credit' && openingBalance > 0) ||
        (col.key === 'debit' && openingBalance < 0);
      cell.font = {
        name: 'Arial',
        size: 10.5,
        bold: isRedHighlight,
        color: { argb: isRedHighlight ? RED : BLACK },
      };
      if (col.isNumeric) {
        cell.numFmt = AMOUNT_FMT;
        cell.alignment = { horizontal: 'right', vertical: 'middle' };
      } else {
        cell.alignment = { horizontal: col.align || 'left', vertical: 'middle' };
      }
      cell.border = {
        top: THIN_BLACK,
        left: THIN_BLACK,
        right: THIN_BLACK,
        bottom: THIN_BLACK,
      };
    });
  }

  // Data rows
  entries.forEach((entry, idx) => {
    const ymd = formatDateOnlyYmd(entry.date);
    const excelDate = ymd ? toExcelDate(ymd) : '';
    const rowValues = cols.map((col) => {
      switch (col.key) {
        case 'sr_no':
          return entry.sr_no ?? idx + 1;
        case 'date':
          return excelDate;
        case 'mode':
          return entry.mode || '';
        case 'description':
          return entry.description || '';
        case 'project':
          return entry.project || '';
        case 'debit':
          return entry.debit != null ? round2(entry.debit) : '';
        case 'credit':
          return entry.credit != null ? round2(entry.credit) : '';
        case 'balance':
          return entry.balance != null ? round2(entry.balance) : '';
        case 'remarks':
          return entry.remarks || '';
        default:
          return '';
      }
    });

    const row = sheet.addRow(rowValues);
    row.height = 19;

    cols.forEach((col, i) => {
      const cell = row.getCell(i + 1);
      cell.font = { name: 'Arial', size: 10, color: { argb: BLACK } };
      if (col.key === 'date' && excelDate instanceof Date) {
        cell.numFmt = DATE_FMT;
        cell.alignment = { horizontal: 'center', vertical: 'middle' };
      } else if (col.isNumeric) {
        if (cell.value !== '') {
          cell.numFmt = AMOUNT_FMT;
        }
        cell.alignment = { horizontal: 'right', vertical: 'middle' };
      } else {
        cell.alignment = {
          horizontal: col.align || 'left',
          vertical: 'middle',
          wrapText: col.key === 'description' || col.key === 'remarks',
        };
      }
      cell.border = {
        top: THIN_BLACK,
        left: THIN_BLACK,
        right: THIN_BLACK,
        bottom: THIN_BLACK,
      };
    });
  });

  // Ensure crisp outer right border on last column and clean print page setup
  const lastRowNum = sheet.rowCount;
  const modeCol = getColumnIndex(cols, 'mode');
  if (modeCol && !omitBalancesAndTotals) {
    // Re-confirm medium bottom border on merged Mode of payment cell
    sheet.getRow(5).getCell(modeCol).border = {
      left: THIN_BLACK,
      right: THIN_BLACK,
      bottom: MEDIUM_BLACK,
    };
  }
  if (lastRowNum >= 4) {
    sheet.pageSetup = {
      orientation: 'landscape',
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
      printTitlesRow: omitBalancesAndTotals ? '1:4' : '1:5',
    };
  }

  return workbook;
}

module.exports = {
  buildAccountExpenseSheetWorkbook,
  DEFAULT_COLUMNS,
};
