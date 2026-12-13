const { AMOUNT_EPSILON, parseAmount, round2 } = require('./amount');
const { getTodayUtcDateOnly, toUtcDateOnly } = require('./employeeStatus');

const VALID_SALARY_TYPES = ['MONTHLY', 'DAILY'];

/**
 * Resolves an employee's effective { salary_type, base_salary } on a given calendar day
 * using pure YYYY-MM-DD comparisons against salary_history.
 * Falls back to employee's stored base_salary / salary_type if history is empty.
 */
function getEffectiveSalaryAtDate(salaryHistory, fallbackEmployee = {}, targetDateInput = null) {
  const fallback = {
    salary_type: fallbackEmployee?.salary_type || 'MONTHLY',
    base_salary: round2(fallbackEmployee?.base_salary || 0)
  };

  if (!Array.isArray(salaryHistory) || salaryHistory.length === 0) {
    return fallback;
  }

  const target = targetDateInput ? toUtcDateOnly(targetDateInput) : getTodayUtcDateOnly();
  if (!target) return fallback;

  const valid = [];
  for (const event of salaryHistory) {
    const norm = toUtcDateOnly(event.effective_date);
    if (!norm) continue;
    if (norm.dayKey <= target.dayKey) {
      valid.push({
        salary_type: event.salary_type,
        base_salary: round2(event.base_salary || 0),
        dayKey: norm.dayKey,
        createdAt: event.created_at ? new Date(event.created_at).getTime() : 0
      });
    }
  }

  if (valid.length === 0) {
    // Target date is earlier than all recorded revisions — use the earliest revision
    const sortedAsc = salaryHistory
      .map(ev => ({
        salary_type: ev.salary_type,
        base_salary: round2(ev.base_salary || 0),
        dayKey: toUtcDateOnly(ev.effective_date)?.dayKey || ''
      }))
      .filter(ev => Boolean(ev.dayKey))
      .sort((a, b) => a.dayKey.localeCompare(b.dayKey));
    return sortedAsc.length > 0
      ? { salary_type: sortedAsc[0].salary_type, base_salary: sortedAsc[0].base_salary }
      : fallback;
  }

  valid.sort((a, b) => {
    if (a.dayKey !== b.dayKey) return b.dayKey.localeCompare(a.dayKey);
    return b.createdAt - a.createdAt;
  });

  return {
    salary_type: valid[0].salary_type,
    base_salary: valid[0].base_salary
  };
}

/**
 * Validates an employee's complete chronological salary revision timeline.
 * Enforces:
 * - At least one entry
 * - Valid salary_type ('MONTHLY' | 'DAILY') & non-negative 2-decimal base_salary
 * - Valid effective_date, not before joining_date, not in the future
 * - No duplicate revisions on the same calendar day
 * - No consecutive identical (salary_type + base_salary) revisions
 */
function validateSalaryTimeline(events, { joiningDate = null, todayDayKey = getTodayUtcDateOnly().dayKey } = {}) {
  if (!Array.isArray(events) || events.length === 0) {
    return { valid: false, error: 'Employee must have at least one salary history entry.' };
  }

  const joinNorm = joiningDate ? toUtcDateOnly(joiningDate) : null;
  const seenDays = new Set();
  const normalized = [];

  for (const ev of events) {
    const normalizedType = String(ev.salary_type || '').trim().toUpperCase();
    if (!VALID_SALARY_TYPES.includes(normalizedType)) {
      return { valid: false, error: 'Invalid salary type. Must be MONTHLY or DAILY.' };
    }

    const salaryInput = ev.base_salary === undefined || ev.base_salary === null || ev.base_salary === ''
      ? 0
      : ev.base_salary;
    const salaryResult = parseAmount(salaryInput, { allowZero: true, fieldName: 'Base salary' });
    if (salaryResult.error) {
      return { valid: false, error: salaryResult.error };
    }

    const norm = toUtcDateOnly(ev.effective_date);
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
        error: `A salary revision already exists on ${norm.dayKey}. Edit or remove the existing entry instead.`
      };
    }

    seenDays.add(norm.dayKey);
    normalized.push({
      ...ev,
      salary_type: normalizedType,
      base_salary: salaryResult.value,
      dayKey: norm.dayKey,
      effective_date: norm.date
    });
  }

  normalized.sort((a, b) => a.dayKey.localeCompare(b.dayKey));

  for (let i = 1; i < normalized.length; i++) {
    const prev = normalized[i - 1];
    const curr = normalized[i];
    const sameType = prev.salary_type === curr.salary_type;
    const sameAmount = Math.abs(prev.base_salary - curr.base_salary) <= AMOUNT_EPSILON;
    if (sameType && sameAmount) {
      return {
        valid: false,
        error: `Salary is already ₹${curr.base_salary.toLocaleString('en-IN')} (${curr.salary_type}) on ${curr.dayKey}. Consecutive identical salary entries are not allowed.`
      };
    }
  }

  return { valid: true, sortedEvents: normalized };
}

module.exports = {
  VALID_SALARY_TYPES,
  getEffectiveSalaryAtDate,
  validateSalaryTimeline
};
