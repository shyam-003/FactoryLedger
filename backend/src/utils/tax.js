const { hasAtMostTwoDecimals, parseAmount, round2 } = require('./amount');

function isProvided(value) {
  return value !== undefined && value !== null && !(typeof value === 'string' && value.trim() === '');
}

function parseOptionalRate(rawValue, fieldName) {
  if (!isProvided(rawValue)) return { value: 0 };
  const result = parseAmount(rawValue, { allowZero: true, fieldName });
  if (result.error) return result;
  if (result.value > 100) {
    return { error: `${fieldName} cannot exceed 100%` };
  }
  return result;
}

function parseOptionalNonNegative(rawValue, fieldName) {
  if (!isProvided(rawValue)) return { value: 0 };
  return parseAmount(rawValue, { allowZero: true, fieldName });
}

function parseOptionalSignedAmount(rawValue, fieldName) {
  if (!isProvided(rawValue)) return { value: 0 };
  const num = typeof rawValue === 'number' ? rawValue : Number(String(rawValue).trim());
  if (!Number.isFinite(num)) {
    return { error: `${fieldName} must be a valid number` };
  }
  if (!hasAtMostTwoDecimals(rawValue)) {
    return { error: `${fieldName} can have at most 2 decimal places` };
  }
  return { value: round2(num) };
}

/**
 * Computes and validates GST, transport, round-off, and grand total for a Sale or Purchase.
 *
 * Formula:
 *   total_amount = taxable_amount + cgst_amount + sgst_amount + igst_amount + transport_amount + round_off
 *
 * Transport is added after GST (not taxed).
 * Supports legacy payloads that only send `total_amount` without `taxable_amount`.
 */
function calculateTaxBreakdown(input = {}) {
  const hasTaxable = isProvided(input.taxable_amount);
  const hasAnyTaxField =
    hasTaxable ||
    isProvided(input.cgst_rate) ||
    isProvided(input.cgst_amount) ||
    isProvided(input.sgst_rate) ||
    isProvided(input.sgst_amount) ||
    isProvided(input.igst_rate) ||
    isProvided(input.igst_amount) ||
    isProvided(input.transport_amount) ||
    isProvided(input.round_off) ||
    input.auto_round_off === true;

  // Backwards compatibility: payload only provides total_amount
  if (!hasAnyTaxField) {
    const totalResult = parseAmount(input.total_amount, { fieldName: 'Total amount' });
    if (totalResult.error) return { error: totalResult.error };
    return {
      value: {
        taxable_amount: totalResult.value,
        cgst_rate: 0,
        cgst_amount: 0,
        sgst_rate: 0,
        sgst_amount: 0,
        igst_rate: 0,
        igst_amount: 0,
        transport_amount: 0,
        round_off: 0,
        total_amount: totalResult.value
      }
    };
  }

  const taxableResult = parseAmount(input.taxable_amount, { fieldName: 'Taxable amount' });
  if (taxableResult.error) return { error: taxableResult.error };
  const taxable_amount = taxableResult.value;

  const cgstRateResult = parseOptionalRate(input.cgst_rate, 'CGST rate');
  if (cgstRateResult.error) return { error: cgstRateResult.error };
  const sgstRateResult = parseOptionalRate(input.sgst_rate, 'SGST rate');
  if (sgstRateResult.error) return { error: sgstRateResult.error };
  const igstRateResult = parseOptionalRate(input.igst_rate, 'IGST rate');
  if (igstRateResult.error) return { error: igstRateResult.error };

  const cgst_rate = cgstRateResult.value;
  const sgst_rate = sgstRateResult.value;
  const igst_rate = igstRateResult.value;

  const transportResult = parseOptionalNonNegative(input.transport_amount, 'Transport amount');
  if (transportResult.error) return { error: transportResult.error };
  const transport_amount = transportResult.value;

  const gstOnTransport = input.gst_on_transport === true || input.gst_on_transport === 'true';
  const taxBase = gstOnTransport ? round2(taxable_amount + transport_amount) : taxable_amount;

  let cgst_amount;
  if (isProvided(input.cgst_amount)) {
    const r = parseOptionalNonNegative(input.cgst_amount, 'CGST amount');
    if (r.error) return { error: r.error };
    cgst_amount = r.value;
  } else {
    cgst_amount = round2((taxBase * cgst_rate) / 100);
  }

  let sgst_amount;
  if (isProvided(input.sgst_amount)) {
    const r = parseOptionalNonNegative(input.sgst_amount, 'SGST amount');
    if (r.error) return { error: r.error };
    sgst_amount = r.value;
  } else {
    sgst_amount = round2((taxBase * sgst_rate) / 100);
  }

  let igst_amount;
  if (isProvided(input.igst_amount)) {
    const r = parseOptionalNonNegative(input.igst_amount, 'IGST amount');
    if (r.error) return { error: r.error };
    igst_amount = r.value;
  } else {
    igst_amount = round2((taxBase * igst_rate) / 100);
  }

  const hasIntraStateTax = cgst_rate > 0 || sgst_rate > 0 || cgst_amount > 0 || sgst_amount > 0;
  const hasInterStateTax = igst_rate > 0 || igst_amount > 0;
  if (hasIntraStateTax && hasInterStateTax) {
    return { error: 'Cannot apply both CGST/SGST and IGST on the same entry' };
  }

  const preRoundTotal = round2(
    taxable_amount + cgst_amount + sgst_amount + igst_amount + transport_amount
  );

  let round_off = 0;
  if (input.auto_round_off === true || input.auto_round_off === 'true') {
    round_off = round2(Math.round(preRoundTotal) - preRoundTotal);
  } else if (isProvided(input.round_off)) {
    const roundOffResult = parseOptionalSignedAmount(input.round_off, 'Round off');
    if (roundOffResult.error) return { error: roundOffResult.error };
    round_off = roundOffResult.value;
  }

  const total_amount = round2(preRoundTotal + round_off);
  if (total_amount <= 0) {
    return { error: 'Total amount must be greater than zero' };
  }

  return {
    value: {
      taxable_amount,
      cgst_rate,
      cgst_amount,
      sgst_rate,
      sgst_amount,
      igst_rate,
      igst_amount,
      transport_amount,
      round_off,
      total_amount
    }
  };
}

module.exports = {
  calculateTaxBreakdown
};
