import { format } from 'date-fns';

const ISO_DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/;
const DMY_PATTERN = /^(\d{2})\/(\d{2})\/(\d{4})$/;

/**
 * Safely converts a Date, ISO timestamp, or YYYY-MM-DD string into a local Date.
 * Plain YYYY-MM-DD strings are parsed as local calendar dates to avoid UTC day shifts.
 */
export function toValidDate(value) {
  if (!value) return null;
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value;
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    const match = trimmed.match(ISO_DATE_ONLY);
    if (match) {
      const [, y, m, d] = match.map(Number);
      const local = new Date(y, m - 1, d);
      if (local.getFullYear() === y && local.getMonth() === m - 1 && local.getDate() === d) {
        return local;
      }
      return null;
    }
  }
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

/**
 * Standard app-wide date display: dd/MM/yyyy (e.g. 16/12/2026)
 */
export function formatDate(value, fallback = '—') {
  const date = toValidDate(value);
  if (!date) return fallback;
  return format(date, 'dd/MM/yyyy');
}

/**
 * Standard app-wide timestamp display: dd/MM/yyyy, hh:mm a (e.g. 16/12/2026, 06:15 PM)
 */
export function formatDateTime(value, fallback = '—') {
  const date = toValidDate(value);
  if (!date) return fallback;
  return format(date, 'dd/MM/yyyy, hh:mm a');
}

/**
 * Date with short weekday: dd/MM/yyyy (EEE) (e.g. 16/12/2026 (Wed))
 */
export function formatDateWithDay(value, fallback = '—') {
  const date = toValidDate(value);
  if (!date) return fallback;
  return format(date, 'dd/MM/yyyy (EEE)');
}

/**
 * Full weekday with standard date: EEEE, dd/MM/yyyy (e.g. Wednesday, 16/12/2026)
 */
export function formatDayAndDate(value, fallback = '—') {
  const date = toValidDate(value);
  if (!date) return fallback;
  return format(date, 'EEEE, dd/MM/yyyy');
}

/**
 * Converts YYYY-MM-DD (native HTML date value) -> dd/MM/yyyy for display inside inputs.
 */
export function isoToDmy(isoValue) {
  if (!isoValue || typeof isoValue !== 'string') return '';
  const match = isoValue.trim().match(ISO_DATE_ONLY);
  if (!match) return '';
  const [, y, m, d] = match;
  return `${d}/${m}/${y}`;
}

/**
 * Parses dd/MM/yyyy -> YYYY-MM-DD (returns null if incomplete or invalid calendar date).
 */
export function dmyToIso(dmyValue) {
  if (!dmyValue || typeof dmyValue !== 'string') return null;
  const match = dmyValue.trim().match(DMY_PATTERN);
  if (!match) return null;
  const [, ddStr, mmStr, yyyyStr] = match;
  const d = Number(ddStr);
  const m = Number(mmStr);
  const y = Number(yyyyStr);
  if (y < 1900 || y > 2100 || m < 1 || m > 12 || d < 1 || d > 31) return null;

  const check = new Date(y, m - 1, d);
  if (check.getFullYear() !== y || check.getMonth() !== m - 1 || check.getDate() !== d) {
    return null;
  }
  return `${yyyyStr}-${mmStr}-${ddStr}`;
}
