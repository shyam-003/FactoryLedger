import { Input, Label } from './ui/Input';
import { formatINR, isValidDecimalInput, isValidSignedDecimalInput } from '../utils/amount';
import {
  calcDefaultTaxAmount,
  computeTaxPreview,
  DEFAULT_CGST_RATE,
  DEFAULT_IGST_RATE,
  DEFAULT_SGST_RATE
} from '../utils/tax';

const GST_MODES = [
  { value: 'CGST_SGST', label: 'CGST + SGST' },
  { value: 'IGST', label: 'IGST' },
  { value: 'NONE', label: 'No GST' }
];

export default function TaxBreakdownFields({ form, setForm, idPrefix = '' }) {
  const preview = computeTaxPreview(form);
  const pid = (name) => (idPrefix ? `${idPrefix}_${name}` : name);
  const gstMode = form.gst_mode || 'CGST_SGST';
  const gstOnTransport = Boolean(form.gst_on_transport);

  const recalcAutoTaxes = (next, mode = gstMode) => {
    const tr = next.transport_amount;
    const onTr = Boolean(next.gst_on_transport);
    if (mode === 'CGST_SGST') {
      if (!next.cgst_manual) next.cgst_amount = calcDefaultTaxAmount(next.taxable_amount, DEFAULT_CGST_RATE, tr, onTr);
      if (!next.sgst_manual) next.sgst_amount = calcDefaultTaxAmount(next.taxable_amount, DEFAULT_SGST_RATE, tr, onTr);
    } else if (mode === 'IGST') {
      if (!next.igst_manual) next.igst_amount = calcDefaultTaxAmount(next.taxable_amount, DEFAULT_IGST_RATE, tr, onTr);
    }
    return next;
  };

  const handleTaxableChange = (value) => {
    if (!isValidDecimalInput(value)) return;
    setForm(recalcAutoTaxes({ ...form, taxable_amount: value }));
  };

  const handleTransportChange = (value) => {
    if (!isValidDecimalInput(value)) return;
    const next = { ...form, transport_amount: value };
    setForm(gstOnTransport ? recalcAutoTaxes(next) : next);
  };

  const handleGstOnTransportChange = (checked) => {
    setForm(recalcAutoTaxes({ ...form, gst_on_transport: checked }));
  };

  const handleModeChange = (nextMode) => {
    if (nextMode === 'CGST_SGST') {
      setForm({
        ...form,
        gst_mode: 'CGST_SGST',
        cgst_amount: calcDefaultTaxAmount(form.taxable_amount, DEFAULT_CGST_RATE, form.transport_amount, gstOnTransport),
        sgst_amount: calcDefaultTaxAmount(form.taxable_amount, DEFAULT_SGST_RATE, form.transport_amount, gstOnTransport),
        igst_amount: '0',
        cgst_manual: false,
        sgst_manual: false,
        igst_manual: false
      });
    } else if (nextMode === 'IGST') {
      setForm({
        ...form,
        gst_mode: 'IGST',
        cgst_amount: '0',
        sgst_amount: '0',
        igst_amount: calcDefaultTaxAmount(form.taxable_amount, DEFAULT_IGST_RATE, form.transport_amount, gstOnTransport),
        cgst_manual: false,
        sgst_manual: false,
        igst_manual: false
      });
    } else {
      setForm({
        ...form,
        gst_mode: 'NONE',
        cgst_amount: '0',
        sgst_amount: '0',
        igst_amount: '0',
        cgst_manual: false,
        sgst_manual: false,
        igst_manual: false
      });
    }
  };

  const formattedRoundOff = preview.round_off > 0
    ? `+${formatINR(preview.round_off)}`
    : preview.round_off < 0
      ? `-${formatINR(Math.abs(preview.round_off))}`
      : formatINR(0);

  return (
    <div className="space-y-3 rounded-lg border border-border bg-muted/20 p-3.5">
      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1.5">
          <Label htmlFor={pid('taxable_amount')}>Taxable Amount (₹) *</Label>
          <Input
            id={pid('taxable_amount')}
            type="number"
            step="0.01"
            min="0.01"
            required
            placeholder="0.00"
            value={form.taxable_amount}
            onChange={e => handleTaxableChange(e.target.value)}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor={pid('transport_amount')}>Transport (₹)</Label>
          <Input
            id={pid('transport_amount')}
            type="number"
            step="0.01"
            min="0"
            placeholder="0.00"
            value={form.transport_amount}
            onChange={e => handleTransportChange(e.target.value)}
          />
        </div>
      </div>

      {/* GST Type Selector */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <Label className="text-xs text-muted-foreground">GST</Label>
          {gstMode !== 'NONE' && (
            <label className="flex items-center gap-1.5 text-xs text-muted-foreground cursor-pointer select-none">
              <input
                type="checkbox"
                className="accent-primary h-3.5 w-3.5"
                checked={gstOnTransport}
                onChange={e => handleGstOnTransportChange(e.target.checked)}
              />
              Apply GST on transport
            </label>
          )}
        </div>
        <div className="grid grid-cols-3 gap-2">
          {GST_MODES.map(option => (
            <button
              key={option.value}
              type="button"
              onClick={() => handleModeChange(option.value)}
              className={`h-8 rounded-md border text-xs font-medium transition-colors ${
                gstMode === option.value
                  ? 'border-primary bg-primary/10 text-primary'
                  : 'border-border bg-card text-muted-foreground hover:bg-muted'
              }`}
            >
              {option.label}
            </button>
          ))}
        </div>
      </div>

      {/* Tax Value Inputs (auto-filled at 9%/9% or 18%, editable in ₹) */}
      {gstMode === 'CGST_SGST' && (
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1">
            <div className="flex items-center justify-between gap-1">
              <Label htmlFor={pid('cgst_amount')} className="text-xs">CGST (₹)</Label>
              <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <span>{preview.taxBase > 0 ? `${preview.cgst_rate}%` : `${DEFAULT_CGST_RATE}%`}</span>
                {form.cgst_manual && preview.taxBase > 0 && (
                  <button
                    type="button"
                    className="text-[11px] text-primary hover:underline"
                    onClick={() => setForm({
                      ...form,
                      cgst_amount: calcDefaultTaxAmount(form.taxable_amount, DEFAULT_CGST_RATE, form.transport_amount, gstOnTransport),
                      cgst_manual: false
                    })}
                  >
                    Reset 9%
                  </button>
                )}
              </div>
            </div>
            <Input
              id={pid('cgst_amount')}
              type="number"
              step="0.01"
              min="0"
              placeholder="0.00"
              value={form.cgst_amount}
              onChange={e => isValidDecimalInput(e.target.value) && setForm({
                ...form,
                cgst_amount: e.target.value,
                cgst_manual: true
              })}
            />
          </div>
          <div className="space-y-1">
            <div className="flex items-center justify-between gap-1">
              <Label htmlFor={pid('sgst_amount')} className="text-xs">SGST (₹)</Label>
              <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <span>{preview.taxBase > 0 ? `${preview.sgst_rate}%` : `${DEFAULT_SGST_RATE}%`}</span>
                {form.sgst_manual && preview.taxBase > 0 && (
                  <button
                    type="button"
                    className="text-[11px] text-primary hover:underline"
                    onClick={() => setForm({
                      ...form,
                      sgst_amount: calcDefaultTaxAmount(form.taxable_amount, DEFAULT_SGST_RATE, form.transport_amount, gstOnTransport),
                      sgst_manual: false
                    })}
                  >
                    Reset 9%
                  </button>
                )}
              </div>
            </div>
            <Input
              id={pid('sgst_amount')}
              type="number"
              step="0.01"
              min="0"
              placeholder="0.00"
              value={form.sgst_amount}
              onChange={e => isValidDecimalInput(e.target.value) && setForm({
                ...form,
                sgst_amount: e.target.value,
                sgst_manual: true
              })}
            />
          </div>
        </div>
      )}

      {gstMode === 'IGST' && (
        <div className="space-y-1">
          <div className="flex items-center justify-between gap-1">
            <Label htmlFor={pid('igst_amount')} className="text-xs">IGST (₹)</Label>
            <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <span>{preview.taxBase > 0 ? `${preview.igst_rate}%` : `${DEFAULT_IGST_RATE}%`}</span>
              {form.igst_manual && preview.taxBase > 0 && (
                <button
                  type="button"
                  className="text-[11px] text-primary hover:underline"
                  onClick={() => setForm({
                    ...form,
                    igst_amount: calcDefaultTaxAmount(form.taxable_amount, DEFAULT_IGST_RATE, form.transport_amount, gstOnTransport),
                    igst_manual: false
                  })}
                >
                  Reset 18%
                </button>
              )}
            </div>
          </div>
          <Input
            id={pid('igst_amount')}
            type="number"
            step="0.01"
            min="0"
            placeholder="0.00"
            value={form.igst_amount}
            onChange={e => isValidDecimalInput(e.target.value) && setForm({
              ...form,
              igst_amount: e.target.value,
              igst_manual: true
            })}
          />
        </div>
      )}

      {/* Round Off */}
      <div className="flex items-center justify-between gap-3 pt-1">
        <label className="flex items-center gap-2 text-xs font-medium cursor-pointer select-none">
          <input
            type="checkbox"
            className="accent-primary h-3.5 w-3.5"
            checked={Boolean(form.auto_round_off)}
            onChange={e => setForm({
              ...form,
              auto_round_off: e.target.checked,
              round_off: e.target.checked ? String(preview.round_off) : '0'
            })}
          />
          Auto round off to nearest ₹
        </label>
        {form.auto_round_off ? (
          <span className="text-xs font-medium text-muted-foreground">
            Round Off: {formattedRoundOff}
          </span>
        ) : (
          <div className="flex items-center gap-1.5">
            <Label htmlFor={pid('round_off')} className="text-xs text-muted-foreground whitespace-nowrap">Round Off (₹)</Label>
            <Input
              id={pid('round_off')}
              type="text"
              inputMode="decimal"
              className="h-8 w-24 text-right text-xs"
              placeholder="0.00"
              value={form.round_off}
              onChange={e => isValidSignedDecimalInput(e.target.value) && setForm({ ...form, round_off: e.target.value })}
            />
          </div>
        )}
      </div>

      {/* Live Total Summary */}
      <div className="border-t border-border pt-2.5 flex items-center justify-between">
        <div className="text-xs text-muted-foreground">
          <span>Taxable {formatINR(preview.taxable_amount)}</span>
          {(preview.cgst_amount + preview.sgst_amount + preview.igst_amount) > 0 && (
            <span> + GST {formatINR(preview.cgst_amount + preview.sgst_amount + preview.igst_amount)}</span>
          )}
          {preview.transport_amount > 0 && (
            <span> + Transport {formatINR(preview.transport_amount)}</span>
          )}
          {preview.round_off !== 0 && (
            <span> ({formattedRoundOff})</span>
          )}
        </div>
        <div className="text-right shrink-0 ml-2">
          <span className="text-[11px] uppercase tracking-wider text-muted-foreground block">Total Amount</span>
          <span className="text-base font-bold text-foreground">{formatINR(preview.total_amount)}</span>
        </div>
      </div>
    </div>
  );
}
