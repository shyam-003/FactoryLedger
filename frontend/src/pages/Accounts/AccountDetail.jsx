import { saveAs } from 'file-saver';
import {
  AlertCircle,
  ArrowDownLeft,
  ArrowLeft,
  ArrowUpDown,
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  FileSpreadsheet,
  Loader2,
  Pencil,
  Plus,
  Printer,
  RotateCcw,
  Search,
  Trash2,
  Upload,
  UserCheck,
  Wallet,
  X
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useConfirm } from '../../components/ConfirmDialog';
import AccountExcelImportModal from '../../components/AccountExcelImportModal';
import DateRangeFilter from '../../components/DateRangeFilter';
import PartyCombobox from '../../components/PartyCombobox';
import SummaryCard from '../../components/SummaryCard';
import { Button } from '../../components/ui/Button';
import { Card, CardContent, CardHeader } from '../../components/ui/Card';
import { Input, Label } from '../../components/ui/Input';
import { Modal } from '../../components/ui/Modal';
import api from '../../lib/api';
import { isValidDecimalInput, round2 } from '../../utils/amount';
import { formatDate, getIndiaTodayIso, isoToDmy, validateDateIso } from '../../utils/date';
import { resolveFilterToExactPeriodLabel } from '../../utils/reportFilename';
import { ACCOUNT_ENTRY_COLUMNS, printAccountPassbookReport } from '../../utils/transactionPrintReport';

const ACCOUNT_COLS_STORAGE_KEY = 'factoryledger_export_cols_account_passbook';
const ALL_ACCOUNT_COL_KEYS = ACCOUNT_ENTRY_COLUMNS.map((c) => c.key);
const DEFAULT_PAGE_SIZE = 50;
const EXPORT_PERIOD_OPTIONS = [
  { value: 'all', label: 'All Time' },
  { value: 'today', label: 'Today' },
  { value: 'week', label: 'This Week' },
  { value: 'month', label: 'This Month' },
  { value: 'quarter', label: 'This Quarter' },
  { value: 'year', label: 'This Financial Year (April–March)' },
  { value: 'custom', label: 'Custom Date Range' }
];
const QUICK_FILTER_PRESETS = new Set(['all', 'today', 'week', 'month', 'quarter', 'year']);

function getPageNumbers(currentPage, totalPages) {
  if (totalPages <= 7) {
    return Array.from({ length: totalPages }, (_, i) => i + 1);
  }
  const pages = [1];
  const start = Math.max(2, currentPage - 1);
  const end = Math.min(totalPages - 1, currentPage + 1);
  if (start > 2) pages.push('ellipsis-left');
  for (let p = start; p <= end; p++) pages.push(p);
  if (end < totalPages - 1) pages.push('ellipsis-right');
  pages.push(totalPages);
  return pages;
}

function loadSavedAccountCols() {
  try {
    const saved = JSON.parse(localStorage.getItem(ACCOUNT_COLS_STORAGE_KEY) || 'null');
    if (Array.isArray(saved)) {
      const valid = saved.filter((k) => ALL_ACCOUNT_COL_KEYS.includes(k));
      if (valid.length > 0) return valid;
    }
  } catch {
    // ignore storage errors
  }
  return ALL_ACCOUNT_COL_KEYS;
}

function formatSignedINR(value) {
  const num = round2(value || 0);
  const abs = Math.abs(num).toLocaleString('en-IN', { maximumFractionDigits: 2 });
  return num < 0 ? `-₹${abs}` : `₹${abs}`;
}

function getPeriodLabel(filter, extras = []) {
  const base = resolveFilterToExactPeriodLabel(filter);
  const cleanExtras = extras.filter(Boolean);
  return cleanExtras.length ? `${base} · ${cleanExtras.join(' · ')}` : base;
}

function toIsoYmd(dateValue) {
  if (!dateValue) return '';
  if (typeof dateValue === 'string' && /^\d{4}-\d{2}-\d{2}/.test(dateValue)) {
    return dateValue.slice(0, 10);
  }
  const d = new Date(dateValue);
  if (Number.isNaN(d.getTime())) return '';
  return d.toISOString().slice(0, 10);
}

