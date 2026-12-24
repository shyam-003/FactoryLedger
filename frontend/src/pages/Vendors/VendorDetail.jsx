import { format } from 'date-fns';
import { ArrowDownRight, ArrowLeft, Banknote, Building, Clock, Edit2, HandCoins, Lock, MapPin, Pencil, Phone, Printer, ReceiptText, RotateCcw, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useConfirm } from '../../components/ConfirmDialog';
import DateRangeFilter from '../../components/DateRangeFilter';
import ExportStatementDialog from '../../components/ExportStatementDialog';
import RecordVendorPaymentDialog from '../../components/RecordVendorPaymentDialog';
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

const PURCHASE_CATEGORIES = [
  'Raw Material',
  'Transport',
  'Machine Parts',
  'Tools',
  'Maintenance',
  'Office Supplies',
  'Miscellaneous'
];

export default function VendorDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const confirm = useConfirm();
  const isOwner = localStorage.getItem('role') === 'OWNER';
  const [vendor, setVendor] = useState(null);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState({ start: 'all', end: '' });
  const [isEditOpen, setIsEditOpen] = useState(false);
  const [isExportOpen, setIsExportOpen] = useState(false);
  const [isPayOpen, setIsPayOpen] = useState(false);
  const [isRefundOpen, setIsRefundOpen] = useState(false);
  const [isEditPaymentOpen, setIsEditPaymentOpen] = useState(false);
  const [editingPayment, setEditingPayment] = useState(null);
  const [isEditPurchaseOpen, setIsEditPurchaseOpen] = useState(false);
  const [editingPurchase, setEditingPurchase] = useState(null);
  const [editPurchaseForm, setEditPurchaseForm] = useState({
    invoice_number: '',
    category: 'Raw Material',
    description: '',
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

  const fetchVendor = async () => {
    try {
      const query = new URLSearchParams(filter).toString();
      const response = await api.get(`/vendors/${id}?${query}`);
      setVendor(response.data);
      setEditForm({
        name: response.data.name || '',
        company_name: response.data.company_name || '',
        gst_number: response.data.gst_number || '',
        phone: response.data.phone || '',
        address: response.data.address || '',
        notes: response.data.notes || ''
      });
    } catch (error) {
      console.error('Failed to fetch vendor details', error);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchVendor();
  }, [id, filter]);

  const openEditPurchase = (purchase) => {
    setEditingPurchase(purchase);
    setEditPurchaseForm({
      invoice_number: purchase.invoice_number || '',
      category: purchase.category || 'Raw Material',
      description: purchase.description || '',
      ...extractTaxFieldsFromRecord(purchase),
      date: purchase.date ? new Date(purchase.date).toISOString().split('T')[0] : '',
      notes: purchase.notes || ''
    });
    setIsEditPurchaseOpen(true);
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
      const isCN = editingPurchase.document_type === 'CREDIT_NOTE' || editingPurchase.document_type === 'DEBIT_NOTE';
      toast.success(isCN ? 'Credit note updated successfully' : 'Purchase entry updated successfully');
      setIsEditPurchaseOpen(false);
      fetchVendor();
    } catch (error) {
      console.error('Failed to edit purchase', error);
      toast.error(error.response?.data?.error || 'Failed to update purchase entry');
    }
  };

  const handleDeletePurchase = async (purchase) => {
    const isCN = purchase.document_type === 'CREDIT_NOTE' || purchase.document_type === 'DEBIT_NOTE';
    const confirmed = await confirm({
      title: isCN ? 'Delete Credit Note' : 'Delete Purchase Entry',
      message: isCN
        ? 'Are you sure you want to delete this credit note?'
        : 'Are you sure you want to delete this purchase entry? Any linked payment will automatically be reallocated to pending bills.',
      confirmLabel: isCN ? 'Delete Credit Note' : 'Delete Purchase'
    });
    if (!confirmed) return;
    try {
      await api.delete(`/purchases/${purchase.id}`);
      toast.success(isCN ? 'Credit note deleted successfully' : 'Purchase entry deleted successfully');
      fetchVendor();
    } catch (error) {
      console.error('Failed to delete purchase', error);
      toast.error(error.response?.data?.error || 'Failed to delete purchase entry');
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
      await api.put(`/vendor-payments/${editingPayment.id}`, editPaymentForm);
      toast.success(isRefund ? 'Vendor refund updated successfully' : 'Vendor payment updated successfully');
      setIsEditPaymentOpen(false);
      fetchVendor();
    } catch (error) {
      console.error('Failed to edit vendor payment', error);
      toast.error(error.response?.data?.error || (isRefund ? 'Failed to update vendor refund' : 'Failed to update vendor payment'));
    }
  };

  const handleDeletePayment = async (payment) => {
    const isRefund = payment.transaction_type === 'REFUND';
    const confirmed = await confirm({
      title: isRefund ? 'Delete Vendor Refund' : 'Delete Vendor Payment',
      message: isRefund
        ? 'Are you sure you want to delete this vendor refund? The refunded amount will be restored to the vendor account balance.'
        : 'Are you sure you want to delete this vendor payment? Allocated purchase balances will be reverted.',
      confirmLabel: isRefund ? 'Delete Refund' : 'Delete Payment'
    });
    if (!confirmed) return;
    try {
      await api.delete(`/vendor-payments/${payment.id}`);
      toast.success(isRefund ? 'Vendor refund deleted successfully' : 'Vendor payment deleted successfully');
      fetchVendor();
    } catch (error) {
      console.error('Failed to delete vendor payment', error);
      toast.error(error.response?.data?.error || (isRefund ? 'Failed to delete vendor refund' : 'Failed to delete vendor payment'));
    }
  };

  const handleEditSubmit = async (e) => {
    e.preventDefault();
    try {
      await api.put(`/vendors/${id}`, editForm);
      toast.success('Vendor updated successfully.');
      setIsEditOpen(false);
      fetchVendor();
    } catch (error) {
      console.error('Failed to update vendor', error);
      toast.error(error.response?.data?.error || 'Failed to update vendor');
    }
  };

  const handleRemoveVendor = async () => {
    if (!vendor) return;
    const confirmed = await confirm({
      title: 'Remove Vendor',
      message: `Are you sure you want to remove vendor "${vendor.name}"? This will hide the vendor without deleting database history.`,
      confirmLabel: 'Remove Vendor'
    });
    if (!confirmed) return;
    try {
      await api.delete(`/vendors/${id}`);
      toast.success('Vendor removed.');
      navigate('/vendors');
    } catch (error) {
      console.error('Failed to remove vendor', error);
      toast.error(error.response?.data?.error || 'Failed to remove vendor');
    }
  };

  if (loading) return <div className="flex h-full items-center justify-center">Loading vendor details...</div>;
  if (!vendor) return <div className="flex h-full items-center justify-center text-muted-foreground">Vendor not found</div>;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="flex items-center space-x-4">
          <Link to="/vendors">
            <Button variant="ghost" size="icon" className="h-8 w-8 text-muted-foreground">
              <ArrowLeft size={18} />
            </Button>
          </Link>
          <div>
            <h1 className="text-3xl font-bold tracking-tight">{vendor.name}</h1>
            <p className="text-muted-foreground mt-1 text-sm flex flex-wrap items-center gap-x-4 gap-y-1">
              {vendor.company_name && <span className="flex items-center"><Building size={14} className="mr-1" /> {vendor.company_name}</span>}
              {vendor.gst_number && <span className="flex items-center font-mono text-xs"><ReceiptText size={14} className="mr-1" /> GST: {vendor.gst_number}</span>}
              {vendor.phone && <span className="flex items-center"><Phone size={14} className="mr-1" /> {vendor.phone}</span>}
              {vendor.address && <span className="flex items-center"><MapPin size={14} className="mr-1" /> {vendor.address}</span>}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2 sm:ml-auto">
          <Button onClick={() => setIsPayOpen(true)}>
            <HandCoins size={16} className="mr-1.5" /> Pay Vendor
          </Button>
          <Button variant="outline" onClick={() => setIsRefundOpen(true)}>
            <RotateCcw size={16} className="mr-1.5" /> Record Refund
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
              onClick={handleRemoveVendor}
              className="text-red-600 border-red-200 hover:bg-red-50 hover:text-red-700"
            >
              <Trash2 size={16} className="mr-1.5" /> Remove Vendor
            </Button>
          )}
        </div>
      </div>

      <DateRangeFilter onFilterChange={setFilter} defaultValue="all" />

      <div className="grid grid-cols-1 gap-6 md:grid-cols-3">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">Total Purchased</CardTitle>
            <Banknote className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">₹{vendor.total_purchased_amount.toLocaleString('en-IN')}</div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">Total Paid</CardTitle>
            <ArrowDownRight className="h-4 w-4 text-emerald-500" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-emerald-600">₹{vendor.total_paid_amount.toLocaleString('en-IN')}</div>
            {(vendor.total_refunded || 0) > 0 && (
              <div className="text-xs text-muted-foreground mt-1">
                Net after {formatINR(vendor.total_refunded)} refunded
              </div>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">Pending Dues</CardTitle>
            <Clock className={`h-4 w-4 ${!(vendor.total_pending > 0) && (vendor.advance_balance || 0) > 0 ? 'text-primary' : 'text-orange-500'}`} />
          </CardHeader>
          <CardContent>
            {!(vendor.total_pending > 0) && (vendor.advance_balance || 0) > 0 ? (
              <div>
                <div className="text-2xl font-bold text-primary">
                  Advance {formatINR(vendor.advance_balance)}
                </div>
                <button
                  type="button"
                  onClick={() => setIsRefundOpen(true)}
                  className="text-xs font-medium text-primary hover:underline mt-1 inline-flex items-center gap-1"
                >
                  <RotateCcw size={12} /> Record refund received
                </button>
              </div>
            ) : (
              <>
                <div className="text-2xl font-bold text-orange-600">₹{vendor.total_pending.toLocaleString('en-IN')}</div>
                {(vendor.advance_balance || 0) > 0 && (
                  <div className="text-xs font-semibold text-primary mt-1">
                    Advance {formatINR(vendor.advance_balance)}
                  </div>
                )}
              </>
            )}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Purchase History</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto rounded-md border border-border w-full">
            <table className="w-full text-sm text-left min-w-[700px] sm:min-w-0">
              <thead className="text-xs text-muted-foreground bg-muted/50 uppercase border-b border-border">
                <tr>
                  <th className="px-4 py-3 font-medium">Date</th>
                  <th className="px-4 py-3 font-medium">Category</th>
                  <th className="px-4 py-3 font-medium">Description</th>
                  <th className="px-4 py-3 font-medium text-right">Total</th>
                  <th className="px-4 py-3 font-medium text-right">Paid</th>
                  <th className="px-4 py-3 font-medium text-right">Pending</th>
                  <th className="px-4 py-3 font-medium text-center">Status</th>
                  <th className="px-4 py-3 font-medium text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {vendor.purchases.length === 0 ? (
                  <tr><td colSpan="8" className="px-6 py-8 text-center text-muted-foreground">No purchase history found</td></tr>
                ) : (
                  vendor.purchases.map(purchase => {
                    const isCN = purchase.document_type === 'CREDIT_NOTE' || purchase.document_type === 'DEBIT_NOTE';
                    const gstTotal = (purchase.cgst_amount || 0) + (purchase.sgst_amount || 0) + (purchase.igst_amount || 0);
                    const hasBreakdown = gstTotal > 0 || (purchase.transport_amount || 0) > 0 || (purchase.round_off || 0) !== 0;
                    return (
                    <tr key={purchase.id} className="bg-card hover:bg-muted/50 transition-colors">
                      <td className="px-4 py-3.5 whitespace-nowrap text-muted-foreground">
                        {format(new Date(purchase.date), 'dd/MM/yyyy')}
                      </td>
                      <td className="px-4 py-3.5 text-muted-foreground">
                        <div>{purchase.category}</div>
                        {purchase.invoice_number && (
                          <span className="text-[11px] px-1.5 py-0.5 rounded bg-muted text-muted-foreground font-mono">
                            #{purchase.invoice_number}
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3.5 font-medium">{purchase.description || '—'}</td>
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
                          <Button variant="ghost" size="icon" onClick={() => openEditPurchase(purchase)} title={isCN ? 'Edit Credit Note' : 'Edit Purchase Entry'}>
                            <Pencil size={16} />
                          </Button>
                          <Button variant="ghost" size="icon" className="text-red-500 hover:text-red-700 hover:bg-red-50" onClick={() => handleDeletePurchase(purchase)} title={isCN ? 'Delete Credit Note' : 'Delete Purchase Entry'}>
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
                  <th className="px-6 py-3 font-medium">Purchase Reference</th>
                  <th className="px-6 py-3 font-medium">Payment Method</th>
                  <th className="px-6 py-3 font-medium">Notes</th>
                  <th className="px-6 py-3 font-medium text-right">Amount</th>
                  <th className="px-6 py-3 font-medium text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {(vendor.payment_history || []).length === 0 ? (
                  <tr><td colSpan="6" className="px-6 py-8 text-center text-muted-foreground">No payment history found</td></tr>
                ) : (
                  (vendor.payment_history || []).map(payment => {
                    const isRefund = payment.transaction_type === 'REFUND';
                    return (
                    <tr key={payment.id} className="bg-card hover:bg-muted/50 transition-colors">
                      <td className="px-6 py-4 whitespace-nowrap text-muted-foreground">
                        {format(new Date(payment.payment_date), 'dd/MM/yyyy')}
                      </td>
                      <td className="px-6 py-4 font-medium max-w-[220px]" title={payment.purchase_ref}>
                        <div className="flex items-center gap-2 min-w-0">
                          {isRefund && (
                            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-teal-500/10 text-teal-700 border border-teal-200 shrink-0">
                              Refund
                            </span>
                          )}
                          <span className="truncate">{payment.purchase_ref}</span>
                        </div>
                      </td>
                      <td className="px-6 py-4">
                        <span className="inline-flex items-center px-2 py-0.5 rounded text-xs font-medium bg-slate-100 text-slate-800">
                          {payment.payment_method}
                        </span>
                      </td>
                      <td className="px-6 py-4 text-muted-foreground">{payment.notes || '-'}</td>
                      <td className={`px-6 py-4 text-right font-medium whitespace-nowrap ${isRefund ? 'text-teal-600' : 'text-emerald-600'}`}>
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
      {/* Edit Vendor Modal */}
      <Modal isOpen={isEditOpen} onClose={() => setIsEditOpen(false)} title="Edit Vendor Details">
        <form onSubmit={handleEditSubmit} className="space-y-4 pt-2">
          <div className="space-y-2">
            <Label htmlFor="name" className="flex items-center gap-1.5">
              Vendor Name * {!isOwner && <Lock size={12} className="text-muted-foreground" />}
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
        exportPath={`/vendors/${id}/export`}
        defaultPeriod="all"
      />
      {/* Record Vendor Payment Dialog */}
      <RecordVendorPaymentDialog
        isOpen={isPayOpen}
        onClose={() => setIsPayOpen(false)}
        vendorId={id}
        vendorName={vendor.name}
        onSaved={fetchVendor}
      />
      {/* Record Vendor Refund Dialog */}
      <RefundDialog
        isOpen={isRefundOpen}
        onClose={() => setIsRefundOpen(false)}
        partyType="vendor"
        partyId={id}
        partyName={vendor.name}
        onSaved={fetchVendor}
      />
      {/* Edit Purchase / Credit Note Modal */}
      <Modal
        isOpen={isEditPurchaseOpen}
        onClose={() => setIsEditPurchaseOpen(false)}
        title={
          editingPurchase && (editingPurchase.document_type === 'CREDIT_NOTE' || editingPurchase.document_type === 'DEBIT_NOTE')
            ? 'Edit Purchase Credit Note'
            : 'Edit Purchase Entry'
        }
      >
        <form onSubmit={handleEditPurchase} className="space-y-4 pt-2">
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor="vd_edit_category">Category *</Label>
              <select
                id="vd_edit_category"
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
              <Label htmlFor="vd_edit_invoice_number">
                {editingPurchase && (editingPurchase.document_type === 'CREDIT_NOTE' || editingPurchase.document_type === 'DEBIT_NOTE')
                  ? 'Credit Note Number'
                  : 'Invoice Number'}
              </Label>
              <Input
                id="vd_edit_invoice_number"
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
            <Label htmlFor="vd_edit_description">
              {editingPurchase && (editingPurchase.document_type === 'DEBIT_NOTE' || editingPurchase.document_type === 'CREDIT_NOTE')
                ? 'Reason / Description'
                : 'Description'}
            </Label>
            <Input
              id="vd_edit_description"
              value={editPurchaseForm.description}
              onChange={e => setEditPurchaseForm({ ...editPurchaseForm, description: e.target.value })}
            />
          </div>

          <TaxBreakdownFields form={editPurchaseForm} setForm={setEditPurchaseForm} idPrefix="vd_edit_pur" />

          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor="vd_edit_date">Date *</Label>
              <Input id="vd_edit_date" type="date" required max={today} value={editPurchaseForm.date} onChange={e => setEditPurchaseForm({ ...editPurchaseForm, date: e.target.value })} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="vd_edit_notes">Notes</Label>
              <Input id="vd_edit_notes" value={editPurchaseForm.notes} onChange={e => setEditPurchaseForm({ ...editPurchaseForm, notes: e.target.value })} />
            </div>
          </div>
          <div className="flex justify-end pt-4 space-x-2">
            <Button type="button" variant="outline" onClick={() => setIsEditPurchaseOpen(false)}>Cancel</Button>
            <Button type="submit">Save Changes</Button>
          </div>
        </form>
      </Modal>
      {/* Edit Vendor Payment / Refund Modal */}
      <Modal
        isOpen={isEditPaymentOpen}
        onClose={() => setIsEditPaymentOpen(false)}
        title={editingPayment?.transaction_type === 'REFUND' ? 'Edit Vendor Refund' : 'Edit Vendor Payment'}
      >
        <form onSubmit={handleEditPayment} className="space-y-4 pt-2">
          <div className="space-y-2">
            <Label htmlFor="v_pay_method">Payment Method</Label>
            <select
              id="v_pay_method"
              className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary"
              value={editPaymentForm.payment_method}
              onChange={e => setEditPaymentForm({ ...editPaymentForm, payment_method: e.target.value })}
            >
              {editPaymentForm.payment_method && !['Cash', 'Bank Transfer', 'UPI', 'NEFT', 'RTGS', 'IMPS', 'Cheque', 'Other', 'CASH', 'BANK', 'CHEQUE'].includes(editPaymentForm.payment_method) && (
                <option value={editPaymentForm.payment_method}>{editPaymentForm.payment_method}</option>
              )}
              <option value="CASH">Cash</option>
              <option value="BANK">Bank Transfer</option>
              <option value="UPI">UPI</option>
              <option value="NEFT">NEFT</option>
              <option value="RTGS">RTGS</option>
              <option value="IMPS">IMPS</option>
              <option value="CHEQUE">Cheque</option>
            </select>
          </div>
          <div className="space-y-2">
            <Label htmlFor="v_pay_date">Payment Date</Label>
            <Input id="v_pay_date" type="date" max={today} required value={editPaymentForm.payment_date} onChange={e => setEditPaymentForm({ ...editPaymentForm, payment_date: e.target.value })} />
          </div>
          <div className="space-y-2">
            <Label htmlFor="v_pay_notes">Notes</Label>
            <Input id="v_pay_notes" value={editPaymentForm.notes} onChange={e => setEditPaymentForm({ ...editPaymentForm, notes: e.target.value })} />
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
