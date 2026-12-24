import { format } from 'date-fns';
import { ArrowDownRight, ArrowLeft, Banknote, Building, Clock, Edit2, HandCoins, Lock, MapPin, Pencil, Phone, Printer, ReceiptText, RotateCcw, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useConfirm } from '../../components/ConfirmDialog';
import DateRangeFilter from '../../components/DateRangeFilter';
import ExportStatementDialog from '../../components/ExportStatementDialog';
import ReceivePaymentDialog from '../../components/ReceivePaymentDialog';
import RefundDialog from '../../components/RefundDialog';
import TaxBreakdownFields from '../../components/TaxBreakdownFields';
import { Button } from '../../components/ui/Button';
import { Card, CardContent, CardHeader, CardTitle } from '../../components/ui/Card';
import { Input, Label } from '../../components/ui/Input';
import { Modal } from '../../components/ui/Modal';
import api from '../../lib/api';
import { formatINR } from '../../utils/amount';
import { getIndiaTodayIso } from '../../utils/date';
import { buildTaxPayload, DEFAULT_TAX_FIELDS, extractTaxFieldsFromRecord } from '../../utils/tax';

export default function ClientDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const confirm = useConfirm();
  const isOwner = localStorage.getItem('role') === 'OWNER';
  const [client, setClient] = useState(null);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState({ start: 'all', end: '' });
  const [isEditOpen, setIsEditOpen] = useState(false);
  const [isExportOpen, setIsExportOpen] = useState(false);
  const [isReceiveOpen, setIsReceiveOpen] = useState(false);
  const [isRefundOpen, setIsRefundOpen] = useState(false);
  const [isEditPaymentOpen, setIsEditPaymentOpen] = useState(false);
  const [editingPayment, setEditingPayment] = useState(null);
  const [isEditSaleOpen, setIsEditSaleOpen] = useState(false);
  const [editingSale, setEditingSale] = useState(null);
  const [editSaleForm, setEditSaleForm] = useState({
    invoice_number: '',
    work_description: '',
    ...DEFAULT_TAX_FIELDS,
    date: '',
    notes: ''
  });
  const today = getIndiaTodayIso();
  const [editPaymentForm, setEditPaymentForm] = useState({
    payment_method: 'CASH',
    payment_date: '',
    notes: ''
  });
  const [editForm, setEditForm] = useState({
    name: '',
    company_name: '',
    gst_number: '',
    phone: '',
    address: '',
    notes: ''
  });

  const fetchClient = async () => {
    try {
      const query = new URLSearchParams(filter).toString();
      const response = await api.get(`/clients/${id}?${query}`);
      setClient(response.data);
      setEditForm({
        name: response.data.name || '',
        company_name: response.data.company_name || '',
        gst_number: response.data.gst_number || '',
        phone: response.data.phone || '',
        address: response.data.address || '',
        notes: response.data.notes || ''
      });
    } catch (error) {
      console.error('Failed to fetch client details', error);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchClient();
  }, [id, filter]);

  const openEditSale = (sale) => {
    setEditingSale(sale);
    setEditSaleForm({
      invoice_number: sale.invoice_number || '',
      work_description: sale.work_description || '',
      ...extractTaxFieldsFromRecord(sale),
      date: sale.date ? new Date(sale.date).toISOString().split('T')[0] : '',
      notes: sale.notes || ''
    });
    setIsEditSaleOpen(true);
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
      const isCN = editingSale.document_type === 'CREDIT_NOTE';
      toast.success(isCN ? 'Credit note updated successfully' : 'Sale entry updated successfully');
      setIsEditSaleOpen(false);
      fetchClient();
    } catch (error) {
      console.error('Failed to edit sale', error);
      toast.error(error.response?.data?.error || 'Failed to update sale entry');
    }
  };

  const handleDeleteSale = async (sale) => {
    const isCN = sale.document_type === 'CREDIT_NOTE';
    const confirmed = await confirm({
      title: isCN ? 'Delete Credit Note' : 'Delete Sale Entry',
      message: isCN
        ? 'Are you sure you want to delete this credit note?'
        : 'Are you sure you want to delete this sale entry? Any linked payment will automatically be reallocated to pending invoices.',
      confirmLabel: isCN ? 'Delete Credit Note' : 'Delete Sale'
    });
    if (!confirmed) return;
    try {
      await api.delete(`/sales/${sale.id}`);
      toast.success(isCN ? 'Credit note deleted successfully' : 'Sale entry deleted successfully');
      fetchClient();
    } catch (error) {
      console.error('Failed to delete sale', error);
      toast.error(error.response?.data?.error || 'Failed to delete sale entry');
    }
  };

  const openEditPayment = (payment) => {
    setEditingPayment(payment);
    setEditPaymentForm({
      payment_method: payment.payment_method || 'CASH',
      payment_date: payment.payment_date ? new Date(payment.payment_date).toISOString().split('T')[0] : '',
      notes: payment.notes || ''
    });
    setIsEditPaymentOpen(true);
  };

  const handleEditPayment = async (e) => {
    e.preventDefault();
    if (!editingPayment) return;
    const isRefund = editingPayment.transaction_type === 'REFUND';
    try {
      await api.put(`/payments/${editingPayment.id}`, editPaymentForm);
      toast.success(isRefund ? 'Refund updated successfully' : 'Payment updated successfully');
      setIsEditPaymentOpen(false);
      fetchClient();
    } catch (error) {
      console.error('Failed to edit payment', error);
      toast.error(error.response?.data?.error || (isRefund ? 'Failed to update refund' : 'Failed to update payment'));
    }
  };

  const handleDeletePayment = async (payment) => {
    const isRefund = payment.transaction_type === 'REFUND';
    const confirmed = await confirm({
      title: isRefund ? 'Delete Client Refund' : 'Delete Payment',
      message: isRefund
        ? 'Are you sure you want to delete this client refund? The refunded amount will be restored to the client account balance.'
        : 'Are you sure you want to delete this payment? Allocated invoice balances will be reverted.',
      confirmLabel: isRefund ? 'Delete Refund' : 'Delete Payment'
    });
    if (!confirmed) return;
    try {
      await api.delete(`/payments/${payment.id}`);
      toast.success(isRefund ? 'Refund deleted successfully' : 'Payment deleted successfully');
      fetchClient();
    } catch (error) {
      console.error('Failed to delete payment', error);
      toast.error(error.response?.data?.error || (isRefund ? 'Failed to delete refund' : 'Failed to delete payment'));
    }
  };

  const handleEditSubmit = async (e) => {
    e.preventDefault();
    try {
      await api.put(`/clients/${id}`, editForm);
      toast.success('Client updated successfully.');
      setIsEditOpen(false);
      fetchClient();
    } catch (error) {
      console.error('Failed to update client', error);
      toast.error(error.response?.data?.error || 'Failed to update client');
    }
  };

  const handleRemoveClient = async () => {
    if (!client) return;
    const confirmed = await confirm({
      title: 'Remove Client',
      message: `Are you sure you want to remove client "${client.name}"? This will hide the client without deleting database history.`,
      confirmLabel: 'Remove Client'
    });
    if (!confirmed) return;
    try {
      await api.delete(`/clients/${id}`);
      toast.success('Client removed.');
      navigate('/clients');
    } catch (error) {
      console.error('Failed to remove client', error);
      toast.error(error.response?.data?.error || 'Failed to remove client');
    }
  };

  if (loading) return <div className="flex h-full items-center justify-center">Loading client details...</div>;
  if (!client) return <div className="flex h-full items-center justify-center text-muted-foreground">Client not found</div>;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="flex items-center space-x-4">
          <Link to="/clients">
            <Button variant="ghost" size="icon" className="h-8 w-8 text-muted-foreground">
              <ArrowLeft size={18} />
            </Button>
          </Link>
          <div>
            <h1 className="text-3xl font-bold tracking-tight">{client.name}</h1>
            <p className="text-muted-foreground mt-1 text-sm flex flex-wrap items-center gap-x-4 gap-y-1">
              {client.company_name && <span className="flex items-center"><Building size={14} className="mr-1" /> {client.company_name}</span>}
              {client.gst_number && <span className="flex items-center font-mono text-xs"><ReceiptText size={14} className="mr-1" /> GST: {client.gst_number}</span>}
              {client.phone && <span className="flex items-center"><Phone size={14} className="mr-1" /> {client.phone}</span>}
              {client.address && <span className="flex items-center"><MapPin size={14} className="mr-1" /> {client.address}</span>}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2 sm:ml-auto">
          <Button onClick={() => setIsReceiveOpen(true)} disabled={client.total_pending <= 0}>
            <HandCoins size={16} className="mr-1.5" /> Receive Payment
          </Button>
          <Button variant="outline" onClick={() => setIsRefundOpen(true)}>
            <RotateCcw size={16} className="mr-1.5" /> Refund
          </Button>
          <Button variant="outline" onClick={() => setIsExportOpen(true)}>
            <Printer size={16} className="mr-1.5" /> Print / Export
          </Button>
          <Button variant="outline" onClick={() => setIsEditOpen(true)}>
            <Edit2 size={16} className="mr-1.5" /> Edit Details
          </Button>
          {isOwner && (
            <Button
              variant="outline"
              onClick={handleRemoveClient}
              className="text-red-600 border-red-200 hover:bg-red-50 hover:text-red-700"
            >
              <Trash2 size={16} className="mr-1.5" /> Remove Client
            </Button>
          )}
        </div>
      </div>

      <DateRangeFilter onFilterChange={setFilter} defaultValue="all" />

      <div className="grid grid-cols-1 gap-6 md:grid-cols-3">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">Total Work Value</CardTitle>
            <Banknote className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">₹{client.total_work_value.toLocaleString('en-IN')}</div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">Total Received</CardTitle>
            <ArrowDownRight className="h-4 w-4 text-emerald-500" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-emerald-600">₹{client.total_received.toLocaleString('en-IN')}</div>
            {(client.total_refunded || 0) > 0 && (
              <div className="text-xs text-muted-foreground mt-1">
                Net after {formatINR(client.total_refunded)} refunded
              </div>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">Pending Balance</CardTitle>
            <Clock className={`h-4 w-4 ${!(client.total_pending > 0) && (client.advance_balance || 0) > 0 ? 'text-primary' : 'text-orange-500'}`} />
          </CardHeader>
          <CardContent>
            {!(client.total_pending > 0) && (client.advance_balance || 0) > 0 ? (
              <div>
                <div className="text-2xl font-bold text-primary">
                  Advance {formatINR(client.advance_balance)}
                </div>
                <button
                  type="button"
                  onClick={() => setIsRefundOpen(true)}
                  className="text-xs font-medium text-primary hover:underline mt-1 inline-flex items-center gap-1"
                >
                  <RotateCcw size={12} /> Return excess / Record refund
                </button>
              </div>
            ) : (
              <>
                <div className="text-2xl font-bold text-orange-600">₹{client.total_pending.toLocaleString('en-IN')}</div>
                {(client.advance_balance || 0) > 0 && (
                  <div className="text-xs font-semibold text-primary mt-1">
                    Advance {formatINR(client.advance_balance)}
                  </div>
                )}
              </>
            )}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Sales & Work History</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto rounded-md border border-border w-full">
            <table className="w-full text-sm text-left min-w-[600px] sm:min-w-0">
              <thead className="text-xs text-muted-foreground bg-muted/50 uppercase border-b border-border">
                <tr>
                  <th className="px-4 py-3 font-medium">Date</th>
                  <th className="px-4 py-3 font-medium">Description</th>
                  <th className="px-4 py-3 font-medium text-right">Total</th>
                  <th className="px-4 py-3 font-medium text-right">Received</th>
                  <th className="px-4 py-3 font-medium text-right">Pending</th>
                  <th className="px-4 py-3 font-medium text-center">Status</th>
                  <th className="px-4 py-3 font-medium text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {client.sales.length === 0 ? (
                  <tr><td colSpan="7" className="px-6 py-8 text-center text-muted-foreground">No work history found</td></tr>
                ) : (
                  client.sales.map(sale => {
                    const isCN = sale.document_type === 'CREDIT_NOTE';
                    const gstTotal = (sale.cgst_amount || 0) + (sale.sgst_amount || 0) + (sale.igst_amount || 0);
                    const hasBreakdown = gstTotal > 0 || (sale.transport_amount || 0) > 0 || (sale.round_off || 0) !== 0;
                    return (
                    <tr key={sale.id} className="bg-card hover:bg-muted/50 transition-colors">
                      <td className="px-4 py-3.5 whitespace-nowrap text-muted-foreground">
                        {format(new Date(sale.date), 'dd/MM/yyyy')}
                      </td>
                      <td className="px-4 py-3.5 font-medium">
                        {sale.invoice_number && (
                          <div className="mb-0.5">
                            <span className="text-[11px] px-1.5 py-0.5 rounded bg-muted text-muted-foreground font-mono">
                              #{sale.invoice_number}
                            </span>
                          </div>
                        )}
                        <div>{sale.work_description || '—'}</div>
                      </td>
                      <td className="px-4 py-3.5 text-right">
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
                      <td className="px-4 py-3.5 text-right text-emerald-600">
                        {isCN ? <span className="text-muted-foreground">—</span> : `₹${sale.received_amount.toLocaleString('en-IN')}`}
                      </td>
                      <td className="px-4 py-3.5 text-right text-orange-600">
                        {isCN ? <span className="text-muted-foreground">—</span> : `₹${sale.pending_amount.toLocaleString('en-IN')}`}
                      </td>
                      <td className="px-4 py-3.5 text-center">
                        <span className={`inline-flex items-center px-2 py-1 rounded-full text-xs font-medium
                          ${isCN ? 'bg-muted text-foreground border border-border' :
                            sale.status === 'PAID' ? 'bg-emerald-500/10 text-emerald-600' :
                            sale.status === 'PARTIAL' ? 'bg-blue-500/10 text-blue-600' :
                              'bg-orange-500/10 text-orange-600'}`}>
                          {isCN ? 'CREDIT NOTE' : sale.status}
                        </span>
                      </td>
                      <td className="px-4 py-3.5 text-right whitespace-nowrap">
                        <div className="flex justify-end gap-1">
                          <Button variant="ghost" size="icon" onClick={() => openEditSale(sale)} title={isCN ? 'Edit Credit Note' : 'Edit Sale Entry'}>
                            <Pencil size={16} />
                          </Button>
                          <Button variant="ghost" size="icon" className="text-red-500 hover:text-red-700 hover:bg-red-50" onClick={() => handleDeleteSale(sale)} title={isCN ? 'Delete Credit Note' : 'Delete Sale Entry'}>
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

      <Card>
        <CardHeader>
          <CardTitle>Payment History</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto rounded-md border border-border w-full">
            <table className="w-full text-sm text-left min-w-[600px] sm:min-w-0">
              <thead className="text-xs text-muted-foreground bg-muted/50 uppercase border-b border-border">
                <tr>
                  <th className="px-6 py-3 font-medium">Date</th>
                  <th className="px-6 py-3 font-medium">Work Reference</th>
                  <th className="px-6 py-3 font-medium">Payment Method</th>
                  <th className="px-6 py-3 font-medium">Notes</th>
                  <th className="px-6 py-3 font-medium text-right">Amount</th>
                  <th className="px-6 py-3 font-medium text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {(client.payment_history || []).length === 0 ? (
                  <tr><td colSpan="6" className="px-6 py-8 text-center text-muted-foreground">No payment history found</td></tr>
                ) : (
                  (client.payment_history || []).map(payment => {
                    const isRefund = payment.transaction_type === 'REFUND';
                    return (
                    <tr key={payment.id} className="bg-card hover:bg-muted/50 transition-colors">
                      <td className="px-6 py-4 whitespace-nowrap text-muted-foreground">
                        {format(new Date(payment.payment_date), 'dd/MM/yyyy')}
                      </td>
                      <td className="px-6 py-4 font-medium max-w-[220px]" title={payment.work_ref}>
                        <div className="flex items-center gap-2 min-w-0">
                          {isRefund && (
                            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-rose-500/10 text-rose-600 border border-rose-200 shrink-0">
                              Refund
                            </span>
                          )}
                          <span className="truncate">{payment.work_ref}</span>
                        </div>
                      </td>
                      <td className="px-6 py-4">
                        <span className="inline-flex items-center px-2 py-0.5 rounded text-xs font-medium bg-slate-100 text-slate-800">
                          {payment.payment_method}
                        </span>
                      </td>
                      <td className="px-6 py-4 text-muted-foreground">{payment.notes || '-'}</td>
                      <td className={`px-6 py-4 text-right font-medium whitespace-nowrap ${isRefund ? 'text-rose-600' : 'text-emerald-600'}`}>
                        {isRefund ? `-₹${payment.amount.toLocaleString('en-IN')}` : `₹${payment.amount.toLocaleString('en-IN')}`}
                      </td>
                      <td className="px-6 py-4 text-right">
                        <div className="flex justify-end gap-1">
                          <Button variant="ghost" size="icon" onClick={() => openEditPayment(payment)} title={isRefund ? 'Edit Refund' : 'Edit Payment'}>
                            <Pencil size={16} />
                          </Button>
                          <Button variant="ghost" size="icon" className="text-red-500 hover:text-red-700 hover:bg-red-50" onClick={() => handleDeletePayment(payment)} title={isRefund ? 'Delete Refund' : 'Delete Payment'}>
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
      {/* Edit Client Modal */}
      <Modal isOpen={isEditOpen} onClose={() => setIsEditOpen(false)} title="Edit Client Details">
        <form onSubmit={handleEditSubmit} className="space-y-4 pt-2">
          <div className="space-y-2">
            <Label htmlFor="name" className="flex items-center gap-1.5">
              Client Name * {!isOwner && <Lock size={12} className="text-muted-foreground" />}
            </Label>
            <Input
              id="name"
              required
              disabled={!isOwner}
              className={!isOwner ? 'bg-muted/50' : ''}
              value={editForm.name}
              onChange={e => setEditForm({ ...editForm, name: e.target.value })}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="company_name">Company Name</Label>
            <Input
              id="company_name"
              value={editForm.company_name}
              onChange={e => setEditForm({ ...editForm, company_name: e.target.value })}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="gst_number">GST Number</Label>
            <Input
              id="gst_number"
              placeholder="22AAAAA0000A1Z5"
              className="font-mono uppercase"
              value={editForm.gst_number}
              onChange={e => setEditForm({ ...editForm, gst_number: e.target.value.toUpperCase() })}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="phone" className="flex items-center gap-1.5">
              Phone Number {!isOwner && <Lock size={12} className="text-muted-foreground" />}
            </Label>
            <Input
              id="phone"
              type="tel"
              disabled={!isOwner}
              className={!isOwner ? 'bg-muted/50' : ''}
              value={editForm.phone}
              onChange={e => setEditForm({ ...editForm, phone: e.target.value })}
            />
          </div>
          {!isOwner && (
            <p className="text-xs text-muted-foreground -mt-2">
              Only the company owner can change the name or phone number.
            </p>
          )}
          <div className="space-y-2">
            <Label htmlFor="address">Address</Label>
            <Input
              id="address"
              value={editForm.address}
              onChange={e => setEditForm({ ...editForm, address: e.target.value })}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="notes">Notes</Label>
            <Input
              id="notes"
              value={editForm.notes}
              onChange={e => setEditForm({ ...editForm, notes: e.target.value })}
            />
          </div>
          <div className="flex justify-end pt-4 space-x-2">
            <Button type="button" variant="outline" onClick={() => setIsEditOpen(false)}>Cancel</Button>
            <Button type="submit">Save Changes</Button>
          </div>
        </form>
      </Modal>
      {/* Export Statement Dialog */}
      <ExportStatementDialog
        isOpen={isExportOpen}
        onClose={() => setIsExportOpen(false)}
        exportPath={`/clients/${id}/export`}
        defaultPeriod="all"
      />
      {/* Edit Sale / Credit Note Modal */}
      <Modal
        isOpen={isEditSaleOpen}
        onClose={() => setIsEditSaleOpen(false)}
        title={editingSale?.document_type === 'CREDIT_NOTE' ? 'Edit Credit Note' : 'Edit Sale Entry'}
      >
        <form onSubmit={handleEditSale} className="space-y-4 pt-2">
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor="cd_edit_invoice_number">
                {editingSale?.document_type === 'CREDIT_NOTE' ? 'Credit Note Number' : 'Invoice Number'}
              </Label>
              <Input
                id="cd_edit_invoice_number"
                placeholder={editingSale?.document_type === 'CREDIT_NOTE' ? 'Optional CN #' : 'Optional inv #'}
                value={editSaleForm.invoice_number}
                onChange={e => setEditSaleForm({ ...editSaleForm, invoice_number: e.target.value })}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="cd_edit_date">Date *</Label>
              <Input id="cd_edit_date" type="date" required max={today} value={editSaleForm.date} onChange={e => setEditSaleForm({ ...editSaleForm, date: e.target.value })} />
            </div>
          </div>
          <div className="space-y-2">
            <Label htmlFor="cd_edit_description">
              {editingSale?.document_type === 'CREDIT_NOTE' ? 'Reason / Description' : 'Work Description'}
            </Label>
            <Input
              id="cd_edit_description"
              value={editSaleForm.work_description}
              onChange={e => setEditSaleForm({ ...editSaleForm, work_description: e.target.value })}
            />
          </div>

          <TaxBreakdownFields form={editSaleForm} setForm={setEditSaleForm} idPrefix="cd_edit_sale" />

          <div className="space-y-2">
            <Label htmlFor="cd_edit_notes">Notes</Label>
            <Input id="cd_edit_notes" value={editSaleForm.notes} onChange={e => setEditSaleForm({ ...editSaleForm, notes: e.target.value })} />
          </div>
          <div className="flex justify-end pt-4 space-x-2">
            <Button type="button" variant="outline" onClick={() => setIsEditSaleOpen(false)}>Cancel</Button>
            <Button type="submit">Save Changes</Button>
          </div>
        </form>
      </Modal>
      {/* Receive Payment Dialog */}
      <ReceivePaymentDialog
        isOpen={isReceiveOpen}
        onClose={() => setIsReceiveOpen(false)}
        clientId={id}
        clientName={client.name}
        onSaved={fetchClient}
      />
      {/* Record Client Refund Dialog */}
      <RefundDialog
        isOpen={isRefundOpen}
        onClose={() => setIsRefundOpen(false)}
        partyType="client"
        partyId={id}
        partyName={client.name}
        onSaved={fetchClient}
      />
      {/* Edit Payment / Refund Modal */}
      <Modal
        isOpen={isEditPaymentOpen}
        onClose={() => setIsEditPaymentOpen(false)}
        title={editingPayment?.transaction_type === 'REFUND' ? 'Edit Client Refund' : 'Edit Payment'}
      >
        <form onSubmit={handleEditPayment} className="space-y-4 pt-2">
          <div className="space-y-2">
            <Label htmlFor="c_pay_method">Payment Method</Label>
            <select
              id="c_pay_method"
              className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary"
              value={editPaymentForm.payment_method}
              onChange={e => setEditPaymentForm({ ...editPaymentForm, payment_method: e.target.value })}
            >
              {editPaymentForm.payment_method && !['Cash', 'Bank Transfer', 'UPI', 'NEFT', 'RTGS', 'IMPS', 'Cheque', 'Other'].includes(editPaymentForm.payment_method) && (
                <option value={editPaymentForm.payment_method}>{editPaymentForm.payment_method}</option>
              )}
              <option value="Cash">Cash</option>
              <option value="Bank Transfer">Bank Transfer</option>
              <option value="UPI">UPI</option>
              <option value="NEFT">NEFT</option>
              <option value="RTGS">RTGS</option>
              <option value="IMPS">IMPS</option>
              <option value="Cheque">Cheque</option>
              <option value="Other">Other</option>
            </select>
          </div>
          <div className="space-y-2">
            <Label htmlFor="c_pay_date">Date</Label>
            <Input
              id="c_pay_date"
              type="date"
              max={today}
              required
              value={editPaymentForm.payment_date}
              onChange={e => setEditPaymentForm({ ...editPaymentForm, payment_date: e.target.value })}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="c_pay_notes">Notes</Label>
            <Input
              id="c_pay_notes"
              value={editPaymentForm.notes}
              onChange={e => setEditPaymentForm({ ...editPaymentForm, notes: e.target.value })}
            />
          </div>
          <div className="flex justify-end pt-4 space-x-2">
            <Button type="button" variant="outline" onClick={() => setIsEditPaymentOpen(false)}>Cancel</Button>
            <Button type="submit">Save Changes</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
