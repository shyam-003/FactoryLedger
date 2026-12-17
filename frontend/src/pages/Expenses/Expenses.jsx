import { FileSpreadsheet, Hash, Loader2, Pencil, Plus, Printer, Receipt, RotateCcw, Search, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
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
import { formatDate } from '../../utils/date';
import { exportExpenses } from '../../utils/exportExcel';
import { EXPENSE_COLUMNS, printExpensesReport } from '../../utils/transactionPrintReport';

const EXPENSE_COLS_STORAGE_KEY = 'factoryledger_export_cols_expenses';
const ALL_EXPENSE_COL_KEYS = EXPENSE_COLUMNS.map((c) => c.key);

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
  const labels = {
    all: 'All Time',
    today: 'Today',
    week: 'This Week',
    month: 'This Month',
    quarter: 'This Quarter',
    year: 'This Financial Year',
  };
  let base = labels[filter?.start] || 'Filtered Period';
  if (!labels[filter?.start] && (filter?.start || filter?.end)) {
    const s = filter?.start ? formatDate(filter.start) : '';
    const e = filter?.end ? formatDate(filter.end) : '';
    base = s && e ? `${s} – ${e}` : s ? `From ${s}` : `Up to ${e}`;
  }
  return categoryFilter ? `${base} · ${categoryFilter}` : base;
}

const CATEGORIES = ['Bank Charges', 'Rent', 'Groceries & Dining', 'Repairs & Maintenance', 'Cleaning Essentials', 'Utilities & Subscriptions', 'Miscellaneous'];

