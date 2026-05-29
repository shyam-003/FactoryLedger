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

export const exportSales = (sales, filename = `sales-report-${format(new Date(), 'yyyy-MM-dd')}`) => {
  if (!sales || sales.length === 0) return false;

  const exportData = sales.map(s => ({
    'Date': format(new Date(s.date), 'dd MMM yyyy'),
    'Client Name': s.client?.name || 'N/A',
    'Work Description': s.work_description || '',
    'Total Amount': s.total_amount,
    'Received Amount': s.received_amount,
    'Pending Amount': s.pending_amount,
    'Payment Method': s.payment_method || 'N/A',
    'Status': s.status,
    'Notes': s.notes || ''
  }));

  const worksheet = XLSX.utils.json_to_sheet(exportData);
  autoFitColumns(worksheet, exportData);
  
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, 'Sales');
  
  const excelBuffer = XLSX.write(workbook, { bookType: 'xlsx', type: 'array' });
  const data = new Blob([excelBuffer], { type: EXCEL_TYPE });
  saveAs(data, filename + EXCEL_EXTENSION);
  return true;
};

export const exportClientStatement = (client) => {
  if (!client) return false;

  const filename = `client-statement-${client.name.replace(/[^a-z0-9]/gi, '_').toLowerCase()}`;
  const workbook = XLSX.utils.book_new();

  // Sheet 1: Summary
  const summaryData = [
    { 'Client Information': 'Name', 'Value': client.name },
    { 'Client Information': 'Company', 'Value': client.company_name || 'N/A' },
    { 'Client Information': 'Phone', 'Value': client.phone || 'N/A' },
    { 'Client Information': 'Address', 'Value': client.address || 'N/A' },
    { 'Client Information': '', 'Value': '' },
    { 'Client Information': 'Financial Summary', 'Value': '' },
    { 'Client Information': 'Total Work Value', 'Value': client.total_work_value },
    { 'Client Information': 'Total Received', 'Value': client.total_received },
    { 'Client Information': 'Total Pending', 'Value': client.total_pending }
  ];
  const summarySheet = XLSX.utils.json_to_sheet(summaryData);
  autoFitColumns(summarySheet, summaryData);
  XLSX.utils.book_append_sheet(workbook, summarySheet, 'Summary');

  // Sheet 2: Work History
  if (client.sales && client.sales.length > 0) {
    const workData = client.sales.map(s => ({
      'Date': format(new Date(s.date), 'dd MMM yyyy'),
      'Work Description': s.work_description,
      'Total Amount': s.total_amount,
      'Received Amount': s.received_amount,
      'Pending Amount': s.pending_amount,
      'Status': s.status
    }));
    const workSheet = XLSX.utils.json_to_sheet(workData);
    autoFitColumns(workSheet, workData);
    XLSX.utils.book_append_sheet(workbook, workSheet, 'Work History');
  }

  // Sheet 3: Payment History
  const payments = client.sales?.flatMap(s => s.payments?.map(p => ({ ...p, work_ref: s.work_description }))) || [];
  if (payments.length > 0) {
    const paymentData = payments.sort((a, b) => new Date(b.payment_date) - new Date(a.payment_date)).map(p => ({
      'Date': format(new Date(p.payment_date), 'dd MMM yyyy'),
      'Work Reference': p.work_ref,
      'Payment Method': p.payment_method,
      'Notes': p.notes || '',
      'Amount': p.amount
    }));
    const paymentSheet = XLSX.utils.json_to_sheet(paymentData);
    autoFitColumns(paymentSheet, paymentData);
    XLSX.utils.book_append_sheet(workbook, paymentSheet, 'Payment History');
  }

  const excelBuffer = XLSX.write(workbook, { bookType: 'xlsx', type: 'array' });
  const data = new Blob([excelBuffer], { type: EXCEL_TYPE });
  saveAs(data, filename + EXCEL_EXTENSION);
  return true;
};

