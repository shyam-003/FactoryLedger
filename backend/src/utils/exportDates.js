/**
 * Calendar-date helpers for Excel exports.
 *
 * Dates are stored as timestamps, but a statement cell is a plain calendar
 * day. ExcelJS derives that day from the Date's UTC components, while the
 * web app formats the same timestamp in the viewer's local timezone — so any
 * timestamp late enough in the UTC day renders one day earlier in the Excel
 * file than on screen. The frontend sends its IANA timezone (`tz` query
 * param) with every export request; these helpers pin each exported date to
 * the calendar day the user actually sees in the app.
 */

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const DEFAULT_EXPORT_TIMEZONE = 'Asia/Kolkata';

// Year/month/day of `value` in `timeZone`; defaults to Asia/Kolkata when omitted
// so India-time date boundaries always render exact Indian calendar dates.
function calendarParts(value, timeZone) {
  if (typeof value === 'string') {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
    if (match) {
      return { year: Number(match[1]), month: Number(match[2]), day: Number(match[3]) };
    }
  }
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return null;

  const effectiveTz = (typeof timeZone === 'string' && timeZone.trim()) ? timeZone.trim() : DEFAULT_EXPORT_TIMEZONE;
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: effectiveTz,
      year: 'numeric',
      month: 'numeric',
      day: 'numeric'
    }).formatToParts(date);
    const get = (type) => Number(parts.find(p => p.type === type)?.value);
    return { year: get('year'), month: get('month'), day: get('day') };
  } catch {
    // Unknown timezone name — fall back to Asia/Kolkata
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: DEFAULT_EXPORT_TIMEZONE,
      year: 'numeric',
      month: 'numeric',
      day: 'numeric'
    }).formatToParts(date);
    const get = (type) => Number(parts.find(p => p.type === type)?.value);
    return { year: get('year'), month: get('month'), day: get('day') };
  }
}

// Date at UTC midnight of the calendar day `value` falls on in `timeZone` —
// what an Excel date cell needs in order to display that day.
function toExcelDate(value, timeZone) {
  const parts = calendarParts(value, timeZone);
  if (!parts) return value;
  return new Date(Date.UTC(parts.year, parts.month - 1, parts.day));
}

// "dd/mm/yyyy" string of the calendar day in `timeZone`.
function formatExcelDate(value, timeZone) {
  const parts = calendarParts(value, timeZone);
  if (!parts) return '—';
  return `${String(parts.day).padStart(2, '0')}/${String(parts.month).padStart(2, '0')}/${parts.year}`;
}

// "dd/mm/yyyy, hh:mm AM/PM" in `timeZone` (server-local when absent) —
// used for the "Generated On" stamps.
function formatExcelDateTime(value, timeZone) {
  const date = value instanceof Date ? value : new Date(value);
  const options = {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true
  };
  let parts;
  try {
    parts = new Intl.DateTimeFormat('en-GB', {
      ...(typeof timeZone === 'string' && timeZone ? { timeZone } : {}),
      ...options
    }).formatToParts(date);
  } catch {
    parts = new Intl.DateTimeFormat('en-GB', options).formatToParts(date);
  }
  const get = (type) => parts.find(p => p.type === type)?.value || '';
  return `${get('day')}/${get('month')}/${get('year')}, ${get('hour')}:${get('minute')} ${get('dayPeriod').toUpperCase()}`;
}

// Format period label as exact selected dates: "01/04/2026 – 31/03/2027",
// a single date "24/12/2026" for one-day ranges, or "All Time".
function buildPeriodLabel(period, startDate, endDate, timeZone) {
  if (period === 'all' && !startDate && !endDate) {
    return 'All Time';
  }
  const effectiveTz = (typeof timeZone === 'string' && timeZone.trim()) ? timeZone.trim() : DEFAULT_EXPORT_TIMEZONE;
  if (startDate && endDate) {
    const s = formatExcelDate(startDate, effectiveTz);
    const e = formatExcelDate(endDate, effectiveTz);
    if (s === e) return s;
    return `${s} – ${e}`;
  }
  if (startDate) {
    return `From ${formatExcelDate(startDate, effectiveTz)}`;
  }
  if (endDate) {
    return `Up to ${formatExcelDate(endDate, effectiveTz)}`;
  }
  return 'All Time';
}

module.exports = { toExcelDate, formatExcelDate, formatExcelDateTime, buildPeriodLabel };

