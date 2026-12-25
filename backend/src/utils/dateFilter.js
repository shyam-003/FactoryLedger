const INDIA_TIME_ZONE = 'Asia/Kolkata';
const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000; // UTC+05:30 (no DST)
const QUICK_FILTERS = new Set(['all', 'today', 'week', 'month', 'quarter', 'year']);

class InvalidDateRangeError extends Error {
  constructor(message) {
    super(message);
    this.name = 'InvalidDateRangeError';
    this.statusCode = 400;
    this.code = 'INVALID_DATE_RANGE';
  }
}

function pad2(n) {
  return String(n).padStart(2, '0');
}

function formatYmd(year, month, day) {
  return `${year}-${pad2(month)}-${pad2(day)}`;
}

function getIstCalendarParts(referenceDate = new Date()) {
  const now = referenceDate instanceof Date ? referenceDate : new Date(referenceDate);
  if (Number.isNaN(now.getTime())) {
    throw new InvalidDateRangeError('Invalid reference date.');
  }
  const shifted = new Date(now.getTime() + IST_OFFSET_MS);
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth() + 1, // 1..12
    day: shifted.getUTCDate(), // 1..31
    dayOfWeek: shifted.getUTCDay() // 0=Sun..6=Sat
  };
}

function getIstTodayYmd(referenceDate = new Date()) {
  const { year, month, day } = getIstCalendarParts(referenceDate);
  return formatYmd(year, month, day);
}

function istStartOfDay(year, month, day) {
  return new Date(Date.UTC(year, month - 1, day, 0, 0, 0, 0) - IST_OFFSET_MS);
}

function istEndOfDay(year, month, day) {
  return new Date(Date.UTC(year, month - 1, day, 23, 59, 59, 999) - IST_OFFSET_MS);
}

function lastDayOfMonth(year, month) {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function isValidCalendarDate(year, month, day) {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return false;
  if (year < 1900 || year > 2200 || month < 1 || month > 12 || day < 1 || day > 31) return false;
  const dt = new Date(Date.UTC(year, month - 1, day));
  return dt.getUTCFullYear() === year && dt.getUTCMonth() === month - 1 && dt.getUTCDate() === day;
}

function parseStrictDateInput(rawValue, fieldLabel = 'date') {
  if (rawValue instanceof Date) {
    if (Number.isNaN(rawValue.getTime())) {
      throw new InvalidDateRangeError(`Invalid ${fieldLabel}.`);
    }
    const parts = getIstCalendarParts(rawValue);
    return {
      year: parts.year,
      month: parts.month,
      day: parts.day,
      ymd: formatYmd(parts.year, parts.month, parts.day)
    };
  }

  if (typeof rawValue !== 'string') {
    throw new InvalidDateRangeError(`Invalid ${fieldLabel}. Use YYYY-MM-DD format.`);
  }

  const trimmed = rawValue.trim();
  const ymdMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (ymdMatch) {
    const year = Number(ymdMatch[1]);
    const month = Number(ymdMatch[2]);
    const day = Number(ymdMatch[3]);
    if (!isValidCalendarDate(year, month, day)) {
      throw new InvalidDateRangeError(`Invalid ${fieldLabel} "${trimmed}".`);
    }
    return { year, month, day, ymd: trimmed };
  }

  // Allow full ISO datetime strings (e.g. 2026-04-01T00:00:00.000Z) while rejecting impossible dates & garbage
  const isoMatch = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})$/.exec(trimmed);
  if (isoMatch) {
    const year = Number(isoMatch[1]);
    const month = Number(isoMatch[2]);
    const day = Number(isoMatch[3]);
    const hour = Number(isoMatch[4]);
    const minute = Number(isoMatch[5]);
    const second = isoMatch[6] !== undefined ? Number(isoMatch[6]) : 0;
    const parsed = new Date(trimmed);
    if (
      !isValidCalendarDate(year, month, day) ||
      hour > 23 ||
      minute > 59 ||
      second > 59 ||
      Number.isNaN(parsed.getTime())
    ) {
      throw new InvalidDateRangeError(`Invalid ${fieldLabel} "${trimmed}".`);
    }
    const parts = getIstCalendarParts(parsed);
    return {
      year: parts.year,
      month: parts.month,
      day: parts.day,
      ymd: formatYmd(parts.year, parts.month, parts.day)
    };
  }

  throw new InvalidDateRangeError(`Invalid ${fieldLabel} "${trimmed}". Use YYYY-MM-DD format.`);
}

const getIndianFinancialYearRange = (referenceDate = new Date()) => {
  const { year, month, day } = getIstCalendarParts(referenceDate);
  // Indian Financial Year runs from April 1 through today in Asia/Kolkata
  const fyStartYear = month >= 4 ? year : year - 1;
  const startDate = istStartOfDay(fyStartYear, 4, 1);
  const endDate = istEndOfDay(year, month, day);
  return { startDate, endDate };
};

