const { AMOUNT_EPSILON, round2, hasAtMostTwoDecimals, parseAmount } = require('./amount');

describe('amount utilities', () => {
  test('round2 eliminates floating point drift and negative zero', () => {
    expect(round2(0.1 + 0.2)).toBe(0.3);
    expect(round2(100.126)).toBe(100.13);
    expect(round2(-0)).toBe(0);
    expect(Object.is(round2(-0), 0)).toBe(true);
    expect(round2('123.45')).toBe(123.45);
  });

  test('hasAtMostTwoDecimals accepts integers and up to 2 decimal places', () => {
    expect(hasAtMostTwoDecimals('0')).toBe(true);
    expect(hasAtMostTwoDecimals('100')).toBe(true);
    expect(hasAtMostTwoDecimals('100.5')).toBe(true);
    expect(hasAtMostTwoDecimals('100.55')).toBe(true);
    expect(hasAtMostTwoDecimals('.25')).toBe(true);
    expect(hasAtMostTwoDecimals(0.01)).toBe(true);
    expect(hasAtMostTwoDecimals(0.1 + 0.2)).toBe(true);
  });

  test('hasAtMostTwoDecimals rejects more than 2 decimal places and invalid inputs', () => {
    expect(hasAtMostTwoDecimals('100.555')).toBe(false);
    expect(hasAtMostTwoDecimals('0.001')).toBe(false);
    expect(hasAtMostTwoDecimals(10.123)).toBe(false);
    expect(hasAtMostTwoDecimals('')).toBe(false);
    expect(hasAtMostTwoDecimals('abc')).toBe(false);
    expect(hasAtMostTwoDecimals(NaN)).toBe(false);
  });

  test('parseAmount validates positive amounts and up to 2 decimals', () => {
    expect(parseAmount('125.75')).toEqual({ value: 125.75 });
    expect(parseAmount('0.01')).toEqual({ value: 0.01 });
    expect(parseAmount('0')).toEqual({ error: 'Amount must be greater than zero' });
    expect(parseAmount('0', { allowZero: true })).toEqual({ value: 0 });
    expect(parseAmount('-5', { allowZero: true })).toEqual({ error: 'Amount must be zero or greater' });
    expect(parseAmount('12.345', { fieldName: 'Total amount' })).toEqual({
      error: 'Total amount can have at most 2 decimal places'
    });
  });

  test('AMOUNT_EPSILON is strictly smaller than 1 paisa (0.01)', () => {
    expect(AMOUNT_EPSILON).toBeLessThan(0.01);
    expect(AMOUNT_EPSILON).toBeGreaterThan(0);
  });
});
