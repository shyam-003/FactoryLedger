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

export function sanitizeFilenameSegment(value) {
  return String(value || '')
    .replace(/[^a-zA-Z0-9\s_-]/g, '')
    .trim()
    .replace(/[\s]+/g, '-')
    .replace(/-+/g, '-');
}

function parseToLocalDate(value) {
  if (!value) return null;
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value;
  }
  const str = String(value).trim();
  const isoDateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(str);
  if (isoDateOnly) {
    const [, y, m, d] = isoDateOnly;
    return new Date(Number(y), Number(m) - 1, Number(d));
  }
  const parsed = new Date(str);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

/**
 * Formats a date as DD-MMMM-YYYY (e.g. "01-April-2026").
 */
export function formatFullFilenameDate(value) {
  const date = parseToLocalDate(value);
  if (!date) return '';
  const dd = String(date.getDate()).padStart(2, '0');
  const monthName = MONTH_NAMES[date.getMonth()];
  const yyyy = date.getFullYear();
  return `${dd}-${monthName}-${yyyy}`;
}

/**
 * Formats a YYYY-MM month key as MMMM-YYYY (e.g. "2026-12" -> "December-2026").
 */
export function formatMonthYearFilename(monthKey) {
  const match = /^(\d{4})-(\d{2})$/.exec(String(monthKey || '').trim());
  if (!match) return sanitizeFilenameSegment(monthKey);
  const year = Number(match[1]);
  const monthIdx = Number(match[2]) - 1;
  if (monthIdx < 0 || monthIdx > 11) return sanitizeFilenameSegment(monthKey);
  return `${MONTH_NAMES[monthIdx]}-${year}`;
}

/**
 * Resolves a quick period preset or custom range into concrete startDate/endDate Date objects,
 * matching backend/src/utils/dateFilter.js (including Indian Financial Year Apr 1 – Mar 31).
 */
export function resolvePeriodDates(period, customRange = null, referenceDate = new Date()) {
  const now = new Date(referenceDate.getTime());

  if (period === 'today') {
    return { startDate: now, endDate: now };
  }
  if (period === 'week') {
    const day = now.getDay();
    const diff = now.getDate() - day + (day === 0 ? -6 : 1);
    const startDate = new Date(now.getFullYear(), now.getMonth(), diff);
    return { startDate, endDate: now };
  }
  if (period === 'month') {
    return {
      startDate: new Date(now.getFullYear(), now.getMonth(), 1),
      endDate: new Date(now.getFullYear(), now.getMonth() + 1, 0),
    };
  }
  if (period === 'quarter') {
    const q = Math.floor(now.getMonth() / 3);
    return {
      startDate: new Date(now.getFullYear(), q * 3, 1),
      endDate: new Date(now.getFullYear(), q * 3 + 3, 0),
    };
  }
  if (period === 'year') {
    const fyStartYear = now.getMonth() >= 3 ? now.getFullYear() : now.getFullYear() - 1;
    return {
      startDate: new Date(fyStartYear, 3, 1),
      endDate: new Date(fyStartYear + 1, 2, 31),
    };
  }
  if (period === 'custom') {
    return {
      startDate: parseToLocalDate(customRange?.start),
      endDate: parseToLocalDate(customRange?.end),
    };
  }
  return { startDate: null, endDate: null };
}

function formatDateRangeSegment({ startDate, endDate, fallbackDates = [] }) {
  let s = parseToLocalDate(startDate);
  let e = parseToLocalDate(endDate);

  if (!s && !e && Array.isArray(fallbackDates) && fallbackDates.length > 0) {
    const valid = fallbackDates.map(parseToLocalDate).filter(Boolean);
    if (valid.length > 0) {
      valid.sort((a, b) => a.getTime() - b.getTime());
      s = valid[0];
      e = valid[valid.length - 1];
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
 * Builds consistent report filenames for both PDF (via document.title) and Excel (.xlsx):
 * - Sales-Report_01-April-2026_to_11-December-2026
 * - Purchase-Report_01-April-2026_to_11-December-2026
 * - Customer-Statement_ABS-Steels_01-April-2026_to_11-December-2026
 * - Vendor-Statement_ABS-Steels_01-April-2026_to_11-December-2026
 * - Employee-Payroll_Ramesh-Kumar_01-April-2026_to_11-December-2026
 * - Bank-Book_01-April-2026_to_11-December-2026
 * - Master-Ledger_01-April-2026_to_11-December-2026
 * - Expenses-Report_01-April-2026_to_11-December-2026
 * - GST-Report_December-2026
 */
export function buildReportFilename({
  reportName,
  partyName = '',
  period = null,
  customRange = null,
  startDate = null,
  endDate = null,
  month = null,
  fallbackDates = [],
  extension = '',
}) {
  const parts = [sanitizeFilenameSegment(reportName) || 'Report'];

  const safeParty = sanitizeFilenameSegment(partyName);
  if (safeParty) parts.push(safeParty);

  if (month) {
    parts.push(formatMonthYearFilename(month));
  } else {
    let resolvedStart = startDate;
    let resolvedEnd = endDate;
    if (!resolvedStart && !resolvedEnd && period) {
      const range = resolvePeriodDates(period, customRange);
      resolvedStart = range.startDate;
      resolvedEnd = range.endDate;
    }
    parts.push(
      formatDateRangeSegment({
        startDate: resolvedStart,
        endDate: resolvedEnd,
        fallbackDates,
      })
    );
  }

  const base = parts.filter(Boolean).join('_');
  if (!extension) return base;
  const cleanExt = extension.startsWith('.') ? extension : `.${extension}`;
  return `${base}${cleanExt}`;
}