const buildDateRange = (filterType, start, end, referenceDate = new Date()) => {
  let startDate = null;
  let endDate = null;

  const rawStart = typeof start === 'string' ? start.trim() : start;
  const rawEnd = typeof end === 'string' ? end.trim() : end;
  const normalizedFilterType = typeof filterType === 'string' ? filterType.trim() : filterType;

  let resolvedType = normalizedFilterType;
  if (typeof rawStart === 'string' && QUICK_FILTERS.has(rawStart)) {
    resolvedType = rawStart;
  } else if (rawStart || rawEnd) {
    resolvedType = 'custom';
  } else if (!resolvedType) {
    resolvedType = 'all';
  }

  if (!QUICK_FILTERS.has(resolvedType) && resolvedType !== 'custom') {
    throw new InvalidDateRangeError(`Invalid date filter "${resolvedType}".`);
  }

  if (resolvedType === 'all') {
    return { startDate: null, endDate: null };
  }

  const { year, month, day, dayOfWeek } = getIstCalendarParts(referenceDate);
  const todayYmd = formatYmd(year, month, day);
  const todayEnd = istEndOfDay(year, month, day);

  if (resolvedType === 'today') {
    startDate = istStartOfDay(year, month, day);
    endDate = todayEnd;
  } else if (resolvedType === 'week') {
    const mondayOffset = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
    const mondayUtc = new Date(Date.UTC(year, month - 1, day + mondayOffset));
    startDate = istStartOfDay(
      mondayUtc.getUTCFullYear(),
      mondayUtc.getUTCMonth() + 1,
      mondayUtc.getUTCDate()
    );
    endDate = todayEnd;
  } else if (resolvedType === 'month') {
    startDate = istStartOfDay(year, month, 1);
    endDate = todayEnd;
  } else if (resolvedType === 'quarter') {
    const quarterStartMonth = Math.floor((month - 1) / 3) * 3 + 1; // 1, 4, 7, 10
    startDate = istStartOfDay(year, quarterStartMonth, 1);
    endDate = todayEnd;
  } else if (resolvedType === 'year') {
    ({ startDate, endDate } = getIndianFinancialYearRange(referenceDate));
  } else if (resolvedType === 'custom') {
    let startParts = null;
    let endParts = null;
    if (rawStart) {
      startParts = parseStrictDateInput(rawStart, 'start date');
      if (startParts.ymd > todayYmd) {
        throw new InvalidDateRangeError(`Start date "${startParts.ymd}" cannot be after today in India (${todayYmd}).`);
      }
      startDate = istStartOfDay(startParts.year, startParts.month, startParts.day);
    }
    if (rawEnd) {
      endParts = parseStrictDateInput(rawEnd, 'end date');
      if (endParts.ymd > todayYmd) {
        throw new InvalidDateRangeError(`End date "${endParts.ymd}" cannot be after today in India (${todayYmd}).`);
      }
      endDate = istEndOfDay(endParts.year, endParts.month, endParts.day);
    }
    if (startDate && endDate && startDate.getTime() > endDate.getTime()) {
      throw new InvalidDateRangeError('Start date cannot be after end date.');
    }
  }

  return { startDate, endDate };
};

const applyDateFilter = (query, startDate, endDate, field = 'date') => {
  if (startDate || endDate) {
    query.where = query.where || {};
    query.where[field] = {};
    if (startDate) query.where[field].gte = startDate;
    if (endDate) query.where[field].lte = endDate;
  }
  return query;
};

function formatDateOnlyYmd(value) {
  if (!value) return null;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
  }
  const dt = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(dt.getTime())) return null;
  return formatYmd(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
}

function toUtcDateRangeFromIst(startDate, endDate) {
  const startParts = startDate ? getIstCalendarParts(startDate) : null;
  const endParts = endDate ? getIstCalendarParts(endDate) : null;
  return {
    startDate: startParts
      ? new Date(Date.UTC(startParts.year, startParts.month - 1, startParts.day, 0, 0, 0, 0))
      : null,
    endDate: endParts
      ? new Date(Date.UTC(endParts.year, endParts.month - 1, endParts.day, 23, 59, 59, 999))
      : null
  };
}

/**
 * Wraps buildDateRange for date-only columns stored at UTC midnight (e.g. EmployeeAccountEntry.date, Expense.date),
 * preserving the exact Asia/Kolkata calendar dates chosen by buildDateRange.
 */
const buildUtcDateRange = (filterType, start, end, referenceDate = new Date()) => {
  const { startDate, endDate } = buildDateRange(filterType, start, end, referenceDate);
  return toUtcDateRangeFromIst(startDate, endDate);
};

const handleDateRangeError = (res, error) => {
  if (error instanceof InvalidDateRangeError || error?.code === 'INVALID_DATE_RANGE') {
    res.status(400).json({ error: error.message });
    return true;
  }
  return false;
};

module.exports = {
  INDIA_TIME_ZONE,
  IST_OFFSET_MS,
  InvalidDateRangeError,
  formatYmd,
  formatDateOnlyYmd,
  getIstCalendarParts,
  getIstTodayYmd,
  istStartOfDay,
  istEndOfDay,
  lastDayOfMonth,
  isValidCalendarDate,
  parseStrictDateInput,
  toUtcDateRangeFromIst,
  buildDateRange,
  buildUtcDateRange,
  applyDateFilter,
  getIndianFinancialYearRange,
  handleDateRangeError
};
