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

// Year/month/day of `value` in `timeZone`; falls back to UTC when the
// timezone is missing or not a valid IANA name (matches the old behaviour,
// where ExcelJS rendered the UTC day).
function calendarParts(value, timeZone) {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return null;

  if (typeof timeZone === 'string' && timeZone) {
    try {
      const parts = new Intl.DateTimeFormat('en-US', {
        timeZone,
        year: 'numeric',
        month: 'numeric',
        day: 'numeric'
      }).formatToParts(date);
      const get = (type) => Number(parts.find(p => p.type === type)?.value);
      return { year: get('year'), month: get('month'), day: get('day') };
    } catch {
      // Unknown timezone name — fall through to UTC
    }
  }

  return { year: date.getUTCFullYear(), month: date.getUTCMonth() + 1, day: date.getUTCDate() };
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

// Format period label like "23 Jul 2026 – 17 Aug 2026" or "All Time"
function buildPeriodLabel(period, startDate, endDate, timeZone) {
  if (period === 'all' && !startDate && !endDate) {
    return 'All Time';
  }
  if (startDate && endDate) {
    const s = formatExcelDate(startDate, timeZone);
    const e = formatExcelDate(endDate, timeZone);
    if (s === e) return s;
    return `${s} – ${e}`;
  }
  if (startDate) {
    return `From ${formatExcelDate(startDate, timeZone)}`;
  }
  if (endDate) {
    return `Up to ${formatExcelDate(endDate, timeZone)}`;
  }
  return 'All Time';
}

module.exports = { toExcelDate, formatExcelDate, formatExcelDateTime, buildPeriodLabel };

