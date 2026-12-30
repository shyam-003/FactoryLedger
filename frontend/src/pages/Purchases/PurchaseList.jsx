import { format } from 'date-fns';
import { Banknote, Clock, Hash, Pencil, Plus, Printer, Search, ShoppingCart, Trash2, X } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import { useConfirm } from '../../components/ConfirmDialog';
import DateRangeFilter, { DEFAULT_DATE_FILTER } from '../../components/DateRangeFilter';
import ExportStatementDialog from '../../components/ExportStatementDialog';
import Pagination from '../../components/Pagination';
import SummaryCard from '../../components/SummaryCard';
import { Button } from '../../components/ui/Button';
import { Card, CardContent, CardHeader } from '../../components/ui/Card';
import { Input, Label } from '../../components/ui/Input';
import { Modal } from '../../components/ui/Modal';
import PartyCombobox from '../../components/PartyCombobox';
import TaxBreakdownFields from '../../components/TaxBreakdownFields';
import api from '../../lib/api';
import { formatINR, isValidDecimalInput } from '../../utils/amount';
import { getIndiaTodayIso } from '../../utils/date';
import { buildTaxPayload, DEFAULT_TAX_FIELDS, extractTaxFieldsFromRecord } from '../../utils/tax';

const PURCHASE_CATEGORIES = [
  "Raw Material",
  "Transport",
  "Machine Parts",
  "Tools",
  "Maintenance",
  "Office Supplies",
  "Miscellaneous"
];

const DEFAULT_PAGE_SIZE = 50;

