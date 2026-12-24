import { AlertCircle, Loader2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { Button } from './ui/Button';
import { Input, Label } from './ui/Input';
import { Modal } from './ui/Modal';
import api from '../lib/api';
import { AMOUNT_EPSILON, formatINR as inr, hasAtMostTwoDecimals, isValidDecimalInput, round2 } from '../utils/amount';
import { getIndiaTodayIso } from '../utils/date';

const REFUND_METHODS = ['Cash', 'UPI', 'Bank Transfer', 'NEFT', 'RTGS', 'IMPS', 'Cheque', 'Other'];

const emptyForm = () => ({
  amount: '',
  payment_method: 'Bank Transfer',
  payment_date: getIndiaTodayIso(),
  reference_number: '',
  notes: ''
});

/**
 * Reusable Refund Dialog for both Clients (money returned TO client)
 * and Vendors (money received BACK from vendor).
 */
export default function RefundDialog({ isOpen, onClose, partyType = 'client', partyId, partyName, onSaved }) {
  const isClient = partyType === 'client';
  const [form, setForm] = useState(emptyForm());
  const [advanceBalance, setAdvanceBalance] = useState(0);
  const [outstanding, setOutstanding] = useState(0);
  const [loadingBalances, setLoadingBalances] = useState(false);
  const [saving, setSaving] = useState(false);

  const today = getIndiaTodayIso();
  const amount = round2(parseFloat(form.amount) || 0);
  const isBankMethod = form.payment_method.toLowerCase() !== 'cash';
  const exceedsAdvance = amount > advanceBalance + AMOUNT_EPSILON;

  useEffect(() => {
    if (!isOpen || !partyId) return;
    setForm(emptyForm());

    let active = true;
    const fetchBalances = async () => {
      setLoadingBalances(true);
      try {
        const endpoint = isClient ? '/payments/preview' : '/vendor-payments/preview';
        const params = isClient ? { client_id: partyId } : { vendor_id: partyId };
        const response = await api.get(endpoint, { params });
        if (!active) return;
        setAdvanceBalance(response.data.advance_balance || 0);
        setOutstanding(response.data.outstanding || 0);
      } catch (error) {
        console.error('Failed to fetch account balances', error);
        if (active) {
          toast.error(error.response?.data?.error || 'Failed to load account balance');
        }
      } finally {
        if (active) setLoadingBalances(false);
      }
    };
    fetchBalances();
    return () => { active = false; };
  }, [isOpen, partyId, isClient]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (saving) return;

    if (!form.amount || !hasAtMostTwoDecimals(form.amount)) {
      toast.error('Please enter a valid refund amount with at most 2 decimal places');
      return;
    }
    if (!amount || amount <= 0) {
      toast.error('Please enter a refund amount greater than zero');
      return;
    }

    setSaving(true);
    try {
      const endpoint = isClient ? '/payments/refund' : '/vendor-payments/refund';
      const payload = {
        ...(isClient ? { client_id: partyId } : { vendor_id: partyId }),
        amount,
        payment_method: form.payment_method,
        payment_date: form.payment_date,
        reference_number: form.reference_number.trim() || undefined,
        notes: form.notes.trim() || undefined
      };
      await api.post(endpoint, payload);
      toast.success(
        isClient
          ? `Refund of ${inr(amount)} paid to ${partyName} recorded`
          : `Refund of ${inr(amount)} received from ${partyName} recorded`
      );
      onSaved?.();
      onClose();
    } catch (error) {
      console.error('Failed to record refund', error);
      toast.error(error.response?.data?.error || 'Failed to record refund');
    } finally {
      setSaving(false);
    }
  };

  const selectClass =
    'flex h-10 w-full rounded-lg border border-input bg-card px-3 py-2 text-sm shadow-sm transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/20';

  return (
    <Modal
      isOpen={isOpen}
      onClose={() => !saving && onClose()}
      title={isClient ? 'Record Client Refund' : 'Record Vendor Refund'}
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="bg-muted p-3 rounded-md text-sm flex flex-wrap items-center justify-between gap-2">
          <span>
            <strong>{isClient ? 'Customer:' : 'Vendor:'}</strong> {partyName}
          </span>
          <div className="flex items-center gap-3 text-xs sm:text-sm">
            {loadingBalances ? (
              <span className="text-muted-foreground">Checking balance...</span>
            ) : advanceBalance > AMOUNT_EPSILON ? (
              <span className="text-muted-foreground">
                Advance Available:{' '}
                <strong className="text-primary">{inr(advanceBalance)}</strong>
                <button
                  type="button"
                  className="ml-1.5 text-primary hover:underline font-medium"
                  onClick={() => setForm({ ...form, amount: String(advanceBalance) })}
                >
                  Fill full
                </button>
              </span>
            ) : (
              <span className="text-muted-foreground">
                {outstanding > AMOUNT_EPSILON ? (
                  <>Pending: <strong className="text-orange-600">{inr(outstanding)}</strong></>
                ) : (
                  <>Advance: <strong>{inr(0)}</strong></>
                )}
              </span>
            )}
          </div>
        </div>

        <p className="text-xs text-muted-foreground">
          {isClient
            ? 'Record money returned back to this client (e.g. returning excess advance or settling a credit note).'
            : 'Record money received back from this vendor (e.g. refund of advance paid or settlement of a credit note).'}
        </p>

        <div className="grid grid-cols-2 gap-4">
          <div className="space-y-2">
            <Label htmlFor="rf-amount">
              {isClient ? 'Refund Paid (₹) *' : 'Refund Received (₹) *'}
            </Label>
            <Input
              id="rf-amount"
              type="number"
              step="0.01"
              min="0.01"
              required
              placeholder="0.00"
              value={form.amount}
              onChange={(e) => isValidDecimalInput(e.target.value) && setForm({ ...form, amount: e.target.value })}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="rf-method">Refund Method</Label>
            <select
              id="rf-method"
              className={selectClass}
              value={form.payment_method}
              onChange={(e) => setForm({ ...form, payment_method: e.target.value })}
            >
              {REFUND_METHODS.map((m) => (
                <option key={m} value={m}>{m}</option>
              ))}
            </select>
          </div>
          <div className="space-y-2">
            <Label htmlFor="rf-date">Refund Date *</Label>
            <Input
              id="rf-date"
              type="date"
              max={today}
              required
              value={form.payment_date}
              onChange={(e) => setForm({ ...form, payment_date: e.target.value })}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="rf-ref">Reference Number</Label>
            <Input
              id="rf-ref"
              placeholder="UTR / Cheque no."
              value={form.reference_number}
              onChange={(e) => setForm({ ...form, reference_number: e.target.value })}
            />
          </div>
        </div>

        <div className="space-y-2">
          <Label htmlFor="rf-notes">Reason / Notes</Label>
          <Input
            id="rf-notes"
            placeholder={isClient ? 'e.g. Excess advance returned' : 'e.g. Refund for returned material'}
            value={form.notes}
            onChange={(e) => setForm({ ...form, notes: e.target.value })}
          />
        </div>

        {exceedsAdvance && !loadingBalances && (
          <div className="flex items-start gap-2 rounded-lg border border-amber-300/70 bg-amber-50/70 dark:bg-amber-950/30 px-3 py-2 text-xs text-amber-800 dark:text-amber-300">
            <AlertCircle size={15} className="shrink-0 mt-0.5" />
            <span>
              This refund exceeds the current advance balance ({inr(advanceBalance)}). The remaining{' '}
              <strong>{inr(round2(amount - advanceBalance))}</strong> will increase{' '}
              {isClient ? "the client's pending balance" : 'pending vendor dues'}.
            </span>
          </div>
        )}

        <p className="text-xs text-muted-foreground">
          {isBankMethod
            ? isClient
              ? 'Synced automatically to Master Ledger and Bank Book (Money Out).'
              : 'Synced automatically to Master Ledger and Bank Book (Money In).'
            : 'Synced automatically to Master Ledger (Cash transaction — excluded from Bank Book).'}
        </p>

        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="outline" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" disabled={saving || loadingBalances}>
            {saving && <Loader2 size={16} className="mr-1.5 animate-spin" />}
            {saving ? 'Saving...' : (isClient ? 'Save Client Refund' : 'Save Vendor Refund')}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
