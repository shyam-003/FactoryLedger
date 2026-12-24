const {
  getIstCalendarParts,
  getIstTodayYmd,
  istStartOfDay,
  parseStrictDateInput
} = require('./dateFilter');

/**
 * Strictly validates a calendar date (rejecting impossible dates like 2026-02-31 or 2025-02-29)
 * and optionally rejects dates after today in India (Asia/Kolkata).
 */
const parseValidatedDate = (
  value,
  {
    label = 'Date',
    allowEmpty = true,
    allowFuture = false,
    asUtcMidnight = false,
    referenceDate = new Date()
  } = {}
) => {
  const isEmpty = value === undefined || value === null || (typeof value === 'string' && value.trim() === '');
  if (isEmpty) {
    if (!allowEmpty) {
      return { error: `${label} is required.` };
    }
    const today = getIstCalendarParts(referenceDate);
    const ymd = getIstTodayYmd(referenceDate);
    return {
      date: asUtcMidnight
        ? new Date(Date.UTC(today.year, today.month - 1, today.day))
        : istStartOfDay(today.year, today.month, today.day),
      ymd,
      isDefault: true
    };
  }

  let parts;
  try {
    parts = parseStrictDateInput(value, label.toLowerCase());
  } catch (err) {
    return { error: err.message };
  }

  const todayYmd = getIstTodayYmd(referenceDate);
  if (!allowFuture && parts.ymd > todayYmd) {
    return { error: `${label} (${parts.ymd}) cannot be after today in India (${todayYmd}).` };
  }

  const date = asUtcMidnight
    ? new Date(Date.UTC(parts.year, parts.month - 1, parts.day))
    : istStartOfDay(parts.year, parts.month, parts.day);

  return { date, ymd: parts.ymd, isDefault: false };
};

const startOfDay = (value, referenceDate = new Date()) => {
  if (value === undefined || value === null || value === '') {
    const today = getIstCalendarParts(referenceDate);
    return istStartOfDay(today.year, today.month, today.day);
  }
  const parts = parseStrictDateInput(value, 'date');
  return istStartOfDay(parts.year, parts.month, parts.day);
};

const isFutureDate = (value, referenceDate = new Date()) => {
  const result = parseValidatedDate(value, { allowEmpty: false, allowFuture: true, referenceDate });
  if (result.error) return false;
  return result.ymd > getIstTodayYmd(referenceDate);
};

const normalizeText = (value) => (value || '').trim().toLowerCase();

const sameText = (left, right) => normalizeText(left) === normalizeText(right);

const sameOptionalText = (left, right) => normalizeText(left || '') === normalizeText(right || '');

const requireNotFutureDate = (res, value, label = 'Date', referenceDate = new Date()) => {
  if (value === undefined || value === null || (typeof value === 'string' && value.trim() === '')) {
    return true;
  }
  const result = parseValidatedDate(value, { label, allowEmpty: false, allowFuture: false, referenceDate });
  if (result.error) {
    res.status(400).json({ error: result.error });
    return false;
  }
  return true;
};

const requireOwner = (req, res) => {
  if (!req.user || req.user.role !== 'OWNER') {
    res.status(403).json({ error: 'Access denied. Owner privileges required.' });
    return false;
  }
  return true;
};

module.exports = {
  isFutureDate,
  normalizeText,
  parseValidatedDate,
  requireNotFutureDate,
  requireOwner,
  sameOptionalText,
  sameText,
  startOfDay
};
