const AMOUNT_EPSILON = 0.001;
const TWO_DECIMAL_PATTERN = /^-?(?:\d+(?:\.\d{1,2})?|\.\d{1,2})$/;

function round2(value) {
  const num = Number(value);
  if (!Number.isFinite(num)) return 0;
  const rounded = Math.round(num * 100) / 100;
  return Object.is(rounded, -0) ? 0 : rounded;
}

function hasAtMostTwoDecimals(value) {
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return false;
    return Math.abs(value * 100 - Math.round(value * 100)) < 1e-6;
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return false;
    return TWO_DECIMAL_PATTERN.test(trimmed);
  }
  return false;
}

/**
 * Parses and validates a monetary amount with up to 2 decimal places.
 *
 * @param {string|number} rawValue
 * @param {object} [options]
 * @param {boolean} [options.allowZero=false]
 * @param {string} [options.fieldName='Amount']
 * @returns {{ value?: number, error?: string }}
 */
function parseAmount(rawValue, { allowZero = false, fieldName = 'Amount' } = {}) {
  if (rawValue === undefined || rawValue === null || (typeof rawValue === 'string' && rawValue.trim() === '')) {
    return {
      error: allowZero
        ? `${fieldName} must be zero or greater`
        : `${fieldName} must be greater than zero`
    };
  }

  const num = typeof rawValue === 'number' ? rawValue : Number(String(rawValue).trim());
  if (!Number.isFinite(num)) {
    return {
      error: allowZero
        ? `${fieldName} must be zero or greater`
        : `${fieldName} must be greater than zero`
    };
  }

  if (!hasAtMostTwoDecimals(rawValue)) {
    return { error: `${fieldName} can have at most 2 decimal places` };
  }

  const rounded = round2(num);
  if (allowZero ? rounded < 0 : rounded <= 0) {
    return {
      error: allowZero
        ? `${fieldName} must be zero or greater`
        : `${fieldName} must be greater than zero`
    };
  }

  return { value: rounded };
}

module.exports = {
  AMOUNT_EPSILON,
  round2,
  hasAtMostTwoDecimals,
  parseAmount
};