export const exportPurchases = (purchases, filename = `purchase-report-${format(new Date(), 'yyyy-MM-dd')}`) => {
  if (!purchases || purchases.length === 0) return false;

  const exportData = purchases.map(p => ({
    'Date': format(new Date(p.date), 'dd MMM yyyy'),
    'Vendor Name': p.vendor?.name || 'N/A',
    'Category': p.category || 'N/A',
    'Description': p.description || '',
    'Total Amount': p.total_amount,
    'Paid Amount': p.paid_amount,
    'Pending Amount': p.pending_amount,
    'Status': p.status,
    'Notes': p.notes || ''
  }));

  const worksheet = XLSX.utils.json_to_sheet(exportData);
  autoFitColumns(worksheet, exportData);
  
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, 'Purchases');
  
  const excelBuffer = XLSX.write(workbook, { bookType: 'xlsx', type: 'array' });
  const data = new Blob([excelBuffer], { type: EXCEL_TYPE });
  saveAs(data, filename + EXCEL_EXTENSION);
  return true;
};

export const exportVendorStatement = (vendor) => {
  if (!vendor) return false;

  const filename = `vendor-statement-${vendor.name.replace(/[^a-z0-9]/gi, '_').toLowerCase()}`;
  const workbook = XLSX.utils.book_new();

  // Sheet 1: Summary
  const summaryData = [
    { 'Vendor Information': 'Name', 'Value': vendor.name },
    { 'Vendor Information': 'Company', 'Value': vendor.company_name || 'N/A' },
    { 'Vendor Information': 'Phone', 'Value': vendor.phone || 'N/A' },
    { 'Vendor Information': 'Address', 'Value': vendor.address || 'N/A' },
    { 'Vendor Information': '', 'Value': '' },
    { 'Vendor Information': 'Financial Summary', 'Value': '' },
    { 'Vendor Information': 'Total Purchased', 'Value': vendor.total_purchased },
    { 'Vendor Information': 'Total Paid', 'Value': vendor.total_paid },
    { 'Vendor Information': 'Total Pending', 'Value': vendor.total_pending }
  ];
  const summarySheet = XLSX.utils.json_to_sheet(summaryData);
  autoFitColumns(summarySheet, summaryData);
  XLSX.utils.book_append_sheet(workbook, summarySheet, 'Summary');

  // Sheet 2: Purchase History
  if (vendor.purchases && vendor.purchases.length > 0) {
    const purchaseData = vendor.purchases.map(p => ({
      'Date': format(new Date(p.date), 'dd MMM yyyy'),
      'Category': p.category || 'N/A',
      'Description': p.description,
      'Total Amount': p.total_amount,
      'Paid Amount': p.paid_amount,
      'Pending Amount': p.pending_amount,
      'Status': p.status
    }));
    const purchaseSheet = XLSX.utils.json_to_sheet(purchaseData);
    autoFitColumns(purchaseSheet, purchaseData);
    XLSX.utils.book_append_sheet(workbook, purchaseSheet, 'Purchase History');
  }

  // Sheet 3: Payment History
  const payments = vendor.purchases?.flatMap(p => p.payments?.map(pay => ({ ...pay, purchase_ref: p.description }))) || [];
  if (payments.length > 0) {
    const paymentData = payments.sort((a, b) => new Date(b.payment_date) - new Date(a.payment_date)).map(p => ({
      'Date': format(new Date(p.payment_date), 'dd MMM yyyy'),
      'Purchase Reference': p.purchase_ref,
      'Payment Method': p.payment_method,
      'Notes': p.notes || '',
      'Amount': p.amount
    }));
    const paymentSheet = XLSX.utils.json_to_sheet(paymentData);
    autoFitColumns(paymentSheet, paymentData);
    XLSX.utils.book_append_sheet(workbook, paymentSheet, 'Payment History');
  }

  const excelBuffer = XLSX.write(workbook, { bookType: 'xlsx', type: 'array' });
  const data = new Blob([excelBuffer], { type: EXCEL_TYPE });
  saveAs(data, filename + EXCEL_EXTENSION);
  return true;
};

