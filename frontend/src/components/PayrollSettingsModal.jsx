import React, { useEffect, useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import { Calculator, SlidersHorizontal } from 'lucide-react';
import { Button } from './ui/Button';
import { Input, Label } from './ui/Input';
import { Modal } from './ui/Modal';
import api from '../lib/api';
import { isValidDecimalInput } from '../utils/amount';

const DEFAULT_FORM = {
  monthly_day_basis: 'ACTUAL_DAYS',
  paid_leaves_per_month: '0',
  shift_hours: '8',
  ot_rate_type: 'PERCENTAGE',
  ot_rate_value: '100'
};

const round2 = (val) => Math.round((Number(val) + Number.EPSILON) * 100) / 100;

export default function PayrollSettingsModal({ isOpen, onClose, onSaved }) {
  const [form, setForm] = useState(DEFAULT_FORM);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    let active = true;
    setLoading(true);
    api
      .get('/company/payroll-settings')
      .then((res) => {
        if (!active || !res.data) return;
        setForm({
          monthly_day_basis: res.data.monthly_day_basis || 'ACTUAL_DAYS',
          paid_leaves_per_month: String(res.data.paid_leaves_per_month ?? 0),
          shift_hours: String(res.data.shift_hours ?? 8),
          ot_rate_type: res.data.ot_rate_type || 'PERCENTAGE',
          ot_rate_value: String(res.data.ot_rate_value ?? 100)
        });
      })
      .catch((err) => {
        console.error('Failed to load payroll settings', err);
        toast.error(err.response?.data?.error || 'Failed to load payroll settings');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [isOpen]);

  // Live preview for ₹15,000/month employee in a 30-day month: 22 Present, 3 Absent, 4 OT hrs
  const preview = useMemo(() => {
    const sampleSalary = 15000;
    const sampleDaysInMonth = 30;
    const samplePresent = 22;
    const sampleAbsent = 3;
    const sampleOtHours = 4;

    const divisor =
      form.monthly_day_basis === 'FIXED_26'
        ? 26
        : form.monthly_day_basis === 'FIXED_30'
          ? 30
          : sampleDaysInMonth;

    const dailyRate = sampleSalary / divisor;
    const paidLeaves = Math.min(31, Math.max(0, parseFloat(form.paid_leaves_per_month) || 0));
    const shiftHours = Math.max(0.5, parseFloat(form.shift_hours) || 8);
    const otValue = Math.max(0, parseFloat(form.ot_rate_value) || 0);

    const sanctionedUsed = Math.min(sampleAbsent, paidLeaves);
    const paidDays = samplePresent + sanctionedUsed;

    const baseEarned = round2(paidDays * dailyRate);
    const otHourlyRate =
      form.ot_rate_type === 'FIXED_AMOUNT'
        ? otValue
        : (dailyRate / shiftHours) * (otValue / 100);
    const otEarned = round2(sampleOtHours * otHourlyRate);
    const totalEarned = round2(baseEarned + otEarned);

    return {
      dailyRate: round2(dailyRate),
      otHourlyRate: round2(otHourlyRate),
      sanctionedUsed: round2(sanctionedUsed),
      paidDays: round2(paidDays),
      baseEarned,
      otEarned,
      totalEarned
    };
  }, [form]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (saving) return;

    const paidLeaves = parseFloat(form.paid_leaves_per_month === '' ? '0' : form.paid_leaves_per_month);
    const shiftHours = parseFloat(form.shift_hours);
    const otValue = parseFloat(form.ot_rate_value === '' ? '0' : form.ot_rate_value);

    if (!Number.isFinite(paidLeaves) || paidLeaves < 0 || paidLeaves > 31) {
      toast.error('Sanctioned paid leaves must be between 0 and 31');
      return;
    }
    if (!Number.isFinite(shiftHours) || shiftHours <= 0 || shiftHours > 24) {
      toast.error('Standard shift hours must be greater than 0 and at most 24');
      return;
    }
    if (!Number.isFinite(otValue) || otValue < 0) {
      toast.error('Overtime rate value must be 0 or greater');
      return;
    }
    if (form.ot_rate_type === 'PERCENTAGE' && otValue > 1000) {
      toast.error('Overtime percentage cannot exceed 1000%');
      return;
    }

    setSaving(true);
    try {
      const res = await api.put('/company/payroll-settings', {
        monthly_day_basis: form.monthly_day_basis,
        paid_leaves_per_month: paidLeaves,
        shift_hours: shiftHours,
        ot_rate_type: form.ot_rate_type,
        ot_rate_value: otValue
      });
      toast.success('Payroll settings saved');
      if (onSaved) onSaved(res.data);
      onClose();
    } catch (err) {
      console.error('Failed to save payroll settings', err);
      toast.error(err.response?.data?.error || 'Failed to save payroll settings');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal isOpen={isOpen} onClose={() => { if (!saving) onClose(); }} title="Payroll Calculation Settings">
      {loading ? (
        <div className="py-10 text-center text-sm text-muted-foreground">Loading payroll settings…</div>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-5 pt-1">
          <p className="text-xs text-muted-foreground flex items-center gap-1.5">
            <SlidersHorizontal size={13} className="shrink-0 text-primary" />
            Company-wide rules used to calculate attendance-based earned salary (paid for worked days + sanctioned leaves + overtime).
          </p>

          {/* Monthly Day Basis */}
          <div className="space-y-2">
            <Label htmlFor="monthly_day_basis">Monthly Day Basis (Daily Rate Divisor)</Label>
            <select
              id="monthly_day_basis"
              value={form.monthly_day_basis}
              onChange={(e) => setForm((f) => ({ ...f, monthly_day_basis: e.target.value }))}
              className="w-full border border-input rounded-md px-3 py-2 text-sm bg-background focus:outline-none focus:ring-1 focus:ring-primary cursor-pointer"
            >
              <option value="ACTUAL_DAYS">Actual Days in Month (28 / 29 / 30 / 31)</option>
              <option value="FIXED_30">Fixed 30 Days (Salary ÷ 30)</option>
              <option value="FIXED_26">Fixed 26 Working Days (Salary ÷ 26)</option>
            </select>
          </div>

          {/* Sanctioned Paid Leaves & Shift Hours */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <Label htmlFor="paid_leaves_per_month">Sanctioned Paid Leaves / Month</Label>
              <Input
                id="paid_leaves_per_month"
                type="number"
                step="0.5"
                min="0"
                max="31"
                value={form.paid_leaves_per_month}
                onChange={(e) =>
                  isValidDecimalInput(e.target.value) &&
                  setForm((f) => ({ ...f, paid_leaves_per_month: e.target.value }))
                }
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="shift_hours">Standard Shift Hours / Day</Label>
              <Input
                id="shift_hours"
                type="number"
                step="0.5"
                min="0.5"
                max="24"
                required
                value={form.shift_hours}
                onChange={(e) =>
                  isValidDecimalInput(e.target.value) &&
                  setForm((f) => ({ ...f, shift_hours: e.target.value }))
                }
              />
            </div>
          </div>

          {/* Overtime Rate Configuration */}
          <div className="space-y-2">
            <Label>Overtime (OT) Rate</Label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <select
                aria-label="Overtime rate type"
                value={form.ot_rate_type}
                onChange={(e) => {
                  const nextType = e.target.value;
                  setForm((f) => ({
                    ...f,
                    ot_rate_type: nextType,
                    ot_rate_value:
                      nextType === 'PERCENTAGE' && (f.ot_rate_value === '' || Number(f.ot_rate_value) === 0)
                        ? '100'
                        : f.ot_rate_value
                  }));
                }}
                className="w-full border border-input rounded-md px-3 py-2 text-sm bg-background focus:outline-none focus:ring-1 focus:ring-primary cursor-pointer"
              >
                <option value="PERCENTAGE">% of Hourly Base Rate</option>
                <option value="FIXED_AMOUNT">Fixed Amount (₹ / hour)</option>
              </select>

              <div className="relative">
                <Input
                  aria-label="Overtime rate value"
                  type="number"
                  step="0.01"
                  min="0"
                  max={form.ot_rate_type === 'PERCENTAGE' ? '1000' : undefined}
                  required
                  className="pr-12"
                  value={form.ot_rate_value}
                  onChange={(e) =>
                    isValidDecimalInput(e.target.value) &&
                    setForm((f) => ({ ...f, ot_rate_value: e.target.value }))
                  }
                />
                <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs font-medium text-muted-foreground">
                  {form.ot_rate_type === 'PERCENTAGE' ? '%' : '₹/hr'}
                </span>
              </div>
            </div>
            <p className="text-[11px] text-muted-foreground">
              {form.ot_rate_type === 'PERCENTAGE'
                ? '100% = regular hourly rate (1×), 150% = 1.5×, 200% = double pay.'
                : 'Flat rupee amount paid per overtime hour regardless of base salary.'}
            </p>
          </div>

          {/* Live Sample Calculation Preview */}
          <div className="rounded-lg border border-border bg-muted/40 p-3.5 space-y-2">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
              <Calculator size={14} className="text-primary" />
              Live Example Preview
            </div>
            <p className="text-[11px] text-muted-foreground">
              ₹15,000/month employee · 30-day month · 22 Present, 3 Absent, 4 OT hrs
            </p>
            <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-xs pt-1 border-t border-border/60">
              <div className="text-muted-foreground">Daily Rate:</div>
              <div className="text-right font-medium">₹{preview.dailyRate.toLocaleString('en-IN')}/day</div>

              <div className="text-muted-foreground">OT Hourly Rate:</div>
              <div className="text-right font-medium">₹{preview.otHourlyRate.toLocaleString('en-IN')}/hr</div>

              <div className="text-muted-foreground">Paid Days ({preview.sanctionedUsed > 0 ? `incl. ${preview.sanctionedUsed} paid leave` : 'no paid leave'}):</div>
              <div className="text-right font-medium">{preview.paidDays} days</div>

              <div className="text-muted-foreground">Base + OT Earned:</div>
              <div className="text-right font-medium">
                ₹{preview.baseEarned.toLocaleString('en-IN')} + ₹{preview.otEarned.toLocaleString('en-IN')}
              </div>

              <div className="font-semibold text-foreground pt-1 border-t border-border/60">Estimated Total Earned:</div>
              <div className="text-right font-bold text-primary pt-1 border-t border-border/60">
                ₹{preview.totalEarned.toLocaleString('en-IN')}
              </div>
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" disabled={saving} onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? 'Saving…' : 'Save Settings'}
            </Button>
          </div>
        </form>
      )}
    </Modal>
  );
}
