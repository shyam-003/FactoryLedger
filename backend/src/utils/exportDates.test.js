const { formatExcelDate, formatExcelDateTime, buildPeriodLabel } = require('./exportDates');

describe('exportDates (dd/mm/yyyy standard)', () => {
  test('formatExcelDate outputs dd/mm/yyyy in target timezone', () => {
    // 2026-12-16 19:00 UTC is 2026-12-17 00:30 IST
    expect(formatExcelDate('2026-12-16T19:00:00.000Z', 'Asia/Kolkata')).toBe('17/12/2026');
    expect(formatExcelDate('2026-12-16T10:00:00.000Z', 'Asia/Kolkata')).toBe('16/12/2026');
    expect(formatExcelDate('2026-01-05T10:00:00.000Z', 'UTC')).toBe('05/01/2026');
  });

  test('formatExcelDateTime outputs dd/mm/yyyy, hh:mm AM/PM', () => {
    const formatted = formatExcelDateTime('2026-12-16T12:45:00.000Z', 'Asia/Kolkata');
    expect(formatted).toBe('16/12/2026, 06:15 PM');
  });

  test('buildPeriodLabel uses dd/mm/yyyy range', () => {
    const label = buildPeriodLabel(
      'custom',
      '2026-04-01T00:00:00.000Z',
      '2027-03-31T00:00:00.000Z',
      'UTC'
    );
    expect(label).toBe('01/04/2026 – 31/03/2027');
  });
});
