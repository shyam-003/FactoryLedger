import React, { useEffect, useState } from 'react';
import { Card, CardContent, CardHeader } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { Input, Label } from '../../components/ui/Input';
import { Modal } from '../../components/ui/Modal';
import { Plus, Search, CheckCircle2 } from 'lucide-react';
import { format } from 'date-fns';
import api from '../../lib/api';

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
  const [vendors, setVendors] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  
  const [isPurchaseModalOpen, setIsPurchaseModalOpen] = useState(false);
  const [isPaymentModalOpen, setIsPaymentModalOpen] = useState(false);
  const [selectedPurchase, setSelectedPurchase] = useState(null);
  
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
      const [purchasesRes, vendorsRes] = await Promise.all([
        api.get('/purchases'),
        api.get('/vendors')
      ]);
      setPurchases(purchasesRes.data);
      setVendors(vendorsRes.data);
    } catch (error) {
      console.error('Failed to fetch data', error);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, []);

  const handleAddPurchase = async (e) => {
    e.preventDefault();
    try {
      await api.post('/purchases', purchaseForm);
      setIsPurchaseModalOpen(false);
      setPurchaseForm({ ...purchaseForm, description: '', total_amount: '', paid_amount: '0', notes: '' });
      fetchData();
    } catch (error) {
      console.error('Failed to add purchase', error);
    }
  };

  const handleAddPayment = async (e) => {
    e.preventDefault();
    if (!selectedPurchase) return;
    try {
      await api.post(`/purchases/${selectedPurchase.id}/payments`, paymentForm);
      setIsPaymentModalOpen(false);
      setPaymentForm({ ...paymentForm, amount: '', notes: '' });
      fetchData();
    } catch (error) {
      console.error('Failed to add payment', error);
    }
  };

  const openPaymentModal = (purchase) => {
    setSelectedPurchase(purchase);
    setPaymentForm({ ...paymentForm, amount: purchase.pending_amount.toString() });
    setIsPaymentModalOpen(true);
  };

  const filteredPurchases = purchases.filter(p => {
    const matchesSearch = p.vendor?.name.toLowerCase().includes(search.toLowerCase()) || 
                          p.description.toLowerCase().includes(search.toLowerCase());
    const matchesCategory = categoryFilter === '' || p.category === categoryFilter;
    return matchesSearch && matchesCategory;
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <h1 className="text-3xl font-bold tracking-tight">Purchases & Expenses</h1>
        <Button onClick={() => setIsPurchaseModalOpen(true)}>
          <Plus size={16} className="mr-2" /> New Purchase
        </Button>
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
          <div className="rounded-md border border-border overflow-hidden">
            <table className="w-full text-sm text-left">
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
                        {purchase.pending_amount > 0 ? (
                          <Button variant="outline" size="sm" onClick={() => openPaymentModal(purchase)}>
                            Pay ₹
                          </Button>
                        ) : (
                          <span className="inline-flex items-center text-emerald-600 text-sm font-medium">
                            <CheckCircle2 size={16} className="mr-1"/> Paid
                          </span>
                        )}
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
              <Input id="date" type="date" required value={purchaseForm.date} onChange={e => setPurchaseForm({...purchaseForm, date: e.target.value})} />
            </div>
          </div>
          <div className="flex justify-end pt-4 space-x-2">
            <Button type="button" variant="outline" onClick={() => setIsPurchaseModalOpen(false)}>Cancel</Button>
            <Button type="submit">Save Purchase</Button>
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
            <Input id="pay_date" type="date" required value={paymentForm.payment_date} onChange={e => setPaymentForm({...paymentForm, payment_date: e.target.value})} />
          </div>
          <div className="flex justify-end pt-4 space-x-2">
            <Button type="button" variant="outline" onClick={() => setIsPaymentModalOpen(false)}>Cancel</Button>
            <Button type="submit">Record Payment</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
