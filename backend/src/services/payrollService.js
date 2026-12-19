const { round2 } = require('../utils/amount');
const { getEffectiveStatusAtDate, getTodayUtcDateOnly, toUtcDateOnly } = require('../utils/employeeStatus');
const { getEffectiveSalaryAtDate } = require('../utils/employeeSalary');

const VALID_MONTHLY_DAY_BASES = ['ACTUAL_DAYS', 'FIXED_30', 'FIXED_26'];
const VALID_OT_RATE_TYPES = ['PERCENTAGE', 'FIXED_AMOUNT'];

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December'
];

const DEFAULT_PAYROLL_SETTINGS = {
  monthly_day_basis: 'ACTUAL_DAYS',
  paid_leaves_per_month: 0,
  shift_hours: 8,
  ot_rate_type: 'PERCENTAGE',
  ot_rate_value: 100
};

function extractPayrollSettings(company = {}) {
  return {
    monthly_day_basis: VALID_MONTHLY_DAY_BASES.includes(company?.payroll_monthly_day_basis)
      ? company.payroll_monthly_day_basis
      : DEFAULT_PAYROLL_SETTINGS.monthly_day_basis,
    paid_leaves_per_month: Number.isFinite(Number(company?.payroll_paid_leaves_per_month))
      ? Math.max(0, Number(company.payroll_paid_leaves_per_month))
      : DEFAULT_PAYROLL_SETTINGS.paid_leaves_per_month,
    shift_hours: Number.isFinite(Number(company?.payroll_shift_hours)) && Number(company.payroll_shift_hours) > 0
      ? Number(company.payroll_shift_hours)
      : DEFAULT_PAYROLL_SETTINGS.shift_hours,
    ot_rate_type: VALID_OT_RATE_TYPES.includes(company?.payroll_ot_rate_type)
      ? company.payroll_ot_rate_type
      : DEFAULT_PAYROLL_SETTINGS.ot_rate_type,
    ot_rate_value: Number.isFinite(Number(company?.payroll_ot_rate_value))
      ? Math.max(0, Number(company.payroll_ot_rate_value))
      : DEFAULT_PAYROLL_SETTINGS.ot_rate_value
  };
}

function validatePayrollSettings(input = {}) {
  const monthly_day_basis = String(input.monthly_day_basis || DEFAULT_PAYROLL_SETTINGS.monthly_day_basis).trim().toUpperCase();
  if (!VALID_MONTHLY_DAY_BASES.includes(monthly_day_basis)) {
    return { error: 'Invalid monthly day basis. Must be ACTUAL_DAYS, FIXED_30, or FIXED_26.' };
  }

  const paid_leaves_per_month = Number(input.paid_leaves_per_month ?? DEFAULT_PAYROLL_SETTINGS.paid_leaves_per_month);
  if (!Number.isFinite(paid_leaves_per_month) || paid_leaves_per_month < 0 || paid_leaves_per_month > 31) {
    return { error: 'Sanctioned paid leaves per month must be between 0 and 31.' };
  }

  const shift_hours = Number(input.shift_hours ?? DEFAULT_PAYROLL_SETTINGS.shift_hours);
  if (!Number.isFinite(shift_hours) || shift_hours <= 0 || shift_hours > 24) {
    return { error: 'Standard shift hours must be greater than 0 and at most 24.' };
  }

  const ot_rate_type = String(input.ot_rate_type || DEFAULT_PAYROLL_SETTINGS.ot_rate_type).trim().toUpperCase();
  if (!VALID_OT_RATE_TYPES.includes(ot_rate_type)) {
    return { error: 'Invalid overtime rate type. Must be PERCENTAGE or FIXED_AMOUNT.' };
  }

  const ot_rate_value = Number(input.ot_rate_value ?? DEFAULT_PAYROLL_SETTINGS.ot_rate_value);
  if (!Number.isFinite(ot_rate_value) || ot_rate_value < 0) {
    return { error: 'Overtime rate value must be zero or positive.' };
  }
  if (ot_rate_type === 'PERCENTAGE' && ot_rate_value > 1000) {
    return { error: 'Overtime percentage cannot exceed 1000%.' };
  }

  return {
    value: {
      monthly_day_basis,
      paid_leaves_per_month: round2(paid_leaves_per_month),
      shift_hours: round2(shift_hours),
      ot_rate_type,
      ot_rate_value: round2(ot_rate_value)
    }
  };
}

