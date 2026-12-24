const { getIstCalendarParts, formatYmd, isValidCalendarDate } = require('./dateFilter');

const VALID_EMPLOYEE_STATUSES = ['ACTIVE', 'ON_LEAVE', 'TERMINATED'];

const STATUS_LABELS = {
  ACTIVE: 'Active',
  ON_LEAVE: 'On Leave',
  TERMINATED: 'Terminated'
};

/**
 * Normalizes a YYYY-MM-DD string or Date object into UTC midnight and a YYYY-MM-DD key.
 * Returns null if invalid.
 */
function toUtcDateOnly(dateInput) {
  if (dateInput === null || dateInput === undefined || dateInput === '') return null;

  if (typeof dateInput === 'string') {
    const trimmed = dateInput.trim();
    const ymdMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
    if (ymdMatch) {
      const year = Number(ymdMatch[1]);
      const month = Number(ymdMatch[2]);
      const day = Number(ymdMatch[3]);
      if (!isValidCalendarDate(year, month, day)) {
        return null;
      }
      return { date: new Date(Date.UTC(year, month - 1, day, 0, 0, 0, 0)), dayKey: trimmed };
    }
    const isoMatch = /^(\d{4})-(\d{2})-(\d{2})T/.exec(trimmed);
    if (isoMatch) {
      const year = Number(isoMatch[1]);
      const month = Number(isoMatch[2]);
      const day = Number(isoMatch[3]);
      if (!isValidCalendarDate(year, month, day)) {
        return null;
      }
    }
  }

  const parsed = dateInput instanceof Date ? dateInput : new Date(dateInput);
  if (Number.isNaN(parsed.getTime())) return null;

  const year = parsed.getUTCFullYear();
  const month = parsed.getUTCMonth() + 1;
  const day = parsed.getUTCDate();
  const dayKey = formatYmd(year, month, day);
  const utcDate = new Date(Date.UTC(year, month - 1, day, 0, 0, 0, 0));
  return { date: utcDate, dayKey };
}

/**
 * Returns today's calendar date as UTC midnight + YYYY-MM-DD key in India time (Asia/Kolkata).
 */
function getTodayUtcDateOnly(now = new Date()) {
  const { year, month, day } = getIstCalendarParts(now);
  const dayKey = formatYmd(year, month, day);
  return {
    date: new Date(Date.UTC(year, month - 1, day, 0, 0, 0, 0)),
    dayKey
  };
}

/**
 * Computes an employee's effective status on a given calendar day using pure YYYY-MM-DD
 * comparison so timestamps and server/browser timezone offsets can never shift a status change.
 */
function getEffectiveStatusAtDate(statusHistory, targetDateInput) {
  if (!Array.isArray(statusHistory) || statusHistory.length === 0) return 'ACTIVE';

  const target = targetDateInput ? toUtcDateOnly(targetDateInput) : getTodayUtcDateOnly();
  if (!target) return 'ACTIVE';

  const valid = [];
  for (const event of statusHistory) {
    const norm = toUtcDateOnly(event.effectiveDate);
    if (!norm) continue;
    if (norm.dayKey <= target.dayKey) {
      valid.push({
        status: event.status,
        dayKey: norm.dayKey,
        createdAt: event.created_at ? new Date(event.created_at).getTime() : 0
      });
    }
  }

  if (valid.length === 0) return 'ACTIVE';

  valid.sort((a, b) => {
    if (a.dayKey !== b.dayKey) return b.dayKey.localeCompare(a.dayKey);
    return b.createdAt - a.createdAt;
  });

  return valid[0].status;
}

/**
 * Validates an employee's complete chronological status timeline.
 * Enforces:
 * - At least one event
 * - Valid status enum & valid dates
 * - No dates before joining_date
 * - No future dates (when todayDayKey is provided)
 * - No duplicate events on the same calendar day
 * - Earliest event must be ACTIVE
 * - No consecutive duplicate statuses
 * - No TERMINATED -> ON_LEAVE transition without rejoining (ACTIVE) first
 */
