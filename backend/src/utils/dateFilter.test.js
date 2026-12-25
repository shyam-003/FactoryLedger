const {
  InvalidDateRangeError,
  buildDateRange,
  buildUtcDateRange,
  formatDateOnlyYmd,
  toUtcDateRangeFromIst,
  getIndianFinancialYearRange,
  istStartOfDay,
  istEndOfDay,
  handleDateRangeError,
} = require('./dateFilter');

describe('dateFilter (Asia/Kolkata presets through today, boundaries & strict validation)', () => {
  test('India midnight on UTC server: 00:15 IST on Apr 1 (18:45 UTC Mar 31) treats Apr 1 as today and Apr 2 as future', () => {
    // 2026-03-31T18:45:00.000Z === 2026-04-01 00:15:00 IST
    const ref = new Date('2026-03-31T18:45:00.000Z');

    const today = buildDateRange('today', undefined, undefined, ref);
    expect(today.startDate.toISOString()).toBe('2026-03-31T18:30:00.000Z'); // 2026-04-01 00:00:00.000 IST
    expect(today.endDate.toISOString()).toBe('2026-04-01T18:29:59.999Z'); // 2026-04-01 23:59:59.999 IST

    // Presets run through today (2026-04-01 IST)
    const month = buildDateRange('month', undefined, undefined, ref);
    expect(month.startDate).toEqual(istStartOfDay(2026, 4, 1));
    expect(month.endDate).toEqual(istEndOfDay(2026, 4, 1));

    const fy = buildDateRange('year', undefined, undefined, ref);
    expect(fy.startDate).toEqual(istStartOfDay(2026, 4, 1));
    expect(fy.endDate).toEqual(istEndOfDay(2026, 4, 1));

    // Today in India (2026-04-01) is accepted in custom range even while UTC is still 2026-03-31
    const customToday = buildDateRange('custom', '2026-04-01', '2026-04-01', ref);
    expect(customToday.startDate).toEqual(istStartOfDay(2026, 4, 1));
    expect(customToday.endDate).toEqual(istEndOfDay(2026, 4, 1));

    // Tomorrow in India (2026-04-02) is rejected
    expect(() => buildDateRange('custom', '2026-04-01', '2026-04-02', ref)).toThrow(InvalidDateRangeError);
    expect(() => buildDateRange('custom', '2026-04-02', '2026-04-02', ref)).toThrow(InvalidDateRangeError);
  });

  test('March 31 23:59:59 IST belongs to FY 2025-26 and rejects April 1 as tomorrow; 1ms later April 1 starts FY 2026-27', () => {
    const endOfMar31Ist = new Date('2026-03-31T18:29:59.999Z'); // 2026-03-31 23:59:59.999 IST
    const startOfApr1Ist = new Date('2026-03-31T18:30:00.000Z'); // 2026-04-01 00:00:00.000 IST

    const fyBefore = getIndianFinancialYearRange(endOfMar31Ist);
    expect(fyBefore.startDate).toEqual(istStartOfDay(2025, 4, 1));
    expect(fyBefore.endDate).toEqual(istEndOfDay(2026, 3, 31));
    expect(() => buildDateRange('custom', '2026-04-01', '2026-04-01', endOfMar31Ist)).toThrow(InvalidDateRangeError);

    const fyAfter = getIndianFinancialYearRange(startOfApr1Ist);
    expect(fyAfter.startDate).toEqual(istStartOfDay(2026, 4, 1));
    expect(fyAfter.endDate).toEqual(istEndOfDay(2026, 4, 1));
  });

  test('This Month, This Quarter, This Week, and This Financial Year all run through today in India', () => {
    const ref = new Date('2026-12-06T08:30:00.000Z'); // Sun 2026-12-06 14:00 IST

    expect(buildDateRange('custom', 'all', '', ref)).toEqual({ startDate: null, endDate: null });

    const week = buildDateRange('week', undefined, undefined, ref);
    expect(week.startDate).toEqual(istStartOfDay(2026, 11, 30)); // Monday
    expect(week.endDate).toEqual(istEndOfDay(2026, 12, 6));

    const month = buildDateRange('custom', 'month', '', ref);
    expect(month.startDate).toEqual(istStartOfDay(2026, 12, 1));
    expect(month.endDate).toEqual(istEndOfDay(2026, 12, 6));

    const quarter = buildDateRange('custom', 'quarter', '', ref);
    expect(quarter.startDate).toEqual(istStartOfDay(2026, 10, 1));
    expect(quarter.endDate).toEqual(istEndOfDay(2026, 12, 6));

    const fy = buildDateRange('custom', 'year', '', ref);
    expect(fy.startDate).toEqual(istStartOfDay(2026, 4, 1));
    expect(fy.endDate).toEqual(istEndOfDay(2026, 12, 6));
  });

  test('accepts valid leap day (2024-02-29) and rejects 31 February, invalid leap days, future dates, and reversed ranges', () => {
    const ref = new Date('2026-12-24T06:00:00.000Z'); // 2026-12-24 11:30 IST

    // Valid leap day
    const leap = buildDateRange('custom', '2024-02-29', '2024-02-29', ref);
    expect(leap.startDate).toEqual(istStartOfDay(2024, 2, 29));
    expect(leap.endDate).toEqual(istEndOfDay(2024, 2, 29));

    // Today accepted, tomorrow rejected
    expect(buildDateRange('custom', '2026-12-24', '2026-12-24', ref).endDate).toEqual(istEndOfDay(2026, 12, 24));
    expect(() => buildDateRange('custom', '2026-12-24', '2026-12-25', ref)).toThrow(InvalidDateRangeError);
    expect(() => buildDateRange('custom', '2026-12-25', '2026-12-25', ref)).toThrow(InvalidDateRangeError);

    // 31 February & invalid leap days rejected (never rolled over)
    expect(() => buildDateRange('custom', '2026-02-31', '2026-03-01', ref)).toThrow(InvalidDateRangeError);
    expect(() => buildDateRange('custom', '2026-02-30', '2026-03-01', ref)).toThrow(InvalidDateRangeError);
    expect(() => buildDateRange('custom', '2025-02-29', '2025-03-01', ref)).toThrow(InvalidDateRangeError);
    expect(() => buildDateRange('custom', '2026-02-29', '2026-03-01', ref)).toThrow(InvalidDateRangeError);
    expect(() => buildDateRange('custom', '2026-13-01', '2026-12-24', ref)).toThrow(InvalidDateRangeError);
    expect(() => buildDateRange('custom', 'not-a-date', '', ref)).toThrow(InvalidDateRangeError);
    expect(() => buildDateRange('bogus_preset', undefined, undefined, ref)).toThrow(InvalidDateRangeError);

    // Reversed range rejected
    expect(() => buildDateRange('custom', '2026-05-10', '2026-05-01', ref)).toThrow(
      'Start date cannot be after end date.'
    );
  });

  test('buildUtcDateRange preserves exact India calendar dates at UTC midnight and rejects future/invalid dates', () => {
    const ref = new Date('2026-03-31T18:45:00.000Z'); // 2026-04-01 00:15 IST
    const todayUtc = buildUtcDateRange('today', undefined, undefined, ref);
    expect(todayUtc.startDate.toISOString()).toBe('2026-04-01T00:00:00.000Z');
    expect(todayUtc.endDate.toISOString()).toBe('2026-04-01T23:59:59.999Z');

    const singleDay = buildUtcDateRange('custom', '2020-09-05', '2020-09-05', ref);
    expect(singleDay.startDate.toISOString()).toBe('2020-09-05T00:00:00.000Z');
    expect(singleDay.endDate.toISOString()).toBe('2020-09-05T23:59:59.999Z');

    expect(() => buildUtcDateRange('custom', '2026-04-02', '2026-04-02', ref)).toThrow(InvalidDateRangeError);
    expect(() => buildUtcDateRange('custom', '2026-02-31', '2026-03-01', ref)).toThrow(InvalidDateRangeError);
    expect(() => buildUtcDateRange('custom', '2026-03-10', '2026-03-01', ref)).toThrow(InvalidDateRangeError);
  });

  test('handleDateRangeError writes HTTP 400 with error message for InvalidDateRangeError', () => {
    const res = {
      statusCode: null,
      body: null,
      status(code) {
        this.statusCode = code;
        return this;
      },
      json(payload) {
        this.body = payload;
        return this;
      },
    };
    const handled = handleDateRangeError(res, new InvalidDateRangeError('Start date cannot be after end date.'));
    expect(handled).toBe(true);
    expect(res.statusCode).toBe(400);
    expect(res.body).toEqual({ error: 'Start date cannot be after end date.' });
    expect(handleDateRangeError(res, new Error('DB down'))).toBe(false);
  });

  test('formatDateOnlyYmd and toUtcDateRangeFromIst map IST day boundaries to UTC DATE boundaries without shifting', () => {
    expect(formatDateOnlyYmd(new Date('2026-11-15T00:00:00.000Z'))).toBe('2026-11-15');
    expect(formatDateOnlyYmd('2026-11-15')).toBe('2026-11-15');
    expect(formatDateOnlyYmd(null)).toBeNull();

    // 15 Nov IST start (2026-11-14T18:30:00.000Z) and end (2026-11-15T18:29:59.999Z)
    const converted = toUtcDateRangeFromIst(istStartOfDay(2026, 11, 15), istEndOfDay(2026, 11, 15));
    expect(converted.startDate.toISOString()).toBe('2026-11-15T00:00:00.000Z');
    expect(converted.endDate.toISOString()).toBe('2026-11-15T23:59:59.999Z');
  });
});
