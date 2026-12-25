import { ChevronLeft, ChevronRight, FileSpreadsheet, Hash, Loader2, Pencil, Plus, Printer, Receipt, RotateCcw, Search, Trash2, X } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import { useConfirm } from '../../components/ConfirmDialog';
import DateRangeFilter, { DEFAULT_DATE_FILTER } from '../../components/DateRangeFilter';
import SummaryCard from '../../components/SummaryCard';
import { Button } from '../../components/ui/Button';
import { Card, CardContent, CardHeader } from '../../components/ui/Card';
import { Input, Label } from '../../components/ui/Input';
import { Modal } from '../../components/ui/Modal';
import api from '../../lib/api';
import { isValidDecimalInput } from '../../utils/amount';
import { formatDate, getIndiaTodayIso } from '../../utils/date';
import { exportExpenses } from '../../utils/exportExcel';
import { resolveFilterToExactPeriodLabel } from '../../utils/reportFilename';
import { EXPENSE_COLUMNS, printExpensesReport } from '../../utils/transactionPrintReport';

const EXPENSE_COLS_STORAGE_KEY = 'factoryledger_export_cols_expenses';
const ALL_EXPENSE_COL_KEYS = EXPENSE_COLUMNS.map((c) => c.key);
const DEFAULT_PAGE_SIZE = 50;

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

function loadSavedExpenseCols() {
  try {
    const saved = JSON.parse(localStorage.getItem(EXPENSE_COLS_STORAGE_KEY) || 'null');
    if (Array.isArray(saved)) {
      const valid = saved.filter((k) => ALL_EXPENSE_COL_KEYS.includes(k));
      if (valid.length > 0) return valid;
    }
  } catch {
    // ignore storage errors
  }
  return ALL_EXPENSE_COL_KEYS;
}

function getExpensePeriodLabel(filter, categoryFilter) {
  const base = resolveFilterToExactPeriodLabel(filter);
  return categoryFilter ? `${base} · ${categoryFilter}` : base;
}

function toIsoYmd(dateValue) {
  if (!dateValue) return '';
  if (typeof dateValue === 'string') {
    const trimmed = dateValue.trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
    if (/^\d{4}-\d{2}-\d{2}T/.test(trimmed)) return trimmed.slice(0, 10);
  }
  const d = new Date(dateValue);
  if (Number.isNaN(d.getTime())) return '';
  return d.toISOString().slice(0, 10);
}

const CATEGORIES = ['Bank Charges', 'Rent', 'Groceries & Dining', 'Repairs & Maintenance', 'Cleaning Essentials', 'Utilities & Subscriptions', 'Miscellaneous'];