function getMonthlyDivisor(daysInMonth, settings) {
  if (settings.monthly_day_basis === 'FIXED_30') return 30;
  if (settings.monthly_day_basis === 'FIXED_26') return 26;
  return daysInMonth;
}

function getDailyRate(salary, daysInMonth, settings = DEFAULT_PAYROLL_SETTINGS) {
  const base = Number(salary?.base_salary || 0);
  if (base <= 0) return 0;
  if (String(salary?.salary_type || 'MONTHLY').toUpperCase() === 'DAILY') {
    return base;
  }
  const divisor = getMonthlyDivisor(daysInMonth, settings);
  return divisor > 0 ? base / divisor : 0;
}

function getOvertimeHourlyRate(dailyRate, settings = DEFAULT_PAYROLL_SETTINGS) {
  const otVal = Number(settings.ot_rate_value ?? 100);
  if (otVal <= 0) return 0;
  if (settings.ot_rate_type === 'FIXED_AMOUNT') {
    return otVal;
  }
  const shiftHours = Number(settings.shift_hours || 8);
  if (dailyRate <= 0 || shiftHours <= 0) return 0;
  return (dailyRate / shiftHours) * (otVal / 100);
}

function formatMonthLabel(monthKey) {
  const [y, m] = monthKey.split('-').map(Number);
  return `${MONTH_NAMES[m - 1] || ''} ${y}`.trim();
}

function getDaysInMonthCount(year, month1Based) {
  return new Date(Date.UTC(year, month1Based, 0)).getUTCDate();
}

function isEmployeeVisibleInMonth(employee, monthKey) {
  const [year, month] = monthKey.split('-').map(Number);
  const daysInMonth = getDaysInMonthCount(year, month);
  const monthPrefix = `${monthKey}-`;
  const history = employee.status_history || [];

  const terminatedInThisMonth = history.some((h) => {
    if (String(h.status || '').toUpperCase() !== 'TERMINATED') return false;
    const norm = toUtcDateOnly(h.effectiveDate);
    return Boolean(norm && norm.dayKey.startsWith(monthPrefix));
  });
  if (terminatedInThisMonth) return true;

  for (let d = 1; d <= daysInMonth; d++) {
    const dayKey = `${monthPrefix}${String(d).padStart(2, '0')}`;
    if (getEffectiveStatusAtDate(history, dayKey) !== 'TERMINATED') {
      return true;
    }
  }
  return false;
}

/**
 * Calculates attendance + salary earned + salary paid breakdown for a single month (YYYY-MM).
 */
