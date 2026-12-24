import { AlertCircle, ChevronDown, FileSpreadsheet, Loader2, Printer, RotateCcw, SlidersHorizontal } from 'lucide-react';
import { useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import { Button } from './ui/Button';
import { Input, Label } from './ui/Input';
import { Modal } from './ui/Modal';
import api from '../lib/api';
import { getIndiaTodayIso, isoToDmy } from '../utils/date';
import {
  printAccountStatementReport,
  printBankBookReport,
  printEmployeeReport,
  printLedgerReport,
  printTransactionReport,
} from '../utils/transactionPrintReport';

const PERIOD_OPTIONS = [
  { value: 'all', label: 'All Time' },
  { value: 'today', label: 'Today' },
  { value: 'week', label: 'This Week' },
  { value: 'month', label: 'This Month' },
  { value: 'quarter', label: 'This Quarter' },
  { value: 'year', label: 'This Financial Year (April–March)' },
  { value: 'custom', label: 'Custom Date Range' }
];

const EXPORT_COLUMN_PRESETS = {
  sales: [
    { key: 'date', label: 'Date' },
    { key: 'invoice_number', label: 'Invoice #' },
    { key: 'client', label: 'Client Name' },
    { key: 'work_description', label: 'Description' },
    { key: 'taxable_amount', label: 'Taxable (₹)' },
    { key: 'cgst_amount', label: 'CGST (₹)' },
    { key: 'sgst_amount', label: 'SGST (₹)' },
    { key: 'igst_amount', label: 'IGST (₹)' },
    { key: 'transport_amount', label: 'Transport (₹)' },
    { key: 'round_off', label: 'Round Off (₹)' },
    { key: 'total_amount', label: 'Total Amount (₹)' },
    { key: 'received_amount', label: 'Received (₹)' },
    { key: 'pending_amount', label: 'Pending (₹)' },
    { key: 'payment_method', label: 'Payment Method' },
    { key: 'status', label: 'Status' },
    { key: 'notes', label: 'Notes' }
  ],
  purchases: [
    { key: 'date', label: 'Date' },
    { key: 'invoice_number', label: 'Invoice #' },
    { key: 'vendor', label: 'Vendor Name' },
    { key: 'category', label: 'Category' },
    { key: 'description', label: 'Description' },
    { key: 'taxable_amount', label: 'Taxable (₹)' },
    { key: 'cgst_amount', label: 'CGST (₹)' },
    { key: 'sgst_amount', label: 'SGST (₹)' },
    { key: 'igst_amount', label: 'IGST (₹)' },
    { key: 'transport_amount', label: 'Transport (₹)' },
    { key: 'round_off', label: 'Round Off (₹)' },
    { key: 'total_amount', label: 'Total Amount (₹)' },
    { key: 'paid_amount', label: 'Paid (₹)' },
    { key: 'pending_amount', label: 'Pending (₹)' },
    { key: 'status', label: 'Status' },
    { key: 'notes', label: 'Notes' }
  ],
  account_statement: [
    { key: 'date', label: 'Date' },
    { key: 'type', label: 'Type' },
    { key: 'reference', label: 'Reference' },
    { key: 'description', label: 'Description' },
    { key: 'payment_method', label: 'Payment Method' },
    { key: 'taxable_amount', label: 'Taxable (₹)' },
    { key: 'cgst_amount', label: 'CGST (₹)' },
    { key: 'sgst_amount', label: 'SGST (₹)' },
    { key: 'igst_amount', label: 'IGST (₹)' },
    { key: 'transport_amount', label: 'Transport (₹)' },
    { key: 'round_off', label: 'Round Off (₹)' },
    { key: 'debit', label: 'Debit (₹)' },
    { key: 'credit', label: 'Credit (₹)' },
    { key: 'balance', label: 'Running Balance (₹)' }
  ],
  ledger: [
    { key: 'date', label: 'Date' },
    { key: 'type', label: 'Type' },
    { key: 'reference', label: 'Reference #' },
    { key: 'party', label: 'Party / Payee' },
    { key: 'description', label: 'Description' },
    { key: 'taxable_amount', label: 'Taxable (₹)' },
    { key: 'cgst_amount', label: 'CGST (₹)' },
    { key: 'sgst_amount', label: 'SGST (₹)' },
    { key: 'igst_amount', label: 'IGST (₹)' },
    { key: 'transport_amount', label: 'Transport (₹)' },
    { key: 'round_off', label: 'Round Off (₹)' },
    { key: 'doc_value', label: 'Doc Value (₹)' },
    { key: 'debit', label: 'Debit / Out (₹)' },
    { key: 'credit', label: 'Credit / In (₹)' },
    { key: 'status_mode', label: 'Mode / Status' },
    { key: 'balance', label: 'Running Balance (₹)' }
  ],
  bank_book: [
    { key: 'date', label: 'Date' },
    { key: 'type', label: 'Type' },
    { key: 'reference', label: 'Reference / UTR' },
    { key: 'party', label: 'Party / Payee' },
    { key: 'description', label: 'Description' },
    { key: 'payment_method', label: 'Mode' },
    { key: 'debit', label: 'Debit / Out (₹)' },
    { key: 'credit', label: 'Credit / In (₹)' },
    { key: 'balance', label: 'Bank Balance (₹)' }
  ],
  employee: [
    { key: 'date', label: 'Date' },
    { key: 'type', label: 'Type' },
    { key: 'particulars', label: 'Particulars / Mode' },
    { key: 'working_days', label: 'Working Days' },
    { key: 'present', label: 'Present' },
    { key: 'absent', label: 'Absent' },
    { key: 'half_day', label: 'Half Day' },
    { key: 'daily_wage', label: 'Daily Wage (₹)' },
    { key: 'overtime_hours', label: 'OT (hrs)' },
    { key: 'overtime_earned', label: 'Overtime (₹)' },
    { key: 'earned', label: 'Earned (₹)' },
    { key: 'paid', label: 'Paid (₹)' },
    { key: 'balance', label: 'Running Balance (₹)' }
  ]
};

const COMPANY_HEADER_FIELDS = [
  { key: 'company_name', label: 'Company Name', defaultOn: true },
  { key: 'company_gst', label: 'GST Number', defaultOn: true },
  { key: 'company_address', label: 'Address', defaultOn: true }
];

const STATEMENT_INFO_FIELDS = [
  { key: 'statement_period', label: 'Statement Period', defaultOn: true },
  { key: 'generated_on', label: 'Generated On', defaultOn: true }
];

const EXPORT_HEADER_PRESETS = {
  vendor: [
    { id: 'from', title: 'From (Company Details)', fields: COMPANY_HEADER_FIELDS },
    {
      id: 'party',
      title: 'Vendor Details',
      fields: [
        { key: 'party_name', label: 'Vendor Name', defaultOn: true },
        { key: 'party_gst', label: 'GST Number', defaultOn: true },
        { key: 'party_address', label: 'Address', defaultOn: true }
      ]
    },
    { id: 'statement', title: 'Statement Info', fields: STATEMENT_INFO_FIELDS },
    {
      id: 'summary',
      title: 'Summary Cards',
      fields: [
        { key: 'summary_taxable', label: 'Taxable Value', defaultOn: true },
        { key: 'summary_gst', label: 'Total GST', defaultOn: true },
        { key: 'summary_total_value', label: 'Total Purchase Value', defaultOn: true },
        { key: 'summary_total_settled', label: 'Total Paid', defaultOn: true },
        { key: 'summary_outstanding', label: 'Outstanding Balance', defaultOn: true }
      ]
    }
  ],
  customer: [
    { id: 'from', title: 'From (Company Details)', fields: COMPANY_HEADER_FIELDS },
    {
      id: 'party',
      title: 'Customer Details',
      fields: [
        { key: 'party_name', label: 'Customer Name', defaultOn: true },
        { key: 'party_gst', label: 'GST Number', defaultOn: true },
        { key: 'party_address', label: 'Address', defaultOn: true }
      ]
    },
    { id: 'statement', title: 'Statement Info', fields: STATEMENT_INFO_FIELDS },
    {
      id: 'summary',
      title: 'Summary Cards',
      fields: [
        { key: 'summary_taxable', label: 'Taxable Value', defaultOn: true },
        { key: 'summary_gst', label: 'Total GST', defaultOn: true },
        { key: 'summary_total_value', label: 'Total Work Value', defaultOn: true },
        { key: 'summary_total_settled', label: 'Total Received', defaultOn: true },
        { key: 'summary_outstanding', label: 'Outstanding Balance', defaultOn: true }
      ]
    }
  ],
  employee: [
    { id: 'from', title: 'From (Company Details)', fields: COMPANY_HEADER_FIELDS },
    {
      id: 'party',
      title: 'Employee Details',
      fields: [
        { key: 'party_name', label: 'Employee Name', defaultOn: true },
        { key: 'party_address', label: 'Role & Salary', defaultOn: true },
        { key: 'salary_history', label: 'Salary History Timeline', defaultOn: true }
      ]
    },
    { id: 'statement', title: 'Statement Info', fields: STATEMENT_INFO_FIELDS },
    {
      id: 'summary',
      title: 'Summary Cards',
      fields: [
        { key: 'summary_base_salary', label: 'Base Salary', defaultOn: true },
        { key: 'summary_total_earned', label: 'Total Earned', defaultOn: true },
        { key: 'summary_total_paid', label: 'Total Paid', defaultOn: true },
        { key: 'summary_net_balance', label: 'Pending / Advance', defaultOn: true }
      ]
    }
  ],
  sales: [
    { id: 'from', title: 'Company Details', fields: COMPANY_HEADER_FIELDS },
    { id: 'statement', title: 'Statement Info', fields: STATEMENT_INFO_FIELDS },
    {
      id: 'summary',
      title: 'Summary Cards',
      fields: [
        { key: 'summary_taxable', label: 'Taxable Value', defaultOn: true },
        { key: 'summary_gst', label: 'Total GST', defaultOn: true },
        { key: 'summary_total_value', label: 'Total Sales', defaultOn: true },
        { key: 'summary_total_settled', label: 'Total Received', defaultOn: true },
        { key: 'summary_outstanding', label: 'Total Pending', defaultOn: true }
      ]
    }
  ],
  purchases: [
    { id: 'from', title: 'Company Details', fields: COMPANY_HEADER_FIELDS },
    { id: 'statement', title: 'Statement Info', fields: STATEMENT_INFO_FIELDS },
    {
      id: 'summary',
      title: 'Summary Cards',
      fields: [
        { key: 'summary_taxable', label: 'Taxable Value', defaultOn: true },
        { key: 'summary_gst', label: 'Total GST', defaultOn: true },
        { key: 'summary_total_value', label: 'Total Purchases', defaultOn: true },
        { key: 'summary_total_settled', label: 'Total Paid', defaultOn: true },
        { key: 'summary_outstanding', label: 'Total Pending', defaultOn: true }
      ]
    }
  ],
  ledger: [
    { id: 'from', title: 'Company Details', fields: COMPANY_HEADER_FIELDS },
    { id: 'statement', title: 'Statement Info', fields: STATEMENT_INFO_FIELDS },
    {
      id: 'summary',
      title: 'Summary Cards',
      fields: [
        { key: 'summary_total_sales', label: 'Total Sales', defaultOn: true },
        { key: 'summary_total_purchases', label: 'Total Purchases', defaultOn: true },
        { key: 'summary_money_in', label: 'Total Money In', defaultOn: true },
        { key: 'summary_money_out', label: 'Total Money Out', defaultOn: true },
        { key: 'summary_closing_balance', label: 'Closing Cash Balance', defaultOn: true }
      ]
    }
  ],
  bank_book: [
    { id: 'from', title: 'Company Details', fields: COMPANY_HEADER_FIELDS },
    { id: 'statement', title: 'Statement Info', fields: STATEMENT_INFO_FIELDS },
    {
      id: 'summary',
      title: 'Summary Cards',
      fields: [
        { key: 'summary_money_in', label: 'Total Money In', defaultOn: true },
        { key: 'summary_money_out', label: 'Total Money Out', defaultOn: true },
        { key: 'summary_closing_balance', label: 'Closing Bank Balance', defaultOn: true }
      ]
    }
  ],
  report: [
    { id: 'from', title: 'Company Details', fields: COMPANY_HEADER_FIELDS },
    { id: 'statement', title: 'Statement Info', fields: STATEMENT_INFO_FIELDS }
  ]
};

function resolveExportPresetKey(exportPath = '') {
  const path = String(exportPath).toLowerCase();
  if (path.includes('/sales/export')) return 'sales';
  if (path.includes('/purchases/export')) return 'purchases';
  if (path.includes('/clients/') || path.includes('/vendors/')) return 'account_statement';
  if (path.includes('/ledger/export')) return 'ledger';
  if (path.includes('/bank-book/export')) return 'bank_book';
  if (path.includes('/employees/')) return 'employee';
  return null;
}

function resolveHeaderPresetKey(exportPath = '') {
  const path = String(exportPath).toLowerCase();
  if (path.includes('/vendors/')) return 'vendor';
  if (path.includes('/clients/')) return 'customer';
  if (path.includes('/employees/')) return 'employee';
  if (path.includes('/sales/export')) return 'sales';
  if (path.includes('/purchases/export')) return 'purchases';
  if (path.includes('/ledger/export')) return 'ledger';
  if (path.includes('/bank-book/export')) return 'bank_book';
  return 'report';
}

function resolveDefaultFilename(exportPath = '') {
  const path = String(exportPath).toLowerCase();
  if (path.includes('/vendors/')) return 'Vendor-Statement.xlsx';
  if (path.includes('/clients/')) return 'Customer-Statement.xlsx';
  if (path.includes('/employees/')) return 'Employee-Statement.xlsx';
  if (path.includes('/sales/export')) return 'Sales-Report.xlsx';
  if (path.includes('/purchases/export')) return 'Purchases-Report.xlsx';
  if (path.includes('/ledger/export')) return 'Master-Ledger.xlsx';
  if (path.includes('/bank-book/export')) return 'Bank-Book.xlsx';
  return 'Statement.xlsx';
}

function loadSavedKeys(storageKey, validKeys, fallbackKeys, allowEmpty = false) {
  if (!storageKey || validKeys.length === 0) return fallbackKeys;
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey) || 'null');
    if (Array.isArray(saved)) {
      const validSaved = saved.filter((k) => validKeys.includes(k));
      if (allowEmpty || validSaved.length > 0) {
        return validSaved;
      }
    }
  } catch {
    // ignore invalid saved state
  }
  return fallbackKeys;
}

