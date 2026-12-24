import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import toast from 'react-hot-toast';
import {
  AlertCircle,
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  Calendar,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  ExternalLink,
  FileSpreadsheet,
  Info,
  Landmark,
  Loader2,
  Printer,
  Receipt,
  RefreshCw,
  RotateCcw,
  Scale,
  Search,
} from 'lucide-react';
import { formatDate, getIndiaCurrentMonthIso, getIndiaTodayIso, isoToDmy } from '../../utils/date';
import { printGstSummaryReport } from '../../utils/transactionPrintReport';
import api from '../../lib/api';
import { Button } from '../../components/ui/Button';
import { Card, CardContent, CardHeader, CardTitle } from '../../components/ui/Card';
import { Input, Label } from '../../components/ui/Input';
import { Modal } from '../../components/ui/Modal';

function formatINR(value) {
  const num = Number(value || 0);
  const absFormatted = Math.abs(num).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return num < 0 ? `-₹${absFormatted}` : `₹${absFormatted}`;
}

function getMonthKey(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

function shiftMonth(monthKey, delta) {
  const [y, m] = monthKey.split('-').map(Number);
  const next = new Date(y, m - 1 + delta, 1);
  return getMonthKey(next);
}

function formatMonthLabel(monthKey) {
  const [y, m] = monthKey.split('-').map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString('en-IN', {
    month: 'long',
    year: 'numeric',
  });
}

function getWarningLink(w) {
  if (w.side === 'COMPANY') return { to: '/company', label: 'Company Profile' };
  if (w.side === 'SALES' && w.party_id) return { to: `/clients/${w.party_id}`, label: 'View Client' };
  if (w.side === 'PURCHASES' && w.party_id) return { to: `/vendors/${w.party_id}`, label: 'View Vendor' };
  return null;
}

const PRESETS = [
  { key: 'month', label: 'Monthly' },
  { key: 'quarter', label: 'This Quarter' },
  { key: 'year', label: 'This FY' },
  { key: 'all', label: 'All Time' },
  { key: 'custom', label: 'Custom' },
];

const REGISTER_TABS = [
  { key: 'b2b_sales', label: 'B2B Sales (GSTR-1)' },
  { key: 'b2c_sales', label: 'B2C Sales' },
  { key: 'notes', label: 'Credit / Debit Notes' },
  { key: 'purchases', label: 'Purchases (ITC / 2B)' },
];

const GST_PRINT_SECTIONS = [
  { key: 'setOff', label: 'GSTR-3B Liability & Set-Off' },
  { key: 'salesSlabs', label: 'Sales Tax Rate Slabs' },
  { key: 'purchaseSlabs', label: 'Purchase Tax Rate Slabs' },
  { key: 'b2bSales', label: 'B2B Sales Register (GSTR-1)' },
  { key: 'b2cSales', label: 'B2C Sales Register' },
  { key: 'notes', label: 'Credit & Debit Notes' },
  { key: 'purchases', label: 'Purchases Register (ITC / 2B)' },
  { key: 'warnings', label: 'Pre-Filing Data Checks' },
];

const DEFAULT_GST_SECTIONS = Object.fromEntries(GST_PRINT_SECTIONS.map((s) => [s.key, true]));
const GST_SECTIONS_STORAGE_KEY = 'factoryledger_gst_print_sections';

function loadSavedGstSections() {
  try {
    const saved = JSON.parse(localStorage.getItem(GST_SECTIONS_STORAGE_KEY) || 'null');
    if (saved && typeof saved === 'object') {
      return { ...DEFAULT_GST_SECTIONS, ...saved };
    }
  } catch {
    // ignore storage errors
  }
  return { ...DEFAULT_GST_SECTIONS };
}

export default function GstSummary() {
  const [mode, setMode] = useState('month'); // 'month' | 'quarter' | 'year' | 'all' | 'custom'
  const [selectedMonth, setSelectedMonth] = useState(() => getMonthKey());
  const [customStart, setCustomStart] = useState('');
  const [customEnd, setCustomEnd] = useState('');
  const [customDateErrors, setCustomDateErrors] = useState({ start: '', end: '' });

  const todayIso = getIndiaTodayIso();
  const currentMonthIso = getIndiaCurrentMonthIso();
  const isCustomStartFuture = Boolean(customStart && customStart > todayIso);
  const isCustomEndFuture = Boolean(customEnd && customEnd > todayIso);
  const isCustomReversed = Boolean(customStart && customEnd && customStart > customEnd);
  const customRangeError =
    customDateErrors.start ||
    customDateErrors.end ||
    (isCustomStartFuture ? `Start date cannot be after today (${isoToDmy(todayIso)}).` : '') ||
    (isCustomEndFuture ? `End date cannot be after today (${isoToDmy(todayIso)}).` : '') ||
    (isCustomReversed ? 'Start date cannot be after end date.' : '');

  const [summary, setSummary] = useState(null);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [isPrintExportOpen, setIsPrintExportOpen] = useState(false);
  const [printSections, setPrintSections] = useState(loadSavedGstSections);
  const [activeSlabTab, setActiveSlabTab] = useState('sales'); // 'sales' | 'purchases'
  const [activeRegisterTab, setActiveRegisterTab] = useState('b2b_sales');
  const [registerSearch, setRegisterSearch] = useState('');
  const [warningsExpanded, setWarningsExpanded] = useState(false);

  const fetchSummary = useCallback(async (params) => {
    setLoading(true);
    try {
      const resp = await api.get('/gst/summary', { params });
      setSummary(resp.data);
    } catch (err) {
      console.error('Failed to load GST summary:', err);
      toast.error(err.response?.data?.error || 'Failed to load GST summary');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (mode === 'month') {
      fetchSummary({ month: selectedMonth });
    } else if (mode === 'custom') {
      if (customStart && customEnd && !customRangeError) {
        fetchSummary({ filterType: 'custom', startDate: customStart, endDate: customEnd });
      }
    } else {
      fetchSummary({ filterType: mode });
    }
  }, [mode, selectedMonth, customStart, customEnd, customRangeError, fetchSummary]);

  const getActiveQueryParams = useCallback(() => {
    if (mode === 'month') {
      return { month: selectedMonth };
    }
    if (mode === 'custom') {
      if (!customStart || !customEnd || customRangeError) return null;
      return { filterType: 'custom', startDate: customStart, endDate: customEnd };
    }
    return { filterType: mode };
  }, [mode, selectedMonth, customStart, customEnd, customRangeError]);

  const handleRefresh = () => {
    const params = getActiveQueryParams();
    if (params) fetchSummary(params);
  };

  const handleExportExcel = async () => {
    const params = getActiveQueryParams();
    if (!params) {
      toast.error('Please select a valid custom date range first.');
      return;
    }

    setExporting(true);
    try {
      const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
      const resp = await api.get('/gst/export', {
        params: { ...params, tz },
        responseType: 'blob',
      });

      const disposition = resp.headers?.['content-disposition'] || '';
      const match = disposition.match(/filename="?([^";]+)"?/i);
      const filename = match?.[1] || `GST-Report-${selectedMonth}.xlsx`;

      const blobUrl = window.URL.createObjectURL(new Blob([resp.data]));
      const link = document.createElement('a');
      link.href = blobUrl;
      link.setAttribute('download', filename);
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(blobUrl);

      toast.success('CA GST Excel pack downloaded');
      setIsPrintExportOpen(false);
    } catch (err) {
      console.error('Failed to export GST Excel:', err);
      toast.error('Failed to export GST Excel report');
    } finally {
      setExporting(false);
    }
  };

  const activePeriodLabel = useMemo(() => {
    if (mode === 'month') return formatMonthLabel(selectedMonth);
    if (mode === 'quarter') return 'This Quarter';
    if (mode === 'year') return 'This Financial Year';
    if (mode === 'all') return 'All Time';
    if (mode === 'custom' && customStart && customEnd) {
      const s = formatDate(customStart);
      const e = formatDate(customEnd);
      return s === e ? s : `${s} – ${e}`;
    }
    return 'Custom Range';
  }, [mode, selectedMonth, customStart, customEnd]);

  const togglePrintSection = (key) => {
    const next = { ...printSections, [key]: !printSections[key] };
    setPrintSections(next);
    try {
      localStorage.setItem(GST_SECTIONS_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore storage errors
    }
  };

  const resetPrintSections = () => {
    const next = { ...DEFAULT_GST_SECTIONS };
    setPrintSections(next);
    try {
      localStorage.setItem(GST_SECTIONS_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore storage errors
    }
  };

  const selectedSectionCount = GST_PRINT_SECTIONS.filter((s) => printSections[s.key]).length;

  const handlePrintGst = () => {
    if (!summary) {
      toast.error('GST data is not loaded yet.');
      return;
    }
    printGstSummaryReport({
      summary,
      periodLabel: activePeriodLabel,
      sections: printSections,
    });
    setIsPrintExportOpen(false);
  };

  const output = summary?.output;
  const input = summary?.input;
  const setOff = summary?.setOff;
  const registers = summary?.registers || { b2b_sales: [], b2c_sales: [], notes: [], purchases: [] };
  const warnings = summary?.warnings || [];
  const warningCounts = summary?.warningCounts || { total: 0, error: 0, warning: 0 };

  const slabs = activeSlabTab === 'sales' ? summary?.slabs?.sales || [] : summary?.slabs?.purchases || [];
  const activeTotals = activeSlabTab === 'sales' ? output : input;

  const totalDocsInPeriod =
    (output?.invoice_count || 0) +
    (output?.credit_note_count || 0) +
    (input?.invoice_count || 0) +
    (input?.note_count || 0);

  const filteredRegisterRows = useMemo(() => {
    const rows = registers[activeRegisterTab] || [];
    const q = registerSearch.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter((row) =>
      [row.party_name, row.party_company_name, row.gst_number, row.invoice_number, row.description, row.category]
        .filter(Boolean)
        .some((field) => String(field).toLowerCase().includes(q))
    );
  }, [registers, activeRegisterTab, registerSearch]);

  const filteredRegisterTotals = useMemo(() => {
    return filteredRegisterRows.reduce(
      (acc, row) => ({
        taxable_amount: acc.taxable_amount + row.taxable_amount,
        cgst: acc.cgst + row.cgst,
        sgst: acc.sgst + row.sgst,
        igst: acc.igst + row.igst,
        total_gst: acc.total_gst + row.total_gst,
        total_amount: acc.total_amount + row.total_amount,
      }),
      { taxable_amount: 0, cgst: 0, sgst: 0, igst: 0, total_gst: 0, total_amount: 0 }
    );
  }, [filteredRegisterRows]);

  const setOffRows = summary
    ? [
        {
          head: 'IGST',
          subtitle: 'Inter-state',
          output: output.igst,
          input: input.igst,
          utilized:
            setOff.utilization.igst_on_igst +
            setOff.utilization.cgst_on_igst +
            setOff.utilization.sgst_on_igst,
          cash: setOff.cash_payable.igst,
          carryForward: setOff.carry_forward_itc.igst,
        },
        {
          head: 'CGST',
          subtitle: 'Central (Intra-state)',
          output: output.cgst,
          input: input.cgst,
          utilized: setOff.utilization.igst_on_cgst + setOff.utilization.cgst_on_cgst,
          cash: setOff.cash_payable.cgst,
          carryForward: setOff.carry_forward_itc.cgst,
        },
        {
          head: 'SGST',
          subtitle: 'State (Intra-state)',
          output: output.sgst,
          input: input.sgst,
          utilized: setOff.utilization.igst_on_sgst + setOff.utilization.sgst_on_sgst,
          cash: setOff.cash_payable.sgst,
          carryForward: setOff.carry_forward_itc.sgst,
        },
      ]
    : [];

  const crossHeadNotes = [];
  if (setOff?.utilization) {
    const u = setOff.utilization;
    if (u.igst_on_cgst > 0) crossHeadNotes.push(`${formatINR(u.igst_on_cgst)} IGST ITC → CGST`);
    if (u.igst_on_sgst > 0) crossHeadNotes.push(`${formatINR(u.igst_on_sgst)} IGST ITC → SGST`);
    if (u.cgst_on_igst > 0) crossHeadNotes.push(`${formatINR(u.cgst_on_igst)} CGST ITC → IGST`);
    if (u.sgst_on_igst > 0) crossHeadNotes.push(`${formatINR(u.sgst_on_igst)} SGST ITC → IGST`);
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <Receipt className="h-6 w-6 text-primary" />
            <h1 className="text-2xl font-bold tracking-tight text-foreground">GST Summary</h1>
            {summary?.company?.gst_number ? (
              <span className="px-2.5 py-0.5 rounded-full text-xs font-mono font-semibold bg-muted text-foreground border border-border">
                GSTIN: {summary.company.gst_number}
              </span>
            ) : (
              summary && (
                <Link
                  to="/company"
                  className="px-2.5 py-0.5 rounded-full text-xs font-medium bg-amber-50 text-amber-800 border border-amber-200 hover:bg-amber-100 transition-colors"
                >
                  + Add Company GSTIN
                </Link>
              )
            )}
          </div>
          <p className="text-sm text-muted-foreground mt-1">
            GSTR-3B liability summary, rate slabs, pre-filing checks, and itemized B2B / B2C / ITC registers.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
          <Button
            variant="outline"
            onClick={handleRefresh}
            disabled={loading}
            className="gap-2"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </Button>
          <Button
            onClick={() => setIsPrintExportOpen(true)}
            disabled={loading || (mode === 'custom' && (!customStart || !customEnd))}
            className="gap-2"
          >
            <Printer className="h-4 w-4" />
            Print / Export
          </Button>
        </div>
      </div>

      {/* Period Filter Bar */}
      <div className="bg-card p-4 rounded-xl border border-border shadow-sm space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            {PRESETS.map((preset) => (
              <button
                key={preset.key}
                type="button"
                onClick={() => setMode(preset.key)}
                className={`px-3.5 py-1.5 text-xs font-semibold rounded-lg transition-all ${
                  mode === preset.key
                    ? 'bg-primary text-primary-foreground shadow-sm'
                    : 'bg-card text-muted-foreground hover:bg-muted hover:text-foreground border border-border'
                }`}
              >
                {preset.label}
              </button>
            ))}
          </div>

          {mode === 'month' && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setSelectedMonth((prev) => shiftMonth(prev, -1))}
                className="p-1.5 rounded-lg border border-border bg-background hover:bg-muted text-foreground"
                title="Previous month"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <div className="relative flex items-center">
                <Calendar className="h-3.5 w-3.5 text-muted-foreground absolute left-2.5 pointer-events-none" />
                <input
                  type="month"
                  max={currentMonthIso}
                  value={selectedMonth}
                  onChange={(e) => {
                    if (e.target.value && e.target.value <= currentMonthIso) {
                      setSelectedMonth(e.target.value);
                    } else if (e.target.value > currentMonthIso) {
                      toast.error('Future months cannot be selected.');
                    }
                  }}
                  className="text-xs font-semibold pl-8 pr-2.5 py-1.5 border border-border rounded-lg bg-background text-foreground focus:outline-none focus:ring-2 focus:ring-primary/20"
                />
              </div>
              <button
                type="button"
                disabled={selectedMonth >= currentMonthIso}
                onClick={() => setSelectedMonth((prev) => shiftMonth(prev, 1))}
                className="p-1.5 rounded-lg border border-border bg-background hover:bg-muted text-foreground disabled:opacity-40 disabled:pointer-events-none"
                title="Next month"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => setSelectedMonth(shiftMonth(getMonthKey(), -1))}
                className="px-2.5 py-1.5 text-xs font-medium rounded-lg border border-border bg-muted/40 hover:bg-muted text-muted-foreground hover:text-foreground"
              >
                Last Month
              </button>
            </div>
          )}

          {mode === 'custom' && (
            <div className="flex flex-col items-start md:items-end gap-1.5">
              <div className={`flex flex-wrap items-center gap-2 bg-muted/40 p-2 rounded-lg border ${customRangeError ? 'border-red-300' : 'border-border'}`}>
                <div className="flex items-center gap-1.5">
                  <span className="text-xs font-semibold text-muted-foreground">From:</span>
                  <Input
                    type="date"
                    max={todayIso}
                    value={customStart}
                    onChange={(e) => setCustomStart(e.target.value)}
                    onValidationError={(msg) => setCustomDateErrors((prev) => ({ ...prev, start: msg }))}
                    className="h-8 w-36 text-xs px-2 py-1"
                  />
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="text-xs font-semibold text-muted-foreground">To:</span>
                  <Input
                    type="date"
                    max={todayIso}
                    value={customEnd}
                    onChange={(e) => setCustomEnd(e.target.value)}
                    onValidationError={(msg) => setCustomDateErrors((prev) => ({ ...prev, end: msg }))}
                    className="h-8 w-36 text-xs px-2 py-1"
                  />
                </div>
                <button
                  type="button"
                  disabled={!customStart || !customEnd || Boolean(customRangeError)}
                  onClick={() => fetchSummary({ filterType: 'custom', startDate: customStart, endDate: customEnd })}
                  className="p-1.5 bg-primary text-primary-foreground rounded-md hover:bg-primary/90 disabled:opacity-50"
                  title="Apply custom range"
                >
                  <Check className="h-3.5 w-3.5" />
                </button>
              </div>
              {customRangeError && (
                <p role="alert" className="flex items-center gap-1.5 text-xs font-medium text-red-600 px-1">
                  <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                  <span>{customRangeError}</span>
                </p>
              )}
            </div>
          )}
        </div>

        {mode === 'month' && (
          <p className="text-xs text-muted-foreground">
            Showing GST period: <span className="font-semibold text-foreground">{formatMonthLabel(selectedMonth)}</span>
          </p>
        )}
      </div>

      {loading && !summary ? (
        <Card className="p-12 text-center text-sm text-muted-foreground">
          Calculating GST summary...
        </Card>
      ) : summary ? (
        <>
          {/* Top 4 KPI Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
            {/* Output GST */}
            <Card className="p-5">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-muted-foreground">Output GST (Sales)</p>
                  <p className="text-2xl font-bold text-foreground mt-1">{formatINR(output.total_gst)}</p>
                  <p className="text-[11px] text-muted-foreground mt-2">
                    {output.invoice_count} invoice{output.invoice_count === 1 ? '' : 's'}
                    {output.credit_note_count > 0 ? ` · ${output.credit_note_count} credit note${output.credit_note_count === 1 ? '' : 's'}` : ''}
                  </p>
                </div>
                <div className="h-9 w-9 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center shrink-0">
                  <ArrowUpRight className="h-5 w-5" />
                </div>
              </div>
            </Card>

            {/* Input ITC */}
            <Card className="p-5">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-muted-foreground">Input ITC (Purchases)</p>
                  <p className="text-2xl font-bold text-foreground mt-1">{formatINR(input.total_gst)}</p>
                  <p className="text-[11px] text-muted-foreground mt-2">
                    {input.invoice_count} bill{input.invoice_count === 1 ? '' : 's'}
                    {input.note_count > 0 ? ` · ${input.note_count} debit/credit note${input.note_count === 1 ? '' : 's'}` : ''}
                  </p>
                </div>
                <div className="h-9 w-9 rounded-lg bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0">
                  <ArrowDownLeft className="h-5 w-5" />
                </div>
              </div>
            </Card>

            {/* Net Cash Payable or Excess ITC */}
            <Card
              className={`p-5 ${
                setOff.cash_payable.total > 0
                  ? 'border-amber-200 bg-amber-50/40'
                  : setOff.carry_forward_itc.total > 0
                    ? 'border-emerald-200 bg-emerald-50/40'
                    : ''
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-muted-foreground">
                    {setOff.cash_payable.total > 0 ? 'Estimated Cash GST Payable' : 'Excess ITC Carry-Forward'}
                  </p>
                  <p
                    className={`text-2xl font-bold mt-1 ${
                      setOff.cash_payable.total > 0
                        ? 'text-amber-900'
                        : setOff.carry_forward_itc.total > 0
                          ? 'text-emerald-800'
                          : 'text-foreground'
                    }`}
                  >
                    {setOff.cash_payable.total > 0
                      ? formatINR(setOff.cash_payable.total)
                      : formatINR(setOff.carry_forward_itc.total)}
                  </p>
                  <p className="text-[11px] text-muted-foreground mt-2">
                    {setOff.cash_payable.total > 0 && setOff.carry_forward_itc.total > 0
                      ? `+ ${formatINR(setOff.carry_forward_itc.total)} unutilized ITC (non-cross-offsettable)`
                      : setOff.cash_payable.total > 0
                        ? `ITC utilized: ${formatINR(setOff.utilization.total_itc_utilized)}`
                        : '₹0.00 cash payable for this period'}
                  </p>
                </div>
                <div
                  className={`h-9 w-9 rounded-lg flex items-center justify-center shrink-0 ${
                    setOff.cash_payable.total > 0
                      ? 'bg-amber-100 text-amber-700'
                      : 'bg-emerald-100 text-emerald-700'
                  }`}
                >
                  <Landmark className="h-5 w-5" />
                </div>
              </div>
            </Card>

            {/* Net Taxable Turnover */}
            <Card className="p-5">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-muted-foreground">Net Taxable Sales</p>
                  <p className="text-2xl font-bold text-foreground mt-1">{formatINR(output.net_taxable)}</p>
                  <p className="text-[11px] text-muted-foreground mt-2">
                    Taxable Purchases: <span className="font-semibold text-foreground">{formatINR(input.net_taxable)}</span>
                  </p>
                </div>
                <div className="h-9 w-9 rounded-lg bg-primary/10 text-primary flex items-center justify-center shrink-0">
                  <Scale className="h-5 w-5" />
                </div>
              </div>
            </Card>
          </div>

          {/* Pre-Filing Data Checks Banner */}
          {warningCounts.total > 0 ? (
            <div
              className={`rounded-xl border overflow-hidden ${
                warningCounts.error > 0
                  ? 'border-red-200 bg-red-50/50'
                  : 'border-amber-200 bg-amber-50/50'
              }`}
            >
              <button
                type="button"
                onClick={() => setWarningsExpanded((prev) => !prev)}
                className="w-full px-4 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-black/[0.02] transition-colors"
              >
                <div className="flex items-center gap-3 min-w-0">
                  {warningCounts.error > 0 ? (
                    <AlertCircle className="h-5 w-5 text-red-600 shrink-0" />
                  ) : (
                    <AlertTriangle className="h-5 w-5 text-amber-600 shrink-0" />
                  )}
                  <div className="min-w-0">
                    <p
                      className={`text-sm font-bold ${
                        warningCounts.error > 0 ? 'text-red-900' : 'text-amber-900'
                      }`}
                    >
                      Pre-Filing Checks: {warningCounts.total} issue{warningCounts.total === 1 ? '' : 's'} to review before filing
                    </p>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      {warningCounts.error > 0 ? `${warningCounts.error} critical` : ''}
                      {warningCounts.error > 0 && warningCounts.warning > 0 ? ' · ' : ''}
                      {warningCounts.warning > 0 ? `${warningCounts.warning} warning${warningCounts.warning === 1 ? '' : 's'}` : ''}
                      {' — '}click to {warningsExpanded ? 'hide' : 'inspect and fix'}.
                    </p>
                  </div>
                </div>
                {warningsExpanded ? (
                  <ChevronUp className="h-4 w-4 text-muted-foreground shrink-0" />
                ) : (
                  <ChevronDown className="h-4 w-4 text-muted-foreground shrink-0" />
                )}
              </button>

              {warningsExpanded && (
                <div className="border-t border-border/60 bg-card divide-y divide-border max-h-72 overflow-y-auto">
                  {warnings.map((w, idx) => {
                    const link = getWarningLink(w);
                    return (
                      <div key={`${w.code}-${w.doc_id || idx}`} className="px-4 py-2.5 flex items-center justify-between gap-3 text-xs">
                        <div className="flex items-start gap-2.5 min-w-0">
                          <span
                            className={`mt-0.5 px-1.5 py-0.5 rounded text-[10px] font-bold uppercase shrink-0 ${
                              w.severity === 'error'
                                ? 'bg-red-100 text-red-700'
                                : 'bg-amber-100 text-amber-800'
                            }`}
                          >
                            {w.severity === 'error' ? 'Error' : 'Warn'}
                          </span>
                          <div className="min-w-0">
                            <p className="text-foreground font-medium">{w.message}</p>
                            {w.date && (
                              <p className="text-[11px] text-muted-foreground mt-0.5">
                                Date: {formatDate(w.date)}
                                {w.invoice_number ? ` · Bill #${w.invoice_number}` : ''}
                              </p>
                            )}
                          </div>
                        </div>
                        {link && (
                          <Link
                            to={link.to}
                            className="inline-flex items-center gap-1 text-primary hover:underline font-semibold shrink-0"
                          >
                            {link.label}
                            <ExternalLink className="h-3 w-3" />
                          </Link>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          ) : totalDocsInPeriod > 0 ? (
            <div className="flex items-center gap-2.5 px-4 py-3 rounded-xl border border-emerald-200 bg-emerald-50/50 text-emerald-800 text-xs font-medium">
              <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
              <span>All pre-filing GSTIN and invoice number checks passed for this period.</span>
            </div>
          ) : null}

          {/* GSTR-3B Head-Wise Set-Off Table */}
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base font-bold">
                Head-Wise Liability & ITC Set-Off (GSTR-3B View)
              </CardTitle>
              <p className="text-xs text-muted-foreground">
                Calculated using Indian GST Rule 88A (IGST ITC exhausted first; CGST and SGST cannot cross-offset each other).
              </p>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-border text-xs text-muted-foreground bg-muted/40">
                      <th className="text-left py-2.5 px-3 font-semibold">Tax Head</th>
                      <th className="text-right py-2.5 px-3 font-semibold">Output GST</th>
                      <th className="text-right py-2.5 px-3 font-semibold">Input ITC</th>
                      <th className="text-right py-2.5 px-3 font-semibold">ITC Applied</th>
                      <th className="text-right py-2.5 px-3 font-semibold">Cash Payable</th>
                      <th className="text-right py-2.5 px-3 font-semibold">ITC Carry-Forward</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {setOffRows.map((row) => (
                      <tr key={row.head} className="hover:bg-muted/30">
                        <td className="py-3 px-3">
                          <span className="font-semibold text-foreground">{row.head}</span>
                          <span className="block text-[11px] text-muted-foreground">{row.subtitle}</span>
                        </td>
                        <td className="py-3 px-3 text-right font-mono text-foreground">{formatINR(row.output)}</td>
                        <td className="py-3 px-3 text-right font-mono text-foreground">{formatINR(row.input)}</td>
                        <td className="py-3 px-3 text-right font-mono text-emerald-700">
                          {row.utilized > 0 ? `- ${formatINR(row.utilized)}` : formatINR(0)}
                        </td>
                        <td className="py-3 px-3 text-right font-mono font-semibold text-amber-800">
                          {formatINR(row.cash)}
                        </td>
                        <td className="py-3 px-3 text-right font-mono font-semibold text-emerald-700">
                          {formatINR(row.carryForward)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="border-t-2 border-border bg-muted/50 font-bold">
                      <td className="py-3 px-3 text-foreground">Total</td>
                      <td className="py-3 px-3 text-right font-mono">{formatINR(output.total_gst)}</td>
                      <td className="py-3 px-3 text-right font-mono">{formatINR(input.total_gst)}</td>
                      <td className="py-3 px-3 text-right font-mono text-emerald-700">
                        {setOff.utilization.total_itc_utilized > 0
                          ? `- ${formatINR(setOff.utilization.total_itc_utilized)}`
                          : formatINR(0)}
                      </td>
                      <td className="py-3 px-3 text-right font-mono text-amber-900">
                        {formatINR(setOff.cash_payable.total)}
                      </td>
                      <td className="py-3 px-3 text-right font-mono text-emerald-800">
                        {formatINR(setOff.carry_forward_itc.total)}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>

              {crossHeadNotes.length > 0 && (
                <div className="flex items-start gap-2 p-3 rounded-lg bg-blue-50/70 border border-blue-200 text-xs text-blue-900">
                  <Info className="h-4 w-4 shrink-0 mt-0.5 text-blue-600" />
                  <div>
                    <span className="font-semibold">Cross-head ITC adjustments applied: </span>
                    {crossHeadNotes.join(' · ')}
                  </div>
                </div>
              )}

              <p className="text-[11px] text-muted-foreground">
                Note: This estimate is based on FactoryLedger bills in the selected period and does not include opening Electronic Credit Ledger balances from earlier months or blocked ITC under Section 17(5). Confirm final figures against GSTR-2B with your CA.
              </p>
            </CardContent>
          </Card>

          {/* Tax-Rate Slab Breakdown */}
          <Card>
            <CardHeader className="pb-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div>
                <CardTitle className="text-base font-bold">Tax-Rate Slab Breakdown</CardTitle>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Net taxable value and GST grouped by effective tax rate (after Credit/Debit Notes).
                </p>
              </div>
              <div className="flex gap-1 bg-muted/60 p-1 rounded-lg border border-border self-start sm:self-auto">
                <button
                  type="button"
                  onClick={() => setActiveSlabTab('sales')}
                  className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-all ${
                    activeSlabTab === 'sales'
                      ? 'bg-card text-foreground shadow-sm'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  Sales (Output)
                </button>
                <button
                  type="button"
                  onClick={() => setActiveSlabTab('purchases')}
                  className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-all ${
                    activeSlabTab === 'purchases'
                      ? 'bg-card text-foreground shadow-sm'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  Purchases (Input ITC)
                </button>
              </div>
            </CardHeader>
            <CardContent>
              {slabs.length === 0 ? (
                <div className="py-10 text-center text-sm text-muted-foreground">
                  No active {activeSlabTab === 'sales' ? 'sales' : 'purchases'} found in this period.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b border-border text-xs text-muted-foreground bg-muted/40">
                        <th className="text-left py-2.5 px-3 font-semibold">GST Slab</th>
                        <th className="text-right py-2.5 px-3 font-semibold">Invoices</th>
                        <th className="text-right py-2.5 px-3 font-semibold">Notes</th>
                        <th className="text-right py-2.5 px-3 font-semibold">Net Taxable</th>
                        <th className="text-right py-2.5 px-3 font-semibold">CGST</th>
                        <th className="text-right py-2.5 px-3 font-semibold">SGST</th>
                        <th className="text-right py-2.5 px-3 font-semibold">IGST</th>
                        <th className="text-right py-2.5 px-3 font-semibold">Total GST</th>
                        <th className="text-right py-2.5 px-3 font-semibold">Net Value</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {slabs.map((slab) => (
                        <tr key={slab.rate} className="hover:bg-muted/30">
                          <td className="py-2.5 px-3 font-semibold text-foreground">
                            {slab.rate === 0 ? '0% (Exempt / Nil)' : `${slab.rate}%`}
                          </td>
                          <td className="py-2.5 px-3 text-right text-muted-foreground">{slab.invoice_count}</td>
                          <td className="py-2.5 px-3 text-right text-muted-foreground">{slab.note_count}</td>
                          <td className="py-2.5 px-3 text-right font-mono">{formatINR(slab.taxable_amount)}</td>
                          <td className="py-2.5 px-3 text-right font-mono">{formatINR(slab.cgst)}</td>
                          <td className="py-2.5 px-3 text-right font-mono">{formatINR(slab.sgst)}</td>
                          <td className="py-2.5 px-3 text-right font-mono">{formatINR(slab.igst)}</td>
                          <td className="py-2.5 px-3 text-right font-mono font-semibold">{formatINR(slab.total_gst)}</td>
                          <td className="py-2.5 px-3 text-right font-mono font-semibold">{formatINR(slab.total_amount)}</td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot>
                      <tr className="border-t-2 border-border bg-muted/50 font-bold">
                        <td className="py-2.5 px-3">Total</td>
                        <td className="py-2.5 px-3 text-right">{activeTotals.invoice_count}</td>
                        <td className="py-2.5 px-3 text-right">
                          {activeSlabTab === 'sales' ? activeTotals.credit_note_count : activeTotals.note_count}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono">{formatINR(activeTotals.net_taxable)}</td>
                        <td className="py-2.5 px-3 text-right font-mono">{formatINR(activeTotals.cgst)}</td>
                        <td className="py-2.5 px-3 text-right font-mono">{formatINR(activeTotals.sgst)}</td>
                        <td className="py-2.5 px-3 text-right font-mono">{formatINR(activeTotals.igst)}</td>
                        <td className="py-2.5 px-3 text-right font-mono">{formatINR(activeTotals.total_gst)}</td>
                        <td className="py-2.5 px-3 text-right font-mono">{formatINR(activeTotals.total_value)}</td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              )}
            </CardContent>
          </Card>

          {/* Detailed GST Registers (B2B, B2C, CDNR, Purchases ITC) */}
          <Card>
            <CardHeader className="pb-3 space-y-3">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                <div>
                  <CardTitle className="text-base font-bold">Detailed GST Registers</CardTitle>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    Itemized bills separated for GSTR-1 (B2B / B2C / Credit Notes) and GSTR-2B matching (Purchases).
                  </p>
                </div>

                <div className="relative w-full md:w-72">
                  <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
                  <Input
                    placeholder="Search party, GSTIN, invoice..."
                    value={registerSearch}
                    onChange={(e) => setRegisterSearch(e.target.value)}
                    className="pl-9 h-9 text-xs"
                  />
                </div>
              </div>

              <div className="flex flex-wrap gap-1.5 bg-muted/60 p-1 rounded-xl border border-border">
                {REGISTER_TABS.map((tab) => {
                  const isActive = activeRegisterTab === tab.key;
                  const count = (registers[tab.key] || []).length;
                  return (
                    <button
                      key={tab.key}
                      type="button"
                      onClick={() => setActiveRegisterTab(tab.key)}
                      className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                        isActive
                          ? 'bg-card text-foreground shadow-sm border border-border/60'
                          : 'text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      <span>{tab.label}</span>
                      <span className="px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-muted text-muted-foreground">
                        {count}
                      </span>
                    </button>
                  );
                })}
              </div>
            </CardHeader>

            <CardContent>
              {filteredRegisterRows.length === 0 ? (
                <div className="py-10 text-center text-sm text-muted-foreground">
                  {registerSearch.trim()
                    ? 'No matching invoices found for your search.'
                    : `No entries in ${REGISTER_TABS.find((t) => t.key === activeRegisterTab)?.label} for this period.`}
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="border-b border-border text-muted-foreground bg-muted/40">
                        <th className="text-left py-2.5 px-2.5 font-semibold whitespace-nowrap">Date</th>
                        <th className="text-left py-2.5 px-2.5 font-semibold whitespace-nowrap">Invoice / Note No</th>
                        {activeRegisterTab === 'notes' && (
                          <th className="text-left py-2.5 px-2.5 font-semibold whitespace-nowrap">Type</th>
                        )}
                        <th className="text-left py-2.5 px-2.5 font-semibold">Party &amp; GSTIN</th>
                        <th className="text-right py-2.5 px-2.5 font-semibold whitespace-nowrap">Rate</th>
                        <th className="text-right py-2.5 px-2.5 font-semibold whitespace-nowrap">Taxable</th>
                        <th className="text-right py-2.5 px-2.5 font-semibold whitespace-nowrap">CGST</th>
                        <th className="text-right py-2.5 px-2.5 font-semibold whitespace-nowrap">SGST</th>
                        <th className="text-right py-2.5 px-2.5 font-semibold whitespace-nowrap">IGST</th>
                        <th className="text-right py-2.5 px-2.5 font-semibold whitespace-nowrap">Total GST</th>
                        <th className="text-right py-2.5 px-2.5 font-semibold whitespace-nowrap">Bill Total</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {filteredRegisterRows.map((row) => {
                        const partyLink =
                          row.party_id
                            ? row.side === 'SALES'
                              ? `/clients/${row.party_id}`
                              : `/vendors/${row.party_id}`
                            : null;
                        return (
                          <tr key={`${row.side}-${row.id}`} className="hover:bg-muted/30">
                            <td className="py-2.5 px-2.5 whitespace-nowrap text-muted-foreground">
                              {formatDate(row.date)}
                            </td>
                            <td className="py-2.5 px-2.5 whitespace-nowrap font-mono">
                              {row.invoice_number ? (
                                <span className="font-semibold text-foreground">{row.invoice_number}</span>
                              ) : row.total_gst > 0 ? (
                                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-red-50 text-red-700 font-sans text-[10px] font-semibold border border-red-200">
                                  Missing #
                                </span>
                              ) : (
                                <span className="text-muted-foreground">—</span>
                              )}
                            </td>
                            {activeRegisterTab === 'notes' && (
                              <td className="py-2.5 px-2.5 whitespace-nowrap">
                                <span
                                  className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                    row.side === 'SALES'
                                      ? 'bg-blue-50 text-blue-700 border border-blue-200'
                                      : 'bg-purple-50 text-purple-700 border border-purple-200'
                                  }`}
                                >
                                  {row.side === 'SALES' ? 'Sales CN' : row.document_type === 'DEBIT_NOTE' ? 'Purchase DN' : 'Purchase CN'}
                                </span>
                              </td>
                            )}
                            <td className="py-2.5 px-2.5 min-w-[180px]">
                              <div className="flex flex-col">
                                {partyLink ? (
                                  <Link
                                    to={partyLink}
                                    className="font-semibold text-foreground hover:text-primary hover:underline truncate max-w-[220px]"
                                  >
                                    {row.party_name}
                                  </Link>
                                ) : (
                                  <span className="font-semibold text-foreground truncate max-w-[220px]">
                                    {row.party_name}
                                  </span>
                                )}
                                {row.gst_number ? (
                                  <span
                                    className={`font-mono text-[10px] inline-flex items-center gap-1 ${
                                      row.gst_valid === false ? 'text-red-600 font-semibold' : 'text-muted-foreground'
                                    }`}
                                    title={row.gst_valid === false ? 'Invalid 15-character GSTIN format' : undefined}
                                  >
                                    {row.gst_number}
                                    {row.gst_valid === false && <AlertCircle className="h-3 w-3 shrink-0" />}
                                  </span>
                                ) : activeRegisterTab === 'purchases' && row.total_gst > 0 ? (
                                  <span className="text-[10px] text-amber-700 font-medium">
                                    No vendor GSTIN
                                  </span>
                                ) : (
                                  <span className="text-[10px] text-muted-foreground/70">Unregistered / No GSTIN</span>
                                )}
                              </div>
                            </td>
                            <td className="py-2.5 px-2.5 text-right whitespace-nowrap text-muted-foreground">
                              {row.rate}%
                            </td>
                            <td className="py-2.5 px-2.5 text-right font-mono whitespace-nowrap">
                              {formatINR(row.taxable_amount)}
                            </td>
                            <td className="py-2.5 px-2.5 text-right font-mono whitespace-nowrap">
                              {formatINR(row.cgst)}
                            </td>
                            <td className="py-2.5 px-2.5 text-right font-mono whitespace-nowrap">
                              {formatINR(row.sgst)}
                            </td>
                            <td className="py-2.5 px-2.5 text-right font-mono whitespace-nowrap">
                              {formatINR(row.igst)}
                            </td>
                            <td className="py-2.5 px-2.5 text-right font-mono font-semibold whitespace-nowrap">
                              {formatINR(row.total_gst)}
                            </td>
                            <td className="py-2.5 px-2.5 text-right font-mono font-semibold whitespace-nowrap">
                              {formatINR(row.total_amount)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                    <tfoot>
                      <tr className="border-t-2 border-border bg-muted/50 font-bold">
                        <td
                          colSpan={activeRegisterTab === 'notes' ? 5 : 4}
                          className="py-2.5 px-2.5 text-foreground"
                        >
                          Total ({filteredRegisterRows.length} entr{filteredRegisterRows.length === 1 ? 'y' : 'ies'})
                        </td>
                        <td className="py-2.5 px-2.5 text-right font-mono whitespace-nowrap">
                          {formatINR(filteredRegisterTotals.taxable_amount)}
                        </td>
                        <td className="py-2.5 px-2.5 text-right font-mono whitespace-nowrap">
                          {formatINR(filteredRegisterTotals.cgst)}
                        </td>
                        <td className="py-2.5 px-2.5 text-right font-mono whitespace-nowrap">
                          {formatINR(filteredRegisterTotals.sgst)}
                        </td>
                        <td className="py-2.5 px-2.5 text-right font-mono whitespace-nowrap">
                          {formatINR(filteredRegisterTotals.igst)}
                        </td>
                        <td className="py-2.5 px-2.5 text-right font-mono whitespace-nowrap">
                          {formatINR(filteredRegisterTotals.total_gst)}
                        </td>
                        <td className="py-2.5 px-2.5 text-right font-mono whitespace-nowrap">
                          {formatINR(filteredRegisterTotals.total_amount)}
                        </td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              )}
            </CardContent>
          </Card>
        </>
      ) : null}

      <Modal isOpen={isPrintExportOpen} onClose={() => setIsPrintExportOpen(false)} title="Print / Export GST Report">
        <div className="space-y-5">
          <div className="rounded-lg border border-border bg-muted/40 px-3.5 py-2.5 text-xs text-muted-foreground flex items-center justify-between gap-2">
            <span>
              Period: <strong className="text-foreground">{activePeriodLabel}</strong>
            </span>
            {summary?.company?.gst_number && (
              <span className="font-mono text-foreground font-semibold">
                GSTIN: {summary.company.gst_number}
              </span>
            )}
          </div>

          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <Label className="text-xs uppercase tracking-wider text-muted-foreground font-semibold">
                Sections to Include in Print ({selectedSectionCount}/{GST_PRINT_SECTIONS.length})
              </Label>
              {selectedSectionCount < GST_PRINT_SECTIONS.length && (
                <button
                  type="button"
                  onClick={resetPrintSections}
                  className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
                >
                  <RotateCcw size={12} /> Select All
                </button>
              )}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
              {GST_PRINT_SECTIONS.map((sec) => {
                const checked = Boolean(printSections[sec.key]);
                return (
                  <label
                    key={sec.key}
                    className={`flex items-center gap-2.5 px-2.5 py-2 rounded-lg border text-xs cursor-pointer transition-colors ${
                      checked
                        ? 'bg-card border-primary/30 text-foreground'
                        : 'bg-muted/30 border-border text-muted-foreground hover:bg-muted/60'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => togglePrintSection(sec.key)}
                      className="h-3.5 w-3.5 rounded accent-primary cursor-pointer shrink-0"
                    />
                    <span className="truncate">{sec.label}</span>
                  </label>
                );
              })}
            </div>
          </div>

          <p className="text-xs text-muted-foreground">
            <strong>Export CA Excel (.xlsx)</strong> downloads the complete 5-sheet workbook (GSTR-3B Summary, B2B Sales, B2C Sales, Credit/Debit Notes, and Purchases ITC) ready for filing.
          </p>

          <div className="flex flex-wrap justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => setIsPrintExportOpen(false)} disabled={exporting}>
              Cancel
            </Button>
            <Button variant="outline" onClick={handleExportExcel} disabled={exporting || !summary}>
              {exporting ? <Loader2 size={16} className="mr-1.5 animate-spin" /> : <FileSpreadsheet size={16} className="mr-1.5" />}
              {exporting ? 'Exporting...' : 'Export CA Excel (.xlsx)'}
            </Button>
            <Button onClick={handlePrintGst} disabled={exporting || !summary}>
              <Printer size={16} className="mr-1.5" /> Print / Save PDF
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
