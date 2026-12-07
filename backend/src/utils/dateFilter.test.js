const { buildDateRange, getIndianFinancialYearRange } = require('./dateFilter');

describe('getIndianFinancialYearRange & buildDateRange', () => {
  test('uses April 1 of current year to March 31 of next year for dates in Apr–Dec', () => {
    const ref = new Date(2026, 11, 6, 12, 0, 0); // 6 Dec 2026
    const { startDate, endDate } = buildDateRange('year', undefined, undefined, ref);

    expect(startDate).toEqual(new Date(2026, 3, 1, 0, 0, 0, 0));
    expect(endDate).toEqual(new Date(2027, 2, 31, 23, 59, 59, 999));
  });

  test('starts a new Indian financial year on April 1', () => {
    const ref = new Date(2026, 3, 1, 0, 0, 0); // 1 Apr 2026
    const { startDate, endDate } = getIndianFinancialYearRange(ref);

    expect(startDate).toEqual(new Date(2026, 3, 1, 0, 0, 0, 0));
    expect(endDate).toEqual(new Date(2027, 2, 31, 23, 59, 59, 999));
  });

  test('uses April 1 of previous year to March 31 of current year for dates in Jan–Mar', () => {
    const janRef = new Date(2027, 0, 1, 9, 30, 0); // 1 Jan 2027
    const marRef = new Date(2027, 2, 31, 23, 59, 59); // 31 Mar 2027

    for (const ref of [janRef, marRef]) {
      const { startDate, endDate } = buildDateRange('year', undefined, undefined, ref);
      expect(startDate).toEqual(new Date(2026, 3, 1, 0, 0, 0, 0));
      expect(endDate).toEqual(new Date(2027, 2, 31, 23, 59, 59, 999));
    }
  });

  test('supports quick filter word "year" passed via start query parameter', () => {
    const ref = new Date(2026, 7, 15); // 15 Aug 2026
    const { startDate, endDate } = buildDateRange('custom', 'year', '', ref);

    expect(startDate).toEqual(new Date(2026, 3, 1, 0, 0, 0, 0));
    expect(endDate).toEqual(new Date(2027, 2, 31, 23, 59, 59, 999));
  });

  test('keeps other quick filters and custom ranges unchanged', () => {
    const ref = new Date(2026, 11, 6, 14, 0, 0); // 6 Dec 2026

    expect(buildDateRange('custom', 'all', '', ref)).toEqual({ startDate: null, endDate: null });

    const month = buildDateRange('custom', 'month', '', ref);
    expect(month.startDate).toEqual(new Date(2026, 11, 1, 0, 0, 0, 0));
    expect(month.endDate).toEqual(new Date(2026, 11, 31, 23, 59, 59, 999));

    const quarter = buildDateRange('custom', 'quarter', '', ref);
    expect(quarter.startDate).toEqual(new Date(2026, 9, 1, 0, 0, 0, 0));
    expect(quarter.endDate).toEqual(new Date(2026, 11, 31, 23, 59, 59, 999));

    const custom = buildDateRange('custom', '2026-04-10', '2026-05-20', ref);
    expect(custom.startDate).toEqual(new Date(2026, 3, 10, 0, 0, 0, 0));
    expect(custom.endDate).toEqual(new Date(2026, 4, 20, 23, 59, 59, 999));
  });
});
