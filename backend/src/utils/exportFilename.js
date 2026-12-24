const { getIstCalendarParts } = require('./dateFilter');

const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

function sanitizeForFilename(value) {
  return String(value || '')
    .replace(/[^a-zA-Z0-9\s_-]/g, '')
    .trim()
    .replace(/[\s]+/g, '-')
    .replace(/-+/g, '-');
}

function parseDateValue(value) {
  if (!value) return null;
  if (value._dateOnly) return value;
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value;
  }
  const str = String(value).trim();
  const isoDateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(str);
  if (isoDateOnly) {
    const [, y, m, d] = isoDateOnly;
    return { year: Number(y), month: Number(m), day: Number(d), _dateOnly: true };
  }
  const parsed = new Date(str);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

/**
 * Formats a Date as DD-MMMM-YYYY in Asia/Kolkata (e.g. "01-April-2026").
 */
function formatFullFilenameDate(value) {
  const parsed = parseDateValue(value);
  if (!parsed) return '';
  const parts = parsed._dateOnly ? parsed : getIstCalendarParts(parsed);
  const dd = String(parts.day).padStart(2, '0');
  const monthName = MONTH_NAMES[parts.month - 1];
  return `${dd}-${monthName}-${parts.year}`;
}

/**
 * Formats a YYYY-MM month string as MMMM-YYYY (e.g. "2026-12" -> "December-2026").
 */
function formatMonthYearTag(monthKey) {
  const match = /^(\d{4})-(\d{2})$/.exec(String(monthKey || '').trim());
  if (!match) return sanitizeForFilename(monthKey);
  const year = Number(match[1]);
  const monthIdx = Number(match[2]) - 1;
  if (monthIdx < 0 || monthIdx > 11) return sanitizeForFilename(monthKey);
  return `${MONTH_NAMES[monthIdx]}-${year}`;
}

function formatDateRangeSegment({ startDate, endDate, fallbackDates = [] }) {
  let s = parseDateValue(startDate);
  let e = parseDateValue(endDate);

  if (!s && !e && Array.isArray(fallbackDates) && fallbackDates.length > 0) {
    const valid = fallbackDates
      .map((val) => {
        const parsed = parseDateValue(val);
        if (!parsed) return null;
        const sortMs = parsed._dateOnly
          ? Date.UTC(parsed.year, parsed.month - 1, parsed.day)
          : parsed.getTime();
        return { parsed, sortMs };
      })
      .filter(Boolean);
    if (valid.length > 0) {
      valid.sort((a, b) => a.sortMs - b.sortMs);
      s = valid[0].parsed;
      e = valid[valid.length - 1].parsed;
    }
  }

  const sStr = s ? formatFullFilenameDate(s) : '';
  const eStr = e ? formatFullFilenameDate(e) : '';

  if (sStr && eStr) {
    return sStr === eStr ? sStr : `${sStr}_to_${eStr}`;
  }
  if (sStr) return `From_${sStr}`;
  if (eStr) return `Upto_${eStr}`;
  return 'All-Time';
}

/**
 * Builds consistent report export filenames matching PDF print naming:
 *   Sales-Report_01-April-2026_to_11-December-2026.xlsx
 *   Purchase-Report_01-April-2026_to_11-December-2026.xlsx
 *   Customer-Statement_ABS-Steels_01-April-2026_to_11-December-2026.xlsx
 *   Vendor-Statement_ABS-Steels_01-April-2026_to_11-December-2026.xlsx
 *   Employee-Payroll_Ramesh-Kumar_01-April-2026_to_11-December-2026.xlsx
 *   Bank-Book_01-April-2026_to_11-December-2026.xlsx
 *   Master-Ledger_01-April-2026_to_11-December-2026.xlsx
 *   GST-Report_December-2026.xlsx
 */
function buildReportFilename({
  reportName,
  partyName = '',
  startDate = null,
  endDate = null,
  month = null,
  fallbackDates = [],
  extension = 'xlsx',
}) {
  const parts = [sanitizeForFilename(reportName) || 'Report'];

  const safeParty = sanitizeForFilename(partyName);
  if (safeParty) parts.push(safeParty);

  if (month) {
    parts.push(formatMonthYearTag(month));
  } else {
    parts.push(formatDateRangeSegment({ startDate, endDate, fallbackDates }));
  }

  const base = parts.filter(Boolean).join('_');
  if (!extension) return base;
  const cleanExt = extension.startsWith('.') ? extension : `.${extension}`;
  return `${base}${cleanExt}`;
}

/**
 * Backward-compatible helper retained for any legacy callers.
 */
function buildExportFilename(companyName, label) {
  return buildReportFilename({
    reportName: label || companyName || 'Statement',
    startDate: new Date(),
    endDate: new Date(),
    extension: 'xlsx',
  });
}

module.exports = {
  buildExportFilename,
  buildReportFilename,
  sanitizeForFilename,
  formatFullFilenameDate,
  formatMonthYearTag,
};