function calculateMonthlyPayroll(
  employee,
  monthKey,
  rawSettings = DEFAULT_PAYROLL_SETTINGS,
  todayDayKey = getTodayUtcDateOnly().dayKey,
  precomputed = null
) {
  const settings = { ...DEFAULT_PAYROLL_SETTINGS, ...rawSettings };
  const [year, month] = monthKey.split('-').map(Number);
  const daysInMonth = getDaysInMonthCount(year, month);
  const joinNorm = employee.joining_date ? toUtcDateOnly(employee.joining_date) : null;
  const joinDayKey = joinNorm ? joinNorm.dayKey : null;

  let attMap;
  if (precomputed?.attMap) {
    attMap = precomputed.attMap;
  } else {
    attMap = new Map();
    for (const a of (employee.attendances || [])) {
      const norm = toUtcDateOnly(a.date);
      if (norm && norm.dayKey.startsWith(`${monthKey}-`)) {
        attMap.set(norm.dayKey, a);
      }
    }
  }

  let eligibleDays = 0;
  let workingDays = 0;
  let present = 0;
  let absent = 0;
  let halfDay = 0;
  let unmarked = 0;
  let overtimeHours = 0;

  let workedBaseEarned = 0;
  let overtimeEarned = 0;
  let monthlyWorkedUnits = 0;
  let totalWorkedUnits = 0;
  let lastDailyRate = 0;
  const missedMonthlyEntries = [];

  for (let d = 1; d <= daysInMonth; d++) {
    const dayKey = `${monthKey}-${String(d).padStart(2, '0')}`;
    if (joinDayKey && dayKey < joinDayKey) continue;
    if (todayDayKey && dayKey > todayDayKey) continue;

    const statusOnDay = getEffectiveStatusAtDate(employee.status_history, dayKey);
    if (statusOnDay === 'TERMINATED') continue;

    eligibleDays += 1;
    const salary = getEffectiveSalaryAtDate(employee.salary_history, employee, dayKey);
    const isMonthly = String(salary.salary_type || 'MONTHLY').toUpperCase() === 'MONTHLY';
    const dailyRate = getDailyRate(salary, daysInMonth, settings);
    const otHourlyRate = getOvertimeHourlyRate(dailyRate, settings);
    lastDailyRate = dailyRate;

    const rec = attMap.get(dayKey);
    if (rec) {
      workingDays += 1;
      if (rec.status === 'PRESENT') {
        present += 1;
        workedBaseEarned += dailyRate;
        totalWorkedUnits += 1;
        if (isMonthly) monthlyWorkedUnits += 1;
      } else if (rec.status === 'OVERTIME') {
        present += 1;
        workedBaseEarned += dailyRate;
        totalWorkedUnits += 1;
        if (isMonthly) monthlyWorkedUnits += 1;
        const hrs = Number(rec.overtime_hours || 0);
        if (hrs > 0) {
          overtimeHours = round2(overtimeHours + hrs);
          overtimeEarned += hrs * otHourlyRate;
        }
      } else if (rec.status === 'HALF_DAY') {
        halfDay += 1;
        workedBaseEarned += 0.5 * dailyRate;
        totalWorkedUnits += 0.5;
        if (isMonthly) {
          monthlyWorkedUnits += 0.5;
          missedMonthlyEntries.push({ units: 0.5, dailyRate, priority: 2 });
        }
      } else if (rec.status === 'ABSENT') {
        absent += 1;
        if (isMonthly) {
          missedMonthlyEntries.push({ units: 1, dailyRate, priority: 1 });
        }
      }
    } else if (statusOnDay === 'ON_LEAVE') {
      workingDays += 1;
      absent += 1;
      if (isMonthly) {
        missedMonthlyEntries.push({ units: 1, dailyRate, priority: 1 });
      }
    } else {
      unmarked += 1;
    }
  }

  // Apply sanctioned paid leaves for MONTHLY employees who worked at least 1 day in the month
  let sanctionedLeaveDays = 0;
  let sanctionedLeavePay = 0;
  if (monthlyWorkedUnits > 0 && settings.paid_leaves_per_month > 0 && missedMonthlyEntries.length > 0) {
    let remainingAllowance = settings.paid_leaves_per_month;
    // Cover full absent days first, then half-day missed halves
    missedMonthlyEntries.sort((a, b) => a.priority - b.priority);
    for (const entry of missedMonthlyEntries) {
      if (remainingAllowance <= 0) break;
      const covered = Math.min(entry.units, remainingAllowance);
      remainingAllowance = round2(remainingAllowance - covered);
      sanctionedLeaveDays = round2(sanctionedLeaveDays + covered);
      sanctionedLeavePay += covered * entry.dailyRate;
    }
  }

  const baseEarned = round2(workedBaseEarned + sanctionedLeavePay);

  const roundedOtEarned = round2(overtimeEarned);
  const earnedSalary = round2(baseEarned + roundedOtEarned);

  const paidSalary = precomputed && typeof precomputed.paidSalary === 'number'
    ? precomputed.paidSalary
    : round2(
        (employee.salary_payments || [])
          .filter(p => String(p.month || '').trim() === monthKey)
          .reduce((sum, p) => sum + Number(p.amount_paid || 0), 0)
      );

  const balance = round2(earnedSalary - paidSalary);

  const effectiveDailyRate =
    totalWorkedUnits > 0
      ? round2(workedBaseEarned / totalWorkedUnits)
      : round2(lastDailyRate);

  return {
    monthKey,
    monthLabel: formatMonthLabel(monthKey),
    daysInMonth,
    dailyRate: effectiveDailyRate,
    eligibleDays,
    workingDays,
    present,
    absent,
    halfDay,
    unmarked,
    overtimeHours,
    sanctionedLeaveDays,
    baseEarned,
    overtimeEarned: roundedOtEarned,
    earnedSalary,
    paidSalary,
    pendingSalary: Math.max(0, balance),
    advanceSalary: Math.max(0, round2(-balance))
  };
}

