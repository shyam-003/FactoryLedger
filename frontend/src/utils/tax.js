import { round2 } from './amount';

export const DEFAULT_CGST_RATE = 9;
export const DEFAULT_SGST_RATE = 9;
export const DEFAULT_IGST_RATE = 18;

export const DEFAULT_TAX_FIELDS = {
  taxable_amount: '',
  gst_mode: 'CGST_SGST', // 'CGST_SGST' | 'IGST' | 'NONE'
  gst_on_transport: false,
  cgst_amount: '',
  sgst_amount: '',
  igst_amount: '',
  cgst_manual: false,
  sgst_manual: false,
  igst_manual: false,
  transport_amount: '0',
  auto_round_off: true,
  round_off: '0'
};

export function getTaxBase(taxableStr, transportStr, gstOnTransport) {
  const taxable = parseFloat(taxableStr);
  if (!Number.isFinite(taxable) || taxable <= 0) return 0;
  const transport = gstOnTransport ? (parseFloat(transportStr) || 0) : 0;
  return round2(taxable + (transport > 0 ? transport : 0));
}

export function calcDefaultTaxAmount(taxableStr, rate, transportStr = '0', gstOnTransport = false) {
  const base = getTaxBase(taxableStr, transportStr, gstOnTransport);
  if (base <= 0) return '';
  return String(round2((base * rate) / 100));
}

export function extractTaxFieldsFromRecord(record) {
  const taxable = record.taxable_amount || record.total_amount || 0;
  const cgstAmount = round2(record.cgst_amount || 0);
  const sgstAmount = round2(record.sgst_amount || 0);
  const igstAmount = round2(record.igst_amount || 0);
  const transportAmount = round2(record.transport_amount || 0);
  const roundOff = round2(record.round_off || 0);

  let gst_mode = 'NONE';
  if (igstAmount > 0 || (record.igst_rate || 0) > 0) {
    gst_mode = 'IGST';
  } else if (cgstAmount > 0 || sgstAmount > 0 || (record.cgst_rate || 0) > 0 || (record.sgst_rate || 0) > 0) {
    gst_mode = 'CGST_SGST';
  }

  const baseWithTransport = round2(taxable + transportAmount);
  let gst_on_transport = false;
  if (transportAmount > 0 && taxable > 0) {
    if (gst_mode === 'CGST_SGST') {
      const expectedWithTr = round2((baseWithTransport * DEFAULT_CGST_RATE) / 100);
      const expectedWithoutTr = round2((taxable * DEFAULT_CGST_RATE) / 100);
      if (Math.abs(cgstAmount - expectedWithTr) <= 0.001 && Math.abs(cgstAmount - expectedWithoutTr) > 0.001) {
        gst_on_transport = true;
      }
    } else if (gst_mode === 'IGST') {
      const expectedWithTr = round2((baseWithTransport * DEFAULT_IGST_RATE) / 100);
      const expectedWithoutTr = round2((taxable * DEFAULT_IGST_RATE) / 100);
      if (Math.abs(igstAmount - expectedWithTr) <= 0.001 && Math.abs(igstAmount - expectedWithoutTr) > 0.001) {
        gst_on_transport = true;
      }
    }
  }

  const effectiveBase = gst_on_transport ? baseWithTransport : taxable;
  const defaultCgst = round2((effectiveBase * DEFAULT_CGST_RATE) / 100);
  const defaultSgst = round2((effectiveBase * DEFAULT_SGST_RATE) / 100);
  const defaultIgst = round2((effectiveBase * DEFAULT_IGST_RATE) / 100);

  const preRound = round2(taxable + cgstAmount + sgstAmount + igstAmount + transportAmount);
  const expectedAutoRound = round2(Math.round(preRound) - preRound);
  const auto_round_off = roundOff !== 0 && Math.abs(expectedAutoRound - roundOff) < 0.001;

  return {
    taxable_amount: taxable ? String(taxable) : '',
    gst_mode,
    gst_on_transport,
    cgst_amount: gst_mode === 'CGST_SGST' ? String(cgstAmount) : '0',
    sgst_amount: gst_mode === 'CGST_SGST' ? String(sgstAmount) : '0',
    igst_amount: gst_mode === 'IGST' ? String(igstAmount) : '0',
    cgst_manual: gst_mode === 'CGST_SGST' && Math.abs(cgstAmount - defaultCgst) > 0.001,
    sgst_manual: gst_mode === 'CGST_SGST' && Math.abs(sgstAmount - defaultSgst) > 0.001,
    igst_manual: gst_mode === 'IGST' && Math.abs(igstAmount - defaultIgst) > 0.001,
    transport_amount: String(transportAmount),
    auto_round_off,
    round_off: String(roundOff)
  };
}

export function computeTaxPreview(form) {
  const taxable_amount = round2(parseFloat(form.taxable_amount) || 0);
  const gstMode = form.gst_mode || 'CGST_SGST';
  const transport_amount = round2(parseFloat(form.transport_amount) || 0);
  const taxBase = form.gst_on_transport ? round2(taxable_amount + transport_amount) : taxable_amount;

  const cgst_amount = gstMode === 'CGST_SGST' ? round2(parseFloat(form.cgst_amount) || 0) : 0;
  const sgst_amount = gstMode === 'CGST_SGST' ? round2(parseFloat(form.sgst_amount) || 0) : 0;
  const igst_amount = gstMode === 'IGST' ? round2(parseFloat(form.igst_amount) || 0) : 0;

  const cgst_rate = taxBase > 0 && cgst_amount > 0 ? round2((cgst_amount / taxBase) * 100) : 0;
  const sgst_rate = taxBase > 0 && sgst_amount > 0 ? round2((sgst_amount / taxBase) * 100) : 0;
  const igst_rate = taxBase > 0 && igst_amount > 0 ? round2((igst_amount / taxBase) * 100) : 0;

  const preRoundTotal = round2(
    taxable_amount + cgst_amount + sgst_amount + igst_amount + transport_amount
  );

  const round_off = form.auto_round_off
    ? round2(Math.round(preRoundTotal) - preRoundTotal)
    : round2(parseFloat(form.round_off) || 0);

  const total_amount = round2(preRoundTotal + round_off);

  return {
    taxable_amount,
    taxBase,
    cgst_rate,
    cgst_amount,
    sgst_rate,
    sgst_amount,
    igst_rate,
    igst_amount,
    transport_amount,
    preRoundTotal,
    round_off,
    total_amount
  };
}

export function buildTaxPayload(form) {
  const preview = computeTaxPreview(form);
  return {
    taxable_amount: form.taxable_amount,
    gst_on_transport: Boolean(form.gst_on_transport),
    cgst_rate: Math.min(100, preview.cgst_rate),
    cgst_amount: preview.cgst_amount,
    sgst_rate: Math.min(100, preview.sgst_rate),
    sgst_amount: preview.sgst_amount,
    igst_rate: Math.min(100, preview.igst_rate),
    igst_amount: preview.igst_amount,
    transport_amount: form.transport_amount || '0',
    auto_round_off: Boolean(form.auto_round_off),
    round_off: form.auto_round_off ? preview.round_off : (form.round_off || '0'),
    total_amount: preview.total_amount
  };
}
