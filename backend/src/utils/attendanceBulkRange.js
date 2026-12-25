const { getEffectiveStatusAtDate, toUtcDateOnly } = require('./employeeStatus');

const VALID_RANGE_STATUSES = new Set(['PRESENT', 'ABSENT', 'HALF_DAY', 'CLEAR']);
const MAX_RANGE_DAYS = 3660; // ~10 years safety cap per request

function parseDayKeyToUtcDate(dayKey) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dayKey || '').trim());
  if (!match) return null;
  const [, y, m, d] = match.map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d, 0, 0, 0, 0));
  if (
    dt.getUTCFullYear() !== y ||
    dt.getUTCMonth() !== m - 1 ||
    dt.getUTCDate() !== d
  ) {
    return null;
  }
  return dt;
}

function formatUtcDayKey(dt) {
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dt.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function listDayKeysInclusive(startDate, endDate) {
  const days = [];
  const cursor = new Date(startDate.getTime());
  while (cursor.getTime() <= endDate.getTime()) {
    days.push({
      dayKey: formatUtcDayKey(cursor),
      date: new Date(cursor.getTime()),
      weekday: cursor.getUTCDay(), // 0 = Sun ... 6 = Sat
    });
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return days;
}

/**
 * Computes exact batch writes for a bulk date-range attendance fill or clear.
 * Respects joining_date, status_history (ON_LEAVE / TERMINATED), skip_weekdays,
 * and overwrite_existing so callers can execute fast createMany / deleteMany ops.
 */
function planBulkRangeAttendance({
  employees = [],
  existingRecords = [],
  startDateStr,
  endDateStr,
  todayDateStr,
  status,
  skipWeekdays = [],
  overwriteExisting = false,
  companyId,
}) {
  const normalizedStatus = String(status || '').trim().toUpperCase();
  if (!VALID_RANGE_STATUSES.has(normalizedStatus)) {
    return { error: 'Invalid status. Must be PRESENT, ABSENT, HALF_DAY, or CLEAR.' };
  }

  const startDate = parseDayKeyToUtcDate(startDateStr);
  const requestedEndDate = parseDayKeyToUtcDate(endDateStr);
  const todayDate = parseDayKeyToUtcDate(todayDateStr);

  if (!startDate || !requestedEndDate) {
    return { error: 'Valid start_date and end_date (YYYY-MM-DD) are required.' };
  }
  if (startDate.getTime() > requestedEndDate.getTime()) {
    return { error: 'Start date cannot be after end date.' };
  }
  if (todayDate && startDate.getTime() > todayDate.getTime()) {
    return { error: 'Cannot fill attendance for future dates.' };
  }

  const effectiveEndDate =
    todayDate && requestedEndDate.getTime() > todayDate.getTime()
      ? todayDate
      : requestedEndDate;

  const spanDays = Math.floor((effectiveEndDate.getTime() - startDate.getTime()) / 86400000) + 1;
  if (spanDays > MAX_RANGE_DAYS) {
    return { error: 'Date range is too large. Please fill at most 10 years at a time.' };
  }

  const skipSet = new Set(
    (Array.isArray(skipWeekdays) ? skipWeekdays : [])
      .map((n) => Number(n))
      .filter((n) => Number.isInteger(n) && n >= 0 && n <= 6)
  );

  // Map existing attendance rows by `${employee_id}::${dayKey}` -> array of record ids
  const existingMap = new Map();
  for (const rec of existingRecords) {
    const norm = toUtcDateOnly(rec.date);
    if (!norm) continue;
    const key = `${rec.employee_id}::${norm.dayKey}`;
    if (!existingMap.has(key)) existingMap.set(key, []);
    existingMap.get(key).push(rec.id);
  }

  const days = listDayKeysInclusive(startDate, effectiveEndDate);
  const toDeleteIds = [];
  const toClearTargets = [];
  const toCreate = [];

  const stats = {
    effectiveStart: formatUtcDayKey(startDate),
    effectiveEnd: formatUtcDayKey(effectiveEndDate),
    employeesProcessed: employees.length,
    created: 0,
    overwritten: 0,
    cleared: 0,
    skippedExisting: 0,
    skippedWeekdays: 0,
    skippedBeforeJoining: 0,
    skippedStatus: 0,
  };

  for (const emp of employees) {
    const joinNorm = emp.joining_date ? toUtcDateOnly(emp.joining_date) : null;
    const joinDayKey = joinNorm ? joinNorm.dayKey : null;

    for (const day of days) {
      if (joinDayKey && day.dayKey < joinDayKey) {
        stats.skippedBeforeJoining += 1;
        continue;
      }

      if (skipSet.has(day.weekday)) {
        stats.skippedWeekdays += 1;
        continue;
      }

      const mapKey = `${emp.id}::${day.dayKey}`;
      const existingIds = existingMap.get(mapKey) || [];

      if (normalizedStatus === 'CLEAR') {
        toClearTargets.push({ employee_id: emp.id, date: day.date, dayKey: day.dayKey });
        if (existingIds.length > 0) {
          toDeleteIds.push(...existingIds);
          stats.cleared += 1;
        }
        continue;
      }

      const effStatus = getEffectiveStatusAtDate(emp.status_history, day.dayKey);
      if (effStatus === 'TERMINATED' || effStatus === 'ON_LEAVE') {
        stats.skippedStatus += 1;
        continue;
      }

      if (existingIds.length > 0) {
        if (!overwriteExisting) {
          stats.skippedExisting += 1;
          continue;
        }
        stats.overwritten += 1;
      } else {
        stats.created += 1;
      }

      toCreate.push({
        company_id: companyId,
        employee_id: emp.id,
        date: day.date,
        dayKey: day.dayKey,
        status: normalizedStatus,
        overtime_hours: 0,
        notes: null,
      });
    }
  }

  return {
    toDeleteIds,
    toClearTargets,
    toCreate,
    stats,
    startDate,
    effectiveEndDate,
  };
}

module.exports = {
  VALID_RANGE_STATUSES,
  parseDayKeyToUtcDate,
  planBulkRangeAttendance,
};