function validateStatusTimeline(events, { joiningDate = null, todayDayKey = getTodayUtcDateOnly().dayKey } = {}) {
  if (!Array.isArray(events) || events.length === 0) {
    return { valid: false, error: 'Employee must have at least one status history event.' };
  }

  const joinNorm = joiningDate ? toUtcDateOnly(joiningDate) : null;
  const seenDays = new Set();
  const normalized = [];

  for (const ev of events) {
    if (!ev.status || !VALID_EMPLOYEE_STATUSES.includes(ev.status)) {
      return { valid: false, error: 'Invalid status. Must be ACTIVE, ON_LEAVE, or TERMINATED.' };
    }
    const norm = toUtcDateOnly(ev.effectiveDate);
    if (!norm) {
      return { valid: false, error: 'Invalid effective date.' };
    }
    if (todayDayKey && norm.dayKey > todayDayKey) {
      return { valid: false, error: 'Effective date cannot be in the future.' };
    }
    if (joinNorm && norm.dayKey < joinNorm.dayKey) {
      return { valid: false, error: 'Effective date cannot be before joining date.' };
    }
    if (seenDays.has(norm.dayKey)) {
      return {
        valid: false,
        error: `A status event already exists on ${norm.dayKey}. Edit or remove the existing event instead.`
      };
    }
    seenDays.add(norm.dayKey);
    normalized.push({
      ...ev,
      dayKey: norm.dayKey,
      effectiveDate: norm.date
    });
  }

  normalized.sort((a, b) => a.dayKey.localeCompare(b.dayKey));

  if (normalized[0].status !== 'ACTIVE') {
    return {
      valid: false,
      error: 'The earliest status event on an employee timeline must be Active.'
    };
  }

  for (let i = 1; i < normalized.length; i++) {
    const prev = normalized[i - 1];
    const curr = normalized[i];

    if (curr.status === prev.status) {
      const label = STATUS_LABELS[curr.status] || curr.status;
      return {
        valid: false,
        error: `Employee is already ${label} on ${curr.dayKey}. Consecutive duplicate statuses are not allowed.`
      };
    }

    if (prev.status === 'TERMINATED' && curr.status === 'ON_LEAVE') {
      return {
        valid: false,
        error: 'A terminated employee cannot be marked On Leave directly. Mark them Active (rejoined) first.'
      };
    }
  }

  return { valid: true, sortedEvents: normalized };
}

/**
 * Computes date ranges [start, endExclusive) where an employee is ON_LEAVE or TERMINATED,
 * used to detect or clean up conflicting Attendance rows when status history changes.
 */
function getBlockedAttendanceRanges(sortedEvents) {
  if (!Array.isArray(sortedEvents) || sortedEvents.length === 0) return [];

  const events = sortedEvents
    .map(ev => {
      const norm = toUtcDateOnly(ev.effectiveDate);
      return norm ? { status: ev.status, date: norm.date, dayKey: norm.dayKey } : null;
    })
    .filter(Boolean)
    .sort((a, b) => a.dayKey.localeCompare(b.dayKey));

  const ranges = [];
  for (let i = 0; i < events.length; i++) {
    const curr = events[i];
    if (curr.status !== 'ON_LEAVE' && curr.status !== 'TERMINATED') continue;
    const next = events[i + 1] || null;
    ranges.push({
      status: curr.status,
      start: curr.date,
      startDayKey: curr.dayKey,
      endExclusive: next ? next.date : null,
      endExclusiveDayKey: next ? next.dayKey : null
    });
  }

  return ranges;
}

/**
 * Builds a Prisma `where` clause matching attendance rows that fall inside any blocked range.
 */
function buildBlockedAttendanceWhere(employeeId, blockedRanges) {
  if (!blockedRanges || blockedRanges.length === 0) return null;

  const conditions = blockedRanges.map(range => {
    if (range.endExclusive) {
      return { date: { gte: range.start, lt: range.endExclusive } };
    }
    return { date: { gte: range.start } };
  });

  return {
    employee_id: employeeId,
    OR: conditions
  };
}

module.exports = {
  VALID_EMPLOYEE_STATUSES,
  STATUS_LABELS,
  toUtcDateOnly,
  getTodayUtcDateOnly,
  getEffectiveStatusAtDate,
  validateStatusTimeline,
  getBlockedAttendanceRanges,
  buildBlockedAttendanceWhere
};
