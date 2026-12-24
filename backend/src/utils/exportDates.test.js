const { formatExcelDate, formatExcelDateTime, buildPeriodLabel } = require('./exportDates');
const { buildDateRange } = require('./dateFilter');
const { buildReportFilename } = require('./exportFilename');
const { generateSalesStatement } = require('../services/statementService');

describe('exportDates & single-day Excel export headers', () => {
  test('formatExcelDate outputs dd/mm/yyyy in target timezone (defaulting to Asia/Kolkata)', () => {
    // 2026-12-16 19:00 UTC is 2026-12-17 00:30 IST
    expect(formatExcelDate('2026-12-16T19:00:00.000Z', 'Asia/Kolkata')).toBe('17/12/2026');
    expect(formatExcelDate('2026-12-16T19:00:00.000Z')).toBe('17/12/2026');
    expect(formatExcelDate('2026-12-16T10:00:00.000Z', 'Asia/Kolkata')).toBe('16/12/2026');
    expect(formatExcelDate('2026-01-05T10:00:00.000Z', 'UTC')).toBe('05/01/2026');
  });

  test('formatExcelDateTime outputs dd/mm/yyyy, hh:mm AM/PM', () => {
    const formatted = formatExcelDateTime('2026-12-16T12:45:00.000Z', 'Asia/Kolkata');
    expect(formatted).toBe('16/12/2026, 06:15 PM');
  });

  test('buildPeriodLabel renders exact dates and collapses one-day ranges to a single date', () => {
    // Today at India midnight (2026-04-01 00:15 IST === 2026-03-31 18:45 UTC)
    const { startDate: todayStart, endDate: todayEnd } = buildDateRange(
      'today',
      undefined,
      undefined,
      new Date('2026-03-31T18:45:00.000Z')
    );
    expect(buildPeriodLabel('today', todayStart, todayEnd)).toBe('01/04/2026');

    // Single-day custom range
    const { startDate: oneDayStart, endDate: oneDayEnd } = buildDateRange('custom', '2026-09-05', '2026-09-05');
    expect(buildPeriodLabel('custom', oneDayStart, oneDayEnd)).toBe('05/09/2026');

    // Multi-day Financial Year range runs through today
    const { startDate: fyStart, endDate: fyEnd } = buildDateRange(
      'year',
      undefined,
      undefined,
      new Date('2026-12-24T06:00:00.000Z')
    );
    expect(buildPeriodLabel('year', fyStart, fyEnd)).toBe('01/04/2026 – 24/12/2026');

    // Explicit timezone override
    expect(
      buildPeriodLabel('custom', '2026-04-01T00:00:00.000Z', '2027-03-31T00:00:00.000Z', 'UTC')
    ).toBe('01/04/2026 – 31/03/2027');

    // All Time
    expect(buildPeriodLabel('all', null, null)).toBe('All Time');
  });

  test('single-day sales Excel export header & filename show one exact date', () => {
    const { startDate, endDate } = buildDateRange('custom', '2026-09-05', '2026-09-05');
    const periodLabel = buildPeriodLabel('custom', startDate, endDate);
    expect(periodLabel).toBe('05/09/2026');

    const filename = buildReportFilename({
      reportName: 'Sales-Report',
      startDate,
      endDate,
    });
    expect(filename).toBe('Sales-Report_05-September-2026.xlsx');

    const workbook = generateSalesStatement({
      company: { name: 'Test Co' },
      sales: [],
      summary: { totalSales: 0, totalReceived: 0, totalPending: 0, totalTaxable: 0, totalGst: 0 },
      periodLabel,
      timezone: 'Asia/Kolkata',
    });

    const sheet = workbook.worksheets[0];
    const headerValues = [];
    sheet.eachRow((row) => {
      row.eachCell((cell) => {
        if (typeof cell.value === 'string') headerValues.push(cell.value);
      });
    });

    const periodCell = headerValues.find((v) => v.includes('Statement Period:'));
    expect(periodCell).toBeDefined();
    expect(periodCell).toContain('Statement Period: 05/09/2026');
    expect(periodCell).not.toContain('05/09/2026 – 05/09/2026');
  });
});