export const exportExpenses = (expenses, filename = `expenses-report-${format(new Date(), 'yyyy-MM-dd')}`) => {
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

export const exportEmployeeReport = (employee) => {
  if (!employee) return false;

  const filename = `employee-report-${employee.name.replace(/[^a-z0-9]/gi, '_').toLowerCase()}`;
  const workbook = XLSX.utils.book_new();

  // Sheet 1: Summary
  const summaryData = [
    { 'Employee Information': 'Name', 'Value': employee.name },
    { 'Employee Information': 'Role', 'Value': employee.role || 'N/A' },
    { 'Employee Information': 'Salary Type', 'Value': employee.salary_type || 'N/A' },
    { 'Employee Information': 'Base Salary', 'Value': employee.base_salary || 0 },
    { 'Employee Information': '', 'Value': '' },
    { 'Employee Information': 'Financial Summary', 'Value': '' },
    { 'Employee Information': 'Total Salary Paid', 'Value': employee.total_salary_paid || 0 },
    { 'Employee Information': 'Pending Salary', 'Value': employee.pending_salary || 0 }
  ];
  const summarySheet = XLSX.utils.json_to_sheet(summaryData);
  autoFitColumns(summarySheet, summaryData);
  XLSX.utils.book_append_sheet(workbook, summarySheet, 'Summary');

  // Sheet 2: Salary History
  if (employee.salaries && employee.salaries.length > 0) {
    const salaryData = employee.salaries.map(s => ({
      'Month': `${s.month} ${s.year}`,
      'Amount Paid': s.amount,
      'Payment Date': format(new Date(s.payment_date), 'dd MMM yyyy')
    }));
    const salarySheet = XLSX.utils.json_to_sheet(salaryData);
    autoFitColumns(salarySheet, salaryData);
    XLSX.utils.book_append_sheet(workbook, salarySheet, 'Salary History');
  }

  // Sheet 3: Attendance History
  if (employee.attendance && employee.attendance.length > 0) {
    const attendanceData = employee.attendance.map(a => ({
      'Date': format(new Date(a.date), 'dd MMM yyyy'),
      'Status': a.status,
      'Overtime Hours': a.overtime_hours || 0
    }));
    const attendanceSheet = XLSX.utils.json_to_sheet(attendanceData);
    autoFitColumns(attendanceSheet, attendanceData);
    XLSX.utils.book_append_sheet(workbook, attendanceSheet, 'Attendance History');
  }

  const excelBuffer = XLSX.write(workbook, { bookType: 'xlsx', type: 'array' });
  const data = new Blob([excelBuffer], { type: EXCEL_TYPE });
  saveAs(data, filename + EXCEL_EXTENSION);
  return true;
};

export const exportFinancialSummary = (data, filterName) => {
  if (!data) return false;

  let nameStr = 'custom';
  if (typeof filterName === 'string') {
    nameStr = filterName;
  } else if (filterName && filterName.start && filterName.end) {
    nameStr = `${filterName.start}-to-${filterName.end}`;
  }
  
  const filename = `financial-summary-${nameStr}-${format(new Date(), 'yyyy-MM-dd')}`;
  const workbook = XLSX.utils.book_new();

  // Sheet 1: Summary Overview
  const summaryData = [
    { 'Metric': 'Total Sales', 'Value': data.total_sales || 0 },
    { 'Metric': 'Total Received', 'Value': data.total_received || 0 },
    { 'Metric': 'Total Pending (Sales)', 'Value': data.total_pending || 0 },
    { 'Metric': '', 'Value': '' },
    { 'Metric': 'Total Purchases', 'Value': data.total_vendor_total || 0 },
    { 'Metric': 'Total Paid to Vendors', 'Value': data.total_vendor_paid || 0 },
    { 'Metric': 'Total Pending (Vendors)', 'Value': data.total_vendor_pending || 0 },
    { 'Metric': '', 'Value': '' },
    { 'Metric': 'Total Operational Expenses', 'Value': data.total_operational_expenses || 0 },
    { 'Metric': 'Total Salaries Paid', 'Value': data.total_salaries_paid || 0 },
    { 'Metric': 'Total Expenses', 'Value': data.total_expenses || 0 },
    { 'Metric': 'Net Profit', 'Value': data.net_profit || 0 },
  ];
  const summarySheet = XLSX.utils.json_to_sheet(summaryData);
  autoFitColumns(summarySheet, summaryData);
  XLSX.utils.book_append_sheet(workbook, summarySheet, 'Financial Summary');

  // Sheet 2: Recent Sales (Transactions)
  if (data.recent_sales && data.recent_sales.length > 0) {
    const salesData = data.recent_sales.map(s => ({
      'Date': format(new Date(s.date), 'dd MMM yyyy'),
      'Client': s.client?.name || 'N/A',
      'Description': s.work_description,
      'Total Amount': s.total_amount,
      'Status': s.status
    }));
    const salesSheet = XLSX.utils.json_to_sheet(salesData);
    autoFitColumns(salesSheet, salesData);
    XLSX.utils.book_append_sheet(workbook, salesSheet, 'Recent Sales');
  }

  // Sheet 3: Monthly Revenue
  if (data.monthly_revenue && data.monthly_revenue.length > 0) {
    const revData = data.monthly_revenue.map(r => ({
      'Period': r.name,
      'Revenue': r.revenue,
      'Expenses': r.expense
    }));
    const revSheet = XLSX.utils.json_to_sheet(revData);
    autoFitColumns(revSheet, revData);
    XLSX.utils.book_append_sheet(workbook, revSheet, 'Revenue vs Expenses');
  }

  const excelBuffer = XLSX.write(workbook, { bookType: 'xlsx', type: 'array' });
  const blob = new Blob([excelBuffer], { type: EXCEL_TYPE });
  saveAs(blob, filename + EXCEL_EXTENSION);
  return true;
};

export const exportLedger = (entries, summary, filterObj) => {
  if (!entries || entries.length === 0) return false;

  let nameStr = '';
  if (filterObj && filterObj.start && filterObj.end) {
    nameStr = `${filterObj.start}-to-${filterObj.end}-`;
  }
  
  const filename = `ledger-report-${nameStr}${format(new Date(), 'yyyy-MM-dd')}`;
  const workbook = XLSX.utils.book_new();

  // Sheet 1: Summary
  const summaryData = [
    { 'Metric': 'Money In', 'Value': summary.moneyIn || 0 },
    { 'Metric': 'Money Out', 'Value': summary.moneyOut || 0 },
    { 'Metric': 'Net Position', 'Value': summary.netPosition || 0 },
    { 'Metric': 'Total Transactions', 'Value': summary.count || 0 }
  ];
  const summarySheet = XLSX.utils.json_to_sheet(summaryData);
  autoFitColumns(summarySheet, summaryData);
  XLSX.utils.book_append_sheet(workbook, summarySheet, 'Summary');

  // Sheet 2: Entries
  const exportData = entries.map(e => ({
    'Date': format(new Date(e.transaction_date), 'dd MMM yyyy'),
    'Type': e.transaction_type,
    'Category': e.category || 'N/A',
    'Description': e.description,
    'Reference': e.reference_type || 'N/A',
    'Amount': e.amount
  }));

  const worksheet = XLSX.utils.json_to_sheet(exportData);
  autoFitColumns(worksheet, exportData);
  XLSX.utils.book_append_sheet(workbook, worksheet, 'Transactions');
  
  const excelBuffer = XLSX.write(workbook, { bookType: 'xlsx', type: 'array' });
  const data = new Blob([excelBuffer], { type: EXCEL_TYPE });
  saveAs(data, filename + EXCEL_EXTENSION);
  return true;
};
