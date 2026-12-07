import { ChevronDown, FileSpreadsheet, Loader2, RotateCcw, SlidersHorizontal } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import { Button } from './ui/Button';
import { Input, Label } from './ui/Input';
import { Modal } from './ui/Modal';
import api from '../lib/api';

const PERIOD_OPTIONS = [
  { value: 'all', label: 'All Time' },
  { value: 'today', label: 'Today' },
  { value: 'week', label: 'This Week' },
  { value: 'month', label: 'This Month' },
  { value: 'quarter', label: 'This Quarter' },
  { value: 'year', label: 'This Year' },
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
    { key: 'month', label: 'Month' },
    { key: 'amount_paid', label: 'Amount Paid (₹)' },
    { key: 'payment_method', label: 'Method' },
    { key: 'payment_date', label: 'Date Paid' },
    { key: 'notes', label: 'Notes' }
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

/**
 * Modal that lets the user pick a statement period, optionally customize
 * exported columns under Advanced Settings, and downloads the generated
 * Excel statement from the given export endpoint.
 */
export default function ExportStatementDialog({ isOpen, onClose, exportPath, columns: customColumns, defaultPeriod = 'year' }) {
  const [period, setPeriod] = useState(defaultPeriod);
  const [customRange, setCustomRange] = useState({ start: '', end: '' });
  const [generating, setGenerating] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(false);

  const presetKey = useMemo(() => resolveExportPresetKey(exportPath), [exportPath]);
  const availableColumns = useMemo(
    () => customColumns || (presetKey ? EXPORT_COLUMN_PRESETS[presetKey] : []),
    [customColumns, presetKey]
  );
  const storageKey = presetKey ? `factoryledger_export_cols_${presetKey}` : null;

  const [selectedKeys, setSelectedKeys] = useState([]);

  useEffect(() => {
    if (!isOpen || availableColumns.length === 0) return;
    const allKeys = availableColumns.map((c) => c.key);
    if (storageKey) {
      try {
        const saved = JSON.parse(localStorage.getItem(storageKey) || 'null');
        if (Array.isArray(saved) && saved.length > 0) {
          const validSaved = saved.filter((k) => allKeys.includes(k));
          if (validSaved.length > 0) {
            setSelectedKeys(validSaved);
            return;
          }
        }
      } catch {
        // ignore invalid saved state
      }
    }
    setSelectedKeys(allKeys);
  }, [isOpen, availableColumns, storageKey]);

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

  const isCustomized =
    availableColumns.length > 0 && selectedKeys.length < availableColumns.length;

  const handleGenerate = async () => {
    if (period === 'custom' && !customRange.start && !customRange.end) {
      toast.error('Please select a start or end date for the custom range');
      return;
    }
    if (period === 'custom' && customRange.start && customRange.end && customRange.start > customRange.end) {
      toast.error('Start date cannot be after end date');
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
      if (availableColumns.length > 0 && isCustomized) {
        params.columns = selectedKeys.join(',');
      }

      const response = await api.get(exportPath, {
        params,
        responseType: 'blob'
      });

      // Pull the filename out of the Content-Disposition header
      const disposition = response.headers['content-disposition'] || '';
      const match = disposition.match(/filename="?([^";]+)"?/);
      const filename = match ? match[1] : 'Customer-Statement.xlsx';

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

  return (
    <Modal isOpen={isOpen} onClose={onClose} title="Export Statement">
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
                  onChange={() => setPeriod(option.value)}
                  className="accent-primary"
                />
                {option.label}
              </label>
            ))}
          </div>
        </div>

        {period === 'custom' && (
          <div className="grid grid-cols-2 gap-3 p-3 rounded-lg border border-border bg-muted/30">
            <div className="space-y-2">
              <Label htmlFor="export-start">Start Date</Label>
              <Input
                id="export-start"
                type="date"
                value={customRange.start}
                onChange={(e) => setCustomRange({ ...customRange, start: e.target.value })}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="export-end">End Date</Label>
              <Input
                id="export-end"
                type="date"
                value={customRange.end}
                onChange={(e) => setCustomRange({ ...customRange, end: e.target.value })}
              />
            </div>
          </div>
        )}

        {/* Advanced Settings: Column Picker */}
        {availableColumns.length > 0 && (
          <div className="rounded-xl border border-border bg-muted/40 overflow-hidden">
            <button
              type="button"
              onClick={() => setShowAdvanced((prev) => !prev)}
              className="w-full flex items-center justify-between px-3.5 py-2.5 text-sm font-medium text-foreground hover:bg-muted/70 transition-colors"
            >
              <span className="flex items-center gap-2">
                <SlidersHorizontal size={15} className="text-primary" />
                <span>Advanced Settings</span>
                <span className="text-xs font-normal text-muted-foreground">
                  ({isCustomized ? `${selectedKeys.length} of ${availableColumns.length} columns` : 'All columns'})
                </span>
              </span>
              <ChevronDown
                size={16}
                className={`text-muted-foreground transition-transform ${showAdvanced ? 'rotate-180' : ''}`}
              />
            </button>

            {showAdvanced && (
              <div className="px-3.5 pb-3.5 pt-2.5 border-t border-border space-y-3 bg-card/60">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-muted-foreground">
                    Select columns to include in Excel
                  </span>
                  {isCustomized && (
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

        <div className="flex justify-end gap-2 pt-2">
          <Button variant="outline" onClick={onClose} disabled={generating}>
            Cancel
          </Button>
          <Button onClick={handleGenerate} disabled={generating}>
            {generating
              ? <Loader2 size={16} className="mr-1.5 animate-spin" />
              : <FileSpreadsheet size={16} className="mr-1.5" />}
            {generating ? 'Generating...' : 'Generate Excel'}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
