const { planBulkRangeAttendance } = require('./attendanceBulkRange');

describe('planBulkRangeAttendance', () => {
  const baseEmployee = {
    id: 'emp-1',
    name: 'Ramesh Kumar',
    joining_date: new Date('2026-04-03T00:00:00.000Z'),
    status_history: [
      { status: 'ACTIVE', effectiveDate: new Date('2026-04-03T00:00:00.000Z') },
      { status: 'ON_LEAVE', effectiveDate: new Date('2026-04-06T00:00:00.000Z') },
      { status: 'ACTIVE', effectiveDate: new Date('2026-04-07T00:00:00.000Z') },
    ],
  };

  test('skips pre-joining days, Sundays, ON_LEAVE days, and existing records when overwriteExisting is false', () => {
    // 2026-04-01 (Wed) to 2026-04-08 (Wed)
    // Apr 1, 2: before joining (skippedBeforeJoining = 2)
    // Apr 3 (Fri): unmarked -> create
    // Apr 4 (Sat): already ABSENT -> skippedExisting = 1
    // Apr 5 (Sun): skipped weekday -> skippedWeekdays = 1
    // Apr 6 (Mon): ON_LEAVE -> skippedStatus = 1
    // Apr 7 (Tue): unmarked -> create
    // Apr 8 (Wed): unmarked -> create
    const plan = planBulkRangeAttendance({
      employees: [baseEmployee],
      existingRecords: [
        { id: 'att-1', employee_id: 'emp-1', date: new Date('2026-04-04T00:00:00.000Z'), status: 'ABSENT' },
      ],
      startDateStr: '2026-04-01',
      endDateStr: '2026-04-08',
      todayDateStr: '2026-04-10',
      status: 'PRESENT',
      skipWeekdays: [0], // Sunday
      overwriteExisting: false,
      companyId: 'comp-1',
    });

    expect(plan.error).toBeUndefined();
    expect(plan.toDeleteIds).toEqual([]);
    expect(plan.toCreate).toHaveLength(3);
    expect(plan.toCreate.map((r) => r.date.toISOString().slice(0, 10))).toEqual([
      '2026-04-03',
      '2026-04-07',
      '2026-04-08',
    ]);
    expect(plan.stats).toMatchObject({
      created: 3,
      overwritten: 0,
      skippedBeforeJoining: 2,
      skippedWeekdays: 1,
      skippedStatus: 1,
      skippedExisting: 1,
    });
  });

  test('overwrites existing records in-place via upsert (no delete) when overwriteExisting is true', () => {
    const plan = planBulkRangeAttendance({
      employees: [baseEmployee],
      existingRecords: [
        { id: 'att-1', employee_id: 'emp-1', date: new Date('2026-04-04T00:00:00.000Z'), status: 'ABSENT' },
      ],
      startDateStr: '2026-04-03',
      endDateStr: '2026-04-04',
      todayDateStr: '2026-04-10',
      status: 'PRESENT',
      skipWeekdays: [],
      overwriteExisting: true,
      companyId: 'comp-1',
    });

    expect(plan.toDeleteIds).toEqual([]);
    expect(plan.toCreate).toHaveLength(2);
    expect(plan.stats.created).toBe(1);
    expect(plan.stats.overwritten).toBe(1);
  });

  test('CLEAR removes existing records in range and creates nothing', () => {
    const plan = planBulkRangeAttendance({
      employees: [baseEmployee],
      existingRecords: [
        { id: 'att-1', employee_id: 'emp-1', date: new Date('2026-04-03T00:00:00.000Z'), status: 'PRESENT' },
        { id: 'att-2', employee_id: 'emp-1', date: new Date('2026-04-04T00:00:00.000Z'), status: 'PRESENT' },
      ],
      startDateStr: '2026-04-03',
      endDateStr: '2026-04-05',
      todayDateStr: '2026-04-10',
      status: 'CLEAR',
      skipWeekdays: [],
      companyId: 'comp-1',
    });

    expect(plan.toCreate).toEqual([]);
    expect(plan.toDeleteIds).toEqual(['att-1', 'att-2']);
    expect(plan.stats.cleared).toBe(2);
  });

  test('caps end date at today and rejects future start dates', () => {
    const capped = planBulkRangeAttendance({
      employees: [baseEmployee],
      existingRecords: [],
      startDateStr: '2026-04-07',
      endDateStr: '2026-04-30',
      todayDateStr: '2026-04-08',
      status: 'PRESENT',
      companyId: 'comp-1',
    });
    expect(capped.stats.effectiveEnd).toBe('2026-04-08');
    expect(capped.toCreate).toHaveLength(2);

    const future = planBulkRangeAttendance({
      employees: [baseEmployee],
      existingRecords: [],
      startDateStr: '2026-04-15',
      endDateStr: '2026-04-20',
      todayDateStr: '2026-04-08',
      status: 'PRESENT',
      companyId: 'comp-1',
    });
    expect(future.error).toMatch(/future/i);
  });
});