export default function Expenses() {
  const confirm = useConfirm();
  const [expenses, setExpenses] = useState([]);
  const [summary, setSummary] = useState({ totalExpenses: 0, count: 0 });
  const [pagination, setPagination] = useState({
    page: 1,
    pageSize: DEFAULT_PAGE_SIZE,
    totalCount: 0,
    totalPages: 1,
    hasPrevPage: false,
    hasNextPage: false
  });
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [fetchingPage, setFetchingPage] = useState(false);
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const prevDebouncedSearchRef = useRef('');
  const requestIdRef = useRef(0);
  const [categoryFilter, setCategoryFilter] = useState('');
  const [filter, setFilter] = useState(DEFAULT_DATE_FILTER);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isEditOpen, setIsEditOpen] = useState(false);
  const [isPrintExportOpen, setIsPrintExportOpen] = useState(false);
  const [selectedCols, setSelectedCols] = useState(loadSavedExpenseCols);
  const [includeSummary, setIncludeSummary] = useState(true);
  const [printing, setPrinting] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [editingExp, setEditingExp] = useState(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isUpdating, setIsUpdating] = useState(false);
  const isSubmittingRef = useRef(false);
  const isUpdatingRef = useRef(false);
  const role = localStorage.getItem('role');
  const today = getIndiaTodayIso();
  const [formData, setFormData] = useState({
    title: '',
    amount: '',
    payment_method: 'CASH',
    date: getIndiaTodayIso(),
    category: '',
    notes: ''
  });
  const [editFormData, setEditFormData] = useState({
    title: '',
    amount: '',
    payment_method: 'CASH',
    date: '',
    category: '',
    notes: ''
  });

  useEffect(() => {
    const trimmed = search.trim();
    if (trimmed === prevDebouncedSearchRef.current) return;
    const t = setTimeout(() => {
      prevDebouncedSearchRef.current = trimmed;
      setDebouncedSearch(trimmed);
      setPage(1);
    }, 200);
    return () => clearTimeout(t);
  }, [search]);

  const buildQueryParams = useCallback(
    ({ includeAll = false, overridePage = null } = {}) => {
      const params = new URLSearchParams();
      if (filter.start) params.set('start', filter.start);
      if (filter.end) params.set('end', filter.end);
      if (categoryFilter) params.set('category', categoryFilter);
      if (debouncedSearch) params.set('search', debouncedSearch);
      if (includeAll) {
        params.set('all', 'true');
      } else {
        params.set('page', String(overridePage ?? page));
        params.set('pageSize', String(DEFAULT_PAGE_SIZE));
      }
      return params;
    },
    [filter, categoryFilter, debouncedSearch, page]
  );

  const fetchExpenses = useCallback(async () => {
    const reqId = ++requestIdRef.current;
    setFetchingPage(true);
    try {
      const params = buildQueryParams();
      const resp = await api.get(`/expenses?${params.toString()}`);
      if (reqId !== requestIdRef.current) return;
      const pageRows = resp.data.expenses || [];
      const nextSummary = resp.data.summary || { totalExpenses: 0, count: 0 };
      const nextPagination = resp.data.pagination || {
        page: 1,
        pageSize: DEFAULT_PAGE_SIZE,
        totalCount: nextSummary.count ?? pageRows.length,
        totalPages: 1,
        hasPrevPage: false,
        hasNextPage: false
      };
      setExpenses(pageRows);
      setSummary(nextSummary);
      setPagination(nextPagination);
      if (nextPagination.page && nextPagination.page !== page) {
        setPage(nextPagination.page);
      }
    } catch (e) {
      if (reqId !== requestIdRef.current) return;
      console.error('fetch expenses', e);
      toast.error(e.response?.data?.error || 'Failed to load expenses');
    } finally {
      if (reqId === requestIdRef.current) {
        setLoading(false);
        setFetchingPage(false);
      }
    }
  }, [buildQueryParams, page]);

  useEffect(() => {
    fetchExpenses();
  }, [fetchExpenses]);

  const handleDateFilterChange = (nextFilter) => {
    setFilter(nextFilter);
    setPage(1);
  };

  const handleCategoryChange = (nextCategory) => {
    setCategoryFilter(nextCategory);
    setPage(1);
  };

  const clearSubFilters = () => {
    prevDebouncedSearchRef.current = '';
    setSearch('');
    setDebouncedSearch('');
    setCategoryFilter('');
    setPage(1);
  };

  const handleAdd = async e => {
    e.preventDefault();
    if (isSubmittingRef.current || isSubmitting) return;
    isSubmittingRef.current = true;
    setIsSubmitting(true);
    try {
      await api.post('/expenses', formData);
      toast.success('Expense saved successfully.');
      setIsModalOpen(false);
      setFormData({ title: '', amount: '', payment_method: 'CASH', date: getIndiaTodayIso(), category: '', notes: '' });
      fetchExpenses();
    } catch (e) {
      console.error(e);
      toast.error(e.response?.data?.error || 'Failed to add expense');
    } finally {
      isSubmittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  const openEdit = (exp) => {
    setEditingExp(exp);
    setEditFormData({
      title: exp.title || '',
      category: exp.category || '',
      amount: exp.amount != null ? exp.amount.toString() : '',
      payment_method: exp.payment_method || 'CASH',
      date: toIsoYmd(exp.date),
      notes: exp.notes || ''
    });
    setIsEditOpen(true);
  };

  const handleEdit = async (e) => {
    e.preventDefault();
    if (!editingExp || isUpdatingRef.current || isUpdating) return;
    isUpdatingRef.current = true;
    setIsUpdating(true);
    try {
      await api.put(`/expenses/${editingExp.id}`, editFormData);
      toast.success('Expense updated successfully');
      setIsEditOpen(false);
      fetchExpenses();
    } catch (e) {
      console.error('Failed to edit expense', e);
      toast.error(e.response?.data?.error || 'Failed to update expense');
    } finally {
      isUpdatingRef.current = false;
      setIsUpdating(false);
    }
  };

  const handleDelete = async (id) => {
    const confirmed = await confirm({
      title: 'Delete Expense',
      message: 'Are you sure you want to delete this expense?',
      confirmLabel: 'Delete Expense'
    });
    if (!confirmed) return;
    try {
      await api.delete(`/expenses/${id}`);
      toast.success('Expense deleted successfully');
      if (expenses.length <= 1 && page > 1) {
        setPage((p) => Math.max(1, p - 1));
      } else {
        fetchExpenses();
      }
    } catch (e) {
      console.error('Failed to delete expense', e);
      toast.error(e.response?.data?.error || 'Failed to delete expense');
    }
  };

  const hasSubFilter = Boolean(categoryFilter || search.trim());
  const totalCount = summary.count || 0;
  const totalAmount = summary.totalExpenses || 0;

  const toggleExpenseCol = (key) => {
    let next;
    if (selectedCols.includes(key)) {
      if (selectedCols.length <= 1) {
        toast.error('At least one column must remain selected');
        return;
      }
      next = selectedCols.filter((k) => k !== key);
    } else {
      const nextSet = new Set([...selectedCols, key]);
      next = ALL_EXPENSE_COL_KEYS.filter((k) => nextSet.has(k));
    }
    setSelectedCols(next);
    try {
      localStorage.setItem(EXPENSE_COLS_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore storage errors
    }
  };

  const resetExpenseCols = () => {
    setSelectedCols(ALL_EXPENSE_COL_KEYS);
    try {
      localStorage.setItem(EXPENSE_COLS_STORAGE_KEY, JSON.stringify(ALL_EXPENSE_COL_KEYS));
    } catch {
      // ignore storage errors
    }
  };

  const handleExportExpensesExcel = async () => {
    if (totalCount === 0) {
      toast.error('No expenses available to export.');
      return;
    }
    setExporting(true);
    try {
      const params = buildQueryParams({ includeAll: true });
      const allRes = await api.get(`/expenses?${params.toString()}`);
      const allExpenses = allRes.data?.expenses || [];
      if (allExpenses.length === 0) {
        toast.error('No expenses available to export.');
        return;
      }
      exportExpenses(allExpenses, null, selectedCols, filter);
      toast.success(`Exported ${allExpenses.length} expenses to Excel.`);
      setIsPrintExportOpen(false);
    } catch (err) {
      toast.error(err.response?.data?.error || 'Failed to export expenses.');
    } finally {
      setExporting(false);
    }
  };

  const handlePrintExpenses = async () => {
    if (totalCount === 0) {
      toast.error('No expenses available to print.');
      return;
    }
    setPrinting(true);
    try {
      const params = buildQueryParams({ includeAll: true });
      const [allRes, companyRes] = await Promise.all([
        api.get(`/expenses?${params.toString()}`),
        api.get('/company/profile').catch(() => ({ data: null }))
      ]);
      const allExpenses = allRes.data?.expenses || [];
      if (allExpenses.length === 0) {
        toast.error('No expenses available to print.');
        return;
      }
      printExpensesReport({
        expenses: allExpenses,
        company: companyRes.data,
        selectedColumns: selectedCols,
        periodLabel: getExpensePeriodLabel(filter, categoryFilter),
        filter,
        includeSummary,
      });
      setIsPrintExportOpen(false);
    } catch (err) {
      toast.error(err.response?.data?.error || 'Failed to prepare print report.');
    } finally {
      setPrinting(false);
    }
  };

  return (
    <div className="space-y-6 animate-fade-in">
      <div className="flex justify-between items-center">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Expenses</h1>
          <p className="text-sm text-muted-foreground">Manage your operational and factory overhead expenses</p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" onClick={() => setIsPrintExportOpen(true)}>
            <Printer size={16} className="mr-1.5" /> Print / Export
          </Button>
          <Button onClick={() => setIsModalOpen(true)}><Plus size={16} className="mr-2" />Add Expense</Button>
        </div>
      </div>

      <DateRangeFilter onFilterChange={handleDateFilterChange} />

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mb-6">
        <SummaryCard
          title="Total Expenses"
          value={`₹${totalAmount.toLocaleString('en-IN')}`}
          icon={Receipt}
        />
        <SummaryCard
          title="Number of Expenses"
          value={totalCount.toLocaleString('en-IN')}
          icon={Hash}
        />
      </div>

      <Card>
        <CardHeader className="pb-3">
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 w-full max-w-2xl">
            <div className="relative flex-1">
              <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
              <Input type="search" placeholder="Search by title or notes..." className="pl-9" value={search} onChange={e => setSearch(e.target.value)} />
            </div>
            <select
              value={categoryFilter}
              onChange={(e) => handleCategoryChange(e.target.value)}
              className="border border-input rounded-md px-3 py-1.5 text-sm bg-background h-9 focus:outline-none focus:ring-1 focus:ring-primary cursor-pointer"
            >
              <option value="">All Categories</option>
              {CATEGORIES.map(c => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
            {hasSubFilter && (
              <button
                type="button"
                onClick={clearSubFilters}
                className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline px-2 py-1 self-start sm:self-center"
              >
                <X size={13} /> Reset
              </button>
            )}
          </div>
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto rounded-md border border-border w-full">
            <table className="w-full text-sm text-left min-w-[600px] sm:min-w-0">
              <thead className="bg-muted/50 text-xs uppercase border-b">
                <tr>
                  <th className="px-6 py-3">Date</th>
                  <th className="px-6 py-3">Title</th>
                  <th className="px-6 py-3">Category</th>
                  <th className="px-6 py-3 text-right">Amount (₹)</th>
                  <th className="px-6 py-3">Notes</th>
                  <th className="px-6 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className={`divide-y ${fetchingPage && !loading ? 'opacity-60 transition-opacity' : ''}`}>
                {loading ? (
                  <tr><td colSpan="6" className="px-6 py-8 text-center text-muted-foreground">Loading…</td></tr>
                ) : expenses.length === 0 ? (
                  <tr><td colSpan="6" className="px-6 py-8 text-center text-muted-foreground">No expenses found</td></tr>
                ) : (
                  expenses.map(exp => (
                    <tr key={exp.id} className="hover:bg-muted/50 transition-colors">
                      <td className="px-6 py-4">{formatDate(exp.date)}</td>
                      <td className="px-6 py-4 font-medium">{exp.title}</td>
                      <td className="px-6 py-4">
                        <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium bg-slate-100 text-slate-800 border">
                          {exp.category}
                        </span>
                      </td>
                      <td className="px-6 py-4 text-right font-medium">₹{exp.amount?.toLocaleString('en-IN') || 0}</td>
                      <td className="px-6 py-4 text-muted-foreground">{exp.notes}</td>
                      <td className="px-6 py-4 text-right">
                        <div className="flex justify-end gap-1">
                          <Button variant="ghost" size="icon" onClick={() => openEdit(exp)} title="Edit Expense">
                            <Pencil size={16} />
                          </Button>
                          <Button variant="ghost" size="icon" className="text-red-500 hover:text-red-700 hover:bg-red-50" onClick={() => handleDelete(exp.id)} title="Delete Expense">
                            <Trash2 size={16} />
                          </Button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {(pagination.totalCount || 0) > 0 && (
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
                expenses
              </div>

              {pagination.totalPages > 1 && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={!pagination.hasPrevPage || fetchingPage}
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
                    disabled={!pagination.hasNextPage || fetchingPage}
                    onClick={() => setPage((p) => Math.min(pagination.totalPages, p + 1))}
                  >
                    Next <ChevronRight size={14} className="ml-1" />
                  </Button>
                </div>
              )}
            </div>
          )}
        </CardContent>
      </Card>

      <Modal isOpen={isModalOpen} onClose={() => setIsModalOpen(false)} title="Add Expense">
        <form onSubmit={handleAdd} className="space-y-4 pt-2">
          <div className="space-y-2">
            <Label htmlFor="date">Date</Label>
            <Input id="date" type="date" required max={today} value={formData.date} onChange={e => setFormData({ ...formData, date: e.target.value })} />
          </div>
          <div className="space-y-2">
            <Label htmlFor="title">Title</Label>
            <Input id="title" placeholder="Office stationery" required value={formData.title} onChange={e => setFormData({ ...formData, title: e.target.value })} />
          </div>
          <div className="space-y-2">
            <Label htmlFor="category">Category</Label>
            <select
              id="category"
              required
              value={formData.category}
              onChange={e => setFormData({ ...formData, category: e.target.value })}
              className="w-full border border-input rounded-md px-3 py-2 text-sm bg-background h-9 focus:outline-none focus:ring-1 focus:ring-primary cursor-pointer"
            >
              <option value="">Select Category</option>
              {CATEGORIES.map(c => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor="amount">Amount (₹)</Label>
              <Input id="amount" type="number" step="0.01" min="0.01" required value={formData.amount} onChange={e => isValidDecimalInput(e.target.value) && setFormData({ ...formData, amount: e.target.value })} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="exp_payment_method">Payment Method</Label>
              <select
                id="exp_payment_method"
                value={formData.payment_method}
                onChange={e => setFormData({ ...formData, payment_method: e.target.value })}
                className="w-full border border-input rounded-lg px-3 py-2 text-sm bg-background h-10 focus:outline-none focus:ring-1 focus:ring-primary cursor-pointer"
              >
                <option value="CASH">Cash</option>
                <option value="BANK">Bank Transfer</option>
                <option value="UPI">UPI</option>
                <option value="CHEQUE">Cheque</option>
              </select>
            </div>
          </div>
          <div className="space-y-2">
            <Label htmlFor="notes">Notes</Label>
            <Input id="notes" placeholder="Optional notes" value={formData.notes} onChange={e => setFormData({ ...formData, notes: e.target.value })} />
          </div>
          <div className="flex justify-end space-x-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setIsModalOpen(false)}>Cancel</Button>
            <Button type="submit" disabled={isSubmitting}>{isSubmitting ? 'Saving...' : 'Save'}</Button>
          </div>
        </form>
      </Modal>

      <Modal isOpen={isEditOpen} onClose={() => !isUpdating && setIsEditOpen(false)} title="Edit Expense">
        <form onSubmit={handleEdit} className="space-y-4 pt-2">
          <div className="space-y-2">
            <Label htmlFor="edit_exp_date">Date</Label>
            <Input id="edit_exp_date" type="date" required max={today} value={editFormData.date} onChange={e => setEditFormData({ ...editFormData, date: e.target.value })} />
          </div>
          <div className="space-y-2">
            <Label htmlFor="edit_exp_title">Title</Label>
            <Input id="edit_exp_title" required value={editFormData.title} onChange={e => setEditFormData({ ...editFormData, title: e.target.value })} />
          </div>
          <div className="space-y-2">
            <Label htmlFor="edit_exp_category">Category</Label>
            <select
              id="edit_exp_category"
              required
              value={editFormData.category}
              onChange={e => setEditFormData({ ...editFormData, category: e.target.value })}
              className="w-full border border-input rounded-md px-3 py-2 text-sm bg-background h-9 focus:outline-none focus:ring-1 focus:ring-primary cursor-pointer"
            >
              <option value="">Select Category</option>
              {CATEGORIES.map(c => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor="edit_exp_amount">Amount (₹)</Label>
              <Input id="edit_exp_amount" type="number" step="0.01" min="0.01" required value={editFormData.amount} onChange={e => isValidDecimalInput(e.target.value) && setEditFormData({ ...editFormData, amount: e.target.value })} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="edit_exp_payment_method">Payment Method</Label>
              <select
                id="edit_exp_payment_method"
                value={editFormData.payment_method}
                onChange={e => setEditFormData({ ...editFormData, payment_method: e.target.value })}
                className="w-full border border-input rounded-lg px-3 py-2 text-sm bg-background h-10 focus:outline-none focus:ring-1 focus:ring-primary cursor-pointer"
              >
                <option value="CASH">Cash</option>
                <option value="BANK">Bank Transfer</option>
                <option value="UPI">UPI</option>
                <option value="CHEQUE">Cheque</option>
              </select>
            </div>
          </div>
          <div className="space-y-2">
            <Label htmlFor="edit_exp_notes">Notes</Label>
            <Input id="edit_exp_notes" value={editFormData.notes} onChange={e => setEditFormData({ ...editFormData, notes: e.target.value })} />
          </div>
          <div className="flex justify-end space-x-2 pt-2">
            <Button type="button" variant="outline" disabled={isUpdating} onClick={() => setIsEditOpen(false)}>Cancel</Button>
            <Button type="submit" disabled={isUpdating}>{isUpdating ? 'Saving...' : 'Save Changes'}</Button>
          </div>
        </form>
      </Modal>

      <Modal isOpen={isPrintExportOpen} onClose={() => !(printing || exporting) && setIsPrintExportOpen(false)} title="Print / Export Expenses">
        <div className="space-y-5">
          <div className="rounded-lg border border-border bg-muted/40 px-3.5 py-2.5 text-xs text-muted-foreground flex items-center justify-between gap-2">
            <span>
              Period: <strong className="text-foreground">{getExpensePeriodLabel(filter, categoryFilter)}</strong>
            </span>
            <span>
              <strong className="text-foreground">{totalCount.toLocaleString('en-IN')}</strong> entr{totalCount === 1 ? 'y' : 'ies'} ·{' '}
              <strong className="text-foreground">₹{totalAmount.toLocaleString('en-IN')}</strong>
            </span>
          </div>

          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <Label className="text-xs uppercase tracking-wider text-muted-foreground font-semibold">
                Columns to Include ({selectedCols.length}/{ALL_EXPENSE_COL_KEYS.length})
              </Label>
              {selectedCols.length < ALL_EXPENSE_COL_KEYS.length && (
                <button
                  type="button"
                  onClick={resetExpenseCols}
                  className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
                >
                  <RotateCcw size={12} /> Select All
                </button>
              )}
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {EXPENSE_COLUMNS.map((col) => {
                const checked = selectedCols.includes(col.key);
                return (
                  <label
                    key={col.key}
                    className={`flex items-center gap-2.5 px-2.5 py-2 rounded-lg border text-sm cursor-pointer transition-colors ${
                      checked
                        ? 'bg-card border-primary/30 text-foreground'
                        : 'bg-muted/30 border-border text-muted-foreground hover:bg-muted/60'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleExpenseCol(col.key)}
                      className="h-4 w-4 rounded accent-primary cursor-pointer shrink-0"
                    />
                    <span className="truncate">{col.label}</span>
                  </label>
                );
              })}
            </div>
          </div>

          <label className="flex items-center gap-2.5 px-3 py-2 rounded-lg border border-border bg-muted/30 text-sm cursor-pointer">
            <input
              type="checkbox"
              checked={includeSummary}
              onChange={(e) => setIncludeSummary(e.target.checked)}
              className="h-4 w-4 rounded accent-primary cursor-pointer"
            />
            <span>Include summary cards (Total, Count, Average) in print</span>
          </label>

          <div className="flex flex-wrap justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => setIsPrintExportOpen(false)} disabled={printing || exporting}>
              Cancel
            </Button>
            <Button variant="outline" onClick={handleExportExpensesExcel} disabled={printing || exporting || totalCount === 0}>
              {exporting ? <Loader2 size={16} className="mr-1.5 animate-spin" /> : <FileSpreadsheet size={16} className="mr-1.5" />}
              {exporting ? 'Exporting...' : 'Export Excel'}
            </Button>
            <Button onClick={handlePrintExpenses} disabled={printing || exporting || totalCount === 0}>
              {printing ? <Loader2 size={16} className="mr-1.5 animate-spin" /> : <Printer size={16} className="mr-1.5" />}
              {printing ? 'Preparing...' : 'Print / Save PDF'}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
