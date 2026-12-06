export const AMOUNT_EPSILON = 0.001;

const INPUT_TWO_DECIMAL_PATTERN = /^\d*(\.\d{0,2})?$/;
const SIGNED_INPUT_TWO_DECIMAL_PATTERN = /^-?\d*(\.\d{0,2})?$/;
const STRICT_TWO_DECIMAL_PATTERN = /^(?:\d+(?:\.\d{1,2})?|\.\d{1,2})$/;

export function round2(value) {
  const num = Number(value);
  if (!Number.isFinite(num)) return 0;
  const rounded = Math.round(num * 100) / 100;
  return Object.is(rounded, -0) ? 0 : rounded;
}

export function isValidDecimalInput(value) {
  return value === '' || INPUT_TWO_DECIMAL_PATTERN.test(value);
}

export function isValidSignedDecimalInput(value) {
  return value === '' || value === '-' || SIGNED_INPUT_TWO_DECIMAL_PATTERN.test(value);
}

export function hasAtMostTwoDecimals(value) {
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return false;
    return Math.abs(value * 100 - Math.round(value * 100)) < 1e-6;
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return false;
    return STRICT_TWO_DECIMAL_PATTERN.test(trimmed);
  }
  return false;
}

export function formatINR(value) {
  return `₹${round2(value).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
}
