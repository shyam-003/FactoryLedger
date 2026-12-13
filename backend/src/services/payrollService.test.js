const {
  DEFAULT_PAYROLL_SETTINGS,
  validatePayrollSettings,
  calculateMonthlyPayroll,
  calculateEmployeePayrollSummary
} = require('./payrollService');

describe('payrollService', () => {
  test('validatePayrollSettings accepts valid configs and rejects invalid ones', () => {
    const ok = validatePayrollSettings({
      monthly_day_basis: 'FIXED_30',
      paid_leaves_per_month: 2,
      shift_hours: 10,
      ot_rate_type: 'FIXED_AMOUNT',
      ot_rate_value: 150
    });
    expect(ok.error).toBeUndefined();
    expect(ok.value).toEqual({
      monthly_day_basis: 'FIXED_30',
      paid_leaves_per_month: 2,
      shift_hours: 10,
      ot_rate_type: 'FIXED_AMOUNT',
      ot_rate_value: 150
    });

    expect(validatePayrollSettings({ monthly_day_basis: 'BAD' }).error).toBeDefined();
    expect(validatePayrollSettings({ shift_hours: 0 }).error).toBeDefined();
    expect(validatePayrollSettings({ paid_leaves_per_month: -1 }).error).toBeDefined();
    expect(validatePayrollSettings({ ot_rate_type: 'PERCENTAGE', ot_rate_value: -10 }).error).toBeDefined();
  });

  test('DAILY employee: computes Present, Half Day, Overtime (percentage & fixed), and ignores Absent/Unmarked', () => {
    const emp = {
      id: 'emp-1',
      salary_type: 'DAILY',
      base_salary: 800,
      joining_date: '2026-04-01',
      status_history: [{ status: 'ACTIVE', effectiveDate: '2026-04-01' }],
      salary_history: [{ salary_type: 'DAILY', base_salary: 800, effective_date: '2026-04-01' }],
      attendances: [
        { date: '2026-04-01', status: 'PRESENT', overtime_hours: 0 },   // 800
        { date: '2026-04-02', status: 'OVERTIME', overtime_hours: 2 },  // 800 + 2 * (800/8 * 1.5) = 800 + 300
        { date: '2026-04-03', status: 'HALF_DAY', overtime_hours: 0 },  // 400
        { date: '2026-04-04', status: 'ABSENT', overtime_hours: 0 }     // 0
      ],
      salary_payments: [{ month: '2026-04', amount_paid: 1500 }]
    };

    const pctRes = calculateMonthlyPayroll(
      emp,
      '2026-04',
      { ...DEFAULT_PAYROLL_SETTINGS, shift_hours: 8, ot_rate_type: 'PERCENTAGE', ot_rate_value: 150, paid_leaves_per_month: 2 },
      '2026-04-30'
    );
    expect(pctRes.present).toBe(2);
    expect(pctRes.halfDay).toBe(1);
    expect(pctRes.absent).toBe(1);
    expect(pctRes.overtimeHours).toBe(2);
    expect(pctRes.sanctionedLeaveDays).toBe(0); // Daily worker does not get monthly paid leaves
    expect(pctRes.baseEarned).toBe(2000);
    expect(pctRes.overtimeEarned).toBe(300);
    expect(pctRes.earnedSalary).toBe(2300);
    expect(pctRes.paidSalary).toBe(1500);
    expect(pctRes.pendingSalary).toBe(800);

    // Fixed OT rate ₹120/hr
    const fixedRes = calculateMonthlyPayroll(
      emp,
      '2026-04',
      { ...DEFAULT_PAYROLL_SETTINGS, ot_rate_type: 'FIXED_AMOUNT', ot_rate_value: 120 },
      '2026-04-30'
    );
    expect(fixedRes.overtimeEarned).toBe(240);
    expect(fixedRes.earnedSalary).toBe(2240);
  });

  test('MONTHLY employee: pays worked days + sanctioned paid leaves (Absent then Half Days), unmarked days earn 0', () => {
    const emp = {
      id: 'emp-2',
      salary_type: 'MONTHLY',
      base_salary: 15000, // FIXED_30 -> 500/day
      joining_date: '2026-04-01',
      status_history: [{ status: 'ACTIVE', effectiveDate: '2026-04-01' }],
      salary_history: [{ salary_type: 'MONTHLY', base_salary: 15000, effective_date: '2026-04-01' }],
      attendances: [
        { date: '2026-04-01', status: 'PRESENT', overtime_hours: 0 },  // 500
        { date: '2026-04-02', status: 'PRESENT', overtime_hours: 0 },  // 500
        { date: '2026-04-03', status: 'ABSENT', overtime_hours: 0 },   // covered by leave #1 (+500)
        { date: '2026-04-04', status: 'HALF_DAY', overtime_hours: 0 }, // 250 + 0.5 covered by leave (+250)
        { date: '2026-04-05', status: 'HALF_DAY', overtime_hours: 0 }  // 250 + 0.5 covered by leave (+250)
      ],
      salary_payments: []
    };

    const res = calculateMonthlyPayroll(
      emp,
      '2026-04',
      {
        monthly_day_basis: 'FIXED_30',
        paid_leaves_per_month: 2,
        shift_hours: 8,
        ot_rate_type: 'PERCENTAGE',
        ot_rate_value: 100
      },
      '2026-04-30'
    );

    expect(res.sanctionedLeaveDays).toBe(2);
    expect(res.unmarked).toBe(25);
    // 2 present (1000) + 2 half days worked (500) + 2 sanctioned leave days (1000) = 2500; unmarked days earn 0
    expect(res.earnedSalary).toBe(2500);
  });

  test('uses EmployeeSalaryHistory for mid-month raises and hides post-termination months', () => {
    const emp = {
      id: 'emp-4',
      salary_type: 'MONTHLY',
      base_salary: 20000,
      joining_date: '2026-04-01',
      status_history: [
        { status: 'ACTIVE', effectiveDate: '2026-04-01' },
        { status: 'TERMINATED', effectiveDate: '2026-04-20' }
      ],
      salary_history: [
        { salary_type: 'MONTHLY', base_salary: 15000, effective_date: '2026-04-01' }, // 500/day
        { salary_type: 'MONTHLY', base_salary: 30000, effective_date: '2026-04-11' }  // 1000/day
      ],
      attendances: [
        { date: '2026-04-05', status: 'PRESENT', overtime_hours: 0 }, // 500
        { date: '2026-04-15', status: 'PRESENT', overtime_hours: 0 }  // 1000
      ],
      salary_payments: [{ month: '2026-04', amount_paid: 2000 }]
    };

    const summary = calculateEmployeePayrollSummary(
      emp,
      { ...DEFAULT_PAYROLL_SETTINGS, monthly_day_basis: 'FIXED_30' },
      '2026-06-15'
    );

    // May and June are hidden because employee was terminated in April
    expect(summary.monthly_payroll.map(m => m.monthKey)).toEqual(['2026-04']);
    expect(summary.total_earned).toBe(1500);
    expect(summary.total_paid).toBe(2000);
    expect(summary.pending_salary).toBe(0);
    expect(summary.advance_salary).toBe(500);
  });

  test('does NOT grant sanctioned paid leaves when employee worked 0 days (full month ON_LEAVE)', () => {
    const emp = {
      id: 'emp-5',
      salary_type: 'MONTHLY',
      base_salary: 15000,
      joining_date: '2026-04-01',
      status_history: [
        { status: 'ACTIVE', effectiveDate: '2026-04-01' },
        { status: 'ON_LEAVE', effectiveDate: '2026-05-01' }
      ],
      salary_history: [{ salary_type: 'MONTHLY', base_salary: 15000, effective_date: '2026-04-01' }],
      attendances: [],
      salary_payments: []
    };

    const mayRes = calculateMonthlyPayroll(
      emp,
      '2026-05',
      { ...DEFAULT_PAYROLL_SETTINGS, paid_leaves_per_month: 2 },
      '2026-05-31'
    );
    expect(mayRes.absent).toBe(31);
    expect(mayRes.sanctionedLeaveDays).toBe(0);
    expect(mayRes.earnedSalary).toBe(0);
  });
});
