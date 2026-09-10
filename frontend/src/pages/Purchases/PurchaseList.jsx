import React, { useEffect, useState } from 'react';
import { Card, CardContent, CardHeader } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { Input, Label } from '../../components/ui/Input';
import { Modal } from '../../components/ui/Modal';
import { Plus, Search, CheckCircle2, FileSpreadsheet, ShoppingCart, Banknote, Clock, Hash, Pencil, Trash2 } from 'lucide-react';
import { format } from 'date-fns';
import toast from 'react-hot-toast';
import api from '../../lib/api';
import DateRangeFilter from '../../components/DateRangeFilter';
import SummaryCard from '../../components/SummaryCard';
import ExportStatementDialog from '../../components/ExportStatementDialog';

const PURCHASE_CATEGORIES = [
  "Raw Material",
  "Transport",
  "Machine Parts",
  "Tools",
  "Maintenance",
  "Office Supplies",
  "Miscellaneous"
];

export default function PurchaseList() {
  const [purchases, setPurchases] = useState([]);
  const [summary, setSummary] = useState({ totalPurchased: 0, totalPaid: 0, totalPending: 0, count: 0 });
  const [vendors, setVendors] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [filter, setFilter] = useState({ start: '', end: '' });
  const [isExportOpen, setIsExportOpen] = useState(false);
  
  const [isPurchaseModalOpen, setIsPurchaseModalOpen] = useState(false);
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [editingPurchase, setEditingPurchase] = useState(null);
  const [isPaymentModalOpen, setIsPaymentModalOpen] = useState(false);
  const [selectedPurchase, setSelectedPurchase] = useState(null);
  const [isPurchaseSubmitting, setIsPurchaseSubmitting] = useState(false);
  const [isPaymentSubmitting, setIsPaymentSubmitting] = useState(false);
  const role = localStorage.getItem('role');
  const today = new Date().toISOString().split('T')[0];

  const [editPurchaseForm, setEditPurchaseForm] = useState({
    category: 'Raw Material',
    description: '',
    total_amount: '',
    date: '',
    notes: ''
  });
  
  const [purchaseForm, setPurchaseForm] = useState({
    vendor_id: '',
    category: 'Raw Material',
    description: '',
    total_amount: '',
    paid_amount: '0',
    payment_method: 'CASH',
    date: new Date().toISOString().split('T')[0],
    notes: ''
  });

  const [paymentForm, setPaymentForm] = useState({
    amount: '',
    payment_method: 'CASH',
    payment_date: new Date().toISOString().split('T')[0],
    notes: ''
  });

  const fetchData = async () => {
    try {
      const query = new URLSearchParams(filter).toString();
      const [purchasesRes, vendorsRes] = await Promise.all([
        api.get(`/purchases?${query}`),
        api.get('/vendors')
      ]);
      setPurchases(purchasesRes.data.purchases || []);
      setSummary(purchasesRes.data.summary || { totalPurchased: 0, totalPaid: 0, totalPending: 0, count: 0 });
      setVendors(vendorsRes.data);
    } catch (error) {
      console.error('Failed to fetch data', error);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, [filter]);

  const handleAddPurchase = async (e) => {
    e.preventDefault();
    if (isPurchaseSubmitting) return;
    setIsPurchaseSubmitting(true);
    console.log('[FRONTEND] Form submitted to handleAddPurchase. State:', purchaseForm);
    try {
      const response = await api.post('/purchases', purchaseForm);
      console.log('[FRONTEND] Purchase added successfully. Response:', response.data);
      toast.success('Purchase entry saved successfully!');
      setIsPurchaseModalOpen(false);
      setPurchaseForm({ ...purchaseForm, description: '', total_amount: '', paid_amount: '0', notes: '' });
      fetchData();
    } catch (error) {
      console.error('[FRONTEND] Failed to add purchase:', error);
      const errMsg = error.response?.data?.error || error.message || 'Unknown error';
      const errDetails = error.response?.data?.details ? ` (${error.response.data.details})` : '';
      toast.error(`Failed to add purchase: ${errMsg}${errDetails}`, { duration: 5000 });
    } finally {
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
      fetchData();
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
      category: purchase.category || 'Raw Material',
      description: purchase.description || '',
      total_amount: purchase.total_amount ? purchase.total_amount.toString() : '',
      date: purchase.date ? new Date(purchase.date).toISOString().split('T')[0] : '',
      notes: purchase.notes || ''
    });
    setIsEditModalOpen(true);
  };

  const handleEditPurchase = async (e) => {
    e.preventDefault();
    if (!editingPurchase) return;
    try {
      await api.put(`/purchases/${editingPurchase.id}`, editPurchaseForm);
      toast.success('Purchase entry updated successfully');
      setIsEditModalOpen(false);
      fetchData();
    } catch (error) {
      console.error('Failed to edit purchase:', error);
      toast.error(error.response?.data?.error || 'Failed to update purchase entry');
    }
  };

  const handleDeletePurchase = async (id) => {
    if (!window.confirm('Are you sure you want to delete this purchase entry?')) return;
    try {
      await api.delete(`/purchases/${id}`);
      toast.success('Purchase entry deleted successfully');
      fetchData();
    } catch (error) {
      console.error('Failed to delete purchase:', error);
      toast.error(error.response?.data?.error || 'Failed to delete purchase entry');
    }
  };

  const filteredPurchases = purchases.filter(p => {
    const vendorName = p.vendor?.name || '';
    const desc = p.description || '';
    const matchesSearch = vendorName.toLowerCase().includes(search.toLowerCase()) || 
                          desc.toLowerCase().includes(search.toLowerCase());
    const matchesCategory = categoryFilter === '' || p.category === categoryFilter;
    return matchesSearch && matchesCategory;
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <h1 className="text-3xl font-bold tracking-tight">Purchases & Expenses</h1>
        <div className="flex gap-2">
          <Button variant="outline" onClick={() => {
            if (filteredPurchases.length === 0) {
              toast.error('No data available to export.');
              return;
            }
            setIsExportOpen(true);
          }}>
            <FileSpreadsheet size={16} className="mr-2" /> Export Purchases
          </Button>
          <Button onClick={() => setIsPurchaseModalOpen(true)}>
            <Plus size={16} className="mr-2" /> New Purchase
          </Button>
        </div>
      </div>

      <DateRangeFilter onFilterChange={setFilter} />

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
          value={summary.count} 
          icon={Hash} 
        />
      </div>

      <Card>
        <CardHeader className="pb-3 flex flex-col sm:flex-row gap-4">
          <div className="relative w-full max-w-sm">
            <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input 
              type="search" 
              placeholder="Search by vendor or description..." 
              className="pl-9"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <select 
            className="flex h-9 w-full sm:max-w-[200px] rounded-md border border-input bg-background px-3 py-1 text-sm shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary"
            value={categoryFilter}
            onChange={e => setCategoryFilter(e.target.value)}
          >
            <option value="">All Categories</option>
            {PURCHASE_CATEGORIES.map(c => <option key={c} value={c}>{c}</option>)}
          </select>
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto rounded-md border border-border w-full">
            <table className="w-full text-sm text-left min-w-[800px] sm:min-w-0">
              <thead className="text-xs text-muted-foreground bg-muted/50 uppercase border-b border-border">
                <tr>
                  <th className="px-6 py-3 font-medium">Date</th>
                  <th className="px-6 py-3 font-medium">Vendor</th>
                  <th className="px-6 py-3 font-medium">Category / Desc</th>
                  <th className="px-6 py-3 font-medium text-right">Total</th>
                  <th className="px-6 py-3 font-medium text-right">Paid</th>
                  <th className="px-6 py-3 font-medium text-right">Pending</th>
                  <th className="px-6 py-3 font-medium text-center">Status</th>
                  <th className="px-6 py-3 font-medium text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {loading ? (
                  <tr><td colSpan="8" className="px-6 py-8 text-center text-muted-foreground">Loading...</td></tr>
                ) : filteredPurchases.length === 0 ? (
                  <tr><td colSpan="8" className="px-6 py-8 text-center text-muted-foreground">No purchases found</td></tr>
                ) : (
                  filteredPurchases.map(purchase => (
                    <tr key={purchase.id} className="bg-card hover:bg-muted/50 transition-colors">
                      <td className="px-6 py-4 whitespace-nowrap text-muted-foreground">
                        {format(new Date(purchase.date), 'dd MMM yyyy')}
                      </td>
                      <td className="px-6 py-4 font-medium">{purchase.vendor?.name}</td>
                      <td className="px-6 py-4">
                        <div className="text-xs font-semibold text-primary mb-0.5">{purchase.category}</div>
                        <div className="max-w-xs truncate text-muted-foreground">{purchase.description}</div>
                      </td>
                      <td className="px-6 py-4 text-right">₹{purchase.total_amount.toLocaleString('en-IN')}</td>
                      <td className="px-6 py-4 text-right text-emerald-600">₹{purchase.paid_amount.toLocaleString('en-IN')}</td>
                      <td className="px-6 py-4 text-right text-orange-600">₹{purchase.pending_amount.toLocaleString('en-IN')}</td>
                      <td className="px-6 py-4 text-center">
                        <span className={`inline-flex items-center px-2 py-1 rounded-full text-xs font-medium
                          ${purchase.status === 'PAID' ? 'bg-emerald-500/10 text-emerald-600' : 
                            purchase.status === 'PARTIAL' ? 'bg-blue-500/10 text-blue-600' : 
                            'bg-orange-500/10 text-orange-600'}`}>
                          {purchase.status}
                        </span>
                      </td>
                      <td className="px-6 py-4 text-right">
                        <div className="flex justify-end gap-1">
                          <Button variant="ghost" size="icon" onClick={() => openEditModal(purchase)} title="Edit Entry">
                            <Pencil size={16} />
                          </Button>
                          <Button variant="ghost" size="icon" className="text-red-500 hover:text-red-700 hover:bg-red-50" onClick={() => handleDeletePurchase(purchase.id)} title="Delete Entry">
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

      {/* New Purchase Modal */}
      <Modal isOpen={isPurchaseModalOpen} onClose={() => setIsPurchaseModalOpen(false)} title="New Purchase Entry">
        <form onSubmit={handleAddPurchase} className="space-y-4 pt-2">
          <div className="space-y-2">
            <Label htmlFor="vendor_id">Select Vendor *</Label>
            <select 
              id="vendor_id"
              required
              className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary"
              value={purchaseForm.vendor_id}
              onChange={e => setPurchaseForm({...purchaseForm, vendor_id: e.target.value})}
            >
              <option value="" disabled>Select a vendor...</option>
              {vendors.map(v => <option key={v.id} value={v.id}>{v.name}</option>)}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor="category">Category *</Label>
              <select 
                id="category"
                required
                className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary"
                value={purchaseForm.category}
                onChange={e => setPurchaseForm({...purchaseForm, category: e.target.value})}
              >
                {PURCHASE_CATEGORIES.map(c => <option key={c} value={c}>{c}</option>)}
              </select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="description">Item / Description *</Label>
              <Input id="description" required value={purchaseForm.description} onChange={e => setPurchaseForm({...purchaseForm, description: e.target.value})} />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor="total_amount">Total Amount (₹) *</Label>
              <Input id="total_amount" type="number" min="0" required value={purchaseForm.total_amount} onChange={e => setPurchaseForm({...purchaseForm, total_amount: e.target.value})} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="paid_amount">Amount Paid Now (₹)</Label>
              <Input id="paid_amount" type="number" min="0" value={purchaseForm.paid_amount} onChange={e => setPurchaseForm({...purchaseForm, paid_amount: e.target.value})} />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor="payment_method">Payment Method</Label>
              <select 
                id="payment_method"
                className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary"
                value={purchaseForm.payment_method}
                onChange={e => setPurchaseForm({...purchaseForm, payment_method: e.target.value})}
              >
                <option value="CASH">Cash</option>
                <option value="BANK">Bank Transfer</option>
                <option value="UPI">UPI</option>
                <option value="CHEQUE">Cheque</option>
              </select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="date">Date</Label>
              <Input id="date" type="date" required max={today} value={purchaseForm.date} onChange={e => setPurchaseForm({...purchaseForm, date: e.target.value})} />
            </div>
          </div>
          <div className="flex justify-end pt-4 space-x-2">
            <Button type="button" variant="outline" onClick={() => setIsPurchaseModalOpen(false)}>Cancel</Button>
            <Button type="submit" disabled={isPurchaseSubmitting}>{isPurchaseSubmitting ? 'Saving...' : 'Save Purchase'}</Button>
          </div>
        </form>
      </Modal>

      {/* Edit Purchase Modal */}
      <Modal isOpen={isEditModalOpen} onClose={() => setIsEditModalOpen(false)} title="Edit Purchase Entry">
        <form onSubmit={handleEditPurchase} className="space-y-4 pt-2">
          <div className="space-y-2">
            <Label htmlFor="edit_category">Category *</Label>
            <select 
              id="edit_category"
              className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary"
              value={editPurchaseForm.category}
              onChange={e => setEditPurchaseForm({...editPurchaseForm, category: e.target.value})}
            >
              {PURCHASE_CATEGORIES.map(c => <option key={c} value={c}>{c}</option>)}
            </select>
          </div>
          <div className="space-y-2">
            <Label htmlFor="edit_description">Description *</Label>
            <Input id="edit_description" required value={editPurchaseForm.description} onChange={e => setEditPurchaseForm({...editPurchaseForm, description: e.target.value})} />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor="edit_total_amount">Total Amount (₹) *</Label>
              <Input id="edit_total_amount" type="number" min="1" required value={editPurchaseForm.total_amount} onChange={e => setEditPurchaseForm({...editPurchaseForm, total_amount: e.target.value})} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="edit_date">Date *</Label>
              <Input id="edit_date" type="date" required max={today} value={editPurchaseForm.date} onChange={e => setEditPurchaseForm({...editPurchaseForm, date: e.target.value})} />
            </div>
          </div>
          <div className="space-y-2">
            <Label htmlFor="edit_notes">Notes</Label>
            <Input id="edit_notes" value={editPurchaseForm.notes} onChange={e => setEditPurchaseForm({...editPurchaseForm, notes: e.target.value})} />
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
            <Input id="pay_amount" type="number" min="1" max={selectedPurchase?.pending_amount} required value={paymentForm.amount} onChange={e => setPaymentForm({...paymentForm, amount: e.target.value})} />
          </div>
          <div className="space-y-2">
            <Label htmlFor="pay_method">Payment Method</Label>
            <select 
              id="pay_method"
              className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary"
              value={paymentForm.payment_method}
              onChange={e => setPaymentForm({...paymentForm, payment_method: e.target.value})}
            >
              <option value="CASH">Cash</option>
              <option value="BANK">Bank Transfer</option>
              <option value="UPI">UPI</option>
              <option value="CHEQUE">Cheque</option>
            </select>
          </div>
          <div className="space-y-2">
            <Label htmlFor="pay_date">Payment Date</Label>
            <Input id="pay_date" type="date" required min={selectedPurchase?.date ? selectedPurchase.date.split('T')[0] : undefined} max={today} value={paymentForm.payment_date} onChange={e => setPaymentForm({...paymentForm, payment_date: e.target.value})} />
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
    </div>
  );
}
