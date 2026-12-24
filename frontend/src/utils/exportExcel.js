import * as XLSX from 'xlsx';
import { saveAs } from 'file-saver';
import { format } from 'date-fns';
import { buildReportFilename, resolveFilterToExactPeriodLabel } from './reportFilename';

const EXCEL_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet;charset=UTF-8';
const EXCEL_EXTENSION = '.xlsx';

// Helper to auto-fit columns across header + data rows
const autoFitColumns = (worksheet, data) => {
  const keys = Object.keys(data[0] || {});
  const colWidths = keys.map((key) =>
    Math.max(
      key.toString().length,
      ...data.map((row) => (row[key] !== undefined && row[key] !== null ? row[key].toString().length : 0))
    )
  );

  worksheet['!cols'] = colWidths.map((w) => ({ wch: Math.max(w + 2, 10) }));
};

const buildWorksheetWithPeriodHeader = (title, periodLabel, exportData) => {
  const colCount = Math.max(1, Object.keys(exportData[0] || {}).length);
  const worksheet = XLSX.utils.aoa_to_sheet([
    [title],
    [`Statement Period: ${periodLabel}`],
    [],
  ]);
  XLSX.utils.sheet_add_json(worksheet, exportData, { origin: 'A4' });
  if (colCount > 1) {
    worksheet['!merges'] = [
      { s: { r: 0, c: 0 }, e: { r: 0, c: colCount - 1 } },
      { s: { r: 1, c: 0 }, e: { r: 1, c: colCount - 1 } },
    ];
  }
  autoFitColumns(worksheet, exportData);
  return worksheet;
};

const sanitizeForFilename = (value) =>
  (value || '').replace(/[^a-zA-Z0-9-_ ]/g, '').trim().replace(/\s+/g, '-');

const defaultExpensesFilename = (expenses = [], filter = null) => {
  const quickPresets = ['all', 'today', 'week', 'month', 'quarter', 'year'];
  const isQuick = filter && quickPresets.includes(filter.start);
  return buildReportFilename({
    reportName: 'Expenses-Report',
    period: isQuick ? filter.start : filter ? 'custom' : 'all',
    customRange: !isQuick && filter ? filter : null,
    fallbackDates: (expenses || []).map((e) => e.date),
  });
};

const EXPENSE_EXCEL_BUILDERS = {
  date: (e) => ['Date', format(new Date(e.date), 'dd/MM/yyyy')],
  category: (e) => ['Category', e.category || ''],
  title: (e) => ['Title', e.title || ''],
  payment_method: (e) => ['Payment Method', e.payment_method || ''],
  notes: (e) => ['Notes', e.notes || ''],
  amount: (e) => ['Amount', e.amount],
};

const DEFAULT_EXPENSE_EXCEL_COLS = ['date', 'category', 'title', 'amount', 'payment_method', 'notes'];

export const exportExpenses = (expenses, filename = null, selectedColumns = null, filter = null) => {
  if (!expenses || expenses.length === 0) return false;
  const resolvedFilename = filename || defaultExpensesFilename(expenses, filter);

  const activeCols =
    Array.isArray(selectedColumns) && selectedColumns.length > 0
      ? selectedColumns.filter((k) => Boolean(EXPENSE_EXCEL_BUILDERS[k]))
      : DEFAULT_EXPENSE_EXCEL_COLS;

  if (activeCols.length === 0) return false;

  const exportData = expenses.map((e) => {
    const row = {};
    for (const key of activeCols) {
      const [label, value] = EXPENSE_EXCEL_BUILDERS[key](e);
      row[label] = value;
    }
    return row;
  });

  const periodLabel = resolveFilterToExactPeriodLabel(filter);
  const worksheet = buildWorksheetWithPeriodHeader('Expenses Report', periodLabel, exportData);

  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, 'Expenses');
  
  const excelBuffer = XLSX.write(workbook, { bookType: 'xlsx', type: 'array' });
  const data = new Blob([excelBuffer], { type: EXCEL_TYPE });
  saveAs(data, resolvedFilename + EXCEL_EXTENSION);
  return true;
};

