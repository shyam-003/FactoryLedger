const { classifyAttendanceDuplicates } = require('./attendanceDedupe');

describe('classifyAttendanceDuplicates', () => {
  test('merges exact copies (ignoring whitespace differences in notes) and keeps earliest row', () => {
    const result = classifyAttendanceDuplicates([
      {
        id: 'att-2',
        company_id: 'c1',
        employee_id: 'e1',
        date: new Date('2026-11-15T00:00:00.000Z'),
        status: 'PRESENT',
        overtime_hours: 0,
        notes: '  ok ',
        created_at: new Date('2026-11-15T10:05:00.000Z')
      },
      {
        id: 'att-1',
        company_id: 'c1',
        employee_id: 'e1',
        date: new Date('2026-11-15T00:00:00.000Z'),
        status: 'PRESENT',
        overtime_hours: 0,
        notes: 'ok',
        created_at: new Date('2026-11-15T10:00:00.000Z')
      }
    ]);

    expect(result.exactCopyIdsToDelete).toEqual(['att-2']);
    expect(result.conflicts).toEqual([]);
  });

  test('flags conflicting status, overtime_hours, or notes for review while still pruning exact copies', () => {
    const result = classifyAttendanceDuplicates([
      {
        id: 'a1',
        company_id: 'c1',
        employee_id: 'e1',
        date: new Date('2026-11-15T00:00:00.000Z'),
        status: 'PRESENT',
        overtime_hours: 0,
        notes: null,
        created_at: new Date('2026-11-15T09:00:00.000Z')
      },
      {
        id: 'a2',
        company_id: 'c1',
        employee_id: 'e1',
        date: new Date('2026-11-15T00:00:00.000Z'),
        status: 'PRESENT',
        overtime_hours: 0,
        notes: '',
        created_at: new Date('2026-11-15T09:01:00.000Z')
      },
      {
        id: 'a3',
        company_id: 'c1',
        employee_id: 'e1',
        date: new Date('2026-11-15T00:00:00.000Z'),
        status: 'OVERTIME',
        overtime_hours: 3,
        notes: 'Urgent order',
        created_at: new Date('2026-11-15T09:05:00.000Z')
      }
    ]);

    expect(result.exactCopyIdsToDelete).toEqual(['a2']);
    expect(result.conflicts).toHaveLength(1);
    expect(result.conflicts[0]).toMatchObject({
      company_id: 'c1',
      employee_id: 'e1',
      dayKey: '2026-11-15',
      conflictFields: ['status', 'overtime_hours', 'notes']
    });
    expect(result.conflicts[0].rows.map((r) => r.id)).toEqual(['a1', 'a3']);
  });
});
