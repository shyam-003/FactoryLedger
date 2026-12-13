const {
  getEffectiveSalaryAtDate,
  validateSalaryTimeline
} = require('./employeeSalary');

describe('employeeSalary utilities', () => {
  test('getEffectiveSalaryAtDate resolves 3-year salary progression accurately by day', () => {
    const history = [
      { salary_type: 'MONTHLY', base_salary: 10000, effective_date: '2024-04-01' },
      { salary_type: 'MONTHLY', base_salary: 13000, effective_date: '2025-04-01' },
      { salary_type: 'MONTHLY', base_salary: 20000, effective_date: '2026-04-01' }
    ];

    expect(getEffectiveSalaryAtDate(history, {}, '2024-04-01')).toEqual({
      salary_type: 'MONTHLY',
      base_salary: 10000
    });
    expect(getEffectiveSalaryAtDate(history, {}, '2025-03-31')).toEqual({
      salary_type: 'MONTHLY',
      base_salary: 10000
    });
    expect(getEffectiveSalaryAtDate(history, {}, '2025-04-01')).toEqual({
      salary_type: 'MONTHLY',
      base_salary: 13000
    });
    expect(getEffectiveSalaryAtDate(history, {}, '2026-03-15')).toEqual({
      salary_type: 'MONTHLY',
      base_salary: 13000
    });
    expect(getEffectiveSalaryAtDate(history, {}, '2026-04-01')).toEqual({
      salary_type: 'MONTHLY',
      base_salary: 20000
    });
  });

  test('getEffectiveSalaryAtDate handles mid-month raise and DAILY <-> MONTHLY switch', () => {
    const history = [
      { salary_type: 'DAILY', base_salary: 500, effective_date: '2026-04-01' },
      { salary_type: 'MONTHLY', base_salary: 18000, effective_date: '2026-04-15' }
    ];

    expect(getEffectiveSalaryAtDate(history, {}, '2026-04-14')).toEqual({
      salary_type: 'DAILY',
      base_salary: 500
    });
    expect(getEffectiveSalaryAtDate(history, {}, '2026-04-15')).toEqual({
      salary_type: 'MONTHLY',
      base_salary: 18000
    });
  });

  test('getEffectiveSalaryAtDate falls back to employee record when history is empty', () => {
    expect(
      getEffectiveSalaryAtDate([], { salary_type: 'DAILY', base_salary: 650 }, '2026-06-01')
    ).toEqual({
      salary_type: 'DAILY',
      base_salary: 650
    });
  });

  test('validateSalaryTimeline accepts valid revisions including switching type at same numeric value', () => {
    const res = validateSalaryTimeline(
      [
        { salary_type: 'MONTHLY', base_salary: 10000, effective_date: '2024-04-01' },
        { salary_type: 'MONTHLY', base_salary: 13000, effective_date: '2025-04-01' },
        { salary_type: 'MONTHLY', base_salary: 20000, effective_date: '2026-04-01' }
      ],
      { joiningDate: '2024-04-01', todayDayKey: '2026-12-13' }
    );
    expect(res.valid).toBe(true);
    expect(res.sortedEvents).toHaveLength(3);
  });

  test('validateSalaryTimeline rejects future dates, pre-joining dates, duplicate days, and consecutive identical entries', () => {
    // Future date
    expect(
      validateSalaryTimeline(
        [
          { salary_type: 'MONTHLY', base_salary: 10000, effective_date: '2026-04-01' },
          { salary_type: 'MONTHLY', base_salary: 12000, effective_date: '2026-12-25' }
        ],
        { joiningDate: '2026-04-01', todayDayKey: '2026-12-13' }
      ).valid
    ).toBe(false);

    // Pre-joining date
    expect(
      validateSalaryTimeline(
        [{ salary_type: 'MONTHLY', base_salary: 10000, effective_date: '2026-03-15' }],
        { joiningDate: '2026-04-01', todayDayKey: '2026-12-13' }
      ).valid
    ).toBe(false);

    // Duplicate same calendar day
    expect(
      validateSalaryTimeline(
        [
          { salary_type: 'MONTHLY', base_salary: 10000, effective_date: '2026-04-01' },
          { salary_type: 'MONTHLY', base_salary: 12000, effective_date: '2026-04-01' }
        ],
        { joiningDate: '2026-04-01', todayDayKey: '2026-12-13' }
      ).valid
    ).toBe(false);

    // Consecutive identical salary_type and base_salary
    expect(
      validateSalaryTimeline(
        [
          { salary_type: 'MONTHLY', base_salary: 10000, effective_date: '2026-04-01' },
          { salary_type: 'MONTHLY', base_salary: 10000, effective_date: '2026-06-01' }
        ],
        { joiningDate: '2026-04-01', todayDayKey: '2026-12-13' }
      ).valid
    ).toBe(false);

    // Invalid salary_type and negative amount
    expect(
      validateSalaryTimeline(
        [{ salary_type: 'HOURLY', base_salary: 500, effective_date: '2026-04-01' }],
        { joiningDate: '2026-04-01', todayDayKey: '2026-12-13' }
      ).valid
    ).toBe(false);
    expect(
      validateSalaryTimeline(
        [{ salary_type: 'MONTHLY', base_salary: -100, effective_date: '2026-04-01' }],
        { joiningDate: '2026-04-01', todayDayKey: '2026-12-13' }
      ).valid
    ).toBe(false);
  });
});
