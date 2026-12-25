const {
  deduplicateBatchRows,
  upsertAttendanceRow,
  upsertAttendanceBatch,
  insertAttendanceSkipExisting
} = require('./attendanceWriteService');

describe('attendanceWriteService', () => {
  test('deduplicateBatchRows keeps last entry for duplicate (companyId, employeeId, dateYmd)', () => {
    const res = deduplicateBatchRows([
      { companyId: 'c1', employeeId: 'e1', dateYmd: '2026-11-15', status: 'PRESENT' },
      { companyId: 'c1', employeeId: 'e2', dateYmd: '2026-11-15', status: 'ABSENT' },
      { companyId: 'c1', employeeId: 'e1', dateYmd: '2026-11-15', status: 'HALF_DAY' }
    ]);

    expect(res).toHaveLength(2);
    expect(res.find((r) => r.employeeId === 'e1').status).toBe('HALF_DAY');
    expect(res.find((r) => r.employeeId === 'e2').status).toBe('ABSENT');
  });

  test('upsertAttendanceRow issues atomic ON CONFLICT DO UPDATE preserving notes/overtime flags', async () => {
    const db = {
      $queryRawUnsafe: jest.fn().mockResolvedValue([
        {
          id: 'att-1',
          company_id: 'c1',
          employee_id: 'e1',
          date: new Date('2026-11-15T00:00:00.000Z'),
          status: 'PRESENT',
          overtime_hours: 2,
          notes: 'Existing note',
          created_at: new Date('2026-11-15T06:00:00.000Z')
        }
      ])
    };

    const row = await upsertAttendanceRow(db, {
      companyId: 'c1',
      employeeId: 'e1',
      dateYmd: '2026-11-15',
      status: 'PRESENT',
      overtimeHours: 0,
      hasExplicitOvertime: false,
      notes: null,
      hasExplicitNotes: false
    });

    expect(db.$queryRawUnsafe).toHaveBeenCalledTimes(1);
    const [sql, , companyId, employeeId, dateYmd, status, , , updateOt, updateNotes] =
      db.$queryRawUnsafe.mock.calls[0];
    expect(sql).toContain('ON CONFLICT ("company_id", "employee_id", "date")');
    expect(companyId).toBe('c1');
    expect(employeeId).toBe('e1');
    expect(dateYmd).toBe('2026-11-15');
    expect(status).toBe('PRESENT');
    expect(updateOt).toBe(false);
    expect(updateNotes).toBe(false);
    expect(row.date).toBe('2026-11-15');
    expect(row.notes).toBe('Existing note');
    expect(row.overtime_hours).toBe(2);
  });

  test('upsertAttendanceBatch groups rows by explicit column flags and only updates specified columns', async () => {
    const db = {
      $queryRawUnsafe: jest.fn().mockResolvedValue([])
    };

    await upsertAttendanceBatch(db, [
      {
        companyId: 'c1',
        employeeId: 'e1',
        dateYmd: '2026-11-15',
        status: 'PRESENT',
        hasExplicitOvertime: false,
        hasExplicitNotes: false
      },
      {
        companyId: 'c1',
        employeeId: 'e2',
        dateYmd: '2026-11-15',
        status: 'OVERTIME',
        overtimeHours: 3,
        hasExplicitOvertime: true,
        hasExplicitNotes: false
      }
    ]);

    expect(db.$queryRawUnsafe).toHaveBeenCalledTimes(2);
    const sql1 = db.$queryRawUnsafe.mock.calls[0][0];
    const sql2 = db.$queryRawUnsafe.mock.calls[1][0];
    expect(sql1).toContain('DO UPDATE SET status = EXCLUDED.status\n');
    expect(sql1).not.toContain('notes = EXCLUDED.notes');
    expect(sql2).toContain('DO UPDATE SET status = EXCLUDED.status, overtime_hours = EXCLUDED.overtime_hours\n');
    expect(sql2).not.toContain('notes = EXCLUDED.notes');
  });

  test('insertAttendanceSkipExisting uses ON CONFLICT DO NOTHING', async () => {
    const db = {
      $executeRawUnsafe: jest.fn().mockResolvedValue(2)
    };

    const count = await insertAttendanceSkipExisting(db, [
      { companyId: 'c1', employeeId: 'e1', dateYmd: '2026-11-15', status: 'PRESENT' },
      { companyId: 'c1', employeeId: 'e2', dateYmd: '2026-11-15', status: 'PRESENT' }
    ]);

    expect(count).toBe(2);
    expect(db.$executeRawUnsafe).toHaveBeenCalledTimes(1);
    expect(db.$executeRawUnsafe.mock.calls[0][0]).toContain(
      'ON CONFLICT ("company_id", "employee_id", "date") DO NOTHING'
    );
  });
});