const ACCOUNT_PASSBOOK_EXCEL_BUILDERS = {
  sr_no: (e, idx) => ['Sr. No', e.sr_no ?? idx + 1],
  date: (e) => ['Date', e.date ? format(new Date(e.date), 'dd/MM/yyyy') : ''],
  mode: (e) => ['Mode', e.mode || ''],
  description: (e) => ['Description', e.description || ''],
  project: (e) => ['Project', e.project || ''],
  debit: (e) => ['Debit', e.debit != null ? Number(e.debit) : ''],
  credit: (e) => ['Credit', e.credit != null ? Number(e.credit) : ''],
  balance: (e) => ['Balance', e.balance != null ? Number(e.balance) : ''],
  remarks: (e) => ['Remarks', e.remarks || ''],
};

const DEFAULT_ACCOUNT_EXCEL_COLS = ['sr_no', 'date', 'mode', 'description', 'project', 'debit', 'credit', 'balance', 'remarks'];

export const exportAccountPassbook = ({
  accountName = 'Account',
  entries = [],
  summary = null,
  selectedColumns = null,
  filter = null,
  omitBalancesAndTotals = false,
  modeLabel = null,
}) => {
  if (!entries || entries.length === 0) return false;

  const baseCols =
    Array.isArray(selectedColumns) && selectedColumns.length > 0
      ? selectedColumns.filter((k) => Boolean(ACCOUNT_PASSBOOK_EXCEL_BUILDERS[k]))
      : DEFAULT_ACCOUNT_EXCEL_COLS;
  const activeCols = omitBalancesAndTotals
    ? baseCols.filter((k) => k !== 'balance')
    : baseCols;
  if (activeCols.length === 0) return false;

  const exportData = [];

  if (!omitBalancesAndTotals && summary && Number(summary.openingBalance || 0) !== 0 && activeCols.includes('balance')) {
    const openingRow = {};
    for (const key of activeCols) {
      const [label] = ACCOUNT_PASSBOOK_EXCEL_BUILDERS[key]({}, 0);
      if (key === 'description') openingRow[label] = 'Opening Balance';
      else if (key === 'balance') openingRow[label] = Number(summary.openingBalance || 0);
      else openingRow[label] = '';
    }
    exportData.push(openingRow);
  }

  entries.forEach((entry, idx) => {
    const row = {};
    for (const key of activeCols) {
      const [label, value] = ACCOUNT_PASSBOOK_EXCEL_BUILDERS[key](entry, idx);
      row[label] = value;
    }
    exportData.push(row);
  });

  // Totals footer row (omitted for mode-filtered exports)
  if (!omitBalancesAndTotals) {
    const totalsRow = {};
    const totalDebit = entries.reduce((s, e) => s + Number(e.debit || 0), 0);
    const totalCredit = entries.reduce((s, e) => s + Number(e.credit || 0), 0);
    for (const key of activeCols) {
      const [label] = ACCOUNT_PASSBOOK_EXCEL_BUILDERS[key]({}, 0);
      if (key === 'description') totalsRow[label] = `TOTAL (${entries.length} entries)`;
      else if (key === 'debit') totalsRow[label] = Math.round(totalDebit * 100) / 100;
      else if (key === 'credit') totalsRow[label] = Math.round(totalCredit * 100) / 100;
      else if (key === 'balance' && summary?.closingBalance != null) totalsRow[label] = Number(summary.closingBalance);
      else totalsRow[label] = '';
    }
    exportData.push(totalsRow);
  }

  const quickPresets = ['all', 'today', 'week', 'month', 'quarter', 'year'];
  const isQuick = filter && quickPresets.includes(filter.start);
  const resolvedFilename = buildReportFilename({
    reportName: 'Account-Passbook',
    partyName: sanitizeForFilename(accountName),
    period: isQuick ? filter.start : filter ? 'custom' : 'all',
    customRange: !isQuick && filter ? filter : null,
    fallbackDates: entries.map((e) => e.date),
  });

  const basePeriodLabel = resolveFilterToExactPeriodLabel(filter);
  const periodLabel = modeLabel ? `${basePeriodLabel} · Mode: ${modeLabel}` : basePeriodLabel;
  const worksheet = buildWorksheetWithPeriodHeader(
    `${accountName} — Account Passbook`,
    periodLabel,
    exportData
  );

  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, 'Account Passbook');

  const excelBuffer = XLSX.write(workbook, { bookType: 'xlsx', type: 'array' });
  const data = new Blob([excelBuffer], { type: EXCEL_TYPE });
  saveAs(data, resolvedFilename + EXCEL_EXTENSION);
  return true;
};
