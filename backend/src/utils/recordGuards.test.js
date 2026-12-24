const {
  isFutureDate,
  parseValidatedDate,
  requireNotFutureDate,
  startOfDay
} = require('./recordGuards');

function createMockRes() {
  return {
    statusCode: null,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    }
  };
}

describe('recordGuards strict India-time date validation', () => {
  // 2026-03-31T18:45:00.000Z === 2026-04-01 00:15:00 IST (still Mar 31 in UTC)
  const indiaMidnightRef = new Date('2026-03-31T18:45:00.000Z');

  test('accepts today in India at India midnight even on a UTC server, and rejects tomorrow in India', () => {
    const todayRes = parseValidatedDate('2026-04-01', {
      label: 'Entry date',
      allowEmpty: false,
      asUtcMidnight: true,
      referenceDate: indiaMidnightRef
    });
    expect(todayRes.error).toBeUndefined();
    expect(todayRes.ymd).toBe('2026-04-01');
    expect(todayRes.date.toISOString()).toBe('2026-04-01T00:00:00.000Z');
    expect(isFutureDate('2026-04-01', indiaMidnightRef)).toBe(false);

    const tomorrowRes = parseValidatedDate('2026-04-02', {
      label: 'Entry date',
      allowEmpty: false,
      asUtcMidnight: true,
      referenceDate: indiaMidnightRef
    });
    expect(tomorrowRes.error).toContain('2026-04-02');
    expect(tomorrowRes.error).toContain('cannot be after today in India');
    expect(isFutureDate('2026-04-02', indiaMidnightRef)).toBe(true);
  });

  test('rejects 31 February and invalid leap days instead of silently rolling over to March', () => {
    const feb31 = parseValidatedDate('2026-02-31', {
      label: 'Entry date',
      allowEmpty: false,
      referenceDate: indiaMidnightRef
    });
    expect(feb31.error).toContain('2026-02-31');

    const feb31Iso = parseValidatedDate('2026-02-31T00:00:00.000Z', {
      label: 'Entry date',
      allowEmpty: false,
      referenceDate: indiaMidnightRef
    });
    expect(feb31Iso.error).toContain('2026-02-31');

    const invalidLeap2025 = parseValidatedDate('2025-02-29', {
      label: 'Entry date',
      allowEmpty: false,
      referenceDate: indiaMidnightRef
    });
    expect(invalidLeap2025.error).toContain('2025-02-29');

    const invalidLeap2026 = parseValidatedDate('2026-02-29', {
      label: 'Entry date',
      allowEmpty: false,
      referenceDate: indiaMidnightRef
    });
    expect(invalidLeap2026.error).toContain('2026-02-29');
  });

  test('accepts valid leap day (2024-02-29)', () => {
    const validLeap = parseValidatedDate('2024-02-29', {
      label: 'Entry date',
      allowEmpty: false,
      asUtcMidnight: true,
      referenceDate: indiaMidnightRef
    });
    expect(validLeap.error).toBeUndefined();
    expect(validLeap.ymd).toBe('2024-02-29');
    expect(validLeap.date.toISOString()).toBe('2024-02-29T00:00:00.000Z');
  });

  test('requireNotFutureDate returns HTTP 400 for impossible dates and future dates in India', () => {
    const resToday = createMockRes();
    expect(requireNotFutureDate(resToday, '2026-04-01', 'Sale date', indiaMidnightRef)).toBe(true);

    const resTomorrow = createMockRes();
    expect(requireNotFutureDate(resTomorrow, '2026-04-02', 'Sale date', indiaMidnightRef)).toBe(false);
    expect(resTomorrow.statusCode).toBe(400);
    expect(resTomorrow.body.error).toContain('2026-04-02');

    const resFeb31 = createMockRes();
    expect(requireNotFutureDate(resFeb31, '2026-02-31', 'Sale date', indiaMidnightRef)).toBe(false);
    expect(resFeb31.statusCode).toBe(400);
    expect(resFeb31.body.error).toContain('2026-02-31');

    expect(() => startOfDay('2026-02-31', indiaMidnightRef)).toThrow();
  });
});