/**
 * Modal that lets the user pick a statement period, optionally customize
 * header details and exported columns under Advanced Settings, and downloads
 * the generated Excel statement from the given export endpoint.
 */
export default function ExportStatementDialog({ isOpen, onClose, exportPath, columns: customColumns, defaultPeriod = 'year' }) {
  const [period, setPeriod] = useState(defaultPeriod);
  const [customRange, setCustomRange] = useState({ start: '', end: '' });
  const [dateErrors, setDateErrors] = useState({ start: '', end: '' });
  const [generating, setGenerating] = useState(false);
  const [printing, setPrinting] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [advancedTab, setAdvancedTab] = useState('header');

  const todayIso = getIndiaTodayIso();
  const isCustomStartFuture = period === 'custom' && Boolean(customRange.start && customRange.start > todayIso);
  const isCustomEndFuture = period === 'custom' && Boolean(customRange.end && customRange.end > todayIso);
  const isCustomReversed =
    period === 'custom' &&
    Boolean(customRange.start && customRange.end && customRange.start > customRange.end);
  const customRangeError =
    period === 'custom'
      ? dateErrors.start ||
        dateErrors.end ||
        (isCustomStartFuture ? `Start date cannot be after today (${isoToDmy(todayIso)}).` : '') ||
        (isCustomEndFuture ? `End date cannot be after today (${isoToDmy(todayIso)}).` : '') ||
        (isCustomReversed ? 'Start date cannot be after end date.' : '')
      : '';

  const presetKey = useMemo(() => resolveExportPresetKey(exportPath), [exportPath]);
  const supportsPrint = ['sales', 'purchases', 'account_statement', 'ledger', 'bank_book', 'employee'].includes(presetKey);
  const availableColumns = useMemo(
    () => customColumns || (presetKey ? EXPORT_COLUMN_PRESETS[presetKey] : []),
    [customColumns, presetKey]
  );
  const allColumnKeys = useMemo(() => availableColumns.map((c) => c.key), [availableColumns]);
  const storageKey = presetKey
    ? `factoryledger_export_cols_${presetKey === 'employee' ? 'employee_v3' : presetKey}`
    : null;

  const headerPresetKey = useMemo(() => resolveHeaderPresetKey(exportPath), [exportPath]);
  const headerSections = useMemo(
    () => EXPORT_HEADER_PRESETS[headerPresetKey] || [],
    [headerPresetKey]
  );
  const allHeaderFields = useMemo(
    () => headerSections.flatMap((section) => section.fields),
    [headerSections]
  );
  const allHeaderKeys = useMemo(() => allHeaderFields.map((f) => f.key), [allHeaderFields]);
  const defaultHeaderKeys = useMemo(
    () => allHeaderFields.filter((f) => f.defaultOn !== false).map((f) => f.key),
    [allHeaderFields]
  );
  const headerStorageKey = headerPresetKey
    ? `factoryledger_export_header_${headerPresetKey === 'employee' ? 'v4' : 'v3'}_${headerPresetKey}`
    : null;

  const [selectedKeys, setSelectedKeys] = useState(() =>
    loadSavedKeys(storageKey, allColumnKeys, allColumnKeys, false)
  );
  const [selectedHeaderKeys, setSelectedHeaderKeys] = useState(() =>
    loadSavedKeys(headerStorageKey, allHeaderKeys, defaultHeaderKeys, true)
  );

  const persistSelectedKeys = (nextKeys) => {
    setSelectedKeys(nextKeys);
    if (storageKey) {
      try {
        localStorage.setItem(storageKey, JSON.stringify(nextKeys));
      } catch {
        // ignore storage quota errors
      }
    }
  };

  const persistSelectedHeaderKeys = (nextKeys) => {
    setSelectedHeaderKeys(nextKeys);
    if (headerStorageKey) {
      try {
        localStorage.setItem(headerStorageKey, JSON.stringify(nextKeys));
      } catch {
        // ignore storage quota errors
      }
    }
  };

  const toggleColumn = (key) => {
    if (selectedKeys.includes(key)) {
      if (selectedKeys.length <= 1) {
        toast.error('At least one column must remain selected');
        return;
      }
      persistSelectedKeys(selectedKeys.filter((k) => k !== key));
    } else {
      const nextSet = new Set([...selectedKeys, key]);
      const ordered = availableColumns.map((c) => c.key).filter((k) => nextSet.has(k));
      persistSelectedKeys(ordered);
    }
  };

  const handleResetColumns = () => {
    const allKeys = availableColumns.map((c) => c.key);
    persistSelectedKeys(allKeys);
  };

  const toggleHeaderField = (key) => {
    if (selectedHeaderKeys.includes(key)) {
      persistSelectedHeaderKeys(selectedHeaderKeys.filter((k) => k !== key));
    } else {
      const nextSet = new Set([...selectedHeaderKeys, key]);
      const ordered = allHeaderFields.map((f) => f.key).filter((k) => nextSet.has(k));
      persistSelectedHeaderKeys(ordered);
    }
  };

  const toggleHeaderSection = (section) => {
    const sectionKeys = section.fields.map((f) => f.key);
    const allSelected = sectionKeys.every((k) => selectedHeaderKeys.includes(k));
    if (allSelected) {
      const removeSet = new Set(sectionKeys);
      persistSelectedHeaderKeys(selectedHeaderKeys.filter((k) => !removeSet.has(k)));
    } else {
      const nextSet = new Set([...selectedHeaderKeys, ...sectionKeys]);
      const ordered = allHeaderFields.map((f) => f.key).filter((k) => nextSet.has(k));
      persistSelectedHeaderKeys(ordered);
    }
  };

  const handleResetHeader = () => {
    persistSelectedHeaderKeys(defaultHeaderKeys);
  };

  const isColumnsCustomized =
    availableColumns.length > 0 && selectedKeys.length < availableColumns.length;

  const isHeaderCustomized = useMemo(() => {
    if (allHeaderFields.length === 0) return false;
    if (selectedHeaderKeys.length !== defaultHeaderKeys.length) return true;
    const defaultSet = new Set(defaultHeaderKeys);
    return selectedHeaderKeys.some((k) => !defaultSet.has(k));
  }, [allHeaderFields.length, selectedHeaderKeys, defaultHeaderKeys]);

  const advancedSummaryText = useMemo(() => {
    const parts = [];
    if (isHeaderCustomized) {
      parts.push(`Header ${selectedHeaderKeys.length}/${allHeaderFields.length}`);
    }
    if (isColumnsCustomized) {
      parts.push(`Columns ${selectedKeys.length}/${availableColumns.length}`);
    }
    return parts.length > 0 ? parts.join(' · ') : 'Default';
  }, [
    isHeaderCustomized,
    isColumnsCustomized,
    selectedHeaderKeys.length,
    allHeaderFields.length,
    selectedKeys.length,
    availableColumns.length
  ]);

  const handleGenerate = async () => {
    if (customRangeError) {
      toast.error(customRangeError);
      return;
    }
    if (period === 'custom' && !customRange.start && !customRange.end) {
      toast.error('Please select a start or end date for the custom range');
      return;
    }
    if (period === 'custom' && customRange.start && customRange.end && customRange.start > customRange.end) {
      toast.error('Start date cannot be after end date.');
      return;
    }
    if (availableColumns.length > 0 && selectedKeys.length === 0) {
      toast.error('Please select at least one column to export');
      return;
    }

    setGenerating(true);
    try {
      // The backend renders Excel dates as calendar days in this timezone,
      // so the exported file matches what the browser shows on screen.
      const params = { period, tz: Intl.DateTimeFormat().resolvedOptions().timeZone };
      if (period === 'custom') {
        if (customRange.start) params.start = customRange.start;
        if (customRange.end) params.end = customRange.end;
      }
      if (availableColumns.length > 0 && isColumnsCustomized) {
        params.columns = selectedKeys.join(',');
      }
      if (allHeaderFields.length > 0 && isHeaderCustomized) {
        params.header_fields = selectedHeaderKeys.length > 0 ? selectedHeaderKeys.join(',') : 'none';
      }

      const response = await api.get(exportPath, {
        params,
        responseType: 'blob'
      });

      // Pull the filename out of the Content-Disposition header
      const disposition = response.headers['content-disposition'] || '';
      const match = disposition.match(/filename="?([^";]+)"?/);
      const filename = match ? match[1] : resolveDefaultFilename(exportPath);

      const url = window.URL.createObjectURL(response.data);
      const link = document.createElement('a');
      link.href = url;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);

      toast.success('Statement exported successfully');
      onClose();
    } catch (error) {
      console.error('Failed to export statement', error);
      let message = 'Failed to export statement';
      // Error responses come back as blobs here; decode to read the message
      if (error.response?.data instanceof Blob) {
        try {
          message = JSON.parse(await error.response.data.text()).error || message;
        } catch { /* keep default message */ }
      }
      toast.error(message);
    } finally {
      setGenerating(false);
    }
  };

  const handlePrint = async () => {
    if (customRangeError) {
      toast.error(customRangeError);
      return;
    }
    if (period === 'custom' && !customRange.start && !customRange.end) {
      toast.error('Please select a start or end date for the custom range');
      return;
    }
    if (period === 'custom' && customRange.start && customRange.end && customRange.start > customRange.end) {
      toast.error('Start date cannot be after end date.');
      return;
    }
    if (availableColumns.length > 0 && selectedKeys.length === 0) {
      toast.error('Please select at least one column to print');
      return;
    }

    setPrinting(true);
    try {
      const queryParams =
        period === 'custom'
          ? { ...(customRange.start ? { start: customRange.start } : {}), ...(customRange.end ? { end: customRange.end } : {}) }
          : { start: period, end: '' };

      const baseEndpoint = String(exportPath || '').replace(/\/export\/?$/i, '');

      if (presetKey === 'sales' || presetKey === 'purchases') {
        const dataEndpoint = presetKey === 'sales' ? '/sales' : '/purchases';
        const [dataRes, companyRes] = await Promise.all([
          api.get(dataEndpoint, { params: queryParams }),
          api.get('/company/profile').catch(() => ({ data: null })),
        ]);

        const rows = presetKey === 'sales' ? (dataRes.data?.sales || []) : (dataRes.data?.purchases || []);
        if (rows.length === 0) {
          toast.error(`No ${presetKey} entries found for the selected period`);
          return;
        }

        printTransactionReport({
          type: presetKey,
          rows,
          company: companyRes.data,
          period,
          customRange,
          selectedColumns: selectedKeys,
          selectedHeaderKeys,
        });
      } else if (presetKey === 'account_statement') {
        const partyType = String(exportPath).toLowerCase().includes('/vendors/') ? 'vendor' : 'client';
        const [dataRes, companyRes] = await Promise.all([
          api.get(baseEndpoint, { params: queryParams }),
          api.get('/company/profile').catch(() => ({ data: null })),
        ]);

        if (!dataRes.data) {
          toast.error('Unable to load statement data');
          return;
        }

        printAccountStatementReport({
          partyType,
          partyData: dataRes.data,
          company: companyRes.data,
          period,
          customRange,
          selectedColumns: selectedKeys,
          selectedHeaderKeys,
        });
      } else if (presetKey === 'ledger') {
        const [dataRes, companyRes] = await Promise.all([
          api.get('/ledger', { params: queryParams }),
          api.get('/company/profile').catch(() => ({ data: null })),
        ]);

        const entries = dataRes.data?.entries || [];
        if (entries.length === 0) {
          toast.error('No ledger entries found for the selected period');
          return;
        }

        printLedgerReport({
          entries,
          summary: dataRes.data?.summary || {},
          company: companyRes.data,
          period,
          customRange,
          selectedColumns: selectedKeys,
          selectedHeaderKeys,
        });
      } else if (presetKey === 'bank_book') {
        const [dataRes, companyRes] = await Promise.all([
          api.get('/bank-book', { params: queryParams }),
          api.get('/company/profile').catch(() => ({ data: null })),
        ]);

        const entries = dataRes.data?.entries || [];
        const summary = dataRes.data?.summary || {};
        if (entries.length === 0 && !summary.openingBalance) {
          toast.error('No bank book entries found for the selected period');
          return;
        }

        printBankBookReport({
          entries,
          summary,
          company: companyRes.data,
          period,
          customRange,
          selectedColumns: selectedKeys,
          selectedHeaderKeys,
        });
      } else if (presetKey === 'employee') {
        const [dataRes, companyRes] = await Promise.all([
          api.get(baseEndpoint),
          api.get('/company/profile').catch(() => ({ data: null })),
        ]);

        if (!dataRes.data) {
          toast.error('Unable to load employee data');
          return;
        }

        printEmployeeReport({
          employee: dataRes.data,
          company: companyRes.data,
          period,
          customRange,
          selectedColumns: selectedKeys,
          selectedHeaderKeys,
        });
      }
      onClose();
    } catch (error) {
      console.error('Failed to prepare print report', error);
      toast.error(error.response?.data?.error || 'Failed to prepare print report');
    } finally {
      setPrinting(false);
    }
  };

  const hasAdvancedOptions = availableColumns.length > 0 || headerSections.length > 0;
  const activeTab =
    advancedTab === 'columns' && availableColumns.length > 0
      ? 'columns'
      : (headerSections.length > 0 ? 'header' : 'columns');

  return (
    <Modal isOpen={isOpen} onClose={onClose} title={supportsPrint ? 'Print / Export Statement' : 'Export Statement'}>
      <div className="space-y-5">
        <div className="space-y-3">
          <Label className="text-muted-foreground text-xs uppercase tracking-wider font-semibold">
            Statement Period
          </Label>
          <div className="space-y-1">
            {PERIOD_OPTIONS.map((option) => (
              <label
                key={option.value}
                className={`flex items-center gap-3 px-3 py-2 rounded-lg cursor-pointer transition-colors text-sm ${
                  period === option.value ? 'bg-primary/10 font-medium' : 'hover:bg-muted'
                }`}
              >
                <input
                  type="radio"
                  name="statement-period"
                  value={option.value}
                  checked={period === option.value}
                  onChange={() => {
                    setPeriod(option.value);
                    if (option.value !== 'custom') setDateErrors({ start: '', end: '' });
                  }}
                  className="accent-primary"
                />
                {option.label}
              </label>
            ))}
          </div>
        </div>

        {period === 'custom' && (
          <div className="space-y-2">
            <div className={`grid grid-cols-2 gap-3 p-3 rounded-lg border bg-muted/30 ${customRangeError ? 'border-red-300' : 'border-border'}`}>
              <div className="space-y-2">
                <Label htmlFor="export-start">Start Date</Label>
                <Input
                  id="export-start"
                  type="date"
                  max={todayIso}
                  value={customRange.start}
                  onChange={(e) => setCustomRange((prev) => ({ ...prev, start: e.target.value }))}
                  onValidationError={(msg) => setDateErrors((prev) => ({ ...prev, start: msg }))}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="export-end">End Date</Label>
                <Input
                  id="export-end"
                  type="date"
                  max={todayIso}
                  value={customRange.end}
                  onChange={(e) => setCustomRange((prev) => ({ ...prev, end: e.target.value }))}
                  onValidationError={(msg) => setDateErrors((prev) => ({ ...prev, end: msg }))}
                />
              </div>
            </div>
            {customRangeError && (
              <p role="alert" className="flex items-center gap-1.5 text-xs font-medium text-red-600 px-1">
                <AlertCircle size={13} className="shrink-0" />
                <span>{customRangeError}</span>
              </p>
            )}
          </div>
        )}

        {/* Advanced Settings: Header Details & Column Picker */}
        {hasAdvancedOptions && (
          <div className="rounded-xl border border-border bg-muted/40 overflow-hidden">
            <button
              type="button"
              onClick={() => setShowAdvanced((prev) => !prev)}
              className="w-full flex items-center justify-between px-3.5 py-2.5 text-sm font-medium text-foreground hover:bg-muted/70 transition-colors"
            >
              <span className="flex items-center gap-2 min-w-0">
                <SlidersHorizontal size={15} className="text-primary shrink-0" />
                <span className="shrink-0">Advanced Settings</span>
                <span className="text-xs font-normal text-muted-foreground truncate">
                  ({advancedSummaryText})
                </span>
              </span>
              <ChevronDown
                size={16}
                className={`text-muted-foreground transition-transform shrink-0 ${showAdvanced ? 'rotate-180' : ''}`}
              />
            </button>

            {showAdvanced && (
              <div className="px-3.5 pb-3.5 pt-2.5 border-t border-border space-y-3 bg-card/60">
                {headerSections.length > 0 && availableColumns.length > 0 && (
                  <div className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-muted/70">
                    <button
                      type="button"
                      onClick={() => setAdvancedTab('header')}
                      className={`px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors ${
                        activeTab === 'header'
                          ? 'bg-card text-foreground shadow-sm'
                          : 'text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      Header ({selectedHeaderKeys.length}/{allHeaderFields.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setAdvancedTab('columns')}
                      className={`px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors ${
                        activeTab === 'columns'
                          ? 'bg-card text-foreground shadow-sm'
                          : 'text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      Columns ({selectedKeys.length}/{availableColumns.length})
                    </button>
                  </div>
                )}

                {activeTab === 'header' && headerSections.length > 0 && (
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-medium text-muted-foreground">
                        Select details to include in header
                      </span>
                      <div className="flex items-center gap-2.5">
                        {selectedHeaderKeys.length > 0 && (
                          <button
                            type="button"
                            onClick={() => persistSelectedHeaderKeys([])}
                            className="text-xs font-medium text-muted-foreground hover:text-foreground hover:underline"
                          >
                            Clear All
                          </button>
                        )}
                        {isHeaderCustomized && (
                          <button
                            type="button"
                            onClick={handleResetHeader}
                            className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
                          >
                            <RotateCcw size={12} />
                            Reset
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="space-y-2.5 max-h-60 overflow-y-auto pr-1">
                      {headerSections.map((section) => {
                        const sectionKeys = section.fields.map((f) => f.key);
                        const selectedCount = sectionKeys.filter((k) => selectedHeaderKeys.includes(k)).length;
                        const allSelected = selectedCount === sectionKeys.length;
                        return (
                          <div
                            key={section.id}
                            className="rounded-lg border border-border bg-background/60 p-2.5 space-y-2"
                          >
                            <div className="flex items-center justify-between">
                              <label className="flex items-center gap-2 text-xs font-semibold text-foreground cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={allSelected}
                                  ref={(el) => {
                                    if (el) el.indeterminate = selectedCount > 0 && !allSelected;
                                  }}
                                  onChange={() => toggleHeaderSection(section)}
                                  className="h-3.5 w-3.5 rounded accent-primary cursor-pointer"
                                />
                                <span>{section.title}</span>
                              </label>
                              <span className="text-[11px] text-muted-foreground">
                                {selectedCount}/{sectionKeys.length}
                              </span>
                            </div>

                            <div className="grid grid-cols-2 gap-1.5">
                              {section.fields.map((field) => {
                                const checked = selectedHeaderKeys.includes(field.key);
                                return (
                                  <label
                                    key={field.key}
                                    className={`flex items-center gap-2 px-2 py-1.5 rounded-md border text-xs cursor-pointer transition-colors ${
                                      checked
                                        ? 'bg-card border-primary/30 text-foreground'
                                        : 'bg-muted/30 border-border text-muted-foreground hover:bg-muted/60'
                                    }`}
                                  >
                                    <input
                                      type="checkbox"
                                      checked={checked}
                                      onChange={() => toggleHeaderField(field.key)}
                                      className="h-3.5 w-3.5 rounded accent-primary cursor-pointer shrink-0"
                                    />
                                    <span className="truncate">{field.label}</span>
                                  </label>
                                );
                              })}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {activeTab === 'columns' && availableColumns.length > 0 && (
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-medium text-muted-foreground">
                        Select columns to include in Print / Excel
                      </span>
                      {isColumnsCustomized && (
                        <button
                          type="button"
                          onClick={handleResetColumns}
                          className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
                        >
                          <RotateCcw size={12} />
                          Select All
                        </button>
                      )}
                    </div>

                    <div className="grid grid-cols-2 gap-1.5 max-h-52 overflow-y-auto pr-1">
                      {availableColumns.map((col) => {
                        const checked = selectedKeys.includes(col.key);
                        return (
                          <label
                            key={col.key}
                            className={`flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg border text-sm cursor-pointer transition-colors ${
                              checked
                                ? 'bg-card border-primary/30 text-foreground'
                                : 'bg-muted/30 border-border text-muted-foreground hover:bg-muted/60'
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleColumn(col.key)}
                              className="h-4 w-4 rounded accent-primary cursor-pointer shrink-0"
                            />
                            <span className="truncate">{col.label}</span>
                          </label>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        <div className="flex flex-wrap justify-end gap-2 pt-2">
          <Button variant="outline" onClick={onClose} disabled={generating || printing}>
            Cancel
          </Button>
          <Button variant={supportsPrint ? 'outline' : 'default'} onClick={handleGenerate} disabled={generating || printing || Boolean(customRangeError)}>
            {generating
              ? <Loader2 size={16} className="mr-1.5 animate-spin" />
              : <FileSpreadsheet size={16} className="mr-1.5" />}
            {generating ? 'Generating...' : 'Export Excel'}
          </Button>
          {supportsPrint && (
            <Button onClick={handlePrint} disabled={generating || printing || Boolean(customRangeError)}>
              {printing
                ? <Loader2 size={16} className="mr-1.5 animate-spin" />
                : <Printer size={16} className="mr-1.5" />}
              {printing ? 'Preparing...' : 'Print / Save PDF'}
            </Button>
          )}
        </div>
      </div>
    </Modal>
  );
}
