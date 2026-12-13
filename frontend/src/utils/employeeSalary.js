import { toUtcDayKey } from './employeeStatus';

/**
 * Enriches salary_history entries with isInitial flag, delta amount/percentage,
 * and type change info. Returned newest-first (DESC) for timeline display.
 */
export function buildSalaryTimelineDisplayEvents(salaryHistory) {
  if (!Array.isArray(salaryHistory) || salaryHistory.length === 0) return [];

  const asc = [...salaryHistory]
    .map(ev => ({
      ...ev,
      dayKey: toUtcDayKey(ev.effective_date),
      base_salary: Number(ev.base_salary || 0),
      salary_type: String(ev.salary_type || 'MONTHLY').toUpperCase()
    }))
    .filter(ev => Boolean(ev.dayKey))
    .sort((a, b) => {
      if (a.dayKey !== b.dayKey) return a.dayKey.localeCompare(b.dayKey);
      return new Date(a.created_at || 0) - new Date(b.created_at || 0);
    });

  const enrichedAsc = asc.map((ev, idx) => {
    const prev = idx > 0 ? asc[idx - 1] : null;
    const isInitial = idx === 0;
    const typeChanged = Boolean(prev && prev.salary_type !== ev.salary_type);

    let deltaAmount = null;
    let deltaPercent = null;
    if (prev && !typeChanged) {
      deltaAmount = Math.round((ev.base_salary - prev.base_salary) * 100) / 100;
      if (prev.base_salary > 0) {
        deltaPercent = Math.round(((ev.base_salary - prev.base_salary) / prev.base_salary) * 1000) / 10;
      }
    }

    return {
      ...ev,
      isInitial,
      prevSalaryType: prev?.salary_type || null,
      prevBaseSalary: prev ? prev.base_salary : null,
      typeChanged,
      deltaAmount,
      deltaPercent
    };
  });

  return enrichedAsc.reverse();
}
