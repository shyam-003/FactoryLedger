import { format } from 'date-fns';

const ISO_DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/;
const ISO_DATETIME_PREFIX = /^(\d{4})-(\d{2})-(\d{2})T/;
const DMY_PATTERN = /^(\d{2})\/(\d{2})\/(\d{4})$/;
const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000; // UTC+05:30 (Asia/Kolkata, no DST)

function pad2(n) {
  return String(n).padStart(2, '0');
}

export function isValidCalendarDate(year, month, day) {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return false;
  if (year < 1900 || year > 2200 || month < 1 || month > 12 || day < 1 || day > 31) return false;
  const check = new Date(Date.UTC(year, month - 1, day));
  return check.getUTCFullYear() === year && check.getUTCMonth() === month - 1 && check.getUTCDate() === day;
}

/**
 * Returns today's calendar date as YYYY-MM-DD in India time (Asia/Kolkata).
 */
export function getIndiaTodayIso(referenceDate = new Date()) {
  const now = referenceDate instanceof Date ? referenceDate : new Date(referenceDate);
  const shifted = new Date(now.getTime() + IST_OFFSET_MS);
  return `${shifted.getUTCFullYear()}-${pad2(shifted.getUTCMonth() + 1)}-${pad2(shifted.getUTCDate())}`;
}

/**
 * Returns current month as YYYY-MM in India time (Asia/Kolkata).
 */
export function getIndiaCurrentMonthIso(referenceDate = new Date()) {
  return getIndiaTodayIso(referenceDate).slice(0, 7);
}

/**
 * Validates a YYYY-MM-DD date string strictly (rejecting impossible calendar dates like 2026-02-31
 * and, unless allowFuture is true, dates after today in India). Returns '' when valid or an error string.
 */
export function validateDateIso(isoValue, { label = 'Date', allowFuture = false, referenceDate = new Date() } = {}) {
  const trimmed = String(isoValue || '').trim();
  if (!trimmed) return `${label} is required.`;
  const match = ISO_DATE_ONLY.exec(trimmed);
  if (!match) return `Invalid ${label.toLowerCase()} "${trimmed}". Please enter a valid date (dd/mm/yyyy).`;
  const [, y, m, d] = match.map(Number);
  if (!isValidCalendarDate(y, m, d)) {
    return `Invalid ${label.toLowerCase()} "${pad2(d)}/${pad2(m)}/${y}". Please enter a valid calendar date.`;
  }
  const todayIso = getIndiaTodayIso(referenceDate);
  if (!allowFuture && trimmed > todayIso) {
    return `${label} (${pad2(d)}/${pad2(m)}/${y}) cannot be after today (${isoToDmy(todayIso)}).`;
  }
  return '';
}

/**
 * Safely converts a Date, ISO timestamp, or YYYY-MM-DD string into a local Date.
 * Plain YYYY-MM-DD strings are parsed as local calendar dates to avoid UTC day shifts.
 * Rejects impossible calendar dates (e.g. 2026-02-31) instead of silently rolling them over.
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
      if (!isValidCalendarDate(y, m, d)) return null;
      return new Date(y, m - 1, d);
    }
    const isoPrefix = trimmed.match(ISO_DATETIME_PREFIX);
    if (isoPrefix) {
      const [, y, m, d] = isoPrefix.map(Number);
      if (!isValidCalendarDate(y, m, d)) return null;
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
  if (!isValidCalendarDate(y, m, d)) return null;
  return `${yyyyStr}-${mmStr}-${ddStr}`;
}
