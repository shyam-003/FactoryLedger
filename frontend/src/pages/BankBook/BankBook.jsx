import {
  ArrowDownRight,
  ArrowUpRight,
  Landmark,
  Pencil,
  Plus,
  Printer,
  Search,
  Trash2,
  Wallet
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import { useConfirm } from '../../components/ConfirmDialog';
import DateRangeFilter, { DEFAULT_DATE_FILTER } from '../../components/DateRangeFilter';
import ExportStatementDialog from '../../components/ExportStatementDialog';
import Pagination from '../../components/Pagination';
import PartyCombobox from '../../components/PartyCombobox';
import SummaryCard from '../../components/SummaryCard';
import { Button } from '../../components/ui/Button';
import { Input, Label } from '../../components/ui/Input';
import { Modal } from '../../components/ui/Modal';
import api from '../../lib/api';
import { formatINR, isValidDecimalInput, isValidSignedDecimalInput } from '../../utils/amount';
import { formatDate, getIndiaTodayIso } from '../../utils/date';

const BANK_MODES = ['Bank Transfer', 'UPI', 'Cheque', 'NEFT', 'RTGS', 'IMPS', 'Online Payment'];

const EXPENSE_CATEGORIES = [
  'Bank Charges',
  'Rent',
  'Groceries & Dining',
  'Repairs & Maintenance',
  'Cleaning Essentials',
  'Utilities & Subscriptions',
  'Miscellaneous'
];

const OTHER_OUT_CATEGORIES = [
  'Personal Expense',
  'SBI Card Payment',
  'GST Payment',
  'Bank Charges',
  'Cash Withdrawal',
  'Owner Drawings',
  'Loan / EMI',
  'Other'
];
const OTHER_IN_CATEGORIES = ['Cash Deposit', 'Bank Interest', 'Owner Capital', 'Other'];

const TRANSACTION_TYPE_GROUPS = [
  {
    direction: 'OUT',
    label: 'Money out',
    options: [
      { key: 'VENDOR_PAYMENT', apiType: 'VENDOR_PAYMENT', label: 'Purchase', submitLabel: 'Save Purchase Payment' },
      { key: 'CLIENT_REFUND', apiType: 'CLIENT_REFUND', label: 'Client Refund', submitLabel: 'Save Client Refund' },
      { key: 'EXPENSE', apiType: 'EXPENSE', label: 'Expense', submitLabel: 'Save Expense' },
      { key: 'SALARY', apiType: 'SALARY', label: 'Salary', submitLabel: 'Save Salary' },
      { key: 'BANK_OTHER_OUT', apiType: 'BANK_OTHER', label: 'Personal', submitLabel: 'Save Personal Entry' }
    ]
  },
  {
    direction: 'IN',
    label: 'Money in',
    options: [
      { key: 'CLIENT_PAYMENT', apiType: 'CLIENT_PAYMENT', label: 'Sales', submitLabel: 'Save Sales Receipt' },
      { key: 'VENDOR_REFUND', apiType: 'VENDOR_REFUND', label: 'Vendor Refund', submitLabel: 'Save Vendor Refund' },
      { key: 'BANK_OTHER_IN', apiType: 'BANK_OTHER', label: 'Other', submitLabel: 'Save Entry' }
    ]
  }
];

const TRANSACTION_TYPE_MAP = Object.fromEntries(
  TRANSACTION_TYPE_GROUPS.flatMap((group) =>
    group.options.map((opt) => [opt.key, { ...opt, direction: group.direction }])
  )
);

const SOURCE_BADGE = {
  CLIENT_PAYMENT: 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-200 dark:border-emerald-900/40',
  CLIENT_REFUND: 'bg-pink-500/10 text-pink-600 dark:text-pink-400 border-pink-200 dark:border-pink-900/40',
  VENDOR_PAYMENT: 'bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-200 dark:border-amber-900/40',
  VENDOR_REFUND: 'bg-teal-500/10 text-teal-600 dark:text-teal-400 border-teal-200 dark:border-teal-900/40',
  EXPENSE: 'bg-rose-500/10 text-rose-600 dark:text-rose-400 border-rose-200 dark:border-rose-900/40',
  SALARY: 'bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 border-indigo-200 dark:border-indigo-900/40',
  BANK_TX: 'bg-sky-500/10 text-sky-600 dark:text-sky-400 border-sky-200 dark:border-sky-900/40'
};

const createInitialEntryForm = (defaultDate) => ({
  tx_type: 'VENDOR_PAYMENT',
  vendor_id: '',
  client_id: '',
  employee_id: '',
  month: '',
  category: '',
  amount: '',
  payment_method: 'NEFT',
  date: defaultDate || getIndiaTodayIso(),
  notes: ''
});

const DEFAULT_PAGE_SIZE = 50;

export default function BankBook() {
  const confirm = useConfirm();
  const [entries, setEntries] = useState([]);
  const [summary, setSummary] = useState({
    companyOpeningBalance: 0,
    openingBalance: 0,
    totalIn: 0,
    totalOut: 0,
    netChange: 0,
    closingBalance: 0,
    count: 0
  });
  const [pagination, setPagination] = useState({
    page: 1,
    pageSize: DEFAULT_PAGE_SIZE,
    totalCount: 0,
    totalPages: 1,
    hasPrevPage: false,
    hasNextPage: false
  });
  const [page, setPage] = useState(1);
  const [personalOutCategories, setPersonalOutCategories] = useState([]);
  const [clients, setClients] = useState([]);
  const [vendors, setVendors] = useState([]);
  const [employees, setEmployees] = useState([]);
  const [expenseCategories, setExpenseCategories] = useState(EXPENSE_CATEGORIES);
  const [loading, setLoading] = useState(true);
  const [fetchingPage, setFetchingPage] = useState(false);
  const [filter, setFilter] = useState(DEFAULT_DATE_FILTER);
  const [sourceFilter, setSourceFilter] = useState('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const prevDebouncedSearchRef = useRef('');
  const requestIdRef = useRef(0);

  const [isExportOpen, setIsExportOpen] = useState(false);
  const [isAddOpen, setIsAddOpen] = useState(false);
  const [editingEntry, setEditingEntry] = useState(null);
  const [isOpeningModalOpen, setIsOpeningModalOpen] = useState(false);
  const [openingInput, setOpeningInput] = useState('0');
  const [savingOpening, setSavingOpening] = useState(false);

  const today = getIndiaTodayIso();
  const [lastUsedDate, setLastUsedDate] = useState(today);
  const [entryForm, setEntryForm] = useState(() => createInitialEntryForm(today));
  const [partyInput, setPartyInput] = useState('');
  const [partyOutstanding, setPartyOutstanding] = useState(null);
  const [partyAdvance, setPartyAdvance] = useState(null);
  const [loadingOutstanding, setLoadingOutstanding] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const expenseCategoryItems = useMemo(
    () => expenseCategories.map((cat) => ({ id: cat, name: cat })),
    [expenseCategories]
  );

  const personalOutCategoryItems = useMemo(() => {
    const merged = [...OTHER_OUT_CATEGORIES];
    const seen = new Set(merged.map((c) => c.toLowerCase()));
    for (const rawCat of personalOutCategories) {
      const cat = (rawCat || '').trim();
      if (cat && !seen.has(cat.toLowerCase())) {
        seen.add(cat.toLowerCase());
        merged.push(cat);
      }
    }
    return merged.map((cat) => ({ id: cat, name: cat }));
  }, [personalOutCategories]);

  const employeeItems = useMemo(
    () => employees.map((emp) => ({ id: emp.id, name: emp.name, company_name: emp.role || '' })),
    [employees]
  );

  useEffect(() => {
    const trimmed = searchQuery.trim();
    if (trimmed === prevDebouncedSearchRef.current) return;
    const t = setTimeout(() => {
      prevDebouncedSearchRef.current = trimmed;
      setDebouncedSearch(trimmed);
      setPage(1);
    }, 200);
    return () => clearTimeout(t);
  }, [searchQuery]);

  const fetchExpenseCategories = useCallback(async () => {
    try {
      const expRes = await api.get('/expenses/categories');
      const mergedCategories = [...EXPENSE_CATEGORIES];
      const seen = new Set(mergedCategories.map((c) => c.toLowerCase()));
      const fetchedCategories = Array.isArray(expRes.data?.categories) ? expRes.data.categories : [];
      for (const rawCat of fetchedCategories) {
        const cat = (rawCat || '').trim();
        if (cat && !seen.has(cat.toLowerCase())) {
          seen.add(cat.toLowerCase());
          mergedCategories.push(cat);
        }
      }
      setExpenseCategories(mergedCategories);
    } catch (error) {
      console.error('Failed to fetch expense categories', error);
    }
  }, []);

  const fetchReferenceData = useCallback(async () => {
    try {
      const [clientsRes, vendorsRes, empRes] = await Promise.all([
        api.get('/clients'),
        api.get('/vendors'),
        api.get('/employees')
      ]);
      setClients(clientsRes.data || []);
      setVendors(vendorsRes.data || []);
      setEmployees(empRes.data || []);
    } catch (error) {
      console.error('Failed to fetch bank book reference lists', error);
    }
  }, []);

  const fetchBankBook = useCallback(async () => {
    const reqId = ++requestIdRef.current;
    setFetchingPage(true);
    try {
      const params = new URLSearchParams();
      if (filter.start) params.set('start', filter.start);
      if (filter.end) params.set('end', filter.end);
      if (sourceFilter && sourceFilter !== 'ALL') params.set('source', sourceFilter);
      if (debouncedSearch) params.set('search', debouncedSearch);
      params.set('page', String(page));
      params.set('pageSize', String(DEFAULT_PAGE_SIZE));

      const bookRes = await api.get(`/bank-book?${params.toString()}`);
      if (reqId !== requestIdRef.current) return;

      const pageRows = bookRes.data.entries || [];
      const nextSummary = bookRes.data.summary || {
        companyOpeningBalance: 0,
        openingBalance: 0,
        totalIn: 0,
        totalOut: 0,
        netChange: 0,
        closingBalance: 0,
        count: 0
      };
      const nextPagination = bookRes.data.pagination || {
        page: 1,
        pageSize: DEFAULT_PAGE_SIZE,
        totalCount: nextSummary.count ?? pageRows.length,
        totalPages: 1,
        hasPrevPage: false,
        hasNextPage: false
      };

      setEntries(pageRows);
      setSummary(nextSummary);
      setPagination(nextPagination);
      if (Array.isArray(bookRes.data.personalOutCategories)) {
        setPersonalOutCategories(bookRes.data.personalOutCategories);
      }
      if (nextPagination.page && nextPagination.page !== page) {
        setPage(nextPagination.page);
      }
    } catch (error) {
      if (reqId !== requestIdRef.current) return;
      console.error('Failed to fetch bank book', error);
      toast.error(error.response?.data?.error || 'Failed to load Bank Book');
    } finally {
      if (reqId === requestIdRef.current) {
        setLoading(false);
        setFetchingPage(false);
      }
    }
  }, [filter, sourceFilter, debouncedSearch, page]);

  useEffect(() => {
    fetchReferenceData();
    fetchExpenseCategories();
  }, [fetchReferenceData, fetchExpenseCategories]);

  useEffect(() => {
    fetchBankBook();
  }, [fetchBankBook]);

  const handleDateFilterChange = (next) => {
    setFilter((prev) => (prev.start === next.start && prev.end === next.end ? prev : next));
    setPage(1);
  };

  const handleSourceFilterChange = (nextSource) => {
    setSourceFilter(nextSource);
    setPage(1);
  };

  // Fetch live outstanding & advance balance when a vendor or client is picked
  useEffect(() => {
    let active = true;
    const loadOutstanding = async () => {
      if ((entryForm.tx_type === 'VENDOR_PAYMENT' || entryForm.tx_type === 'VENDOR_REFUND') && entryForm.vendor_id) {
        setLoadingOutstanding(true);
        try {
          const res = await api.get('/vendor-payments/preview', { params: { vendor_id: entryForm.vendor_id } });
          if (active) {
            setPartyOutstanding(res.data.outstanding ?? 0);
            setPartyAdvance(res.data.advance_balance ?? 0);
          }
        } catch {
          if (active) {
            setPartyOutstanding(null);
            setPartyAdvance(null);
          }
        } finally {
          if (active) setLoadingOutstanding(false);
        }
      } else if ((entryForm.tx_type === 'CLIENT_PAYMENT' || entryForm.tx_type === 'CLIENT_REFUND') && entryForm.client_id) {
        setLoadingOutstanding(true);
        try {
          const res = await api.get('/payments/preview', { params: { client_id: entryForm.client_id } });
          if (active) {
            setPartyOutstanding(res.data.outstanding ?? 0);
            setPartyAdvance(res.data.advance_balance ?? 0);
          }
        } catch {
          if (active) {
            setPartyOutstanding(null);
            setPartyAdvance(null);
          }
        } finally {
          if (active) setLoadingOutstanding(false);
        }
      } else {
        setPartyOutstanding(null);
        setPartyAdvance(null);
      }
    };
    loadOutstanding();
    return () => { active = false; };
  }, [entryForm.tx_type, entryForm.vendor_id, entryForm.client_id]);

  const selectedTxMeta = TRANSACTION_TYPE_MAP[entryForm.tx_type] || TRANSACTION_TYPE_MAP.VENDOR_PAYMENT;

  const handleTxTypeChange = (tx_type) => {
    setPartyInput('');
    setPartyOutstanding(null);
    setPartyAdvance(null);
    const keepingCategory =
      (entryForm.tx_type === 'EXPENSE' && tx_type === 'BANK_OTHER_OUT') ||
      (entryForm.tx_type === 'BANK_OTHER_OUT' && tx_type === 'EXPENSE');

    let nextCategory = keepingCategory ? entryForm.category : '';
    if (!nextCategory && tx_type === 'BANK_OTHER_OUT') nextCategory = 'Personal Expense';
    else if (tx_type === 'BANK_OTHER_IN') nextCategory = 'Cash Deposit';

    setEntryForm({
      ...entryForm,
      tx_type,
      client_id: '',
      vendor_id: '',
      employee_id: '',
      month: '',
      category: nextCategory,
      notes: editingEntry ? entryForm.notes : ''
    });
  };

  const effectiveVendorPending = useMemo(() => {
    if (partyOutstanding === null) return null;
    if (
      editingEntry &&
      editingEntry.source === 'VENDOR_PAYMENT' &&
      entryForm.tx_type === 'VENDOR_PAYMENT' &&
      entryForm.vendor_id &&
      entryForm.vendor_id === editingEntry.originalPartyId
    ) {
      return Math.round((partyOutstanding + editingEntry.originalAmount) * 100) / 100;
    }
    return partyOutstanding;
  }, [partyOutstanding, editingEntry, entryForm.tx_type, entryForm.vendor_id]);

  const openEditModal = (entry) => {
    let tx_type = 'VENDOR_PAYMENT';
    if (entry.source === 'CLIENT_PAYMENT') tx_type = 'CLIENT_PAYMENT';
    else if (entry.source === 'CLIENT_REFUND') tx_type = 'CLIENT_REFUND';
    else if (entry.source === 'VENDOR_PAYMENT') tx_type = 'VENDOR_PAYMENT';
    else if (entry.source === 'VENDOR_REFUND') tx_type = 'VENDOR_REFUND';
    else if (entry.source === 'EXPENSE') tx_type = 'EXPENSE';
    else if (entry.source === 'SALARY') tx_type = 'SALARY';
    else if (entry.source === 'BANK_TX') {
      tx_type = entry.credit != null ? 'BANK_OTHER_IN' : 'BANK_OTHER_OUT';
    }

    const matchedMode =
      BANK_MODES.find((m) => m.toLowerCase() === String(entry.payment_method || '').toLowerCase()) ||
      'Bank Transfer';

    const isoDate = entry.date
      ? (typeof entry.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(entry.date.trim())
          ? entry.date.trim()
          : new Date(entry.date).toISOString().split('T')[0])
      : lastUsedDate;
    const rawAmount = entry.debit != null ? entry.debit : entry.credit;
    const initialCategory =
      tx_type === 'EXPENSE'
        ? (entry.category || '')
        : tx_type === 'BANK_OTHER_OUT'
          ? (entry.category || 'Personal Expense')
          : tx_type === 'BANK_OTHER_IN'
            ? (OTHER_IN_CATEGORIES.includes(entry.category) ? entry.category : 'Other')
            : '';

    const initialNotes =
      entry.notes ||
      (entry.source === 'BANK_TX' && entry.description && entry.description !== entry.category
        ? entry.description
        : '');

    let initialPartyText = '';
    if (tx_type === 'VENDOR_PAYMENT' || tx_type === 'VENDOR_REFUND') {
      const v = vendors.find((x) => x.id === entry.party_id);
      initialPartyText = v?.name || entry.party || '';
    } else if (tx_type === 'CLIENT_PAYMENT' || tx_type === 'CLIENT_REFUND') {
      const c = clients.find((x) => x.id === entry.party_id);
      initialPartyText = c?.name || entry.party || '';
    } else if (tx_type === 'SALARY') {
      const emp = employees.find((x) => x.id === entry.party_id);
      initialPartyText = emp?.name || entry.party || '';
    }

    setEditingEntry({
      id: entry.id,
      source: entry.source,
      originalAmount: Number(rawAmount) || 0,
      originalPartyId: entry.party_id || ''
    });
    setPartyInput(initialPartyText);
    setPartyOutstanding(null);
    setPartyAdvance(null);
    setEntryForm({
      tx_type,
      vendor_id: (tx_type === 'VENDOR_PAYMENT' || tx_type === 'VENDOR_REFUND') ? (entry.party_id || '') : '',
      client_id: (tx_type === 'CLIENT_PAYMENT' || tx_type === 'CLIENT_REFUND') ? (entry.party_id || '') : '',
      employee_id: tx_type === 'SALARY' ? (entry.party_id || '') : '',
      month: tx_type === 'SALARY' ? (entry.month || '') : '',
      category: initialCategory,
      amount: rawAmount != null ? String(rawAmount) : '',
      payment_method: matchedMode,
      date: isoDate,
      notes: initialNotes
    });
    setIsAddOpen(true);
  };

  const handleSaveEntry = async (e) => {
    e.preventDefault();
    if (submitting) return;

    const amt = parseFloat(entryForm.amount);
    if (!Number.isFinite(amt) || amt <= 0) {
      toast.error('Please enter an amount greater than zero');
      return;
    }

    if (entryForm.tx_type === 'VENDOR_PAYMENT' || entryForm.tx_type === 'VENDOR_REFUND') {
      if (!entryForm.vendor_id) {
        toast.error('Please select an existing vendor');
        return;
      }
    }

    if (entryForm.tx_type === 'CLIENT_PAYMENT' || entryForm.tx_type === 'CLIENT_REFUND') {
      if (!entryForm.client_id) {
        toast.error('Please select an existing client');
        return;
      }
    }

    if (entryForm.tx_type === 'SALARY' && !entryForm.employee_id) {
      toast.error('Please select an existing employee');
      return;
    }

    if (entryForm.tx_type === 'EXPENSE' && !entryForm.category.trim()) {
      toast.error('Please select or enter an expense category');
      return;
    }

    const txMeta = TRANSACTION_TYPE_MAP[entryForm.tx_type] || TRANSACTION_TYPE_MAP.VENDOR_PAYMENT;
    const isOther = entryForm.tx_type === 'BANK_OTHER_OUT' || entryForm.tx_type === 'BANK_OTHER_IN';

    setSubmitting(true);
    try {
      const payload = {
        entry_type: txMeta.apiType,
        transaction_type: txMeta.direction === 'IN' ? 'CREDIT' : 'DEBIT',
        amount: entryForm.amount,
        payment_method: entryForm.payment_method,
        date: entryForm.date,
        notes: entryForm.notes.trim(),
        client_id: (entryForm.tx_type === 'CLIENT_PAYMENT' || entryForm.tx_type === 'CLIENT_REFUND') ? entryForm.client_id : undefined,
        vendor_id: (entryForm.tx_type === 'VENDOR_PAYMENT' || entryForm.tx_type === 'VENDOR_REFUND') ? entryForm.vendor_id : undefined,
        employee_id: entryForm.tx_type === 'SALARY' ? entryForm.employee_id : undefined,
        month: entryForm.tx_type === 'SALARY' ? entryForm.month.trim() : undefined,
        category:
          entryForm.tx_type === 'EXPENSE' || isOther
            ? (entryForm.category.trim() || undefined)
            : undefined,
        description: isOther ? (entryForm.notes.trim() || entryForm.category.trim() || undefined) : undefined,
        mode: 'auto'
      };

      if (editingEntry) {
        await api.put(`/bank-book/entries/${editingEntry.source}/${editingEntry.id}`, payload);
        toast.success('Bank entry updated!');
      } else {
        await api.post('/bank-book/entries', {
          ...payload,
          notes: payload.notes || undefined,
          month: payload.month || undefined
        });

        const syncMessages = {
          CLIENT_PAYMENT: 'Sales receipt saved and synced to Client Payment History!',
          CLIENT_REFUND: 'Client refund saved and synced to Client Payment History!',
          VENDOR_PAYMENT: 'Purchase payment saved and synced to Vendor Payment History!',
          VENDOR_REFUND: 'Vendor refund saved and synced to Vendor Payment History!',
          SALARY: 'Salary payment saved and synced to Employee Profile!',
          EXPENSE: 'Expense saved and synced to Expenses!',
          BANK_OTHER_OUT: 'Saved to Bank Book (excluded from Company Expenses)!',
          BANK_OTHER_IN: 'Saved to Bank Book!'
        };
        toast.success(syncMessages[entryForm.tx_type] || 'Bank entry saved!');
      }

      const savedDate = entryForm.date || lastUsedDate;
      if (!editingEntry) setLastUsedDate(savedDate);
      const savedType = entryForm.tx_type;
      setIsAddOpen(false);
      setEditingEntry(null);
      setEntryForm(createInitialEntryForm(editingEntry ? lastUsedDate : savedDate));
      setPartyInput('');
      setPartyOutstanding(null);
      fetchBankBook();
      if (savedType === 'EXPENSE') {
        fetchExpenseCategories();
      }
    } catch (error) {
      console.error('Failed to save bank entry', error);
      toast.error(error.response?.data?.error || 'Failed to save bank entry');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteEntry = async (entry) => {
    const configBySource = {
      CLIENT_PAYMENT: {
        title: 'Delete Client Payment',
        message: (
          <>
            Are you sure you want to delete this client receipt from <strong className="text-foreground">{entry.party || 'this client'}</strong>? Allocated invoice balances will be reverted.
          </>
        ),
        confirmLabel: 'Delete Payment'
      },
      VENDOR_PAYMENT: {
        title: 'Delete Vendor Payment',
        message: (
          <>
            Are you sure you want to delete this vendor payment to <strong className="text-foreground">{entry.party || 'this vendor'}</strong>? Allocated purchase balances will be reverted.
          </>
        ),
        confirmLabel: 'Delete Payment'
      },
      CLIENT_REFUND: {
        title: 'Delete Client Refund',
        message: (
          <>
            Are you sure you want to delete this refund to <strong className="text-foreground">{entry.party || 'this client'}</strong>? Their account balance will be updated automatically.
          </>
        ),
        confirmLabel: 'Delete Refund'
      },
      VENDOR_REFUND: {
        title: 'Delete Vendor Refund',
        message: (
          <>
            Are you sure you want to delete this refund from <strong className="text-foreground">{entry.party || 'this vendor'}</strong>? Their account balance will be updated automatically.
          </>
        ),
        confirmLabel: 'Delete Refund'
      },
      SALARY: {
        title: 'Delete Salary Payment',
        message: (
          <>
            Are you sure you want to delete this salary payment for <strong className="text-foreground">{entry.party || 'this employee'}</strong> from Bank Book and Employee Profile?
          </>
        ),
        confirmLabel: 'Delete Salary'
      },
      EXPENSE: {
        title: 'Delete Expense',
        message: (
          <>
            Are you sure you want to delete <strong className="text-foreground">{entry.party || 'this expense'}</strong> from Bank Book and Expenses?
          </>
        ),
        confirmLabel: 'Delete Expense'
      },
      BANK_TX: {
        title: 'Delete Bank Entry',
        message: (
          <>
            Are you sure you want to delete <strong className="text-foreground">{entry.description || entry.party || 'this bank entry'}</strong> from Bank Book?
          </>
        ),
        confirmLabel: 'Delete Entry'
      }
    };

    const confirmed = await confirm(
      configBySource[entry.source] || {
        title: 'Delete Bank Entry',
        message: 'Are you sure you want to delete this bank entry?',
        confirmLabel: 'Delete Entry'
      }
    );
    if (!confirmed) return;

    try {
      await api.delete(`/bank-book/entries/${entry.source}/${entry.id}`);
      toast.success('Bank entry deleted');
      if (entries.length <= 1 && page > 1) {
        setPage((p) => Math.max(1, p - 1));
      } else {
        fetchBankBook();
      }
    } catch (error) {
      console.error('Failed to delete bank entry', error);
      toast.error(error.response?.data?.error || 'Failed to delete bank entry');
    }
  };

  const handleSaveOpeningBalance = async (e) => {
    e.preventDefault();
    if (savingOpening) return;
    setSavingOpening(true);
    try {
      await api.put('/bank-book/opening-balance', { opening_bank_balance: openingInput });
      toast.success('Opening bank balance updated');
      setIsOpeningModalOpen(false);
      fetchBankBook();
    } catch (error) {
      console.error('Failed to update opening balance', error);
      toast.error(error.response?.data?.error || 'Failed to update opening balance');
    } finally {
      setSavingOpening(false);
    }
  };

  const hasSubFilter = sourceFilter !== 'ALL' || Boolean(debouncedSearch);

  const selectClass =
    'flex h-10 w-full rounded-lg border border-input bg-background px-3 py-1 text-sm shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary';

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-foreground flex items-center gap-2">
            <Landmark size={24} className="text-primary" />
            Bank Book
          </h1>
          <p className="text-muted-foreground text-sm pt-1">
            Record bank receipts, vendor payouts, expenses, bank charges, and salaries in one place — synced automatically across the app.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            onClick={() => {
              setOpeningInput(String(summary.companyOpeningBalance || 0));
              setIsOpeningModalOpen(true);
            }}
          >
            <Pencil size={15} className="mr-1.5" />
            Opening Balance
          </Button>
          <Button
            variant="outline"
            onClick={() => setIsExportOpen(true)}
          >
            <Printer size={15} className="mr-1.5" />
            Print / Export
          </Button>
          <Button onClick={() => {
            setEditingEntry(null);
            setEntryForm(createInitialEntryForm(lastUsedDate));
            setPartyInput('');
            setPartyOutstanding(null);
            setIsAddOpen(true);
          }}>
            <Plus size={16} className="mr-1.5" />
            Add Bank Entry
          </Button>
        </div>
      </div>

      <DateRangeFilter onFilterChange={handleDateFilterChange} />

      {/* 4 Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <SummaryCard
          title="Opening Bank Balance"
          value={formatINR(summary.openingBalance)}
          icon={Landmark}
        />
        <SummaryCard
          title="Money In (Credit)"
          value={formatINR(summary.totalIn)}
          icon={ArrowDownRight}
        />
        <SummaryCard
          title="Money Out (Debit)"
          value={formatINR(summary.totalOut)}
          icon={ArrowUpRight}
        />
        <SummaryCard
          title="Closing Bank Balance"
          value={formatINR(summary.closingBalance)}
          icon={Wallet}
          trend={(() => {
            const closing = summary.closingBalance || 0;
            const netChange = summary.netChange || 0;
            if (closing < 0) {
              return { isPositive: false, value: 'Overdraft' };
            }
            if (Math.abs(netChange) < 0.005) {
              return undefined;
            }
            return {
              isPositive: netChange > 0,
              value: `${formatINR(Math.abs(netChange))} vs opening`
            };
          })()}
        />
      </div>

      {/* Filter & Search Bar */}
      <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-3 bg-card p-3 rounded-xl border border-border">
        <div className="flex flex-wrap items-center gap-1.5">
          {[
            { key: 'ALL', label: 'All Entries' },
            { key: 'CLIENT_PAYMENT', label: 'Client Receipts' },
            { key: 'VENDOR_PAYMENT', label: 'Vendor Payments' },
            { key: 'REFUNDS', label: 'Refunds' },
            { key: 'EXPENSE', label: 'Expenses / Charges' },
            { key: 'SALARY', label: 'Salaries' },
            { key: 'BANK_TX', label: 'Personal / Other' }
          ].map((tab) => (
            <button
              key={tab.key}
              onClick={() => handleSourceFilterChange(tab.key)}
              className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-all ${sourceFilter === tab.key
                ? 'bg-primary text-primary-foreground shadow-sm'
                : 'text-muted-foreground hover:bg-muted hover:text-foreground'
                }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="relative w-full md:w-64">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <input
            type="text"
            placeholder="Search party, UTR, description..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full pl-9 pr-3 py-1.5 text-xs rounded-lg border border-border bg-background focus:outline-none focus:ring-1 focus:ring-primary"
          />
        </div>
      </div>

      {/* Bank Book Table */}
      <div className="bg-card rounded-xl border border-border shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[880px] text-left border-collapse">
            <thead>
              <tr className="bg-muted/40 text-muted-foreground border-b border-border">
                <th className="px-4 py-3 font-semibold text-xs uppercase tracking-wider whitespace-nowrap">Date</th>
                <th className="px-4 py-3 font-semibold text-xs uppercase tracking-wider whitespace-nowrap">Type / UTR</th>
                <th className="px-4 py-3 font-semibold text-xs uppercase tracking-wider">Party & Details</th>
                <th className="px-4 py-3 font-semibold text-xs uppercase tracking-wider text-center whitespace-nowrap">Mode</th>
                <th className="px-4 py-3 font-semibold text-xs uppercase tracking-wider text-right whitespace-nowrap">Debit (Out)</th>
                <th className="px-4 py-3 font-semibold text-xs uppercase tracking-wider text-right whitespace-nowrap">Credit (In)</th>
                <th className="px-4 py-3 font-semibold text-xs uppercase tracking-wider text-right whitespace-nowrap">Bank Balance</th>
                <th className="px-4 py-3 font-semibold text-xs uppercase tracking-wider text-right whitespace-nowrap">Action</th>
              </tr>
            </thead>
            <tbody className={`divide-y divide-border ${fetchingPage && !loading ? 'opacity-60 transition-opacity' : ''}`}>
              {loading ? (
                <tr>
                  <td colSpan="8" className="p-8 text-center text-muted-foreground text-sm font-medium">
                    Loading bank book...
                  </td>
                </tr>
              ) : entries.length === 0 ? (
                <tr>
                  <td colSpan="8" className="p-8 text-center text-muted-foreground text-sm font-medium">
                    No bank transactions found for this selection.
                  </td>
                </tr>
              ) : (
                entries.map((entry) => (
                  <tr key={`${entry.source}-${entry.id}`} className="hover:bg-muted/30 transition-colors">
                    <td className="px-4 py-3 text-xs font-medium text-muted-foreground whitespace-nowrap align-top">
                      {formatDate(entry.date)}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap align-top">
                      <span
                        className={`inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-semibold border ${SOURCE_BADGE[entry.source] || 'bg-muted text-foreground border-border'
                          }`}
                      >
                        {entry.type_label}
                      </span>
                      {entry.reference && (
                        <div className="text-[11px] font-mono text-muted-foreground mt-1">
                          {entry.reference}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3 max-w-xs align-top">
                      <div className="text-xs font-semibold text-foreground truncate" title={entry.party}>
                        {entry.party || '—'}
                      </div>
                      <div className="text-xs text-muted-foreground truncate mt-0.5" title={entry.description}>
                        {entry.description || '—'}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-center whitespace-nowrap align-top">
                      <span className="text-[10px] font-medium text-muted-foreground bg-muted px-2 py-0.5 rounded border border-border">
                        {entry.payment_method || 'BANK'}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-xs font-bold text-right text-rose-600 dark:text-rose-400 whitespace-nowrap align-top">
                      {entry.debit != null ? `-${formatINR(entry.debit)}` : <span className="text-muted-foreground font-normal">—</span>}
                    </td>
                    <td className="px-4 py-3 text-xs font-bold text-right text-emerald-600 dark:text-emerald-400 whitespace-nowrap align-top">
                      {entry.credit != null ? `+${formatINR(entry.credit)}` : <span className="text-muted-foreground font-normal">—</span>}
                    </td>
                    <td
                      className={`px-4 py-3 text-xs font-bold text-right whitespace-nowrap align-top ${(entry.balance || 0) < 0 ? 'text-rose-600 dark:text-rose-400' : 'text-foreground'
                        }`}
                    >
                      {formatINR(entry.balance)}
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap align-top">
                      <div className="inline-flex items-center justify-end gap-1">
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-7 w-7 text-muted-foreground hover:text-foreground hover:bg-muted"
                          onClick={() => openEditModal(entry)}
                          title="Edit Entry"
                        >
                          <Pencil size={14} />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-7 w-7 text-red-500 hover:text-red-700 hover:bg-red-50"
                          onClick={() => handleDeleteEntry(entry)}
                          title="Delete Entry"
                        >
                          <Trash2 size={15} />
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))
              )}

              {!loading && !hasSubFilter && pagination.page === pagination.totalPages && (
                <tr className="bg-muted/25">
                  <td colSpan="6" className="px-4 py-2.5 text-xs italic font-semibold text-muted-foreground">
                    Opening Bank Balance
                  </td>
                  <td
                    className={`px-4 py-2.5 text-xs font-bold text-right whitespace-nowrap ${(summary.openingBalance || 0) < 0 ? 'text-rose-600' : 'text-foreground'
                      }`}
                  >
                    {formatINR(summary.openingBalance)}
                  </td>
                  <td className="px-4 py-2.5" />
                </tr>
              )}
            </tbody>
            {!loading && (summary.count || 0) > 0 && !hasSubFilter && (
              <tfoot>
                <tr className="bg-muted/40 border-t border-border font-bold text-xs">
                  <td colSpan="4" className="px-4 py-3 text-foreground uppercase tracking-wider">
                    Period Totals ({(summary.count || 0).toLocaleString('en-IN')} {summary.count === 1 ? 'entry' : 'entries'})
                  </td>
                  <td className="px-4 py-3 text-right whitespace-nowrap text-rose-600 dark:text-rose-400">
                    -{formatINR(summary.totalOut)}
                  </td>
                  <td className="px-4 py-3 text-right whitespace-nowrap text-emerald-600 dark:text-emerald-400">
                    +{formatINR(summary.totalIn)}
                  </td>
                  <td
                    className={`px-4 py-3 text-right whitespace-nowrap ${(summary.closingBalance || 0) < 0 ? 'text-rose-600 dark:text-rose-400' : 'text-foreground'
                      }`}
                  >
                    {formatINR(summary.closingBalance)}
                  </td>
                  <td className="px-4 py-3" />
                </tr>
              </tfoot>
            )}
          </table>
        </div>

        <Pagination
          page={pagination.page}
          pageSize={pagination.pageSize}
          totalCount={pagination.totalCount}
          totalPages={pagination.totalPages}
          hasPrevPage={pagination.hasPrevPage}
          hasNextPage={pagination.hasNextPage}
          onPageChange={setPage}
          disabled={fetchingPage}
          singularLabel="entry"
          pluralLabel="entries"
          className="px-4 py-3 border-t border-border"
        />
      </div>

      {/* Add / Edit Bank Entry Modal */}
      <Modal
        isOpen={isAddOpen}
        onClose={() => {
          if (!submitting) {
            setIsAddOpen(false);
            setEditingEntry(null);
          }
        }}
        title={editingEntry ? 'Edit Bank Entry' : 'Add Bank Entry'}
      >
        <form onSubmit={handleSaveEntry} className="space-y-4 pt-1">
          {/* Single Grouped Transaction Type Picker */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <Label className="text-sm font-medium text-foreground">Transaction Type</Label>
              <span className="inline-flex items-center gap-1.5 text-xs font-medium px-2.5 py-1 rounded-md border border-border bg-muted text-foreground">
                {selectedTxMeta.direction === 'IN' ? (
                  <>
                    <ArrowDownRight size={14} className="text-primary" /> Money in (Credit)
                  </>
                ) : (
                  <>
                    <ArrowUpRight size={14} className="text-muted-foreground" /> Money out (Debit)
                  </>
                )}
              </span>
            </div>

            <div className="rounded-xl border border-border bg-muted/60 divide-y divide-border overflow-hidden">
              {TRANSACTION_TYPE_GROUPS.map((group) => (
                <div key={group.direction} className="p-3.5 space-y-2.5">
                  <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    {group.direction === 'IN' ? (
                      <ArrowDownRight size={14} className="text-primary" />
                    ) : (
                      <ArrowUpRight size={14} className="text-muted-foreground" />
                    )}
                    <span>{group.label}</span>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {group.options.map((opt) => {
                      const isActive = entryForm.tx_type === opt.key;
                      return (
                        <button
                          key={opt.key}
                          type="button"
                          onClick={() => handleTxTypeChange(opt.key)}
                          className={`px-3 py-2 rounded-lg border text-sm font-medium transition-all text-center whitespace-nowrap ${isActive
                            ? 'bg-primary text-primary-foreground border-primary shadow-sm'
                            : 'bg-card text-foreground border-border hover:bg-background hover:border-primary/40'
                            }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Dynamic Fields — Only What's Needed for the Selected Transaction Type */}
          {entryForm.tx_type === 'VENDOR_PAYMENT' && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <Label htmlFor="bb_vendor">Vendor *</Label>
                {entryForm.vendor_id && (
                  <span className="text-xs text-muted-foreground">
                    {loadingOutstanding ? 'Checking dues...' : effectiveVendorPending !== null ? (
                      <>
                        {editingEntry?.source === 'VENDOR_PAYMENT' && entryForm.vendor_id === editingEntry.originalPartyId
                          ? 'Available Pending: '
                          : 'Pending: '}
                        <strong className="text-orange-600">{formatINR(effectiveVendorPending)}</strong>
                        {effectiveVendorPending > 0 && (
                          <button
                            type="button"
                            className="ml-1.5 text-primary hover:underline font-medium"
                            onClick={() => setEntryForm({ ...entryForm, amount: String(effectiveVendorPending) })}
                          >
                            Fill full
                          </button>
                        )}
                      </>
                    ) : null}
                  </span>
                )}
              </div>
              <PartyCombobox
                id="bb_vendor"
                items={vendors}
                selectedId={entryForm.vendor_id}
                inputValue={partyInput}
                required
                allowCreate={false}
                entityLabel="vendor"
                placeholder="Search vendor..."
                onInputChange={(text) => {
                  setPartyInput(text);
                  const exact = vendors.find(v => v.name.trim().toLowerCase() === text.trim().toLowerCase());
                  setEntryForm({ ...entryForm, vendor_id: exact ? exact.id : '' });
                }}
                onSelect={(vendor) => {
                  setPartyInput(vendor.name);
                  setEntryForm({ ...entryForm, vendor_id: vendor.id });
                }}
              />
              <p className="text-xs text-muted-foreground">
                {(() => {
                  const entered = parseFloat(entryForm.amount) || 0;
                  const pendingCap = effectiveVendorPending ?? partyOutstanding;
                  if (entryForm.vendor_id && pendingCap !== null && entered > pendingCap + 0.001) {
                    const excess = Math.round((entered - pendingCap) * 100) / 100;
                    if (pendingCap <= 0.001) {
                      return `No pending purchase bills — full ${formatINR(entered)} will be recorded as Advance Paid for this vendor.`;
                    }
                    return `Settles pending ${formatINR(pendingCap)} and records ${formatINR(excess)} as Advance Paid (auto-applies to future bills).`;
                  }
                  return 'Settles oldest pending purchase bills (FIFO) and records any extra as vendor Advance Paid.';
                })()}
              </p>
            </div>
          )}

          {entryForm.tx_type === 'CLIENT_PAYMENT' && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <Label htmlFor="bb_client">Client *</Label>
                {entryForm.client_id && (
                  <span className="text-xs text-muted-foreground">
                    {loadingOutstanding ? 'Checking dues...' : partyOutstanding !== null ? (
                      <>
                        Pending: <strong className="text-orange-600">{formatINR(partyOutstanding)}</strong>
                        {partyOutstanding > 0 && (
                          <button
                            type="button"
                            className="ml-1.5 text-primary hover:underline font-medium"
                            onClick={() => setEntryForm({ ...entryForm, amount: String(partyOutstanding) })}
                          >
                            Fill full
                          </button>
                        )}
                      </>
                    ) : null}
                  </span>
                )}
              </div>
              <PartyCombobox
                id="bb_client"
                items={clients}
                selectedId={entryForm.client_id}
                inputValue={partyInput}
                required
                allowCreate={false}
                entityLabel="client"
                placeholder="Search client..."
                onInputChange={(text) => {
                  setPartyInput(text);
                  const exact = clients.find(c => c.name.trim().toLowerCase() === text.trim().toLowerCase());
                  setEntryForm({ ...entryForm, client_id: exact ? exact.id : '' });
                }}
                onSelect={(client) => {
                  setPartyInput(client.name);
                  setEntryForm({ ...entryForm, client_id: client.id });
                }}
              />
              <p className="text-xs text-muted-foreground">
                {(() => {
                  const entered = parseFloat(entryForm.amount) || 0;
                  if (entryForm.client_id && partyOutstanding !== null && entered > partyOutstanding + 0.001) {
                    const excess = Math.round((entered - partyOutstanding) * 100) / 100;
                    if (partyOutstanding <= 0.001) {
                      return `No pending invoices — full ${formatINR(entered)} will be recorded as Advance / Credit for this client.`;
                    }
                    return `Settles pending ${formatINR(partyOutstanding)} and records ${formatINR(excess)} as Advance / Credit.`;
                  }
                  return 'Settles oldest pending sales invoices (FIFO) and records any extra as client Advance / Credit.';
                })()}
              </p>
            </div>
          )}

          {entryForm.tx_type === 'CLIENT_REFUND' && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <Label htmlFor="bb_refund_client">Client *</Label>
                {entryForm.client_id && (
                  <span className="text-xs text-muted-foreground">
                    {loadingOutstanding ? 'Checking balance...' : partyAdvance !== null ? (
                      <>
                        Advance: <strong className="text-primary">{formatINR(partyAdvance)}</strong>
                        {partyAdvance > 0 && (
                          <button
                            type="button"
                            className="ml-1.5 text-primary hover:underline font-medium"
                            onClick={() => setEntryForm({ ...entryForm, amount: String(partyAdvance) })}
                          >
                            Fill full
                          </button>
                        )}
                      </>
                    ) : null}
                  </span>
                )}
              </div>
              <PartyCombobox
                id="bb_refund_client"
                items={clients}
                selectedId={entryForm.client_id}
                inputValue={partyInput}
                required
                allowCreate={false}
                entityLabel="client"
                placeholder="Search client..."
                onInputChange={(text) => {
                  setPartyInput(text);
                  const exact = clients.find(c => c.name.trim().toLowerCase() === text.trim().toLowerCase());
                  setEntryForm({ ...entryForm, client_id: exact ? exact.id : '' });
                }}
                onSelect={(client) => {
                  setPartyInput(client.name);
                  setEntryForm({ ...entryForm, client_id: client.id });
                }}
              />
              <p className="text-xs text-muted-foreground">
                Returns excess advance or credit balance to this client — synced automatically to Client Payment History &amp; Ledger.
              </p>
            </div>
          )}

          {entryForm.tx_type === 'VENDOR_REFUND' && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <Label htmlFor="bb_refund_vendor">Vendor *</Label>
                {entryForm.vendor_id && (
                  <span className="text-xs text-muted-foreground">
                    {loadingOutstanding ? 'Checking balance...' : partyAdvance !== null ? (
                      <>
                        Advance: <strong className="text-primary">{formatINR(partyAdvance)}</strong>
                        {partyAdvance > 0 && (
                          <button
                            type="button"
                            className="ml-1.5 text-primary hover:underline font-medium"
                            onClick={() => setEntryForm({ ...entryForm, amount: String(partyAdvance) })}
                          >
                            Fill full
                          </button>
                        )}
                      </>
                    ) : null}
                  </span>
                )}
              </div>
              <PartyCombobox
                id="bb_refund_vendor"
                items={vendors}
                selectedId={entryForm.vendor_id}
                inputValue={partyInput}
                required
                allowCreate={false}
                entityLabel="vendor"
                placeholder="Search vendor..."
                onInputChange={(text) => {
                  setPartyInput(text);
                  const exact = vendors.find(v => v.name.trim().toLowerCase() === text.trim().toLowerCase());
                  setEntryForm({ ...entryForm, vendor_id: exact ? exact.id : '' });
                }}
                onSelect={(vendor) => {
                  setPartyInput(vendor.name);
                  setEntryForm({ ...entryForm, vendor_id: vendor.id });
                }}
              />
              <p className="text-xs text-muted-foreground">
                Records money received back from this vendor — synced automatically to Vendor Payment History &amp; Ledger.
              </p>
            </div>
          )}

          {entryForm.tx_type === 'SALARY' && (
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="bb_emp">Employee *</Label>
                <PartyCombobox
                  id="bb_emp"
                  items={employeeItems}
                  selectedId={entryForm.employee_id}
                  inputValue={partyInput}
                  required
                  allowCreate={false}
                  entityLabel="employee"
                  placeholder="Search employee..."
                  onInputChange={(text) => {
                    setPartyInput(text);
                    const exact = employeeItems.find(
                      emp => emp.name.trim().toLowerCase() === text.trim().toLowerCase()
                    );
                    setEntryForm({ ...entryForm, employee_id: exact ? exact.id : '' });
                  }}
                  onSelect={(emp) => {
                    setPartyInput(emp.name);
                    setEntryForm({ ...entryForm, employee_id: emp.id });
                  }}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="bb_month">Salary Month (YYYY-MM)</Label>
                <Input
                  id="bb_month"
                  placeholder="Optional (e.g. 2026-04)"
                  value={entryForm.month}
                  onChange={e => setEntryForm({ ...entryForm, month: e.target.value })}
                />
              </div>
            </div>
          )}

          {entryForm.tx_type === 'EXPENSE' && (
            <div className="space-y-1.5">
              <Label htmlFor="bb_exp_cat">Expense Category *</Label>
              <PartyCombobox
                id="bb_exp_cat"
                items={expenseCategoryItems}
                selectedId={
                  expenseCategoryItems.find(
                    c => c.name.toLowerCase() === entryForm.category.trim().toLowerCase()
                  )?.id || ''
                }
                inputValue={entryForm.category}
                required
                allowCustomText
                entityLabel="expense category"
                placeholder="Search or type expense category (e.g. Bank Charges, Rent)..."
                onInputChange={(text) => setEntryForm({ ...entryForm, category: text })}
                onSelect={(cat) => setEntryForm({ ...entryForm, category: cat.name })}
              />
              <p className="text-xs text-muted-foreground">
                Synced automatically to Company Expenses.
              </p>
            </div>
          )}

          {entryForm.tx_type === 'BANK_OTHER_OUT' && (
            <div className="space-y-1.5">
              <Label htmlFor="bb_personal_cat">Category *</Label>
              <PartyCombobox
                id="bb_personal_cat"
                items={personalOutCategoryItems}
                selectedId={entryForm.category}
                inputValue={entryForm.category}
                required
                allowCustomText
                entityLabel="category"
                placeholder="Search or type (e.g. Personal Expense, GST Payment, SBI Card, Bank Charges)..."
                onInputChange={(text) => setEntryForm({ ...entryForm, category: text })}
                onSelect={(cat) => setEntryForm({ ...entryForm, category: cat.name })}
              />
              <p className="text-xs text-muted-foreground">
                Recorded in Bank Book only — does not appear in Company Expenses or Ledger.
              </p>
            </div>
          )}

          {entryForm.tx_type === 'BANK_OTHER_IN' && (
            <div className="space-y-1.5">
              <Label htmlFor="bb_other_cat">Category</Label>
              <select
                id="bb_other_cat"
                className={selectClass}
                value={entryForm.category}
                onChange={e => setEntryForm({ ...entryForm, category: e.target.value })}
              >
                {OTHER_IN_CATEGORIES.map(c => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
              <p className="text-xs text-muted-foreground">
                Recorded in Bank Book only.
              </p>
            </div>
          )}

          {/* Core Fields: Amount & Date */}
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="bb_amount">Amount (₹) *</Label>
              <Input
                id="bb_amount"
                type="number"
                step="0.01"
                min="0.01"
                required
                placeholder="0.00"
                value={entryForm.amount}
                onChange={e => isValidDecimalInput(e.target.value) && setEntryForm({ ...entryForm, amount: e.target.value })}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="bb_date">Date *</Label>
              <Input
                id="bb_date"
                type="date"
                required
                max={today}
                value={entryForm.date}
                onChange={e => {
                  const nextDate = e.target.value;
                  setEntryForm({ ...entryForm, date: nextDate });
                  if (nextDate) setLastUsedDate(nextDate);
                }}
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="bb_mode">Mode</Label>
              <select
                id="bb_mode"
                className={selectClass}
                value={entryForm.payment_method}
                onChange={e => setEntryForm({ ...entryForm, payment_method: e.target.value })}
              >
                {BANK_MODES.map(m => <option key={m} value={m}>{m}</option>)}
              </select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="bb_notes">Notes</Label>
              <Input
                id="bb_notes"
                placeholder="Optional remarks"
                value={entryForm.notes}
                onChange={e => setEntryForm({ ...entryForm, notes: e.target.value })}
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-3">
            <Button
              type="button"
              variant="outline"
              disabled={submitting}
              onClick={() => {
                setIsAddOpen(false);
                setEditingEntry(null);
              }}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={submitting}>
              {submitting ? 'Saving...' : (editingEntry ? 'Save Changes' : selectedTxMeta.submitLabel)}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Opening Bank Balance Modal */}
      <Modal
        isOpen={isOpeningModalOpen}
        onClose={() => !savingOpening && setIsOpeningModalOpen(false)}
        title="Opening Bank Balance"
      >
        <form onSubmit={handleSaveOpeningBalance} className="space-y-4 pt-1">
          <p className="text-xs text-muted-foreground">
            Set the starting balance of your company bank account before your first recorded entry. You can enter a negative value for an overdraft/CC account.
          </p>
          <div className="space-y-1.5">
            <Label htmlFor="opening_bank_bal">Opening Bank Balance (₹) *</Label>
            <Input
              id="opening_bank_bal"
              type="text"
              inputMode="decimal"
              required
              value={openingInput}
              onChange={e => isValidSignedDecimalInput(e.target.value) && setOpeningInput(e.target.value)}
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" disabled={savingOpening} onClick={() => setIsOpeningModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={savingOpening}>
              {savingOpening ? 'Saving...' : 'Save Balance'}
            </Button>
          </div>
        </form>
      </Modal>

      <ExportStatementDialog
        isOpen={isExportOpen}
        onClose={() => setIsExportOpen(false)}
        exportPath="/bank-book/export"
      />
    </div>
  );
}
