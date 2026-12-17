import * as XLSX from 'xlsx';
import { saveAs } from 'file-saver';
import { format } from 'date-fns';
import { buildReportFilename } from './reportFilename';

const EXCEL_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet;charset=UTF-8';
const EXCEL_EXTENSION = '.xlsx';

// Helper to auto-fit columns
const autoFitColumns = (worksheet, data) => {
  const keys = Object.keys(data[0] || {});
  const colWidths = keys.map(key => {
    return Math.max(
      key.toString().length,
      ...data.map(row => (row[key] ? row[key].toString().length : 0))
    );
  });
  
  worksheet['!cols'] = colWidths.map(w => ({ wch: w + 2 }));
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

  const worksheet = XLSX.utils.json_to_sheet(exportData);
  autoFitColumns(worksheet, exportData);
  
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, 'Expenses');
  
  const excelBuffer = XLSX.write(workbook, { bookType: 'xlsx', type: 'array' });
  const data = new Blob([excelBuffer], { type: EXCEL_TYPE });
  saveAs(data, resolvedFilename + EXCEL_EXTENSION);
  return true;
};