function listMonthsDesc(startMonthKey, endMonthKey) {
  const [startY, startM] = startMonthKey.split('-').map(Number);
  const [endY, endM] = endMonthKey.split('-').map(Number);
  const result = [];
  let y = endY;
  let m = endM;
  while (y > startY || (y === startY && m >= startM)) {
    result.push(`${y}-${String(m).padStart(2, '0')}`);
    m -= 1;
    if (m < 1) {
      m = 12;
      y -= 1;
    }
  }
  return result;
}

/**
 * Computes full payroll summary and monthly breakdown (newest-first) for an employee.
 */
function calculateEmployeePayrollSummary(employee, rawSettings = DEFAULT_PAYROLL_SETTINGS, todayDayKey = getTodayUtcDateOnly().dayKey) {
  const settings = { ...DEFAULT_PAYROLL_SETTINGS, ...rawSettings };
  const currentMonthKey = todayDayKey.slice(0, 7);

  // Pre-group attendances and payments by monthKey in O(N) once instead of rescanning per month
  const attByMonth = new Map();
  const paidByMonth = new Map();
  const candidateMonthKeys = [];

  if (employee.joining_date) {
    const j = toUtcDateOnly(employee.joining_date);
    if (j) candidateMonthKeys.push(j.dayKey.slice(0, 7));
  }
  for (const a of (employee.attendances || [])) {
    const n = toUtcDateOnly(a.date);
    if (!n) continue;
    const mk = n.dayKey.slice(0, 7);
    candidateMonthKeys.push(mk);
    let map = attByMonth.get(mk);
    if (!map) {
      map = new Map();
      attByMonth.set(mk, map);
    }
    map.set(n.dayKey, a);
  }
  for (const p of (employee.salary_payments || [])) {
    const m = String(p.month || '').trim();
    if (/^\d{4}-\d{2}$/.test(m)) {
      candidateMonthKeys.push(m);
      paidByMonth.set(m, round2((paidByMonth.get(m) || 0) + Number(p.amount_paid || 0)));
    }
  }
  if (candidateMonthKeys.length === 0 && employee.created_at) {
    const c = toUtcDateOnly(employee.created_at);
    if (c) candidateMonthKeys.push(c.dayKey.slice(0, 7));
  }

  candidateMonthKeys.sort();
  let earliestMonthKey = candidateMonthKeys[0] || currentMonthKey;
  if (earliestMonthKey > currentMonthKey) earliestMonthKey = currentMonthKey;

  const monthsDesc = listMonthsDesc(earliestMonthKey, currentMonthKey);
  const monthly_payroll = [];

  for (const monthKey of monthsDesc) {
    const monthAttMap = attByMonth.get(monthKey) || null;
    const monthPaid = paidByMonth.get(monthKey) || 0;
    const hasPaymentInMonth = paidByMonth.has(monthKey);
    const hasAttendanceInMonth = Boolean(monthAttMap && monthAttMap.size > 0);

    if (!isEmployeeVisibleInMonth(employee, monthKey) && !hasPaymentInMonth && !hasAttendanceInMonth) {
      continue;
    }

    const row = calculateMonthlyPayroll(employee, monthKey, settings, todayDayKey, {
      attMap: monthAttMap || new Map(),
      paidSalary: monthPaid
    });
    if (row.workingDays > 0 || row.earnedSalary > 0 || row.paidSalary > 0) {
      monthly_payroll.push(row);
    }
  }

  const total_earned = round2(monthly_payroll.reduce((sum, m) => sum + m.earnedSalary, 0));
  const total_paid = round2(
    (employee.salary_payments || []).reduce((sum, p) => sum + Number(p.amount_paid || 0), 0)
  );
  const net_due = round2(total_earned - total_paid);

  return {
    total_earned,
    total_paid,
    pending_salary: Math.max(0, net_due),
    advance_salary: Math.max(0, round2(-net_due)),
    monthly_payroll
  };
}

module.exports = {
  VALID_MONTHLY_DAY_BASES,
  VALID_OT_RATE_TYPES,
  DEFAULT_PAYROLL_SETTINGS,
  extractPayrollSettings,
  validatePayrollSettings,
  getDailyRate,
  getOvertimeHourlyRate,
  isEmployeeVisibleInMonth,
  calculateMonthlyPayroll,
  calculateEmployeePayrollSummary
};