export default function AccountDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const confirm = useConfirm();
  const role = localStorage.getItem('role');
  const isOwner = role === 'OWNER';
  const today = getIndiaTodayIso();

  const [account, setAccount] = useState(null);
  const [entries, setEntries] = useState([]);
  const [hasSubFilter, setHasSubFilter] = useState(false);
  const [isModeFilteredResponse, setIsModeFilteredResponse] = useState(false);
  const [summary, setSummary] = useState({
    accountOpeningBalance: 0,
    openingBalance: 0,
    totalCredit: 0,
    totalDebit: 0,
    netChange: 0,
    closingBalance: 0,
    count: 0
  });
  const [accountModes, setAccountModes] = useState([]);
  const [companyProjects, setCompanyProjects] = useState([]);
  const [companyModes, setCompanyModes] = useState([]);
  const projectsLoadedRef = useRef(false);
  const companyModesLoadedRef = useRef(false);
  const [pagination, setPagination] = useState({
    page: 1,
    pageSize: DEFAULT_PAGE_SIZE,
    totalCount: 0,
    totalPages: 1,
    hasPrevPage: false,
    hasNextPage: false,
    pageOpeningBalance: 0
  });
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [fetchingPage, setFetchingPage] = useState(false);

  // Filters & sorting
  const [filter, setFilter] = useState({ start: 'all', end: '' });
  const [modeFilter, setModeFilter] = useState('ALL');
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [sortOrder, setSortOrder] = useState('desc'); // 'desc' (Newest First) | 'asc' (Oldest First)

  // Fast entry state (remembers last used date & project)
  const [lastUsedDate, setLastUsedDate] = useState(today);
  const [lastUsedProject, setLastUsedProject] = useState('');
  const descriptionInputRef = useRef(null);

  // Add / Edit Entry Modal
  const [isEntryModalOpen, setIsEntryModalOpen] = useState(false);
  const [editingEntry, setEditingEntry] = useState(null);
  const [isSubmittingEntry, setIsSubmittingEntry] = useState(false);
  const [entryDateError, setEntryDateError] = useState('');
  const [entryForm, setEntryForm] = useState({
    date: today,
    entry_type: 'DEBIT',
    mode: '',
    description: '',
    project: '',
    amount: '',
    remarks: ''
  });

  // Print / Export Modal
  const [isPrintExportOpen, setIsPrintExportOpen] = useState(false);
  const [isImportModalOpen, setIsImportModalOpen] = useState(false);
  const [exportPeriod, setExportPeriod] = useState('all');
  const [exportCustomRange, setExportCustomRange] = useState({ start: '', end: '' });
  const [exportDateErrors, setExportDateErrors] = useState({ start: '', end: '' });
  const [selectedCols, setSelectedCols] = useState(loadSavedAccountCols);
  const [includeSummary, setIncludeSummary] = useState(true);
  const [printing, setPrinting] = useState(false);
  const [exporting, setExporting] = useState(false);

  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedSearch(search.trim());
      setPage(1);
    }, 200);
    return () => clearTimeout(t);
  }, [search]);

  const buildQueryParams = useCallback(
    ({ includeAll = false, overrideSort = null, overridePage = null, overrideFilter = null } = {}) => {
      const activeFilter = overrideFilter || filter;
      const params = new URLSearchParams();
      if (activeFilter.start) params.set('start', activeFilter.start);
      if (activeFilter.end) params.set('end', activeFilter.end);
      if (modeFilter !== 'ALL') params.set('mode', modeFilter);
      if (debouncedSearch) params.set('search', debouncedSearch);
      params.set('sort', overrideSort || sortOrder);
      if (includeAll) {
        params.set('all', 'true');
      } else {
        params.set('page', String(overridePage ?? page));
        params.set('pageSize', String(DEFAULT_PAGE_SIZE));
      }
      return params;
    },
    [filter, modeFilter, debouncedSearch, sortOrder, page]
  );

  const fetchAccountModes = useCallback(async () => {
    try {
      const resp = await api.get(`/accounts/${id}/modes`);
      setAccountModes(resp.data?.accountModes || []);
    } catch (err) {
      console.error('fetch account modes', err);
    }
  }, [id]);

  const ensureProjectOptions = useCallback(async ({ force = false } = {}) => {
    if (!force && projectsLoadedRef.current) return;
    try {
      const resp = await api.get('/accounts/meta?only=projects');
      setCompanyProjects(resp.data?.projects || []);
      projectsLoadedRef.current = true;
    } catch (err) {
      console.error('fetch project options', err);
    }
  }, []);

  const ensureEntryOptions = useCallback(async ({ force = false } = {}) => {
    if (!force && projectsLoadedRef.current && companyModesLoadedRef.current) return;
    try {
      if (force || (!projectsLoadedRef.current && !companyModesLoadedRef.current)) {
        const resp = await api.get('/accounts/meta?only=entry-options');
        setCompanyProjects(resp.data?.projects || []);
        setCompanyModes(resp.data?.modes || []);
        projectsLoadedRef.current = true;
        companyModesLoadedRef.current = true;
      } else if (!companyModesLoadedRef.current) {
        const resp = await api.get('/accounts/meta?only=modes');
        setCompanyModes(resp.data?.modes || []);
        companyModesLoadedRef.current = true;
      } else if (!projectsLoadedRef.current) {
        await ensureProjectOptions({ force: true });
      }
    } catch (err) {
      console.error('fetch entry options', err);
    }
  }, [ensureProjectOptions]);

  const fetchAccount = useCallback(async () => {
    setFetchingPage(true);
    try {
      const params = buildQueryParams();
      const resp = await api.get(`/accounts/${id}?${params.toString()}`);
      setAccount(resp.data.account);
      setEntries(resp.data.entries || []);
      setHasSubFilter(Boolean(resp.data.hasSubFilter));
      const responseModeFiltered = Boolean(resp.data.isModeFiltered);
      setIsModeFilteredResponse(responseModeFiltered);
      setSummary(responseModeFiltered ? null : (resp.data.summary || {}));
      const nextPagination = resp.data.pagination || {
        page: 1,
        pageSize: DEFAULT_PAGE_SIZE,
        totalCount: responseModeFiltered ? null : (resp.data.entries || []).length,
        totalPages: responseModeFiltered ? null : 1,
        hasPrevPage: false,
        hasNextPage: false,
        pageOpeningBalance: responseModeFiltered ? null : (resp.data.summary?.openingBalance || 0)
      };
      setPagination(nextPagination);
      if (nextPagination.page && nextPagination.page !== page) {
        setPage(nextPagination.page);
      }
    } catch (err) {
      console.error('fetch account detail', err);
      if (err.response?.status === 404) {
        toast.error('Account not found');
        navigate('/accounts', { replace: true });
      } else {
        toast.error(err.response?.data?.error || 'Failed to load account');
      }
    } finally {
      setLoading(false);
      setFetchingPage(false);
    }
  }, [id, buildQueryParams, navigate, page]);

  const refreshAfterEntryMutation = useCallback(({ skipFetchAccount = false } = {}) => {
    if (!skipFetchAccount) {
      fetchAccount();
    }
    fetchAccountModes();
    if (projectsLoadedRef.current && companyModesLoadedRef.current) {
      ensureEntryOptions({ force: true });
    } else if (projectsLoadedRef.current) {
      ensureProjectOptions({ force: true });
    }
  }, [fetchAccount, fetchAccountModes, ensureEntryOptions, ensureProjectOptions]);

  useEffect(() => {
    fetchAccountModes();
  }, [fetchAccountModes]);

  useEffect(() => {
    fetchAccount();
  }, [fetchAccount]);

  const modeComboboxItems = useMemo(
    () => companyModes.map((m) => ({ id: m, name: m })),
    [companyModes]
  );

  const projectComboboxItems = useMemo(
    () => companyProjects.map((p) => ({ id: p, name: p })),
    [companyProjects]
  );

  const displayedEntries = entries;

  const openAddEntryModal = (defaultType = 'DEBIT') => {
    setEditingEntry(null);
    setEntryDateError('');
    setEntryForm({
      date: lastUsedDate || today,
      entry_type: defaultType,
      mode: defaultType === 'CREDIT' ? 'Rec.' : '',
      description: '',
      project: lastUsedProject || '',
      amount: '',
      remarks: ''
    });
    setIsEntryModalOpen(true);
    ensureEntryOptions();
  };

  const openEditEntryModal = (entry) => {
    setEditingEntry(entry);
    setEntryDateError('');
    setEntryForm({
      date: toIsoYmd(entry.date) || today,
      entry_type: entry.entry_type || 'DEBIT',
      mode: entry.mode || '',
      description: entry.description || '',
      project: entry.project || '',
      amount: entry.amount != null ? String(entry.amount) : '',
      remarks: entry.remarks || ''
    });
    setIsEntryModalOpen(true);
    ensureEntryOptions();
  };

  const openImportModal = () => {
    setIsImportModalOpen(true);
    ensureProjectOptions();
  };

  const submitEntry = async (keepOpenAfterSave = false) => {
    if (isSubmittingEntry) return;
    if (entryDateError) {
      toast.error(entryDateError);
      return;
    }
    const dateErr = validateDateIso(entryForm.date, { label: 'Entry date', allowFuture: false });
    if (dateErr) {
      setEntryDateError(dateErr);
      toast.error(dateErr);
      return;
    }
    if (!entryForm.description.trim()) {
      toast.error('Description is required');
      return;
    }
    if (!entryForm.amount || Number(entryForm.amount) <= 0) {
      toast.error('Enter a valid amount greater than zero');
      return;
    }
    setIsSubmittingEntry(true);
    try {
      const payload = {
        date: entryForm.date,
        entry_type: entryForm.entry_type,
        mode: entryForm.mode.trim() || null,
        description: entryForm.description.trim(),
        project: entryForm.project.trim() || null,
        amount: entryForm.amount,
        remarks: entryForm.remarks.trim() || null
      };

      if (editingEntry) {
        await api.put(`/accounts/${id}/entries/${editingEntry.id}`, payload);
        toast.success('Entry updated');
        setIsEntryModalOpen(false);
        setEditingEntry(null);
      } else {
        await api.post(`/accounts/${id}/entries`, payload);
        setLastUsedDate(entryForm.date);
        setLastUsedProject(entryForm.project.trim());
        toast.success(keepOpenAfterSave ? 'Saved — ready for next entry' : 'Entry saved');
        if (keepOpenAfterSave) {
          setEntryForm((prev) => ({
            ...prev,
            description: '',
            amount: '',
            remarks: ''
          }));
          setTimeout(() => descriptionInputRef.current?.focus(), 30);
        } else {
          setIsEntryModalOpen(false);
        }
      }
      refreshAfterEntryMutation();
    } catch (err) {
      console.error('save account entry', err);
      toast.error(err.response?.data?.error || 'Failed to save entry');
    } finally {
      setIsSubmittingEntry(false);
    }
  };

  const handleEntryFormSubmit = (e) => {
    e.preventDefault();
    submitEntry(false);
  };

  const handleDeleteEntry = async (entry) => {
    const confirmed = await confirm({
      title: 'Delete Entry',
      message: `Delete "${entry.description}" (${formatSignedINR(entry.amount)}) on ${formatDate(entry.date)}?`,
      confirmLabel: 'Delete Entry'
    });
    if (!confirmed) return;
    try {
      await api.delete(`/accounts/${id}/entries/${entry.id}`);
      toast.success('Entry deleted');
      if (entries.length <= 1 && page > 1) {
        setPage((p) => Math.max(1, p - 1));
        refreshAfterEntryMutation({ skipFetchAccount: true });
      } else {
        refreshAfterEntryMutation();
      }
    } catch (err) {
      console.error('delete entry', err);
      toast.error(err.response?.data?.error || 'Failed to delete entry');
    }
  };

  const handleDeleteAccount = async () => {
    if (!account) return;
    const confirmed = await confirm({
      title: 'Delete Employee Account',
      message: `Delete "${account.name}" and all its entries? This does not affect your main company ledger or payroll.`,
      confirmLabel: 'Delete Account'
    });
    if (!confirmed) return;
    try {
      await api.delete(`/accounts/${id}`);
      toast.success('Account removed');
      navigate('/accounts', { replace: true });
    } catch (err) {
      toast.error(err.response?.data?.error || 'Failed to delete account');
    }
  };

  const clearSubFilters = () => {
    setModeFilter('ALL');
    setSearch('');
    setPage(1);
  };

  const handleDateFilterChange = (nextFilter) => {
    setFilter(nextFilter);
    setPage(1);
  };

  const isModeFiltered = modeFilter !== 'ALL';
  const hideBalancesAndTotals = isModeFiltered || isModeFilteredResponse || !summary;
  const availableExportCols = isModeFiltered
    ? ACCOUNT_ENTRY_COLUMNS.filter((c) => c.key !== 'balance')
    : ACCOUNT_ENTRY_COLUMNS;
  const visibleSelectedCols = selectedCols.filter((k) => availableExportCols.some((c) => c.key === k));
  const hasExportableEntries = isModeFiltered
    ? (entries.length > 0 || pagination.page > 1)
    : (summary?.count || 0) > 0;

  const toggleCol = (key) => {
    let next;
    if (selectedCols.includes(key)) {
      if (visibleSelectedCols.length <= 1) {
        toast.error('At least one column must remain selected');
        return;
      }
      next = selectedCols.filter((k) => k !== key);
    } else {
      const nextSet = new Set([...selectedCols, key]);
      next = ALL_ACCOUNT_COL_KEYS.filter((k) => nextSet.has(k));
    }
    setSelectedCols(next);
    try {
      localStorage.setItem(ACCOUNT_COLS_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore storage errors
    }
  };

  const resetCols = () => {
    setSelectedCols(ALL_ACCOUNT_COL_KEYS);
    try {
      localStorage.setItem(ACCOUNT_COLS_STORAGE_KEY, JSON.stringify(ALL_ACCOUNT_COL_KEYS));
    } catch {
      // ignore storage errors
    }
  };

  const openPrintExportModal = () => {
    if (filter.start && QUICK_FILTER_PRESETS.has(filter.start)) {
      setExportPeriod(filter.start);
      setExportCustomRange({ start: '', end: '' });
    } else if (filter.start || filter.end) {
      setExportPeriod('custom');
      setExportCustomRange({ start: filter.start || '', end: filter.end || '' });
    } else {
      setExportPeriod('all');
      setExportCustomRange({ start: '', end: '' });
    }
    setExportDateErrors({ start: '', end: '' });
    setIsPrintExportOpen(true);
  };

  const isExportCustomStartFuture =
    exportPeriod === 'custom' && Boolean(exportCustomRange.start && exportCustomRange.start > today);
  const isExportCustomEndFuture =
    exportPeriod === 'custom' && Boolean(exportCustomRange.end && exportCustomRange.end > today);
  const isExportCustomReversed =
    exportPeriod === 'custom' &&
    Boolean(exportCustomRange.start && exportCustomRange.end && exportCustomRange.start > exportCustomRange.end);
  const exportCustomRangeError =
    exportPeriod === 'custom'
      ? exportDateErrors.start ||
        exportDateErrors.end ||
        (isExportCustomStartFuture ? `Start date cannot be after today (${isoToDmy(today)}).` : '') ||
        (isExportCustomEndFuture ? `End date cannot be after today (${isoToDmy(today)}).` : '') ||
        (isExportCustomReversed ? 'Start date cannot be after end date.' : '')
      : '';
  const resolvedExportFilter =
    exportPeriod === 'custom'
      ? { start: exportCustomRange.start, end: exportCustomRange.end }
      : { start: exportPeriod, end: '' };
  const isExportCustomIncomplete =
    exportPeriod === 'custom' && (!exportCustomRange.start || !exportCustomRange.end);

  const validateExportPeriod = () => {
    if (exportPeriod !== 'custom') return true;
    if (exportCustomRangeError) {
      toast.error(exportCustomRangeError);
      return false;
    }
    if (!exportCustomRange.start || !exportCustomRange.end) {
      toast.error('Please select both start and end dates');
      return false;
    }
    const startErr = validateDateIso(exportCustomRange.start, { label: 'Start date', allowFuture: false });
    if (startErr) {
      toast.error(startErr);
      return false;
    }
    const endErr = validateDateIso(exportCustomRange.end, { label: 'End date', allowFuture: false });
    if (endErr) {
      toast.error(endErr);
      return false;
    }
    if (exportCustomRange.start > exportCustomRange.end) {
      toast.error('Start date cannot be after end date.');
      return false;
    }
    return true;
  };

  const handleExportExcel = async () => {
    if (!validateExportPeriod()) return;
    setExporting(true);
    try {
      const params = buildQueryParams({
        includeAll: true,
        overrideSort: 'asc',
        overrideFilter: resolvedExportFilter
      });
      params.delete('all');
      if (visibleSelectedCols.length > 0) {
        params.set('columns', visibleSelectedCols.join(','));
      }
      try {
        const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
        if (tz) params.set('tz', tz);
      } catch {
        // ignore timezone detection error
      }

      const resp = await api.get(`/accounts/${id}/export?${params.toString()}`, {
        responseType: 'blob'
      });

      const disposition = resp.headers?.['content-disposition'] || '';
      const match = /filename="?([^";]+)"?/i.exec(disposition);
      const fallbackName = `Expense-Sheet_${(account?.name || 'Account').replace(/[^a-zA-Z0-9_-]+/g, '-')}.xlsx`;
      const filename = match?.[1] || fallbackName;

      const blob = new Blob([resp.data], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      });
      saveAs(blob, filename);
      toast.success('Expense sheet exported to Excel.');
      setIsPrintExportOpen(false);
    } catch (err) {
      let message = 'Failed to export Excel.';
      if (err.response?.data instanceof Blob) {
        try {
          const text = await err.response.data.text();
          const parsed = JSON.parse(text);
          if (parsed?.error) message = parsed.error;
        } catch {
          // keep fallback message
        }
      } else if (err.response?.data?.error) {
        message = err.response.data.error;
      }
      toast.error(message);
    } finally {
      setExporting(false);
    }
  };

  const handlePrintPdf = async () => {
    if (!validateExportPeriod()) return;
    setPrinting(true);
    try {
      const params = buildQueryParams({
        includeAll: true,
        overrideSort: 'asc',
        overrideFilter: resolvedExportFilter
      });
      const [allRes, companyRes] = await Promise.all([
        api.get(`/accounts/${id}?${params.toString()}`),
        api.get('/company/profile').catch(() => ({ data: null }))
      ]);
      const allEntries = allRes.data?.entries || [];
      if (allEntries.length === 0) {
        toast.error('No entries available to print for the selected period.');
        return;
      }
      const modeFilteredPrint = Boolean(allRes.data?.isModeFiltered || isModeFiltered);
      const extraLabels = [
        modeFilter !== 'ALL' ? `Mode: ${modeFilter === '__UNSPECIFIED__' ? 'Unspecified' : modeFilter}` : null
      ];
      printAccountPassbookReport({
        account,
        entries: allEntries,
        summary: modeFilteredPrint ? null : (allRes.data?.summary || summary),
        hasSubFilter,
        omitBalancesAndTotals: modeFilteredPrint,
        company: companyRes.data,
        selectedColumns: visibleSelectedCols,
        periodLabel: getPeriodLabel(resolvedExportFilter, extraLabels),
        filter: resolvedExportFilter,
        includeSummary: modeFilteredPrint ? false : includeSummary
      });
      setIsPrintExportOpen(false);
    } catch (err) {
      toast.error(err.response?.data?.error || 'Failed to prepare print report.');
    } finally {
      setPrinting(false);
    }
  };

  if (loading) {
    return <div className="py-12 text-center text-muted-foreground font-medium">Loading account passbook…</div>;
  }

  if (!account) {
    return <div className="py-12 text-center text-red-600 font-medium">Account not found</div>;
  }

  const accountStatus = (account.status || 'ACTIVE').toUpperCase();
  const statusMeta =
    accountStatus === 'ACTIVE'
      ? { label: 'Active', pill: 'bg-emerald-50 text-emerald-800 border-emerald-200', dot: 'bg-emerald-500' }
      : accountStatus === 'ON_LEAVE'
        ? { label: 'On Leave', pill: 'bg-amber-50 text-amber-800 border-amber-200', dot: 'bg-amber-500' }
        : accountStatus === 'TERMINATED'
          ? { label: 'Terminated', pill: 'bg-red-50 text-red-800 border-red-200', dot: 'bg-red-500' }
          : { label: 'Closed', pill: 'bg-slate-100 text-slate-700 border-slate-200', dot: 'bg-slate-400' };
  const showOpeningRow =
    !hideBalancesAndTotals &&
    !hasSubFilter &&
    (Number(summary?.openingBalance || 0) !== 0 || filter.start !== 'all');
  const closingBalance = round2(summary?.closingBalance || 0);
  const balanceCaption =
    closingBalance > 0
      ? 'With employee'
      : closingBalance < 0
        ? 'Payable to employee'
        : 'Settled';

  return (
    <div className="space-y-6 animate-fade-in">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
        <div>
          <Link
            to="/accounts"
            className="mb-2 -ml-2 inline-flex min-h-9 items-center gap-2 rounded-md px-2 text-sm font-medium text-primary hover:bg-muted"
          >
            <ArrowLeft size={16} />
            Back to Accounts
          </Link>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-3xl font-bold tracking-tight">{account.name}</h1>
            <span
              className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold border ${statusMeta.pill}`}
            >
              <span className={`w-1.5 h-1.5 rounded-full ${statusMeta.dot}`} />
              {statusMeta.label}
            </span>
            {account.employee_id && isOwner && (
              <Link
                to={`/employees/${account.employee_id}`}
                className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-medium bg-primary/10 text-primary hover:bg-primary/20 transition-colors"
              >
                <UserCheck size={12} /> View Employee Profile
              </Link>
            )}
          </div>
          <p className="text-sm text-muted-foreground mt-1">
            {[account.phone, account.notes || 'Standalone employee passbook (not linked to company ledger)']
              .filter(Boolean)
              .join(' · ')}
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={openImportModal}>
            <Upload size={15} className="mr-1.5" /> Import Excel
          </Button>
          <Button variant="outline" onClick={openPrintExportModal}>
            <Printer size={15} className="mr-1.5" /> Print / Export
          </Button>
          {isOwner && (
            <Button
              variant="outline"
              className="text-red-600 border-red-200 hover:bg-red-50 hover:text-red-700"
              onClick={handleDeleteAccount}
              title="Delete Account"
            >
              <Trash2 size={15} />
            </Button>
          )}
          <Button onClick={() => openAddEntryModal('DEBIT')}>
            <Plus size={16} className="mr-1.5" /> Add Entry
          </Button>
        </div>
      </div>

      {/* Date Range Filter (defaults to All Time for 10-year sheets) */}
      <DateRangeFilter defaultValue="all" onFilterChange={handleDateFilterChange} />

      {/* Summary Cards (hidden while payment-mode filter is active) */}
      {!hideBalancesAndTotals && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <SummaryCard
            title={filter.start === 'all' ? 'Opening Balance' : 'Period Opening Bal.'}
            value={formatSignedINR(summary?.openingBalance || 0)}
            icon={Wallet}
          />
          <SummaryCard
            title={hasSubFilter ? 'Filtered Credit' : 'Total Credit (Received)'}
            value={formatSignedINR(summary?.totalCredit || 0)}
            icon={ArrowDownLeft}
          />
          <SummaryCard
            title={hasSubFilter ? 'Filtered Debit' : 'Total Debit (Spent)'}
            value={formatSignedINR(summary?.totalDebit || 0)}
            icon={ArrowUpRight}
          />
          <SummaryCard
            title={hasSubFilter ? `Closing Bal. (${balanceCaption})` : `Closing Balance (${balanceCaption})`}
            value={formatSignedINR(closingBalance)}
            icon={Wallet}
          />
        </div>
      )}

      {/* Passbook Table Card */}
      <Card>
        <CardHeader className="pb-3">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5 flex-1">
              <div className="relative flex-1 min-w-[210px] max-w-sm">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                <Input
                  type="search"
                  placeholder="Search description, project, mode, remarks..."
                  className="pl-9"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
              </div>
              <select
                value={modeFilter}
                onChange={(e) => {
                  setModeFilter(e.target.value);
                  setPage(1);
                }}
                className="h-10 rounded-lg border border-input bg-background px-3 text-sm focus:outline-none focus:ring-1 focus:ring-primary cursor-pointer"
              >
                <option value="ALL">All Modes</option>
                {accountModes.map((m) => (
                  <option key={m} value={m}>{m}</option>
                ))}
              </select>
              {hasSubFilter && (
                <button
                  type="button"
                  onClick={clearSubFilters}
                  className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline px-2 py-1"
                >
                  <X size={13} /> Reset
                </button>
              )}
            </div>

            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setSortOrder((prev) => (prev === 'asc' ? 'desc' : 'asc'));
                  setPage(1);
                }}
                title="Toggle chronological sort order"
              >
                <ArrowUpDown size={14} className="mr-1.5" />
                {sortOrder === 'asc' ? 'Oldest First' : 'Newest First'}
              </Button>
            </div>
          </div>
        </CardHeader>

        <CardContent>
          <div className="overflow-x-auto rounded-md border border-border w-full">
            <table className="w-full text-sm text-left min-w-[860px]">
              <thead className="bg-muted/50 text-xs uppercase border-b border-border">
                <tr>
                  <th className="px-4 py-3 font-medium w-14">Sr. No</th>
                  <th className="px-4 py-3 font-medium whitespace-nowrap">Date</th>
                  <th className="px-4 py-3 font-medium whitespace-nowrap">Mode</th>
                  <th className="px-4 py-3 font-medium">Description</th>
                  <th className="px-4 py-3 font-medium">Project</th>
                  <th className="px-4 py-3 font-medium text-right whitespace-nowrap">Debit (₹)</th>
                  <th className="px-4 py-3 font-medium text-right whitespace-nowrap">Credit (₹)</th>
                  {!hideBalancesAndTotals && (
                    <th className="px-4 py-3 font-medium text-right whitespace-nowrap">Bal. (₹)</th>
                  )}
                  <th className="px-4 py-3 font-medium">Remarks</th>
                  <th className="px-4 py-3 font-medium text-right">Action</th>
                </tr>
              </thead>
              <tbody className={`divide-y divide-border ${fetchingPage ? 'opacity-60 transition-opacity' : ''}`}>
                {!hideBalancesAndTotals && sortOrder === 'asc' && pagination.page === 1 && showOpeningRow && (
                  <tr className="bg-muted/30 font-medium text-muted-foreground">
                    <td className="px-4 py-2.5">—</td>
                    <td className="px-4 py-2.5">—</td>
                    <td className="px-4 py-2.5">—</td>
                    <td className="px-4 py-2.5 text-foreground font-semibold" colSpan="4">
                      {filter.start === 'all' ? 'Opening Balance' : 'Opening Balance (Carried Forward)'}
                    </td>
                    <td className="px-4 py-2.5 text-right font-semibold text-foreground">
                      {formatSignedINR(summary?.openingBalance || 0)}
                    </td>
                    <td className="px-4 py-2.5" colSpan="2" />
                  </tr>
                )}
                {!hideBalancesAndTotals && sortOrder === 'asc' && pagination.page > 1 && displayedEntries.length > 0 && (
                  <tr className="bg-muted/30 font-medium text-muted-foreground">
                    <td className="px-4 py-2.5">—</td>
                    <td className="px-4 py-2.5">—</td>
                    <td className="px-4 py-2.5">—</td>
                    <td className="px-4 py-2.5 text-foreground font-semibold" colSpan="4">
                      Balance Brought Forward (before Page {pagination.page})
                    </td>
                    <td className="px-4 py-2.5 text-right font-semibold text-foreground">
                      {formatSignedINR(pagination.pageOpeningBalance || 0)}
                    </td>
                    <td className="px-4 py-2.5" colSpan="2" />
                  </tr>
                )}

                {displayedEntries.length === 0 ? (
                  <tr>
                    <td colSpan={hideBalancesAndTotals ? 9 : 10} className="px-4 py-10 text-center text-muted-foreground">
                      {hasSubFilter
                        ? 'No entries match your active filters.'
                        : 'No entries recorded yet. Click "Add Entry" to record Credit (received) or Debit (spent).'}
                    </td>
                  </tr>
                ) : (
                  displayedEntries.map((entry) => {
                    const bal = round2(entry.balance || 0);
                    return (
                      <tr key={entry.id} className="hover:bg-muted/40 transition-colors">
                        <td className="px-4 py-3 text-muted-foreground tabular-nums">{entry.sr_no}</td>
                        <td className="px-4 py-3 whitespace-nowrap">{formatDate(entry.date)}</td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          {entry.mode ? (
                            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium bg-slate-100 text-slate-800 border border-slate-200">
                              {entry.mode}
                            </span>
                          ) : (
                            <span className="text-muted-foreground">—</span>
                          )}
                        </td>
                        <td className="px-4 py-3 font-medium text-foreground">{entry.description}</td>
                        <td className="px-4 py-3 text-muted-foreground">{entry.project || '—'}</td>
                        <td className="px-4 py-3 text-right font-semibold tabular-nums text-red-700">
                          {entry.debit != null ? formatSignedINR(entry.debit) : <span className="text-slate-400 font-normal">—</span>}
                        </td>
                        <td className="px-4 py-3 text-right font-semibold tabular-nums text-emerald-700">
                          {entry.credit != null ? formatSignedINR(entry.credit) : <span className="text-slate-400 font-normal">—</span>}
                        </td>
                        {!hideBalancesAndTotals && (
                          <td
                            className={`px-4 py-3 text-right font-semibold tabular-nums ${
                              bal < 0
                                ? 'text-red-700'
                                : bal > 0
                                  ? 'text-slate-900'
                                  : 'text-slate-500'
                            }`}
                          >
                            {formatSignedINR(bal)}
                          </td>
                        )}
                        <td className="px-4 py-3 text-muted-foreground max-w-[200px] truncate" title={entry.remarks || ''}>
                          {entry.remarks || '—'}
                        </td>
                        <td className="px-4 py-3 text-right">
                          <div className="flex justify-end gap-1">
                            <Button
                              variant="ghost"
                              size="icon"
                              onClick={() => openEditEntryModal(entry)}
                              title="Edit Entry"
                            >
                              <Pencil size={15} />
                            </Button>
                            {isOwner && (
                              <Button
                                variant="ghost"
                                size="icon"
                                className="text-red-500 hover:text-red-700 hover:bg-red-50"
                                onClick={() => handleDeleteEntry(entry)}
                                title="Delete Entry"
                              >
                                <Trash2 size={15} />
                              </Button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}

                {!hideBalancesAndTotals && showOpeningRow && sortOrder === 'desc' && pagination.page === pagination.totalPages && (
                  <tr className="bg-muted/30 font-medium text-muted-foreground">
                    <td className="px-4 py-2.5">—</td>
                    <td className="px-4 py-2.5">—</td>
                    <td className="px-4 py-2.5">—</td>
                    <td className="px-4 py-2.5 text-foreground font-semibold" colSpan="4">
                      {filter.start === 'all' ? 'Opening Balance' : 'Opening Balance (Carried Forward)'}
                    </td>
                    <td className="px-4 py-2.5 text-right font-semibold text-foreground">
                      {formatSignedINR(summary?.openingBalance || 0)}
                    </td>
                    <td className="px-4 py-2.5" colSpan="2" />
                  </tr>
                )}
              </tbody>

              {!hideBalancesAndTotals && (summary?.count || 0) > 0 && (
                <tfoot className="bg-muted/60 border-t-2 border-border font-semibold text-sm">
                  <tr>
                    <td className="px-4 py-3" colSpan="5">
                      {hasSubFilter
                        ? `FILTERED TOTAL (${(summary?.count || 0).toLocaleString('en-IN')} entries)`
                        : `TOTAL (${(summary?.count || 0).toLocaleString('en-IN')} entries)`}
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums text-red-700">
                      {formatSignedINR(summary?.totalDebit || 0)}
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums text-emerald-700">
                      {formatSignedINR(summary?.totalCredit || 0)}
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums">
                      {hasSubFilter ? formatSignedINR(summary?.netChange || 0) : formatSignedINR(closingBalance)}
                    </td>
                    <td className="px-4 py-3" colSpan="2" />
                  </tr>
                </tfoot>
              )}
            </table>
          </div>

          {/* Pagination Controls */}
          {hideBalancesAndTotals ? (
            (displayedEntries.length > 0 || pagination.page > 1) && (
              <div className="mt-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-sm">
                <div className="text-xs text-muted-foreground">
                  Page <strong className="text-foreground">{pagination.page}</strong>
                  {displayedEntries.length > 0 && (
                    <>
                      {' '}· Showing{' '}
                      <strong className="text-foreground">
                        {((pagination.page - 1) * pagination.pageSize + 1).toLocaleString('en-IN')}
                      </strong>
                      –
                      <strong className="text-foreground">
                        {((pagination.page - 1) * pagination.pageSize + displayedEntries.length).toLocaleString('en-IN')}
                      </strong>{' '}
                      matching entries
                    </>
                  )}
                </div>

                {(pagination.page > 1 || pagination.hasNextPage) && (
                  <div className="flex items-center gap-1.5">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={pagination.page <= 1 || fetchingPage}
                      onClick={() => setPage((p) => Math.max(1, p - 1))}
                    >
                      <ChevronLeft size={14} className="mr-1" /> Previous
                    </Button>
                    {pagination.hasNextPage && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={fetchingPage}
                        onClick={() => setPage((p) => p + 1)}
                      >
                        Next <ChevronRight size={14} className="ml-1" />
                      </Button>
                    )}
                  </div>
                )}
              </div>
            )
          ) : (
            (pagination.totalCount || 0) > 0 && (
              <div className="mt-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-sm">
                <div className="text-xs text-muted-foreground">
                  Showing{' '}
                  <strong className="text-foreground">
                    {((pagination.page - 1) * pagination.pageSize + 1).toLocaleString('en-IN')}
                  </strong>
                  –
                  <strong className="text-foreground">
                    {Math.min(pagination.page * pagination.pageSize, pagination.totalCount).toLocaleString('en-IN')}
                  </strong>{' '}
                  of{' '}
                  <strong className="text-foreground">
                    {pagination.totalCount.toLocaleString('en-IN')}
                  </strong>{' '}
                  entries
                </div>

                {pagination.totalPages > 1 && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={pagination.page <= 1 || fetchingPage}
                      onClick={() => setPage((p) => Math.max(1, p - 1))}
                    >
                      <ChevronLeft size={14} className="mr-1" /> Previous
                    </Button>

                    {getPageNumbers(pagination.page, pagination.totalPages).map((item) =>
                      typeof item === 'string' ? (
                        <span key={item} className="px-1.5 text-xs text-muted-foreground select-none">
                          …
                        </span>
                      ) : (
                        <button
                          key={item}
                          type="button"
                          disabled={fetchingPage}
                          onClick={() => setPage(item)}
                          className={`h-8 min-w-8 px-2.5 rounded-md text-xs font-medium border transition-colors ${
                            item === pagination.page
                              ? 'bg-primary text-primary-foreground border-primary shadow-sm'
                              : 'bg-card text-foreground border-border hover:bg-muted'
                          }`}
                        >
                          {item}
                        </button>
                      )
                    )}

                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={pagination.page >= pagination.totalPages || fetchingPage}
                      onClick={() => setPage((p) => Math.min(pagination.totalPages, p + 1))}
                    >
                      Next <ChevronRight size={14} className="ml-1" />
                    </Button>
                  </div>
                )}
              </div>
            )
          )}
        </CardContent>
      </Card>

      {/* Add / Edit Entry Modal */}
      <Modal
        isOpen={isEntryModalOpen}
        onClose={() => setIsEntryModalOpen(false)}
        title={editingEntry ? 'Edit Passbook Entry' : `Add Entry — ${account.name}`}
      >
        <form onSubmit={handleEntryFormSubmit} className="space-y-4 pt-2">
          {/* Credit / Debit Toggle */}
          <div className="space-y-1.5">
            <Label>Entry Type</Label>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() =>
                  setEntryForm((prev) => ({
                    ...prev,
                    entry_type: 'DEBIT',
                    mode: prev.mode === 'Rec.' ? '' : prev.mode
                  }))
                }
                className={`flex items-center justify-center gap-2 py-2.5 px-3 rounded-lg border text-sm font-semibold transition-all ${
                  entryForm.entry_type === 'DEBIT'
                    ? 'bg-red-50 text-red-800 border-red-300 ring-1 ring-red-300'
                    : 'bg-background text-muted-foreground border-border hover:bg-muted'
                }`}
              >
                <ArrowUpRight size={16} />
                Debit (Spent / Paid)
              </button>
              <button
                type="button"
                onClick={() =>
                  setEntryForm((prev) => ({
                    ...prev,
                    entry_type: 'CREDIT',
                    mode: prev.mode.trim() === '' ? 'Rec.' : prev.mode
                  }))
                }
                className={`flex items-center justify-center gap-2 py-2.5 px-3 rounded-lg border text-sm font-semibold transition-all ${
                  entryForm.entry_type === 'CREDIT'
                    ? 'bg-emerald-50 text-emerald-800 border-emerald-300 ring-1 ring-emerald-300'
                    : 'bg-background text-muted-foreground border-border hover:bg-muted'
                }`}
              >
                <ArrowDownLeft size={16} />
                Credit (Received)
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <Label htmlFor="entry_date">Date *</Label>
              <Input
                id="entry_date"
                type="date"
                required
                max={today}
                value={entryForm.date}
                onChange={(e) => {
                  setEntryDateError('');
                  setEntryForm({ ...entryForm, date: e.target.value });
                }}
                onValidationError={setEntryDateError}
              />
              {entryDateError && (
                <p role="alert" className="text-xs font-medium text-red-600">
                  {entryDateError}
                </p>
              )}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="entry_mode">Mode of Payment</Label>
              <PartyCombobox
                id="entry_mode"
                items={modeComboboxItems}
                selectedId={entryForm.mode}
                inputValue={entryForm.mode}
                onInputChange={(val) => setEntryForm((prev) => ({ ...prev, mode: val }))}
                onSelect={(item) => setEntryForm((prev) => ({ ...prev, mode: item.name }))}
                placeholder="Rec., Bill, Fare, Exp, Payment..."
                entityLabel="mode"
                allowCustomText
                allowCreate={false}
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="entry_description">Description *</Label>
            <Input
              ref={descriptionInputRef}
              id="entry_description"
              placeholder={entryForm.entry_type === 'CREDIT' ? 'e.g., Munnalal / Cash received' : 'e.g., Hardware, Auto, Nandu carpenter'}
              required
              value={entryForm.description}
              onChange={(e) => setEntryForm({ ...entryForm, description: e.target.value })}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <Label htmlFor="entry_project">Project (Optional)</Label>
              <PartyCombobox
                id="entry_project"
                items={projectComboboxItems}
                selectedId={entryForm.project}
                inputValue={entryForm.project}
                onInputChange={(val) => setEntryForm((prev) => ({ ...prev, project: val }))}
                onSelect={(item) => setEntryForm((prev) => ({ ...prev, project: item.name }))}
                placeholder="e.g., PP Parle"
                entityLabel="project"
                allowCustomText
                allowCreate={false}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="entry_amount">Amount (₹) *</Label>
              <Input
                id="entry_amount"
                type="number"
                step="0.01"
                min="0.01"
                required
                placeholder="0.00"
                value={entryForm.amount}
                onChange={(e) =>
                  isValidDecimalInput(e.target.value) && setEntryForm({ ...entryForm, amount: e.target.value })
                }
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="entry_remarks">Remarks (Optional)</Label>
            <Input
              id="entry_remarks"
              placeholder="Optional notes or bill reference"
              value={entryForm.remarks}
              onChange={(e) => setEntryForm({ ...entryForm, remarks: e.target.value })}
            />
          </div>

          <div className="flex flex-wrap justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setIsEntryModalOpen(false)}>
              Cancel
            </Button>
            {!editingEntry && (
              <Button
                type="button"
                variant="outline"
                disabled={isSubmittingEntry}
                onClick={() => submitEntry(true)}
              >
                {isSubmittingEntry ? 'Saving...' : 'Save & Add Another'}
              </Button>
            )}
            <Button type="submit" disabled={isSubmittingEntry}>
              {isSubmittingEntry ? 'Saving...' : editingEntry ? 'Save Changes' : 'Save'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Print / Export Modal */}
      <Modal
        isOpen={isPrintExportOpen}
        onClose={() => !(printing || exporting) && setIsPrintExportOpen(false)}
        title="Print / Export Statement"
      >
        <div className="space-y-5">
          <div className="rounded-lg border border-border bg-muted/40 px-3.5 py-2.5 text-xs text-muted-foreground flex flex-wrap items-center justify-between gap-2">
            <span>
              Account: <strong className="text-foreground">{account.name}</strong> ·{' '}
              <strong className="text-foreground">{getPeriodLabel(resolvedExportFilter)}</strong>
              {isModeFiltered && (
                <>
                  {' '}· Mode: <strong className="text-foreground">{modeFilter === '__UNSPECIFIED__' ? 'Unspecified' : modeFilter}</strong>
                </>
              )}
            </span>
          </div>

          <div className="space-y-2.5">
            <Label className="text-muted-foreground text-xs uppercase tracking-wider font-semibold">
              Statement Period
            </Label>
            <div className="space-y-1">
              {EXPORT_PERIOD_OPTIONS.map((option) => (
                <label
                  key={option.value}
                  className={`flex items-center gap-3 px-3 py-2 rounded-lg cursor-pointer transition-colors text-sm ${
                    exportPeriod === option.value ? 'bg-primary/10 font-medium' : 'hover:bg-muted'
                  }`}
                >
                  <input
                    type="radio"
                    name="account-statement-period"
                    value={option.value}
                    checked={exportPeriod === option.value}
                    onChange={() => {
                      setExportPeriod(option.value);
                      if (option.value !== 'custom') setExportDateErrors({ start: '', end: '' });
                    }}
                    className="accent-primary"
                  />
                  {option.label}
                </label>
              ))}
            </div>

            {exportPeriod === 'custom' && (
              <div className="space-y-2 pt-1">
                <div className={`grid grid-cols-2 gap-3 p-3 rounded-lg border bg-muted/30 ${exportCustomRangeError ? 'border-red-300' : 'border-border'}`}>
                  <div className="space-y-2">
                    <Label htmlFor="account-export-start">Start Date</Label>
                    <Input
                      id="account-export-start"
                      type="date"
                      max={today}
                      value={exportCustomRange.start}
                      onChange={(e) => setExportCustomRange((prev) => ({ ...prev, start: e.target.value }))}
                      onValidationError={(msg) => setExportDateErrors((prev) => ({ ...prev, start: msg }))}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="account-export-end">End Date</Label>
                    <Input
                      id="account-export-end"
                      type="date"
                      max={today}
                      value={exportCustomRange.end}
                      onChange={(e) => setExportCustomRange((prev) => ({ ...prev, end: e.target.value }))}
                      onValidationError={(msg) => setExportDateErrors((prev) => ({ ...prev, end: msg }))}
                    />
                  </div>
                </div>
                {exportCustomRangeError && (
                  <p role="alert" className="flex items-center gap-1.5 text-xs font-medium text-red-600 px-1">
                    <AlertCircle size={13} className="shrink-0" />
                    <span>{exportCustomRangeError}</span>
                  </p>
                )}
              </div>
            )}
          </div>

          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <Label className="text-xs uppercase tracking-wider text-muted-foreground font-semibold">
                Columns to Include ({visibleSelectedCols.length}/{availableExportCols.length})
              </Label>
              {visibleSelectedCols.length < availableExportCols.length && (
                <button
                  type="button"
                  onClick={resetCols}
                  className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
                >
                  <RotateCcw size={12} /> Select All
                </button>
              )}
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
              {availableExportCols.map((col) => {
                const checked = visibleSelectedCols.includes(col.key);
                return (
                  <label
                    key={col.key}
                    className={`flex items-center gap-2 px-2.5 py-2 rounded-lg border text-sm cursor-pointer transition-colors ${
                      checked
                        ? 'bg-card border-primary/30 text-foreground'
                        : 'bg-muted/30 border-border text-muted-foreground hover:bg-muted/60'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleCol(col.key)}
                      className="h-4 w-4 rounded accent-primary cursor-pointer shrink-0"
                    />
                    <span className="truncate">{col.label}</span>
                  </label>
                );
              })}
            </div>
          </div>

          {!isModeFiltered && (
            <label className="flex items-center gap-2.5 px-3 py-2 rounded-lg border border-border bg-muted/30 text-sm cursor-pointer">
              <input
                type="checkbox"
                checked={includeSummary}
                onChange={(e) => setIncludeSummary(e.target.checked)}
                className="h-4 w-4 rounded accent-primary cursor-pointer"
              />
              <span>Include summary cards (Opening, Credit, Debit, Closing Balance) in print</span>
            </label>
          )}

          <div className="flex flex-wrap justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => setIsPrintExportOpen(false)} disabled={printing || exporting}>
              Cancel
            </Button>
            <Button
              variant="outline"
              onClick={handleExportExcel}
              disabled={printing || exporting || Boolean(exportCustomRangeError) || isExportCustomIncomplete}
            >
              {exporting ? <Loader2 size={16} className="mr-1.5 animate-spin" /> : <FileSpreadsheet size={16} className="mr-1.5" />}
              {exporting ? 'Exporting...' : 'Export Excel'}
            </Button>
            <Button
              onClick={handlePrintPdf}
              disabled={printing || exporting || Boolean(exportCustomRangeError) || isExportCustomIncomplete}
            >
              {printing ? <Loader2 size={16} className="mr-1.5 animate-spin" /> : <Printer size={16} className="mr-1.5" />}
              {printing ? 'Preparing...' : 'Print / Save PDF'}
            </Button>
          </div>
        </div>
      </Modal>
      {/* Import Excel / CSV Modal */}
      <AccountExcelImportModal
        isOpen={isImportModalOpen}
        onClose={() => setIsImportModalOpen(false)}
        accountId={id}
        accountName={account.name}
        projectOptions={companyProjects}
        onImported={refreshAfterEntryMutation}
      />
    </div>
  );
}
