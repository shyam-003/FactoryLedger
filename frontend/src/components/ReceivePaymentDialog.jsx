import { ArrowLeft, CheckCircle2, Loader2 } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import { format } from 'date-fns';
import { Button } from './ui/Button';
import { Input, Label } from './ui/Input';
import { Modal } from './ui/Modal';
import api from '../lib/api';
import { AMOUNT_EPSILON, formatINR as inr, hasAtMostTwoDecimals, isValidDecimalInput, round2 } from '../utils/amount';
import { getIndiaTodayIso } from '../utils/date';

const PAYMENT_METHODS = ['Cash', 'UPI', 'Cheque', 'Bank Transfer', 'Other'];

const emptyForm = () => ({
  amount: '',
  payment_method: 'Cash',
  payment_date: getIndiaTodayIso(),
  reference_number: '',
  notes: ''
});

/**
 * Receive Payment workflow: records a customer-level payment and settles it
 * against pending invoices either automatically (FIFO, with a preview step)
 * or through manual per-invoice allocation.
 */
export default function ReceivePaymentDialog({ isOpen, onClose, clientId, clientName, onSaved }) {
  const [step, setStep] = useState('form'); // 'form' | 'preview'
  const [mode, setMode] = useState('auto'); // 'auto' | 'manual'
  const [form, setForm] = useState(emptyForm());
  const [pendingSales, setPendingSales] = useState([]);
  const [outstanding, setOutstanding] = useState(0);
  const [manualAllocations, setManualAllocations] = useState({});
  const [preview, setPreview] = useState(null);
  const [loadingPending, setLoadingPending] = useState(false);
  const [saving, setSaving] = useState(false);

  const today = getIndiaTodayIso();
  const amount = round2(parseFloat(form.amount) || 0);

  useEffect(() => {
    if (!isOpen) return;
    setStep('form');
    setMode('auto');
    setForm(emptyForm());
    setManualAllocations({});
    setPreview(null);

    const fetchPending = async () => {
      setLoadingPending(true);
      try {
        const response = await api.get('/payments/preview', { params: { client_id: clientId } });
        setPendingSales(response.data.pending_sales);
        setOutstanding(response.data.outstanding);
      } catch (error) {
        console.error('Failed to fetch pending invoices', error);
        toast.error(error.response?.data?.error || 'Failed to load pending invoices');
      } finally {
        setLoadingPending(false);
      }
    };
    fetchPending();
  }, [isOpen, clientId]);

  const manualTotal = useMemo(
    () => round2(Object.values(manualAllocations).reduce((sum, v) => sum + (parseFloat(v) || 0), 0)),
    [manualAllocations]
  );
  const remainingToAllocate = round2(amount - manualTotal);

  const manualErrors = useMemo(() => {
    const errors = [];
    for (const sale of pendingSales) {
      const label = sale.work_description || 'Sales invoice';
      const raw = manualAllocations[sale.id];
      if (raw !== undefined && raw !== '' && !hasAtMostTwoDecimals(raw)) {
        errors.push(`Allocation for "${label}" can have at most 2 decimal places`);
        continue;
      }
      const allocated = round2(parseFloat(raw) || 0);
      if (allocated < 0) errors.push(`Allocation for "${label}" cannot be negative`);
      if (allocated > round2(sale.pending_amount) + AMOUNT_EPSILON) {
        errors.push(`Allocation for "${label}" exceeds its pending amount ${inr(sale.pending_amount)}`);
      }
    }
    if (amount > 0 && manualTotal > amount + AMOUNT_EPSILON) errors.push('Allocated total cannot exceed the payment amount');
    return errors;
  }, [pendingSales, manualAllocations, manualTotal, amount]);

  const validateForm = () => {
    if (!form.amount || !hasAtMostTwoDecimals(form.amount)) {
      toast.error('Please enter a valid payment amount with at most 2 decimal places');
      return false;
    }
    if (!amount || amount <= 0) {
      toast.error('Please enter a payment amount greater than zero');
      return false;
    }
    return true;
  };

  const handleContinue = async () => {
    if (!validateForm()) return;

    if (mode === 'manual') {
      if (manualErrors.length > 0) {
        toast.error(manualErrors[0]);
        return;
      }
      if (remainingToAllocate < -AMOUNT_EPSILON) {
        toast.error('Allocated total cannot exceed the payment amount');
        return;
      }
      await handleSave();
      return;
    }

    // Auto mode: fetch FIFO preview then show confirmation step
    try {
      const response = await api.get('/payments/preview', {
        params: { client_id: clientId, amount }
      });
      setPreview(response.data.preview);
      setStep('preview');
    } catch (error) {
      console.error('Failed to build allocation preview', error);
      toast.error(error.response?.data?.error || 'Failed to build allocation preview');
    }
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      const payload = {
        client_id: clientId,
        amount,
        payment_method: form.payment_method,
        payment_date: form.payment_date,
        reference_number: form.reference_number || undefined,
        notes: form.notes || undefined,
        mode
      };
      if (mode === 'manual') {
        payload.allocations = pendingSales
          .map(sale => ({ sale_id: sale.id, allocated_amount: parseFloat(manualAllocations[sale.id]) || 0 }))
          .filter(a => a.allocated_amount > 0);
      }
      const response = await api.post('/payments', payload);
      const count = response.data.allocations.length;
      const unallocated = response.data.unallocated || 0;
      if (count === 0) {
        toast.success(`Advance payment of ${inr(amount)} recorded`);
      } else if (unallocated > AMOUNT_EPSILON) {
        toast.success(
          `Payment of ${inr(amount)} recorded across ${count} invoice${count === 1 ? '' : 's'} (${inr(unallocated)} advance)`
        );
      } else {
        toast.success(`Payment of ${inr(amount)} recorded across ${count} invoice${count === 1 ? '' : 's'}`);
      }
      onSaved?.();
      onClose();
    } catch (error) {
      console.error('Failed to record payment', error);
      toast.error(error.response?.data?.error || 'Failed to record payment');
    } finally {
      setSaving(false);
    }
  };

  const selectClass = "flex h-10 w-full rounded-lg border border-input bg-card px-3 py-2 text-sm shadow-sm transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/20";

  return (
    <Modal isOpen={isOpen} onClose={onClose} title={step === 'preview' ? 'Payment Allocation Preview' : 'Receive Payment'}>
      {step === 'form' ? (
        <div className="space-y-4">
          <div className="bg-muted p-3 rounded-md text-sm flex items-center justify-between">
            <span><strong>Customer:</strong> {clientName}</span>
            <span className="text-muted-foreground">Outstanding: <strong className="text-orange-600">{inr(outstanding)}</strong></span>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor="rp-amount">Amount Received (₹) *</Label>
              <Input
                id="rp-amount"
                type="number"
                step="0.01"
                min="0.01"
                required
                value={form.amount}
                onChange={e => isValidDecimalInput(e.target.value) && setForm({ ...form, amount: e.target.value })}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="rp-method">Payment Method</Label>
              <select
                id="rp-method"
                className={selectClass}
                value={form.payment_method}
                onChange={e => setForm({ ...form, payment_method: e.target.value })}
              >
                {PAYMENT_METHODS.map(m => <option key={m} value={m}>{m}</option>)}
              </select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="rp-date">Payment Date</Label>
              <Input
                id="rp-date"
                type="date"
                max={today}
                required
                value={form.payment_date}
                onChange={e => setForm({ ...form, payment_date: e.target.value })}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="rp-ref">Reference Number</Label>
              <Input
                id="rp-ref"
                placeholder="UTR / Cheque no."
                value={form.reference_number}
                onChange={e => setForm({ ...form, reference_number: e.target.value })}
              />
            </div>
          </div>
          <div className="space-y-2">
            <Label htmlFor="rp-notes">Notes</Label>
            <Input
              id="rp-notes"
              value={form.notes}
              onChange={e => setForm({ ...form, notes: e.target.value })}
            />
          </div>

          {/* Allocation mode */}
          <div className="space-y-2 pt-1">
            <Label className="text-muted-foreground text-xs uppercase tracking-wider font-semibold">Payment Allocation</Label>
            <div className="flex gap-2">
              {[
                { value: 'auto', label: 'Automatic (FIFO)' },
                { value: 'manual', label: 'Manual' }
              ].map(option => (
                <label
                  key={option.value}
                  className={`flex items-center gap-2 px-3 py-2 rounded-lg cursor-pointer border text-sm transition-colors ${
                    mode === option.value ? 'border-primary bg-primary/10 font-medium' : 'border-border hover:bg-muted'
                  }`}
                >
                  <input
                    type="radio"
                    name="allocation-mode"
                    value={option.value}
                    checked={mode === option.value}
                    onChange={() => setMode(option.value)}
                    className="accent-primary"
                  />
                  {option.label}
                </label>
              ))}
            </div>
            {mode === 'auto' && (
              <p className="text-xs text-muted-foreground">
                ☑ Automatically adjust against pending invoices, oldest first
              </p>
            )}
          </div>

          {/* Manual allocation table */}
          {mode === 'manual' && (
            <div className="space-y-3 border border-border rounded-lg p-3 bg-muted/30">
              {loadingPending ? (
                <p className="text-sm text-muted-foreground text-center py-4">Loading pending invoices...</p>
              ) : pendingSales.length === 0 ? (
                <p className="text-sm text-muted-foreground text-center py-4">No pending invoices for this customer</p>
              ) : (
                <>
                  <div className="max-h-56 overflow-y-auto space-y-2 pr-1">
                    {pendingSales.map(sale => (
                      <div key={sale.id} className="flex items-center gap-3 bg-card border border-border rounded-lg px-3 py-2">
                        <div className="flex-1 min-w-0">
                          <p className="text-sm font-medium truncate">{sale.work_description || 'Sales invoice'}</p>
                          <p className="text-xs text-muted-foreground">
                            {format(new Date(sale.date), 'dd/MM/yyyy')} · Total {inr(sale.total_amount)} · Pending <span className="text-orange-600 font-semibold">{inr(sale.pending_amount)}</span>
                          </p>
                        </div>
                        <div className="w-28 shrink-0">
                          <Input
                            type="number"
                            step="0.01"
                            min="0"
                            max={sale.pending_amount}
                            placeholder="0"
                            className="h-8 text-right text-sm"
                            value={manualAllocations[sale.id] ?? ''}
                            onChange={e => isValidDecimalInput(e.target.value) && setManualAllocations({ ...manualAllocations, [sale.id]: e.target.value })}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                  <div className="grid grid-cols-3 gap-2 text-sm border-t border-border pt-3">
                    <div>
                      <p className="text-xs text-muted-foreground">Total Payment</p>
                      <p className="font-bold">{inr(amount)}</p>
                    </div>
                    <div>
                      <p className="text-xs text-muted-foreground">Allocated</p>
                      <p className="font-bold text-emerald-600">{inr(manualTotal)}</p>
                    </div>
                    <div>
                      <p className="text-xs text-muted-foreground">Advance / Unallocated</p>
                      <p className={`font-bold ${remainingToAllocate < -AMOUNT_EPSILON ? 'text-red-600' : 'text-primary'}`}>
                        {inr(Math.max(0, remainingToAllocate))}
                      </p>
                    </div>
                  </div>
                  {manualErrors.length > 0 && (
                    <p className="text-xs text-red-600 font-medium">{manualErrors[0]}</p>
                  )}
                </>
              )}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={onClose} disabled={saving}>Cancel</Button>
            <Button onClick={handleContinue} disabled={saving || loadingPending}>
              {saving && <Loader2 size={16} className="mr-1.5 animate-spin" />}
              {mode === 'auto' ? 'Save Payment' : (saving ? 'Saving...' : 'Save Payment')}
            </Button>
          </div>
        </div>
      ) : (
        /* FIFO preview step */
        <div className="space-y-4">
          <p className="text-sm text-muted-foreground">
            {preview?.allocations?.length > 0
              ? (
                <>
                  {inr(amount)} from <strong className="text-foreground">{clientName}</strong> will be settled against
                  the oldest pending invoices first:
                </>
              )
              : (
                <>
                  <strong className="text-foreground">{clientName}</strong> has no pending invoices — the full{' '}
                  <strong className="text-foreground">{inr(amount)}</strong> will be recorded as Advance / On Account credit.
                </>
              )}
          </p>
          <div className="max-h-64 overflow-y-auto space-y-2 pr-1">
            {preview?.allocations.map(a => (
              <div key={a.sale_id} className="flex items-center gap-3 bg-card border border-border rounded-lg px-3 py-2.5">
                <CheckCircle2 size={18} className={a.will_be_paid ? 'text-emerald-500 shrink-0' : 'text-blue-500 shrink-0'} />
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium truncate">{a.work_description || 'Sales invoice'}</p>
                  <p className="text-xs text-muted-foreground">
                    {format(new Date(a.date), 'dd/MM/yyyy')} · {a.will_be_paid ? 'Fully paid' : `Partial — ${inr(a.pending_amount - a.allocated_amount)} will remain`}
                  </p>
                </div>
                <span className="text-sm font-semibold shrink-0">{inr(a.allocated_amount)}</span>
              </div>
            ))}
            {(preview?.unallocated || 0) > AMOUNT_EPSILON && (
              <div className="flex items-center gap-3 bg-muted/50 border border-border rounded-lg px-3 py-2.5">
                <CheckCircle2 size={18} className="text-primary shrink-0" />
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium">Advance / On Account Credit</p>
                  <p className="text-xs text-muted-foreground">
                    Excess amount recorded as client advance balance
                  </p>
                </div>
                <span className="text-sm font-semibold text-primary shrink-0">{inr(preview.unallocated)}</span>
              </div>
            )}
          </div>
          <div className="flex items-center justify-between border-t border-border pt-3">
            <span className="text-sm font-semibold">Total Allocation</span>
            <span className="text-lg font-bold text-emerald-600">{inr(amount)}</span>
          </div>
          <div className="flex justify-end gap-2 pt-1">
            <Button variant="outline" onClick={() => setStep('form')} disabled={saving}>
              <ArrowLeft size={16} className="mr-1.5" /> Back
            </Button>
            <Button onClick={handleSave} disabled={saving}>
              {saving && <Loader2 size={16} className="mr-1.5 animate-spin" />}
              {saving ? 'Confirming...' : 'Confirm Payment'}
            </Button>
          </div>
        </div>
      )}
    </Modal>
  );
}