export default function PurchaseList() {
  const confirm = useConfirm();
  const [purchases, setPurchases] = useState([]);
  const [summary, setSummary] = useState({ totalPurchased: 0, totalPaid: 0, totalPending: 0, count: 0 });
  const [pagination, setPagination] = useState({
    page: 1,
    pageSize: DEFAULT_PAGE_SIZE,
    totalCount: 0,
    totalPages: 1
  });
  const [page, setPage] = useState(1);
  const [vendors, setVendors] = useState([]);
  const [loading, setLoading] = useState(true);
  const [fetchingPage, setFetchingPage] = useState(false);
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const prevDebouncedSearchRef = useRef('');
  const requestIdRef = useRef(0);
  const [categoryFilter, setCategoryFilter] = useState('');
  const [filter, setFilter] = useState(DEFAULT_DATE_FILTER);
  const [isExportOpen, setIsExportOpen] = useState(false);

  const [isPurchaseModalOpen, setIsPurchaseModalOpen] = useState(false);
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [editingPurchase, setEditingPurchase] = useState(null);
  const [isPaymentModalOpen, setIsPaymentModalOpen] = useState(false);
  const [selectedPurchase, setSelectedPurchase] = useState(null);
  const [isPurchaseSubmitting, setIsPurchaseSubmitting] = useState(false);
  const [isPaymentSubmitting, setIsPaymentSubmitting] = useState(false);
  const [vendorInput, setVendorInput] = useState('');
  const [pendingNewVendorName, setPendingNewVendorName] = useState('');
  const role = localStorage.getItem('role');
  const today = getIndiaTodayIso();

  const [editPurchaseForm, setEditPurchaseForm] = useState({
    invoice_number: '',
    category: 'Raw Material',
    description: '',
    ...DEFAULT_TAX_FIELDS,
    date: '',
    notes: ''
  });

  const [purchaseForm, setPurchaseForm] = useState({
    document_type: 'INVOICE',
    vendor_id: '',
    invoice_number: '',
    category: 'Raw Material',
    description: '',
    ...DEFAULT_TAX_FIELDS,
    paid_amount: '0',
    payment_method: 'CASH',
    date: getIndiaTodayIso(),
    notes: ''
  });

  const [paymentForm, setPaymentForm] = useState({
    amount: '',
    payment_method: 'CASH',
    payment_date: getIndiaTodayIso(),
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

  const fetchVendors = useCallback(async () => {
    try {
      const vendorsRes = await api.get('/vendors');
      setVendors(vendorsRes.data || []);
    } catch (error) {
      console.error('Failed to fetch vendors', error);
    }
  }, []);

  const fetchPurchases = useCallback(async () => {
    const reqId = ++requestIdRef.current;
    setFetchingPage(true);
    try {
      const params = new URLSearchParams();
      if (filter.start) params.set('start', filter.start);
      if (filter.end) params.set('end', filter.end);
      if (categoryFilter) params.set('category', categoryFilter);
      if (debouncedSearch) params.set('search', debouncedSearch);
      params.set('page', String(page));
      params.set('pageSize', String(DEFAULT_PAGE_SIZE));

      const purchasesRes = await api.get(`/purchases?${params.toString()}`);
      if (reqId !== requestIdRef.current) return;

      const pageRows = purchasesRes.data.purchases || [];
      const nextSummary = purchasesRes.data.summary || { totalPurchased: 0, totalPaid: 0, totalPending: 0, count: 0 };
      const nextPagination = purchasesRes.data.pagination || {
        page: 1,
        pageSize: DEFAULT_PAGE_SIZE,
        totalCount: nextSummary.count ?? pageRows.length,
        totalPages: 1
      };
      setPurchases(pageRows);
      setSummary(nextSummary);
      setPagination(nextPagination);
      if (nextPagination.page && nextPagination.page !== page) {
        setPage(nextPagination.page);
      }
    } catch (error) {
      if (reqId !== requestIdRef.current) return;
      console.error('Failed to fetch purchases', error);
      toast.error(error.response?.data?.error || 'Failed to load purchases');
    } finally {
      if (reqId === requestIdRef.current) {
        setLoading(false);
        setFetchingPage(false);
      }
    }
  }, [filter, categoryFilter, debouncedSearch, page]);

  useEffect(() => {
    fetchVendors();
  }, [fetchVendors]);

  useEffect(() => {
    fetchPurchases();
  }, [fetchPurchases]);

  const handleDateFilterChange = (nextFilter) => {
    setFilter((prev) => (prev.start === nextFilter.start && prev.end === nextFilter.end ? prev : nextFilter));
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

  const submitPurchaseForVendor = async (vendorId, createdVendorName = '') => {
    setIsPurchaseSubmitting(true);
    try {
      const isCN = purchaseForm.document_type === 'CREDIT_NOTE';
      const payload = {
        document_type: purchaseForm.document_type,
        vendor_id: vendorId,
        invoice_number: purchaseForm.invoice_number,
        category: purchaseForm.category,
        description: purchaseForm.description,
        ...buildTaxPayload(purchaseForm),
        paid_amount: isCN ? '0' : purchaseForm.paid_amount,
        payment_method: isCN ? null : purchaseForm.payment_method,
        date: purchaseForm.date,
        notes: purchaseForm.notes
      };
      const response = await api.post('/purchases', payload);
      console.log('[FRONTEND] Purchase added successfully. Response:', response.data);
      toast.success(
        createdVendorName
          ? `Vendor "${createdVendorName}" created and ${isCN ? 'credit note' : 'purchase entry'} saved!`
          : (isCN ? 'Credit note saved successfully!' : 'Purchase entry saved successfully!')
      );
      setPendingNewVendorName('');
      setIsPurchaseModalOpen(false);
      setVendorInput('');
      setPurchaseForm({
        ...purchaseForm,
        document_type: 'INVOICE',
        vendor_id: '',
        invoice_number: '',
        description: '',
        ...DEFAULT_TAX_FIELDS,
        paid_amount: '0',
        notes: ''
      });
      fetchPurchases();
      if (createdVendorName) {
        fetchVendors();
      }
    } catch (error) {
      console.error('[FRONTEND] Failed to add purchase:', error);
      const errMsg = error.response?.data?.error || error.message || 'Unknown error';
      const errDetails = error.response?.data?.details ? ` (${error.response.data.details})` : '';
      toast.error(`Failed to add purchase: ${errMsg}${errDetails}`, { duration: 5000 });
    } finally {
      setIsPurchaseSubmitting(false);
    }
  };

  const handleAddPurchase = async (e) => {
    e.preventDefault();
    if (isPurchaseSubmitting) return;

    const trimmedName = vendorInput.trim();
    if (!trimmedName) {
      toast.error('Please enter or select a vendor');
      return;
    }

    const matchedVendor =
      vendors.find(v => v.id === purchaseForm.vendor_id && v.name.trim().toLowerCase() === trimmedName.toLowerCase()) ||
      vendors.find(v => v.name.trim().toLowerCase() === trimmedName.toLowerCase());

    if (!matchedVendor) {
      setPendingNewVendorName(trimmedName);
      return;
    }

    await submitPurchaseForVendor(matchedVendor.id);
  };

  const handleConfirmCreateVendorAndSave = async () => {
    if (isPurchaseSubmitting || !pendingNewVendorName) return;
    setIsPurchaseSubmitting(true);
    try {
      let vendorId;
      let createdName = pendingNewVendorName;
      try {
        const vendorRes = await api.post('/vendors', { name: pendingNewVendorName });
        vendorId = vendorRes.data.id;
        createdName = vendorRes.data.name || pendingNewVendorName;
      } catch (vendorErr) {
        if (vendorErr.response?.status === 409) {
          const refreshed = await api.get('/vendors');
          setVendors(refreshed.data || []);
          const existing = (refreshed.data || []).find(
            v => v.name.trim().toLowerCase() === pendingNewVendorName.toLowerCase()
          );
          if (!existing) throw vendorErr;
          vendorId = existing.id;
          createdName = '';
        } else {
          throw vendorErr;
        }
      }
      await submitPurchaseForVendor(vendorId, createdName);
    } catch (error) {
      console.error('[FRONTEND] Failed to create vendor:', error);
      toast.error(error.response?.data?.error || 'Failed to create vendor');
      setIsPurchaseSubmitting(false);
    }
  };

  const handleAddPayment = async (e) => {
    e.preventDefault();
    if (!selectedPurchase) return;
    if (isPaymentSubmitting) return;
    setIsPaymentSubmitting(true);
    try {
      await api.post(`/purchases/${selectedPurchase.id}/payments`, paymentForm);
      setIsPaymentModalOpen(false);
      setPaymentForm({ ...paymentForm, amount: '', notes: '' });
      fetchPurchases();
    } catch (error) {
      console.error('Failed to add payment', error);
      toast.error(error.response?.data?.error || 'Failed to record payment');
    } finally {
      setIsPaymentSubmitting(false);
    }
  };

  const openPaymentModal = (purchase) => {
    setSelectedPurchase(purchase);
    setPaymentForm({ ...paymentForm, amount: purchase.pending_amount.toString() });
    setIsPaymentModalOpen(true);
  };

  const openEditModal = (purchase) => {
    setEditingPurchase(purchase);
    setEditPurchaseForm({
      invoice_number: purchase.invoice_number || '',
      category: purchase.category || 'Raw Material',
      description: purchase.description || '',
      ...extractTaxFieldsFromRecord(purchase),
      date: purchase.date ? new Date(purchase.date).toISOString().split('T')[0] : '',
      notes: purchase.notes || ''
    });
    setIsEditModalOpen(true);
  };

  const handleEditPurchase = async (e) => {
    e.preventDefault();
    if (!editingPurchase) return;
    try {
      const payload = {
        invoice_number: editPurchaseForm.invoice_number,
        category: editPurchaseForm.category,
        description: editPurchaseForm.description,
        ...buildTaxPayload(editPurchaseForm),
        date: editPurchaseForm.date,
        notes: editPurchaseForm.notes
      };
      await api.put(`/purchases/${editingPurchase.id}`, payload);
      toast.success('Purchase entry updated successfully');
      setIsEditModalOpen(false);
      fetchPurchases();
    } catch (error) {
      console.error('Failed to edit purchase:', error);
      toast.error(error.response?.data?.error || 'Failed to update purchase entry');
    }
  };

  const handleDeletePurchase = async (id) => {
    const confirmed = await confirm({
      title: 'Delete Purchase Entry',
      message: 'Are you sure you want to delete this purchase entry? Linked payment allocations will also be updated.',
      confirmLabel: 'Delete Purchase'
    });
    if (!confirmed) return;
    try {
      await api.delete(`/purchases/${id}`);
      toast.success('Purchase entry deleted successfully');
      if (purchases.length <= 1 && page > 1) {
        setPage((p) => Math.max(1, p - 1));
      } else {
        fetchPurchases();
      }
    } catch (error) {
      console.error('Failed to delete purchase:', error);
      toast.error(error.response?.data?.error || 'Failed to delete purchase entry');
    }
  };

  const hasSubFilter = Boolean(categoryFilter || search.trim());

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <h1 className="text-3xl font-bold tracking-tight">Purchases & Expenses</h1>
        <div className="flex gap-2">
          <Button variant="outline" onClick={() => setIsExportOpen(true)}>
            <Printer size={16} className="mr-2" /> Print / Export
          </Button>
          <Button onClick={() => setIsPurchaseModalOpen(true)}>
            <Plus size={16} className="mr-2" /> New Purchase
          </Button>
        </div>
      </div>

      <DateRangeFilter onFilterChange={handleDateFilterChange} />

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
        <SummaryCard
          title="Total Purchases"
          value={`₹${summary.totalPurchased.toLocaleString('en-IN')}`}
          icon={ShoppingCart}
        />
        <SummaryCard
          title="Total Paid"
          value={`₹${summary.totalPaid.toLocaleString('en-IN')}`}
          icon={Banknote}
        />
        <SummaryCard
          title="Pending Dues"
          value={`₹${summary.totalPending.toLocaleString('en-IN')}`}
          icon={Clock}
        />
        <SummaryCard
          title="Number of Purchases"
          value={(summary.count || 0).toLocaleString('en-IN')}
          icon={Hash}
        />
      </div>

      <Card>
        <CardHeader className="pb-3 flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
          <div className="relative w-full max-w-sm">
            <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input
              type="search"
              placeholder="Search by vendor, bill #, or description..."
              className="pl-9"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <select
            className="flex h-9 w-full sm:max-w-[200px] rounded-md border border-input bg-background px-3 py-1 text-sm shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary"
            value={categoryFilter}
            onChange={e => handleCategoryChange(e.target.value)}
          >
            <option value="">All Categories</option>
            {PURCHASE_CATEGORIES.map(c => <option key={c} value={c}>{c}</option>)}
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
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto rounded-md border border-border w-full">
            <table className="w-full text-sm text-left min-w-[800px] sm:min-w-0">
              <thead className="text-xs text-muted-foreground bg-muted/50 uppercase border-b border-border">
                <tr>
                  <th className="px-4 py-3 font-medium">Date</th>
                  <th className="px-4 py-3 font-medium">Vendor</th>
                  <th className="px-4 py-3 font-medium">Category / Desc</th>
                  <th className="px-4 py-3 font-medium text-right">Total</th>
                  <th className="px-4 py-3 font-medium text-right">Paid</th>
                  <th className="px-4 py-3 font-medium text-right">Pending</th>
                  <th className="px-4 py-3 font-medium text-center">Status</th>
                  <th className="px-4 py-3 font-medium text-right">Action</th>
                </tr>
              </thead>
              <tbody className={`divide-y divide-border ${fetchingPage && !loading ? 'opacity-60 transition-opacity' : ''}`}>
                {loading ? (
                  <tr><td colSpan="8" className="px-6 py-8 text-center text-muted-foreground">Loading...</td></tr>
                ) : purchases.length === 0 ? (
                  <tr><td colSpan="8" className="px-6 py-8 text-center text-muted-foreground">No purchases found</td></tr>
                ) : (
                  purchases.map(purchase => {
                    const isCN = purchase.document_type === 'CREDIT_NOTE' || purchase.document_type === 'DEBIT_NOTE';
                    const gstTotal = (purchase.cgst_amount || 0) + (purchase.sgst_amount || 0) + (purchase.igst_amount || 0);
                    const hasBreakdown = gstTotal > 0 || (purchase.transport_amount || 0) > 0 || (purchase.round_off || 0) !== 0;
                    return (
                    <tr key={purchase.id} className="bg-card hover:bg-muted/50 transition-colors">
                      <td className="px-4 py-3.5 whitespace-nowrap text-muted-foreground">
                        {format(new Date(purchase.date), 'dd/MM/yyyy')}
                      </td>
                      <td className="px-4 py-3.5 font-medium">{purchase.vendor?.name}</td>
                      <td className="px-4 py-3.5">
                        <div className="flex items-center gap-2 mb-0.5">
                          <span className="text-xs font-semibold text-primary">{purchase.category}</span>
                          {purchase.invoice_number && (
                            <span className="text-[11px] px-1.5 py-0.5 rounded bg-muted text-muted-foreground font-mono">
                              #{purchase.invoice_number}
                            </span>
                          )}
                        </div>
                        <div className="max-w-xs truncate text-muted-foreground">{purchase.description || '—'}</div>
                      </td>
                      <td className="px-4 py-3.5 text-right">
                        <div className={isCN ? 'font-medium text-muted-foreground' : ''}>
                          {isCN ? `-₹${purchase.total_amount.toLocaleString('en-IN')}` : `₹${purchase.total_amount.toLocaleString('en-IN')}`}
                        </div>
                        {hasBreakdown && (
                          <div className="text-[11px] text-muted-foreground whitespace-nowrap">
                            Taxable {formatINR(purchase.taxable_amount || purchase.total_amount)}
                            {gstTotal > 0 ? ` + GST ${formatINR(gstTotal)}` : ''}
                            {(purchase.transport_amount || 0) > 0 ? ` + Tr ${formatINR(purchase.transport_amount)}` : ''}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3.5 text-right text-emerald-600">
                        {isCN ? <span className="text-muted-foreground">—</span> : `₹${purchase.paid_amount.toLocaleString('en-IN')}`}
                      </td>
                      <td className="px-4 py-3.5 text-right text-orange-600">
                        {isCN ? <span className="text-muted-foreground">—</span> : `₹${purchase.pending_amount.toLocaleString('en-IN')}`}
                      </td>
                      <td className="px-4 py-3.5 text-center">
                        <span className={`inline-flex items-center px-2 py-1 rounded-full text-xs font-medium
                          ${isCN ? 'bg-muted text-foreground border border-border' :
                            purchase.status === 'PAID' ? 'bg-emerald-500/10 text-emerald-600' :
                            purchase.status === 'PARTIAL' ? 'bg-blue-500/10 text-blue-600' :
                              'bg-orange-500/10 text-orange-600'}`}>
                          {isCN ? 'CREDIT NOTE' : purchase.status}
                        </span>
                      </td>
                      <td className="px-4 py-3.5 text-right whitespace-nowrap">
                        <div className="flex justify-end gap-1">
                          <Button variant="ghost" size="icon" onClick={() => openEditModal(purchase)} title={isCN ? 'Edit Credit Note' : 'Edit Entry'}>
                            <Pencil size={16} />
                          </Button>
                          <Button variant="ghost" size="icon" className="text-red-500 hover:text-red-700 hover:bg-red-50" onClick={() => handleDeletePurchase(purchase.id)} title={isCN ? 'Delete Credit Note' : 'Delete Entry'}>
                            <Trash2 size={16} />
                          </Button>
                        </div>
                      </td>
                    </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          <Pagination
            page={pagination.page}
            pageSize={pagination.pageSize}
            totalCount={pagination.totalCount}
            totalPages={pagination.totalPages}
            onPageChange={setPage}
            disabled={fetchingPage}
            singularLabel="purchase"
            pluralLabel="purchases"
          />
        </CardContent>
      </Card>

      {/* New Purchase / Credit Note Modal */}
      <Modal
        isOpen={isPurchaseModalOpen}
        onClose={() => { setIsPurchaseModalOpen(false); setPendingNewVendorName(''); }}
        title={purchaseForm.document_type === 'CREDIT_NOTE' ? 'New Purchase Credit Note' : 'New Purchase Entry'}
      >
        <form onSubmit={handleAddPurchase} className="space-y-4 pt-2">
          <div className="space-y-1.5">
            <Label className="text-sm font-medium text-foreground">Document Type</Label>
            <div className="grid grid-cols-2 gap-1.5 rounded-xl border border-border bg-muted/60 p-1">
              {[
                { value: 'INVOICE', label: 'Purchase Bill' },
                { value: 'CREDIT_NOTE', label: 'Credit Note' }
              ].map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() =>
                    setPurchaseForm({
                      ...purchaseForm,
                      document_type: opt.value,
                      paid_amount: opt.value === 'CREDIT_NOTE' ? '0' : purchaseForm.paid_amount
                    })
                  }
                  className={`px-3 py-2 rounded-lg text-sm font-medium transition-all ${
                    purchaseForm.document_type === opt.value
                      ? 'bg-primary text-primary-foreground shadow-sm'
                      : 'text-foreground hover:bg-card'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            {purchaseForm.document_type === 'CREDIT_NOTE' && (
              <p className="text-xs text-muted-foreground">
                Reduces net purchases, input GST, and vendor pending balance without affecting Bank Book.
              </p>
            )}
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor="vendor_id">Vendor *</Label>
              <PartyCombobox
                id="vendor_id"
                items={vendors}
                selectedId={purchaseForm.vendor_id}
                inputValue={vendorInput}
                required
                entityLabel="vendor"
                placeholder="Type vendor name..."
                onInputChange={(text) => {
                  setVendorInput(text);
                  const exact = vendors.find(v => v.name.trim().toLowerCase() === text.trim().toLowerCase());
                  setPurchaseForm({ ...purchaseForm, vendor_id: exact ? exact.id : '' });
                }}
                onSelect={(vendor) => {
                  setVendorInput(vendor.name);
                  setPurchaseForm({ ...purchaseForm, vendor_id: vendor.id });
                }}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="invoice_number">
                {purchaseForm.document_type === 'CREDIT_NOTE' ? 'Credit Note Number' : 'Invoice Number'}
              </Label>
              <Input
                id="invoice_number"
                placeholder={purchaseForm.document_type === 'CREDIT_NOTE' ? 'Optional CN #' : 'Optional bill / inv #'}
                value={purchaseForm.invoice_number}
                onChange={e => setPurchaseForm({ ...purchaseForm, invoice_number: e.target.value })}
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor="category">Category *</Label>
              <select
                id="category"
                required
                className="flex h-10 w-full rounded-lg border border-input bg-background px-3 py-1 text-sm shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary"
                value={purchaseForm.category}
                onChange={e => setPurchaseForm({ ...purchaseForm, category: e.target.value })}
              >
                {PURCHASE_CATEGORIES.map(c => <option key={c} value={c}>{c}</option>)}
              </select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="description">
                {purchaseForm.document_type === 'CREDIT_NOTE' ? 'Reason / Description' : 'Item / Description'}
              </Label>
              <Input
                id="description"
                placeholder={purchaseForm.document_type === 'CREDIT_NOTE' ? 'e.g. Material return / Discount' : ''}
                value={purchaseForm.description}
                onChange={e => setPurchaseForm({ ...purchaseForm, description: e.target.value })}
              />
            </div>
          </div>

          <TaxBreakdownFields form={purchaseForm} setForm={setPurchaseForm} idPrefix="new_pur" />

          {purchaseForm.document_type !== 'CREDIT_NOTE' && (
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="paid_amount">Amount Paid Now (₹)</Label>
                <Input id="paid_amount" type="number" step="0.01" min="0" value={purchaseForm.paid_amount} onChange={e => isValidDecimalInput(e.target.value) && setPurchaseForm({ ...purchaseForm, paid_amount: e.target.value })} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="payment_method">Payment Method</Label>
                <select
                  id="payment_method"
                  className="flex h-10 w-full rounded-lg border border-input bg-background px-3 py-1 text-sm shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary"
                  value={purchaseForm.payment_method}
                  onChange={e => setPurchaseForm({ ...purchaseForm, payment_method: e.target.value })}
                >
                  <option value="CASH">Cash</option>
                  <option value="BANK">Bank Transfer</option>
                  <option value="UPI">UPI</option>
                  <option value="CHEQUE">Cheque</option>
                </select>
              </div>
            </div>
          )}
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor="date">Date</Label>
              <Input id="date" type="date" required max={today} value={purchaseForm.date} onChange={e => setPurchaseForm({ ...purchaseForm, date: e.target.value })} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="notes">Notes</Label>
              <Input id="notes" placeholder="Optional notes" value={purchaseForm.notes} onChange={e => setPurchaseForm({ ...purchaseForm, notes: e.target.value })} />
            </div>
          </div>
          <div className="flex justify-end pt-4 space-x-2">
            <Button type="button" variant="outline" onClick={() => setIsPurchaseModalOpen(false)}>Cancel</Button>
            <Button type="submit" disabled={isPurchaseSubmitting}>
              {isPurchaseSubmitting ? 'Saving...' : (purchaseForm.document_type === 'CREDIT_NOTE' ? 'Save Credit Note' : 'Save Purchase')}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Edit Purchase / Credit Note Modal */}
      <Modal
        isOpen={isEditModalOpen}
        onClose={() => setIsEditModalOpen(false)}
        title={
          editingPurchase && (editingPurchase.document_type === 'CREDIT_NOTE' || editingPurchase.document_type === 'DEBIT_NOTE')
            ? 'Edit Purchase Credit Note'
            : 'Edit Purchase Entry'
        }
      >
        <form onSubmit={handleEditPurchase} className="space-y-4 pt-2">
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor="edit_category">Category *</Label>
              <select
                id="edit_category"
                className="flex h-10 w-full rounded-lg border border-input bg-background px-3 py-1 text-sm shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary"
                value={editPurchaseForm.category}
                onChange={e => setEditPurchaseForm({ ...editPurchaseForm, category: e.target.value })}
              >
                {editPurchaseForm.category && !PURCHASE_CATEGORIES.includes(editPurchaseForm.category) && (
                  <option value={editPurchaseForm.category}>{editPurchaseForm.category}</option>
                )}
                {PURCHASE_CATEGORIES.map(c => <option key={c} value={c}>{c}</option>)}
              </select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="edit_invoice_number">
                {editingPurchase && (editingPurchase.document_type === 'CREDIT_NOTE' || editingPurchase.document_type === 'DEBIT_NOTE')
                  ? 'Credit Note Number'
                  : 'Invoice Number'}
              </Label>
              <Input
                id="edit_invoice_number"
                placeholder={
                  editingPurchase && (editingPurchase.document_type === 'CREDIT_NOTE' || editingPurchase.document_type === 'DEBIT_NOTE')
                    ? 'Optional CN #'
                    : 'Optional bill / inv #'
                }
                value={editPurchaseForm.invoice_number}
                onChange={e => setEditPurchaseForm({ ...editPurchaseForm, invoice_number: e.target.value })}
              />
            </div>
          </div>
          <div className="space-y-2">
            <Label htmlFor="edit_description">Description</Label>
            <Input id="edit_description" value={editPurchaseForm.description} onChange={e => setEditPurchaseForm({ ...editPurchaseForm, description: e.target.value })} />
          </div>

          <TaxBreakdownFields form={editPurchaseForm} setForm={setEditPurchaseForm} idPrefix="edit_pur" />

          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor="edit_date">Date *</Label>
              <Input id="edit_date" type="date" required max={today} value={editPurchaseForm.date} onChange={e => setEditPurchaseForm({ ...editPurchaseForm, date: e.target.value })} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="edit_notes">Notes</Label>
              <Input id="edit_notes" value={editPurchaseForm.notes} onChange={e => setEditPurchaseForm({ ...editPurchaseForm, notes: e.target.value })} />
            </div>
          </div>
          <div className="flex justify-end pt-4 space-x-2">
            <Button type="button" variant="outline" onClick={() => setIsEditModalOpen(false)}>Cancel</Button>
            <Button type="submit">Save Changes</Button>
          </div>
        </form>
      </Modal>

      {/* Pay Vendor Modal */}
      <Modal isOpen={isPaymentModalOpen} onClose={() => setIsPaymentModalOpen(false)} title="Pay Vendor">
        <form onSubmit={handleAddPayment} className="space-y-4 pt-2">
          {selectedPurchase && (
            <div className="bg-muted p-3 rounded-md mb-4 text-sm">
              <p><strong>Vendor:</strong> {selectedPurchase.vendor?.name}</p>
              <p><strong>Pending Amount:</strong> ₹{selectedPurchase.pending_amount.toLocaleString('en-IN')}</p>
            </div>
          )}
          <div className="space-y-2">
            <Label htmlFor="pay_amount">Amount to Pay (₹) *</Label>
            <Input id="pay_amount" type="number" step="0.01" min="0.01" max={selectedPurchase?.pending_amount} required value={paymentForm.amount} onChange={e => isValidDecimalInput(e.target.value) && setPaymentForm({ ...paymentForm, amount: e.target.value })} />
          </div>
          <div className="space-y-2">
            <Label htmlFor="pay_method">Payment Method</Label>
            <select
              id="pay_method"
              className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary"
              value={paymentForm.payment_method}
              onChange={e => setPaymentForm({ ...paymentForm, payment_method: e.target.value })}
            >
              <option value="CASH">Cash</option>
              <option value="BANK">Bank Transfer</option>
              <option value="UPI">UPI</option>
              <option value="CHEQUE">Cheque</option>
            </select>
          </div>
          <div className="space-y-2">
            <Label htmlFor="pay_date">Payment Date</Label>
            <Input id="pay_date" type="date" required min={selectedPurchase?.date ? selectedPurchase.date.split('T')[0] : undefined} max={today} value={paymentForm.payment_date} onChange={e => setPaymentForm({ ...paymentForm, payment_date: e.target.value })} />
          </div>
          <div className="flex justify-end pt-4 space-x-2">
            <Button type="button" variant="outline" onClick={() => setIsPaymentModalOpen(false)}>Cancel</Button>
            <Button type="submit" disabled={isPaymentSubmitting}>{isPaymentSubmitting ? 'Recording...' : 'Record Payment'}</Button>
          </div>
        </form>
      </Modal>
      <ExportStatementDialog
        isOpen={isExportOpen}
        onClose={() => setIsExportOpen(false)}
        exportPath="/purchases/export"
      />

      {/* Confirm Create New Vendor Modal */}
      <Modal
        isOpen={Boolean(pendingNewVendorName)}
        onClose={() => !isPurchaseSubmitting && setPendingNewVendorName('')}
        title="Vendor Not Found"
      >
        <div className="space-y-4 pt-1">
          <p className="text-sm text-muted-foreground">
            Vendor <strong className="text-foreground">"{pendingNewVendorName}"</strong> does not exist or you have not worked with this vendor yet. Do you want to create this vendor and save the entry?
          </p>
          <div className="flex justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="outline"
              disabled={isPurchaseSubmitting}
              onClick={() => setPendingNewVendorName('')}
            >
              Cancel
            </Button>
            <Button
              type="button"
              disabled={isPurchaseSubmitting}
              onClick={handleConfirmCreateVendorAndSave}
            >
              {isPurchaseSubmitting ? 'Creating & Saving...' : 'Create Vendor & Save'}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
