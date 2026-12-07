import { format } from 'date-fns';
import { Banknote, Clock, FileSpreadsheet, FileText, Hash, Pencil, Plus, Search, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { useConfirm } from '../../components/ConfirmDialog';
import DateRangeFilter, { DEFAULT_DATE_FILTER } from '../../components/DateRangeFilter';
import ExportStatementDialog from '../../components/ExportStatementDialog';
import SummaryCard from '../../components/SummaryCard';
import { Button } from '../../components/ui/Button';
import { Card, CardContent, CardHeader } from '../../components/ui/Card';
import { Input, Label } from '../../components/ui/Input';
import { Modal } from '../../components/ui/Modal';
import PartyCombobox from '../../components/PartyCombobox';
import TaxBreakdownFields from '../../components/TaxBreakdownFields';
import api from '../../lib/api';
import { formatINR, isValidDecimalInput } from '../../utils/amount';
import { buildTaxPayload, DEFAULT_TAX_FIELDS, extractTaxFieldsFromRecord } from '../../utils/tax';

export default function SalesList() {
  const confirm = useConfirm();
  const [sales, setSales] = useState([]);
  const [summary, setSummary] = useState({ totalSales: 0, totalReceived: 0, totalPending: 0, count: 0 });
  const [clients, setClients] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState(DEFAULT_DATE_FILTER);
  const [isExportOpen, setIsExportOpen] = useState(false);

  // Modals state
  const [isSaleModalOpen, setIsSaleModalOpen] = useState(false);
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [editingSale, setEditingSale] = useState(null);
  const [isPaymentModalOpen, setIsPaymentModalOpen] = useState(false);
  const [selectedSale, setSelectedSale] = useState(null);
  const [isSaleSubmitting, setIsSaleSubmitting] = useState(false);
  const [isPaymentSubmitting, setIsPaymentSubmitting] = useState(false);
  const [clientInput, setClientInput] = useState('');
  const [pendingNewClientName, setPendingNewClientName] = useState('');
  const role = localStorage.getItem('role');
  const today = new Date().toISOString().split('T')[0];

  const [editSaleForm, setEditSaleForm] = useState({
    invoice_number: '',
    work_description: '',
    ...DEFAULT_TAX_FIELDS,
    date: '',
    notes: ''
  });

  const [saleForm, setSaleForm] = useState({
    document_type: 'INVOICE',
    client_id: '',
    invoice_number: '',
    work_description: '',
    ...DEFAULT_TAX_FIELDS,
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

  const submitSaleForClient = async (clientId, createdClientName = '') => {
    setIsSaleSubmitting(true);
    try {
      const isCN = saleForm.document_type === 'CREDIT_NOTE';
      const payload = {
        document_type: saleForm.document_type,
        client_id: clientId,
        invoice_number: saleForm.invoice_number,
        work_description: saleForm.work_description,
        ...buildTaxPayload(saleForm),
        received_amount: isCN ? '0' : saleForm.received_amount,
        payment_method: isCN ? null : saleForm.payment_method,
        date: saleForm.date,
        notes: saleForm.notes
      };
      const response = await api.post('/sales', payload);
      console.log('[FRONTEND] Sale added successfully. Response:', response.data);
      toast.success(
        createdClientName
          ? `Client "${createdClientName}" created and ${isCN ? 'credit note' : 'work entry'} saved!`
          : (isCN ? 'Credit note saved successfully!' : 'Work entry saved successfully!')
      );
      setPendingNewClientName('');
      setIsSaleModalOpen(false);
      setClientInput('');
      setSaleForm({
        ...saleForm,
        document_type: 'INVOICE',
        client_id: '',
        invoice_number: '',
        work_description: '',
        ...DEFAULT_TAX_FIELDS,
        received_amount: '0',
        notes: ''
      });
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

  const handleAddSale = async (e) => {
    e.preventDefault();
    if (isSaleSubmitting) return;

    const trimmedName = clientInput.trim();
    if (!trimmedName) {
      toast.error('Please enter or select a client');
      return;
    }

    const matchedClient =
      clients.find(c => c.id === saleForm.client_id && c.name.trim().toLowerCase() === trimmedName.toLowerCase()) ||
      clients.find(c => c.name.trim().toLowerCase() === trimmedName.toLowerCase());

    if (!matchedClient) {
      setPendingNewClientName(trimmedName);
      return;
    }

    await submitSaleForClient(matchedClient.id);
  };

  const handleConfirmCreateClientAndSave = async () => {
    if (isSaleSubmitting || !pendingNewClientName) return;
    setIsSaleSubmitting(true);
    try {
      let clientId;
      let createdName = pendingNewClientName;
      try {
        const clientRes = await api.post('/clients', { name: pendingNewClientName });
        clientId = clientRes.data.id;
        createdName = clientRes.data.name || pendingNewClientName;
      } catch (clientErr) {
        if (clientErr.response?.status === 409) {
          const refreshed = await api.get('/clients');
          const existing = (refreshed.data || []).find(
            c => c.name.trim().toLowerCase() === pendingNewClientName.toLowerCase()
          );
          if (!existing) throw clientErr;
          clientId = existing.id;
          createdName = '';
        } else {
          throw clientErr;
        }
      }
      await submitSaleForClient(clientId, createdName);
    } catch (error) {
      console.error('[FRONTEND] Failed to create client:', error);
      toast.error(error.response?.data?.error || 'Failed to create client');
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
      invoice_number: sale.invoice_number || '',
      work_description: sale.work_description || '',
      ...extractTaxFieldsFromRecord(sale),
      date: sale.date ? new Date(sale.date).toISOString().split('T')[0] : '',
      notes: sale.notes || ''
    });
    setIsEditModalOpen(true);
  };

  const handleEditSale = async (e) => {
    e.preventDefault();
    if (!editingSale) return;
    try {
      const payload = {
        invoice_number: editSaleForm.invoice_number,
        work_description: editSaleForm.work_description,
        ...buildTaxPayload(editSaleForm),
        date: editSaleForm.date,
        notes: editSaleForm.notes
      };
      await api.put(`/sales/${editingSale.id}`, payload);
      toast.success('Sale entry updated successfully');
      setIsEditModalOpen(false);
      fetchData();
    } catch (error) {
      console.error('Failed to edit sale:', error);
      toast.error(error.response?.data?.error || 'Failed to update sale entry');
    }
  };

  const handleDeleteSale = async (id) => {
    const confirmed = await confirm({
      title: 'Delete Sale Entry',
      message: 'Are you sure you want to delete this sale entry? Linked payment allocations will also be updated.',
      confirmLabel: 'Delete Sale'
    });
    if (!confirmed) return;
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
    const inv = s.invoice_number || '';
    const q = search.toLowerCase();
    return clientName.toLowerCase().includes(q) ||
      desc.toLowerCase().includes(q) ||
      inv.toLowerCase().includes(q);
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
                  filteredSales.map(sale => {
                    const isCN = sale.document_type === 'CREDIT_NOTE';
                    const gstTotal = (sale.cgst_amount || 0) + (sale.sgst_amount || 0) + (sale.igst_amount || 0);
                    const hasBreakdown = gstTotal > 0 || (sale.transport_amount || 0) > 0 || (sale.round_off || 0) !== 0;
                    return (
                    <tr key={sale.id} className="bg-card hover:bg-muted/50 transition-colors">
                      <td className="px-6 py-4 whitespace-nowrap text-muted-foreground">
                        {format(new Date(sale.date), 'dd MMM yyyy')}
                      </td>
                      <td className="px-6 py-4 font-medium">{sale.client?.name}</td>
                      <td className="px-6 py-4 max-w-xs">
                        {sale.invoice_number && (
                          <div className="mb-0.5">
                            <span className="text-[11px] px-1.5 py-0.5 rounded bg-muted text-muted-foreground font-mono">
                              #{sale.invoice_number}
                            </span>
                          </div>
                        )}
                        <div className="truncate">{sale.work_description || '—'}</div>
                      </td>
                      <td className="px-6 py-4 text-right">
                        <div className={isCN ? 'font-medium text-muted-foreground' : ''}>
                          {isCN ? `-₹${sale.total_amount.toLocaleString('en-IN')}` : `₹${sale.total_amount.toLocaleString('en-IN')}`}
                        </div>
                        {hasBreakdown && (
                          <div className="text-[11px] text-muted-foreground whitespace-nowrap">
                            Taxable {formatINR(sale.taxable_amount || sale.total_amount)}
                            {gstTotal > 0 ? ` + GST ${formatINR(gstTotal)}` : ''}
                            {(sale.transport_amount || 0) > 0 ? ` + Tr ${formatINR(sale.transport_amount)}` : ''}
                          </div>
                        )}
                      </td>
                      <td className="px-6 py-4 text-right text-emerald-600">
                        {isCN ? <span className="text-muted-foreground">—</span> : `₹${sale.received_amount.toLocaleString('en-IN')}`}
                      </td>
                      <td className="px-6 py-4 text-right text-orange-600">
                        {isCN ? <span className="text-muted-foreground">—</span> : `₹${sale.pending_amount.toLocaleString('en-IN')}`}
                      </td>
                      <td className="px-6 py-4 text-center">
                        <span className={`inline-flex items-center px-2 py-1 rounded-full text-xs font-medium
                          ${isCN ? 'bg-muted text-foreground border border-border' :
                            sale.status === 'PAID' ? 'bg-emerald-500/10 text-emerald-600' :
                            sale.status === 'PARTIAL' ? 'bg-blue-500/10 text-blue-600' :
                              'bg-orange-500/10 text-orange-600'}`}>
                          {isCN ? 'CREDIT NOTE' : sale.status}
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
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>

      {/* New Sale / Credit Note Modal */}
      <Modal
        isOpen={isSaleModalOpen}
        onClose={() => { setIsSaleModalOpen(false); setPendingNewClientName(''); }}
        title={saleForm.document_type === 'CREDIT_NOTE' ? 'New Credit Note' : 'New Work Entry'}
      >
        <form onSubmit={handleAddSale} className="space-y-4 pt-2">
          <div className="space-y-1.5">
            <Label className="text-sm font-medium text-foreground">Document Type</Label>
            <div className="grid grid-cols-2 gap-1.5 rounded-xl border border-border bg-muted/60 p-1">
              {[
                { value: 'INVOICE', label: 'Invoice' },
                { value: 'CREDIT_NOTE', label: 'Credit Note' }
              ].map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() =>
                    setSaleForm({
                      ...saleForm,
                      document_type: opt.value,
                      received_amount: opt.value === 'CREDIT_NOTE' ? '0' : saleForm.received_amount
                    })
                  }
                  className={`px-3 py-2 rounded-lg text-sm font-medium transition-all ${
                    saleForm.document_type === opt.value
                      ? 'bg-primary text-primary-foreground shadow-sm'
                      : 'text-foreground hover:bg-card'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            {saleForm.document_type === 'CREDIT_NOTE' && (
              <p className="text-xs text-muted-foreground">
                Reduces net sales, GST totals, and client pending balance without affecting Bank Book.
              </p>
            )}
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor="client_id">Client *</Label>
              <PartyCombobox
                id="client_id"
                items={clients}
                selectedId={saleForm.client_id}
                inputValue={clientInput}
                required
                entityLabel="client"
                placeholder="Type client name..."
                onInputChange={(text) => {
                  setClientInput(text);
                  const exact = clients.find(c => c.name.trim().toLowerCase() === text.trim().toLowerCase());
                  setSaleForm({ ...saleForm, client_id: exact ? exact.id : '' });
                }}
                onSelect={(client) => {
                  setClientInput(client.name);
                  setSaleForm({ ...saleForm, client_id: client.id });
                }}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="invoice_number">
                {saleForm.document_type === 'CREDIT_NOTE' ? 'Credit Note Number' : 'Invoice Number'}
              </Label>
              <Input
                id="invoice_number"
                placeholder={saleForm.document_type === 'CREDIT_NOTE' ? 'Optional CN #' : 'Optional inv #'}
                value={saleForm.invoice_number}
                onChange={e => setSaleForm({ ...saleForm, invoice_number: e.target.value })}
              />
            </div>
          </div>
          <div className="space-y-2">
            <Label htmlFor="work_description">
              {saleForm.document_type === 'CREDIT_NOTE' ? 'Reason / Description' : 'Work Description'}
            </Label>
            <Input
              id="work_description"
              placeholder={saleForm.document_type === 'CREDIT_NOTE' ? 'e.g. Sales return / Rate difference' : ''}
              value={saleForm.work_description}
              onChange={e => setSaleForm({ ...saleForm, work_description: e.target.value })}
            />
          </div>

          <TaxBreakdownFields form={saleForm} setForm={setSaleForm} idPrefix="new_sale" />

          {saleForm.document_type !== 'CREDIT_NOTE' && (
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="received_amount">Advance Received (₹)</Label>
                <Input id="received_amount" type="number" step="0.01" min="0" value={saleForm.received_amount} onChange={e => isValidDecimalInput(e.target.value) && setSaleForm({ ...saleForm, received_amount: e.target.value })} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="payment_method">Payment Method</Label>
                <select
                  id="payment_method"
                  className="flex h-10 w-full rounded-lg border border-input bg-background px-3 py-1 text-sm shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary"
                  value={saleForm.payment_method}
                  onChange={e => setSaleForm({ ...saleForm, payment_method: e.target.value })}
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
              <Input id="date" type="date" required max={today} value={saleForm.date} onChange={e => setSaleForm({ ...saleForm, date: e.target.value })} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="notes">Notes</Label>
              <Input id="notes" placeholder="Optional notes" value={saleForm.notes} onChange={e => setSaleForm({ ...saleForm, notes: e.target.value })} />
            </div>
          </div>
          <div className="flex justify-end pt-4 space-x-2">
            <Button type="button" variant="outline" onClick={() => setIsSaleModalOpen(false)}>Cancel</Button>
            <Button type="submit" disabled={isSaleSubmitting}>
              {isSaleSubmitting ? 'Saving...' : (saleForm.document_type === 'CREDIT_NOTE' ? 'Save Credit Note' : 'Save Entry')}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Edit Sale Modal */}
      <Modal isOpen={isEditModalOpen} onClose={() => setIsEditModalOpen(false)} title="Edit Sale Entry">
        <form onSubmit={handleEditSale} className="space-y-4 pt-2">
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor="edit_invoice_number">Invoice Number</Label>
              <Input id="edit_invoice_number" placeholder="Optional inv #" value={editSaleForm.invoice_number} onChange={e => setEditSaleForm({ ...editSaleForm, invoice_number: e.target.value })} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="edit_date">Date *</Label>
              <Input id="edit_date" type="date" required max={today} value={editSaleForm.date} onChange={e => setEditSaleForm({ ...editSaleForm, date: e.target.value })} />
            </div>
          </div>
          <div className="space-y-2">
            <Label htmlFor="edit_work_description">Work Description</Label>
            <Input id="edit_work_description" value={editSaleForm.work_description} onChange={e => setEditSaleForm({ ...editSaleForm, work_description: e.target.value })} />
          </div>

          <TaxBreakdownFields form={editSaleForm} setForm={setEditSaleForm} idPrefix="edit_sale" />

          <div className="space-y-2">
            <Label htmlFor="edit_notes">Notes</Label>
            <Input id="edit_notes" value={editSaleForm.notes} onChange={e => setEditSaleForm({ ...editSaleForm, notes: e.target.value })} />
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
            <Input id="pay_amount" type="number" step="0.01" min="0.01" max={selectedSale?.pending_amount} required value={paymentForm.amount} onChange={e => isValidDecimalInput(e.target.value) && setPaymentForm({ ...paymentForm, amount: e.target.value })} />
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
            <Input id="pay_date" type="date" required min={selectedSale?.date ? selectedSale.date.split('T')[0] : undefined} max={today} value={paymentForm.payment_date} onChange={e => setPaymentForm({ ...paymentForm, payment_date: e.target.value })} />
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

      {/* Confirm Create New Client Modal */}
      <Modal
        isOpen={Boolean(pendingNewClientName)}
        onClose={() => !isSaleSubmitting && setPendingNewClientName('')}
        title="Client Not Found"
      >
        <div className="space-y-4 pt-1">
          <p className="text-sm text-muted-foreground">
            Client <strong className="text-foreground">"{pendingNewClientName}"</strong> does not exist or you have not worked with this client yet. Do you want to create this client and save the entry?
          </p>
          <div className="flex justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="outline"
              disabled={isSaleSubmitting}
              onClick={() => setPendingNewClientName('')}
            >
              Cancel
            </Button>
            <Button
              type="button"
              disabled={isSaleSubmitting}
              onClick={handleConfirmCreateClientAndSave}
            >
              {isSaleSubmitting ? 'Creating & Saving...' : 'Create Client & Save'}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
