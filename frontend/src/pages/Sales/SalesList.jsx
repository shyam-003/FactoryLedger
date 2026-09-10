import React, { useEffect, useState } from 'react';
import { Card, CardContent, CardHeader } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { Input, Label } from '../../components/ui/Input';
import { Modal } from '../../components/ui/Modal';
import { Plus, Search, CheckCircle2, FileSpreadsheet, FileText, Banknote, Clock, Hash, Pencil, Trash2 } from 'lucide-react';
import { format } from 'date-fns';
import toast from 'react-hot-toast';
import api from '../../lib/api';
import DateRangeFilter from '../../components/DateRangeFilter';
import SummaryCard from '../../components/SummaryCard';
import ExportStatementDialog from '../../components/ExportStatementDialog';

export default function SalesList() {
  const [sales, setSales] = useState([]);
  const [summary, setSummary] = useState({ totalSales: 0, totalReceived: 0, totalPending: 0, count: 0 });
  const [clients, setClients] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState({ start: '', end: '' });
  const [isExportOpen, setIsExportOpen] = useState(false);
  
  // Modals state
  const [isSaleModalOpen, setIsSaleModalOpen] = useState(false);
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [editingSale, setEditingSale] = useState(null);
  const [isPaymentModalOpen, setIsPaymentModalOpen] = useState(false);
  const [selectedSale, setSelectedSale] = useState(null);
  const [isSaleSubmitting, setIsSaleSubmitting] = useState(false);
  const [isPaymentSubmitting, setIsPaymentSubmitting] = useState(false);
  const role = localStorage.getItem('role');
  const today = new Date().toISOString().split('T')[0];
  
  const [editSaleForm, setEditSaleForm] = useState({
    work_description: '',
    total_amount: '',
    date: '',
    notes: ''
  });
  
  const [saleForm, setSaleForm] = useState({
    client_id: '',
    work_description: '',
    total_amount: '',
    received_amount: '0',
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
      const [salesRes, clientsRes] = await Promise.all([
        api.get(`/sales?${query}`),
        api.get('/clients')
      ]);
      setSales(salesRes.data.sales || []);
      setSummary(salesRes.data.summary || { totalSales: 0, totalReceived: 0, totalPending: 0, count: 0 });
      setClients(clientsRes.data);
    } catch (error) {
      console.error('Failed to fetch data', error);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, [filter]);

  const handleAddSale = async (e) => {
    e.preventDefault();
    if (isSaleSubmitting) return;
    setIsSaleSubmitting(true);
    console.log('[FRONTEND] Form submitted to handleAddSale. State:', saleForm);
    try {
      const response = await api.post('/sales', saleForm);
      console.log('[FRONTEND] Sale added successfully. Response:', response.data);
      toast.success('Work entry saved successfully!');
      setIsSaleModalOpen(false);
      setSaleForm({ ...saleForm, work_description: '', total_amount: '', received_amount: '0', notes: '' });
      fetchData();
    } catch (error) {
      console.error('[FRONTEND] Failed to add sale:', error);
      const errMsg = error.response?.data?.error || error.message || 'Unknown error';
      const errDetails = error.response?.data?.details ? ` (${error.response.data.details})` : '';
      toast.error(`Failed to add sale: ${errMsg}${errDetails}`, { duration: 5000 });
    } finally {
      setIsSaleSubmitting(false);
    }
  };

  const handleAddPayment = async (e) => {
    e.preventDefault();
    if (!selectedSale) return;
    if (isPaymentSubmitting) return;
    setIsPaymentSubmitting(true);
    try {
      await api.post(`/sales/${selectedSale.id}/payments`, paymentForm);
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

  const openPaymentModal = (sale) => {
    setSelectedSale(sale);
    setPaymentForm({ ...paymentForm, amount: sale.pending_amount.toString() });
    setIsPaymentModalOpen(true);
  };

  const openEditModal = (sale) => {
    setEditingSale(sale);
    setEditSaleForm({
      work_description: sale.work_description || '',
      total_amount: sale.total_amount ? sale.total_amount.toString() : '',
      date: sale.date ? new Date(sale.date).toISOString().split('T')[0] : '',
      notes: sale.notes || ''
    });
    setIsEditModalOpen(true);
  };

  const handleEditSale = async (e) => {
    e.preventDefault();
    if (!editingSale) return;
    try {
      await api.put(`/sales/${editingSale.id}`, editSaleForm);
      toast.success('Sale entry updated successfully');
      setIsEditModalOpen(false);
      fetchData();
    } catch (error) {
      console.error('Failed to edit sale:', error);
      toast.error(error.response?.data?.error || 'Failed to update sale entry');
    }
  };

  const handleDeleteSale = async (id) => {
    if (!window.confirm('Are you sure you want to delete this sale entry?')) return;
    try {
      await api.delete(`/sales/${id}`);
      toast.success('Sale entry deleted successfully');
      fetchData();
    } catch (error) {
      console.error('Failed to delete sale:', error);
      toast.error(error.response?.data?.error || 'Failed to delete sale entry');
    }
  };

  const filteredSales = sales.filter(s => {
    const clientName = s.client?.name || '';
    const desc = s.work_description || '';
    return clientName.toLowerCase().includes(search.toLowerCase()) || 
           desc.toLowerCase().includes(search.toLowerCase());
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <h1 className="text-3xl font-bold tracking-tight">Sales & Work Entries</h1>
        <div className="flex gap-2">
          <Button variant="outline" onClick={() => {
            if (filteredSales.length === 0) {
              toast.error('No data available to export.');
              return;
            }
            setIsExportOpen(true);
          }}>
            <FileSpreadsheet size={16} className="mr-2" /> Export Sales
          </Button>
          <Button onClick={() => setIsSaleModalOpen(true)}>
            <Plus size={16} className="mr-2" /> New Entry
          </Button>
        </div>
      </div>

      <DateRangeFilter onFilterChange={setFilter} />

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
        <SummaryCard 
          title="Total Sales" 
          value={`₹${summary.totalSales.toLocaleString('en-IN')}`} 
          icon={FileText} 
        />
        <SummaryCard 
          title="Total Received" 
          value={`₹${summary.totalReceived.toLocaleString('en-IN')}`} 
          icon={Banknote} 
        />
        <SummaryCard 
          title="Total Pending" 
          value={`₹${summary.totalPending.toLocaleString('en-IN')}`} 
          icon={Clock} 
        />
        <SummaryCard 
          title="Number of Entries" 
          value={summary.count} 
          icon={Hash} 
        />
      </div>

      <Card>
        <CardHeader className="pb-3">
          <div className="relative w-full max-w-sm">
            <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input 
              type="search" 
              placeholder="Search by client or description..." 
              className="pl-9"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto rounded-md border border-border w-full">
            <table className="w-full text-sm text-left min-w-[800px] sm:min-w-0">
              <thead className="text-xs text-muted-foreground bg-muted/50 uppercase border-b border-border">
                <tr>
                  <th className="px-6 py-3 font-medium">Date</th>
                  <th className="px-6 py-3 font-medium">Client</th>
                  <th className="px-6 py-3 font-medium">Description</th>
                  <th className="px-6 py-3 font-medium text-right">Total</th>
                  <th className="px-6 py-3 font-medium text-right">Received</th>
                  <th className="px-6 py-3 font-medium text-right">Pending</th>
                  <th className="px-6 py-3 font-medium text-center">Status</th>
                  <th className="px-6 py-3 font-medium text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {loading ? (
                  <tr><td colSpan="8" className="px-6 py-8 text-center text-muted-foreground">Loading...</td></tr>
                ) : filteredSales.length === 0 ? (
                  <tr><td colSpan="8" className="px-6 py-8 text-center text-muted-foreground">No entries found</td></tr>
                ) : (
                  filteredSales.map(sale => (
                    <tr key={sale.id} className="bg-card hover:bg-muted/50 transition-colors">
                      <td className="px-6 py-4 whitespace-nowrap text-muted-foreground">
                        {format(new Date(sale.date), 'dd MMM yyyy')}
                      </td>
                      <td className="px-6 py-4 font-medium">{sale.client?.name}</td>
                      <td className="px-6 py-4 max-w-xs truncate">{sale.work_description}</td>
                      <td className="px-6 py-4 text-right">₹{sale.total_amount.toLocaleString('en-IN')}</td>
                      <td className="px-6 py-4 text-right text-emerald-600">₹{sale.received_amount.toLocaleString('en-IN')}</td>
                      <td className="px-6 py-4 text-right text-orange-600">₹{sale.pending_amount.toLocaleString('en-IN')}</td>
                      <td className="px-6 py-4 text-center">
                        <span className={`inline-flex items-center px-2 py-1 rounded-full text-xs font-medium
                          ${sale.status === 'PAID' ? 'bg-emerald-500/10 text-emerald-600' : 
                            sale.status === 'PARTIAL' ? 'bg-blue-500/10 text-blue-600' : 
                            'bg-orange-500/10 text-orange-600'}`}>
                          {sale.status}
                        </span>
                      </td>
                      <td className="px-6 py-4 text-right">
                        <div className="flex justify-end gap-1">
                          <Button variant="ghost" size="icon" onClick={() => openEditModal(sale)} title="Edit Entry">
                            <Pencil size={16} />
                          </Button>
                          <Button variant="ghost" size="icon" className="text-red-500 hover:text-red-700 hover:bg-red-50" onClick={() => handleDeleteSale(sale.id)} title="Delete Entry">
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

      {/* New Sale Modal */}
      <Modal isOpen={isSaleModalOpen} onClose={() => setIsSaleModalOpen(false)} title="New Work Entry">
        <form onSubmit={handleAddSale} className="space-y-4 pt-2">
          <div className="space-y-2">
            <Label htmlFor="client_id">Select Client *</Label>
            <select 
              id="client_id"
              required
              className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary"
              value={saleForm.client_id}
              onChange={e => setSaleForm({...saleForm, client_id: e.target.value})}
            >
              <option value="" disabled>Select a client...</option>
              {clients.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </div>
          <div className="space-y-2">
            <Label htmlFor="work_description">Work Description *</Label>
            <Input id="work_description" required value={saleForm.work_description} onChange={e => setSaleForm({...saleForm, work_description: e.target.value})} />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor="total_amount">Total Amount (₹) *</Label>
              <Input id="total_amount" type="number" min="0" required value={saleForm.total_amount} onChange={e => setSaleForm({...saleForm, total_amount: e.target.value})} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="received_amount">Advance Received (₹)</Label>
              <Input id="received_amount" type="number" min="0" value={saleForm.received_amount} onChange={e => setSaleForm({...saleForm, received_amount: e.target.value})} />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor="payment_method">Payment Method</Label>
              <select 
                id="payment_method"
                className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary"
                value={saleForm.payment_method}
                onChange={e => setSaleForm({...saleForm, payment_method: e.target.value})}
              >
                <option value="CASH">Cash</option>
                <option value="BANK">Bank Transfer</option>
                <option value="UPI">UPI</option>
                <option value="CHEQUE">Cheque</option>
              </select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="date">Date</Label>
              <Input id="date" type="date" required max={today} value={saleForm.date} onChange={e => setSaleForm({...saleForm, date: e.target.value})} />
            </div>
          </div>
          <div className="flex justify-end pt-4 space-x-2">
            <Button type="button" variant="outline" onClick={() => setIsSaleModalOpen(false)}>Cancel</Button>
            <Button type="submit" disabled={isSaleSubmitting}>{isSaleSubmitting ? 'Saving...' : 'Save Entry'}</Button>
          </div>
        </form>
      </Modal>

      {/* Edit Sale Modal */}
      <Modal isOpen={isEditModalOpen} onClose={() => setIsEditModalOpen(false)} title="Edit Sale Entry">
        <form onSubmit={handleEditSale} className="space-y-4 pt-2">
          <div className="space-y-2">
            <Label htmlFor="edit_work_description">Work Description *</Label>
            <Input id="edit_work_description" required value={editSaleForm.work_description} onChange={e => setEditSaleForm({...editSaleForm, work_description: e.target.value})} />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor="edit_total_amount">Total Amount (₹) *</Label>
              <Input id="edit_total_amount" type="number" min="1" required value={editSaleForm.total_amount} onChange={e => setEditSaleForm({...editSaleForm, total_amount: e.target.value})} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="edit_date">Date *</Label>
              <Input id="edit_date" type="date" required max={today} value={editSaleForm.date} onChange={e => setEditSaleForm({...editSaleForm, date: e.target.value})} />
            </div>
          </div>
          <div className="space-y-2">
            <Label htmlFor="edit_notes">Notes</Label>
            <Input id="edit_notes" value={editSaleForm.notes} onChange={e => setEditSaleForm({...editSaleForm, notes: e.target.value})} />
          </div>
          <div className="flex justify-end pt-4 space-x-2">
            <Button type="button" variant="outline" onClick={() => setIsEditModalOpen(false)}>Cancel</Button>
            <Button type="submit">Save Changes</Button>
          </div>
        </form>
      </Modal>

      {/* Receive Payment Modal */}
      <Modal isOpen={isPaymentModalOpen} onClose={() => setIsPaymentModalOpen(false)} title="Receive Payment">
        <form onSubmit={handleAddPayment} className="space-y-4 pt-2">
          {selectedSale && (
            <div className="bg-muted p-3 rounded-md mb-4 text-sm">
              <p><strong>Client:</strong> {selectedSale.client?.name}</p>
              <p><strong>Pending Amount:</strong> ₹{selectedSale.pending_amount.toLocaleString('en-IN')}</p>
            </div>
          )}
          <div className="space-y-2">
            <Label htmlFor="pay_amount">Amount Received (₹) *</Label>
            <Input id="pay_amount" type="number" min="1" max={selectedSale?.pending_amount} required value={paymentForm.amount} onChange={e => setPaymentForm({...paymentForm, amount: e.target.value})} />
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
            <Input id="pay_date" type="date" required min={selectedSale?.date ? selectedSale.date.split('T')[0] : undefined} max={today} value={paymentForm.payment_date} onChange={e => setPaymentForm({...paymentForm, payment_date: e.target.value})} />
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
        exportPath="/sales/export"
      />
    </div>
  );
}
