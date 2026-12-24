const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000; // UTC+05:30 (Asia/Kolkata, no DST)

export function getIstCalendarParts(referenceDate = new Date()) {
  const now = referenceDate instanceof Date ? referenceDate : new Date(referenceDate);
  const shifted = new Date(now.getTime() + IST_OFFSET_MS);
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth() + 1, // 1..12
    day: shifted.getUTCDate(), // 1..31
    dayOfWeek: shifted.getUTCDay(), // 0=Sun..6=Sat
  };
}

function lastDayOfMonth(year, month) {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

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
 * matching backend/src/utils/dateFilter.js in India time (Asia/Kolkata; presets run through today).
 */
export function resolvePeriodDates(period, customRange = null, referenceDate = new Date()) {
  const { year, month, day, dayOfWeek } = getIstCalendarParts(referenceDate);
  const todayLocal = new Date(year, month - 1, day);

  if (period === 'today') {
    return { startDate: todayLocal, endDate: todayLocal };
  }
  if (period === 'week') {
    const mondayOffset = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
    const mondayUtc = new Date(Date.UTC(year, month - 1, day + mondayOffset));
    return {
      startDate: new Date(mondayUtc.getUTCFullYear(), mondayUtc.getUTCMonth(), mondayUtc.getUTCDate()),
      endDate: todayLocal,
    };
  }
  if (period === 'month') {
    return {
      startDate: new Date(year, month - 1, 1),
      endDate: todayLocal,
    };
  }
  if (period === 'quarter') {
    const qStartMonth = Math.floor((month - 1) / 3) * 3 + 1;
    return {
      startDate: new Date(year, qStartMonth - 1, 1),
      endDate: todayLocal,
    };
  }
  if (period === 'year') {
    const fyStartYear = month >= 4 ? year : year - 1;
    return {
      startDate: new Date(fyStartYear, 3, 1),
      endDate: todayLocal,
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

function formatDmyDate(date) {
  const d = parseToLocalDate(date);
  if (!d) return '';
  return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`;
}

/**
 * Formats a period preset or custom range as exact dd/MM/yyyy dates.
 * A one-day range (e.g. Today or start === end) returns a single date.
 */
export function formatExactPeriodLabel(period, customRange = null, referenceDate = new Date()) {
  if (!period || period === 'all') {
    return 'All Time';
  }
  const { startDate, endDate } = resolvePeriodDates(period, customRange, referenceDate);
  const s = formatDmyDate(startDate);
  const e = formatDmyDate(endDate);
  if (s && e) return s === e ? s : `${s} – ${e}`;
  if (s) return `From ${s}`;
  if (e) return `Up to ${e}`;
  return 'All Time';
}

const QUICK_FILTER_PRESETS = ['all', 'today', 'week', 'month', 'quarter', 'year'];

export function resolveFilterToExactPeriodLabel(filter, referenceDate = new Date()) {
  if (!filter || (!filter.start && !filter.end)) return 'All Time';
  if (QUICK_FILTER_PRESETS.includes(filter.start)) {
    return formatExactPeriodLabel(filter.start, null, referenceDate);
  }
  return formatExactPeriodLabel('custom', filter, referenceDate);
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