export default function Expenses() {
  const confirm = useConfirm();
  const [expenses, setExpenses] = useState([]);
  const [summary, setSummary] = useState({ totalExpenses: 0, count: 0 });
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [filter, setFilter] = useState(DEFAULT_DATE_FILTER);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isEditOpen, setIsEditOpen] = useState(false);
  const [isPrintExportOpen, setIsPrintExportOpen] = useState(false);
  const [selectedCols, setSelectedCols] = useState(loadSavedExpenseCols);
  const [includeSummary, setIncludeSummary] = useState(true);
  const [printing, setPrinting] = useState(false);
  const [editingExp, setEditingExp] = useState(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const role = localStorage.getItem('role');
  const today = new Date().toISOString().split('T')[0];
  const [formData, setFormData] = useState({
    title: '',
    amount: '',
    payment_method: 'CASH',
    date: new Date().toISOString().split('T')[0],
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

  const fetchExpenses = async () => {
    try {
      const query = new URLSearchParams(filter).toString();
      const resp = await api.get(`/expenses?${query}`);
      setExpenses(resp.data.expenses || []);
      setSummary(resp.data.summary || { totalExpenses: 0, count: 0 });
    } catch (e) {
      console.error('fetch expenses', e);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { fetchExpenses(); }, [filter]);

  const handleAdd = async e => {
    e.preventDefault();
    if (isSubmitting) return;
    setIsSubmitting(true);
    try {
      await api.post('/expenses', formData);
      toast.success('Expense saved successfully.');
      setIsModalOpen(false);
      setFormData({ title: '', amount: '', payment_method: 'CASH', date: new Date().toISOString().split('T')[0], category: '', notes: '' });
      fetchExpenses();
    } catch (e) {
      console.error(e);
      toast.error(e.response?.data?.error || 'Failed to add expense');
    } finally {
      setIsSubmitting(false);
    }
  };

  const openEdit = (exp) => {
    setEditingExp(exp);
    setEditFormData({
      title: exp.title || '',
      category: exp.category || '',
      amount: exp.amount ? exp.amount.toString() : '',
      payment_method: exp.payment_method || 'CASH',
      date: exp.date ? new Date(exp.date).toISOString().split('T')[0] : '',
      notes: exp.notes || ''
    });
    setIsEditOpen(true);
  };

  const handleEdit = async (e) => {
    e.preventDefault();
    if (!editingExp) return;
    try {
      await api.put(`/expenses/${editingExp.id}`, editFormData);
      toast.success('Expense updated successfully');
      setIsEditOpen(false);
      fetchExpenses();
    } catch (e) {
      console.error('Failed to edit expense', e);
      toast.error(e.response?.data?.error || 'Failed to update expense');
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
      fetchExpenses();
    } catch (e) {
      console.error('Failed to delete expense', e);
      toast.error(e.response?.data?.error || 'Failed to delete expense');
    }
  };

  const filtered = expenses.filter(exp => {
    const matchesSearch =
      exp.title?.toLowerCase().includes(search.toLowerCase()) ||
      (exp.notes && exp.notes.toLowerCase().includes(search.toLowerCase()));

    const matchesCategory = categoryFilter ? exp.category === categoryFilter : true;

    return matchesSearch && matchesCategory;
  });

  const totalAmount = filtered.reduce((sum, exp) => sum + (Number(exp.amount) || 0), 0);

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

  const handleExportExpensesExcel = () => {
    if (filtered.length === 0) {
      toast.error('No expenses available to export.');
      return;
    }
    try {
      exportExpenses(filtered, null, selectedCols, filter);
      toast.success('Expenses exported successfully.');
      setIsPrintExportOpen(false);
    } catch (err) {
      toast.error('Failed to export expenses.');
    }
  };

  const handlePrintExpenses = async () => {
    if (filtered.length === 0) {
      toast.error('No expenses available to print.');
      return;
    }
    setPrinting(true);
    try {
      const companyRes = await api.get('/company/profile').catch(() => ({ data: null }));
      printExpensesReport({
        expenses: filtered,
        company: companyRes.data,
        selectedColumns: selectedCols,
        periodLabel: getExpensePeriodLabel(filter, categoryFilter),
        filter,
        includeSummary,
      });
      setIsPrintExportOpen(false);
    } catch (err) {
      toast.error('Failed to prepare print report.');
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

      <DateRangeFilter onFilterChange={setFilter} />

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mb-6">
        <SummaryCard
          title="Total Expenses"
          value={`₹${(summary.totalExpenses || 0).toLocaleString('en-IN')}`}
          icon={Receipt}
        />
        <SummaryCard
          title="Number of Expenses"
          value={summary.count}
          icon={Hash}
        />
      </div>

      <Card>
        <CardHeader className="pb-3">
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 w-full max-w-xl">
            <div className="relative flex-1">
              <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
              <Input type="search" placeholder="Search by title or notes..." className="pl-9" value={search} onChange={e => setSearch(e.target.value)} />
            </div>
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="border border-input rounded-md px-3 py-1.5 text-sm bg-background h-9 focus:outline-none focus:ring-1 focus:ring-primary cursor-pointer"
            >
              <option value="">All Categories</option>
              {CATEGORIES.map(c => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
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
              <tbody className="divide-y">
                {loading ? (
                  <tr><td colSpan="6" className="px-6 py-8 text-center text-muted-foreground">Loading…</td></tr>
                ) : filtered.length === 0 ? (
                  <tr><td colSpan="6" className="px-6 py-8 text-center text-muted-foreground">No expenses found</td></tr>
                ) : (
                  filtered.map(exp => (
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

      <Modal isOpen={isEditOpen} onClose={() => setIsEditOpen(false)} title="Edit Expense">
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
            <Button type="button" variant="outline" onClick={() => setIsEditOpen(false)}>Cancel</Button>
            <Button type="submit">Save Changes</Button>
          </div>
        </form>
      </Modal>

      <Modal isOpen={isPrintExportOpen} onClose={() => setIsPrintExportOpen(false)} title="Print / Export Expenses">
        <div className="space-y-5">
          <div className="rounded-lg border border-border bg-muted/40 px-3.5 py-2.5 text-xs text-muted-foreground flex items-center justify-between gap-2">
            <span>
              Period: <strong className="text-foreground">{getExpensePeriodLabel(filter, categoryFilter)}</strong>
            </span>
            <span>
              <strong className="text-foreground">{filtered.length}</strong> entr{filtered.length === 1 ? 'y' : 'ies'} ·{' '}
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
            <Button variant="outline" onClick={() => setIsPrintExportOpen(false)} disabled={printing}>
              Cancel
            </Button>
            <Button variant="outline" onClick={handleExportExpensesExcel} disabled={printing || filtered.length === 0}>
              <FileSpreadsheet size={16} className="mr-1.5" /> Export Excel
            </Button>
            <Button onClick={handlePrintExpenses} disabled={printing || filtered.length === 0}>
              {printing ? <Loader2 size={16} className="mr-1.5 animate-spin" /> : <Printer size={16} className="mr-1.5" />}
              {printing ? 'Preparing...' : 'Print / Save PDF'}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
