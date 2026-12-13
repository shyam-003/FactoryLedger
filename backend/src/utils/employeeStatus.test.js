const {
  toUtcDateOnly,
  getEffectiveStatusAtDate,
  validateStatusTimeline,
  getBlockedAttendanceRanges
} = require('./employeeStatus');

describe('employeeStatus utilities', () => {
  test('toUtcDateOnly normalizes YYYY-MM-DD and full timestamps to UTC midnight', () => {
    const fromYmd = toUtcDateOnly('2026-10-29');
    expect(fromYmd.dayKey).toBe('2026-10-29');
    expect(fromYmd.date.toISOString()).toBe('2026-10-29T00:00:00.000Z');

    const fromTimestamp = toUtcDateOnly(new Date('2026-10-29T14:35:20.123Z'));
    expect(fromTimestamp.dayKey).toBe('2026-10-29');
    expect(fromTimestamp.date.toISOString()).toBe('2026-10-29T00:00:00.000Z');

    expect(toUtcDateOnly('2026-02-31')).toBeNull();
    expect(toUtcDateOnly('invalid')).toBeNull();
  });

  test('getEffectiveStatusAtDate handles same-day timestamps cleanly via dayKey + created_at', () => {
    // Reproduces the old bug: initial ACTIVE saved with afternoon timestamp, then ON_LEAVE saved at midnight same day
    const history = [
      {
        status: 'ACTIVE',
        effectiveDate: new Date('2026-12-13T14:00:00.000Z'),
        created_at: new Date('2026-12-13T14:00:00.000Z')
      },
      {
        status: 'ON_LEAVE',
        effectiveDate: new Date('2026-12-13T00:00:00.000Z'),
        created_at: new Date('2026-12-13T14:05:00.000Z')
      }
    ];

    expect(getEffectiveStatusAtDate(history, '2026-12-13')).toBe('ON_LEAVE');
  });

  test('getEffectiveStatusAtDate evaluates joined -> leave -> rejoined -> terminated accurately by day', () => {
    const history = [
      { status: 'ACTIVE', effectiveDate: '2026-10-01' },
      { status: 'ON_LEAVE', effectiveDate: '2026-10-29' },
      { status: 'ACTIVE', effectiveDate: '2026-11-10' },
      { status: 'TERMINATED', effectiveDate: '2026-12-01' }
    ];

    expect(getEffectiveStatusAtDate(history, '2026-10-15')).toBe('ACTIVE');
    expect(getEffectiveStatusAtDate(history, '2026-10-28')).toBe('ACTIVE');
    expect(getEffectiveStatusAtDate(history, '2026-10-29')).toBe('ON_LEAVE');
    expect(getEffectiveStatusAtDate(history, '2026-11-09')).toBe('ON_LEAVE');
    expect(getEffectiveStatusAtDate(history, '2026-11-10')).toBe('ACTIVE');
    expect(getEffectiveStatusAtDate(history, '2026-11-30')).toBe('ACTIVE');
    expect(getEffectiveStatusAtDate(history, '2026-12-01')).toBe('TERMINATED');
  });

  test('validateStatusTimeline accepts valid leave/rejoin/terminate sequences', () => {
    const res = validateStatusTimeline(
      [
        { status: 'ACTIVE', effectiveDate: '2026-10-01' },
        { status: 'ON_LEAVE', effectiveDate: '2026-10-29' },
        { status: 'ACTIVE', effectiveDate: '2026-11-10' },
        { status: 'TERMINATED', effectiveDate: '2026-12-01' }
      ],
      { joiningDate: '2026-10-01', todayDayKey: '2026-12-13' }
    );
    expect(res.valid).toBe(true);
    expect(res.sortedEvents).toHaveLength(4);
  });

  test('validateStatusTimeline rejects duplicate dates, consecutive duplicate statuses, TERMINATED->ON_LEAVE, future & pre-joining dates', () => {
    // Duplicate same day
    expect(
      validateStatusTimeline(
        [
          { status: 'ACTIVE', effectiveDate: '2026-10-01' },
          { status: 'ON_LEAVE', effectiveDate: '2026-10-01' }
        ],
        { joiningDate: '2026-10-01', todayDayKey: '2026-12-13' }
      ).valid
    ).toBe(false);

    // Consecutive duplicate status
    expect(
      validateStatusTimeline(
        [
          { status: 'ACTIVE', effectiveDate: '2026-10-01' },
          { status: 'ACTIVE', effectiveDate: '2026-10-10' }
        ],
        { joiningDate: '2026-10-01', todayDayKey: '2026-12-13' }
      ).valid
    ).toBe(false);

    // TERMINATED -> ON_LEAVE directly
    expect(
      validateStatusTimeline(
        [
          { status: 'ACTIVE', effectiveDate: '2026-10-01' },
          { status: 'TERMINATED', effectiveDate: '2026-10-15' },
          { status: 'ON_LEAVE', effectiveDate: '2026-10-20' }
        ],
        { joiningDate: '2026-10-01', todayDayKey: '2026-12-13' }
      ).valid
    ).toBe(false);

    // Future date
    expect(
      validateStatusTimeline(
        [
          { status: 'ACTIVE', effectiveDate: '2026-10-01' },
          { status: 'ON_LEAVE', effectiveDate: '2026-12-20' }
        ],
        { joiningDate: '2026-10-01', todayDayKey: '2026-12-13' }
      ).valid
    ).toBe(false);

    // Before joining date
    expect(
      validateStatusTimeline(
        [
          { status: 'ACTIVE', effectiveDate: '2026-09-25' }
        ],
        { joiningDate: '2026-10-01', todayDayKey: '2026-12-13' }
      ).valid
    ).toBe(false);

    // Earliest event not ACTIVE
    expect(
      validateStatusTimeline(
        [
          { status: 'ON_LEAVE', effectiveDate: '2026-10-01' }
        ],
        { joiningDate: '2026-10-01', todayDayKey: '2026-12-13' }
      ).valid
    ).toBe(false);
  });

  test('getBlockedAttendanceRanges returns exact [start, endExclusive) ranges for ON_LEAVE and TERMINATED', () => {
    const ranges = getBlockedAttendanceRanges([
      { status: 'ACTIVE', effectiveDate: '2026-10-01' },
      { status: 'ON_LEAVE', effectiveDate: '2026-10-29' },
      { status: 'ACTIVE', effectiveDate: '2026-11-10' },
      { status: 'TERMINATED', effectiveDate: '2026-12-01' }
    ]);

    expect(ranges).toHaveLength(2);
    expect(ranges[0]).toMatchObject({
      status: 'ON_LEAVE',
      startDayKey: '2026-10-29',
      endExclusiveDayKey: '2026-11-10'
    });
    expect(ranges[1]).toMatchObject({
      status: 'TERMINATED',
      startDayKey: '2026-12-01',
      endExclusiveDayKey: null
    });
  });
});
