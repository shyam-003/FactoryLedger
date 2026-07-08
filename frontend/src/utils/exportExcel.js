import * as XLSX from 'xlsx';
import { saveAs } from 'file-saver';
import { format } from 'date-fns';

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

const defaultExpensesFilename = () => {
  const companyName = sanitizeForFilename(localStorage.getItem('companyName')) || 'Company';
  return `${companyName}-Expense-Report-${format(new Date(), 'yyyy-MM-dd')}`;
};

export const exportExpenses = (expenses, filename = defaultExpensesFilename()) => {
  if (!expenses || expenses.length === 0) return false;

  const exportData = expenses.map(e => ({
    'Date': format(new Date(e.date), 'dd MMM yyyy'),
    'Category': e.category,
    'Title': e.title,
    'Amount': e.amount,
    'Payment Method': e.payment_method,
    'Notes': e.notes || ''
  }));

  const worksheet = XLSX.utils.json_to_sheet(exportData);
  autoFitColumns(worksheet, exportData);
  
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, 'Expenses');
  
  const excelBuffer = XLSX.write(workbook, { bookType: 'xlsx', type: 'array' });
  const data = new Blob([excelBuffer], { type: EXCEL_TYPE });
  saveAs(data, filename + EXCEL_EXTENSION);
  return true;
};
