const { buildReportFilename } = require('./exportFilename');

describe('buildReportFilename', () => {
  test('formats sales and purchase reports with DD-MMMM-YYYY range', () => {
    expect(
      buildReportFilename({
        reportName: 'Sales-Report',
        startDate: '2026-04-01',
        endDate: '2026-12-11',
      })
    ).toBe('Sales-Report_01-April-2026_to_11-December-2026.xlsx');

    expect(
      buildReportFilename({
        reportName: 'Purchase-Report',
        startDate: '2026-04-01',
        endDate: '2026-12-11',
      })
    ).toBe('Purchase-Report_01-April-2026_to_11-December-2026.xlsx');
  });

  test('formats customer, vendor, and employee statements with sanitized party name', () => {
    expect(
      buildReportFilename({
        reportName: 'Customer-Statement',
        partyName: 'ABS Steels',
        startDate: '2026-04-01',
        endDate: '2026-12-11',
      })
    ).toBe('Customer-Statement_ABS-Steels_01-April-2026_to_11-December-2026.xlsx');

    expect(
      buildReportFilename({
        reportName: 'Vendor-Statement',
        partyName: 'ABS Steels',
        startDate: '2026-04-01',
        endDate: '2026-12-11',
      })
    ).toBe('Vendor-Statement_ABS-Steels_01-April-2026_to_11-December-2026.xlsx');

    expect(
      buildReportFilename({
        reportName: 'Employee-Payroll',
        partyName: 'Ramesh Kumar',
        startDate: '2026-04-01',
        endDate: '2026-12-11',
      })
    ).toBe('Employee-Payroll_Ramesh-Kumar_01-April-2026_to_11-December-2026.xlsx');
  });

  test('formats Bank Book, Master Ledger, and monthly GST reports', () => {
    expect(
      buildReportFilename({
        reportName: 'Bank-Book',
        startDate: '2026-04-01',
        endDate: '2026-12-11',
      })
    ).toBe('Bank-Book_01-April-2026_to_11-December-2026.xlsx');

    expect(
      buildReportFilename({
        reportName: 'Master-Ledger',
        startDate: '2026-04-01',
        endDate: '2026-12-11',
      })
    ).toBe('Master-Ledger_01-April-2026_to_11-December-2026.xlsx');

    expect(
      buildReportFilename({
        reportName: 'GST-Report',
        month: '2026-12',
      })
    ).toBe('GST-Report_December-2026.xlsx');
  });

  test('falls back to record date span when all-time period has no explicit range', () => {
    expect(
      buildReportFilename({
        reportName: 'Sales-Report',
        fallbackDates: ['2026-06-15', '2026-04-01', '2026-12-11'],
      })
    ).toBe('Sales-Report_01-April-2026_to_11-December-2026.xlsx');

    expect(
      buildReportFilename({
        reportName: 'Sales-Report',
        fallbackDates: [],
      })
    ).toBe('Sales-Report_All-Time.xlsx');
  });
});
