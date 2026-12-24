const {
  parseSignedAmount,
  computeAccountPassbook,
  collectDistinctValues,
  extractCreditDebitTotals,
  buildPassbookWhereClauses,
  buildStrictlyBeforeFilter,
  buildPassbookPageRows,
  buildModeFilteredRows,
  DEFAULT_ACCOUNT_MODES
} = require('./employeeAccountService');

describe('employeeAccountService', () => {
  describe('parseSignedAmount', () => {
    test('defaults empty input to 0', () => {
      expect(parseSignedAmount('')).toEqual({ value: 0 });
      expect(parseSignedAmount(null)).toEqual({ value: 0 });
      expect(parseSignedAmount(undefined)).toEqual({ value: 0 });
    });

    test('accepts positive, zero, and negative values with up to 2 decimals', () => {
      expect(parseSignedAmount('14335.50')).toEqual({ value: 14335.5 });
      expect(parseSignedAmount('-1436.25')).toEqual({ value: -1436.25 });
      expect(parseSignedAmount(0)).toEqual({ value: 0 });
    });

    test('rejects invalid numbers and >2 decimals', () => {
      expect(parseSignedAmount('abc').error).toBeDefined();
      expect(parseSignedAmount('10.123').error).toBeDefined();
    });
  });

  describe('computeAccountPassbook', () => {
    const sampleEntries = [
      { id: '1', date: '2020-09-03T00:00:00.000Z', entry_type: 'CREDIT', mode: 'Rec.', description: 'Munnalal', project: 'PP Parle', amount: 5000, created_at: '2020-09-03T01:00:00.000Z' },
      { id: '2', date: '2020-09-03T00:00:00.000Z', entry_type: 'DEBIT', mode: 'Bill', description: 'Hardware', project: 'PP Parle', amount: 40, created_at: '2020-09-03T02:00:00.000Z' },
      { id: '3', date: '2020-09-03T00:00:00.000Z', entry_type: 'DEBIT', mode: 'Fare', description: 'Auto', project: 'PP Parle', amount: 100, created_at: '2020-09-03T03:00:00.000Z' },
      { id: '4', date: '2020-09-04T00:00:00.000Z', entry_type: 'DEBIT', mode: 'Exp', description: 'Dairy', project: 'PP Parle', amount: 25, created_at: '2020-09-04T01:00:00.000Z' },
      { id: '5', date: '2020-09-05T00:00:00.000Z', entry_type: 'DEBIT', mode: 'Payment', description: 'Nandu carpenter', project: 'PP Parle', amount: 500, created_at: '2020-09-05T01:00:00.000Z' },
      { id: '6', date: '2020-09-06T00:00:00.000Z', entry_type: 'CREDIT', mode: 'Rec.', description: 'Munnalal', project: 'PP Parle', amount: 2000, created_at: '2020-09-06T01:00:00.000Z' },
      { id: '7', date: '2020-09-06T00:00:00.000Z', entry_type: 'DEBIT', mode: 'Payment', description: 'Sabir Pop', project: 'PP Parle', amount: 4000, created_at: '2020-09-06T02:00:00.000Z' }
    ];

    test('computes running balance as Opening + Credit - Debit', () => {
      const result = computeAccountPassbook({ openingBalance: 0, entries: sampleEntries });
      expect(result.summary.totalCredit).toBe(7000);
      expect(result.summary.totalDebit).toBe(4665);
      expect(result.summary.closingBalance).toBe(2335);
      expect(result.entries.map((e) => e.balance)).toEqual([5000, 4960, 4860, 4835, 4335, 6335, 2335]);
      expect(result.entries[0].sr_no).toBe(1);
      expect(result.entries[6].sr_no).toBe(7);
    });

    test('carries forward opening balance when date-filtered', () => {
      const result = computeAccountPassbook({
        openingBalance: 1000,
        entries: sampleEntries,
        startDate: new Date('2020-09-05T00:00:00.000Z'),
        endDate: new Date('2020-09-06T23:59:59.999Z')
      });
      // Prior entries (Sep 3-4): +5000 - 40 - 100 - 25 = +4835, plus 1000 opening = 5835
      expect(result.summary.openingBalance).toBe(5835);
      expect(result.summary.totalCredit).toBe(2000);
      expect(result.summary.totalDebit).toBe(4500);
      expect(result.summary.closingBalance).toBe(3335);
      expect(result.entries).toHaveLength(3);
      expect(result.entries[0].balance).toBe(5335);
    });

    test('supports negative balance when employee spent more than received', () => {
      const result = computeAccountPassbook({
        openingBalance: -500,
        entries: [
          { id: 'a', date: '2021-01-10T00:00:00.000Z', entry_type: 'DEBIT', description: 'Fuel', amount: 1000 }
        ]
      });
      expect(result.summary.closingBalance).toBe(-1500);
    });

    test('computes filtered totals when mode/search sub-filters are active and ignores removed filters', () => {
      const result = computeAccountPassbook({
        openingBalance: 0,
        entries: sampleEntries,
        filters: { mode: 'Payment' }
      });
      expect(result.hasSubFilter).toBe(true);
      expect(result.entries).toHaveLength(2);
      expect(result.summary.totalDebit).toBe(4500);
      expect(result.summary.totalCredit).toBe(0);
      expect(result.summary.closingBalance).toBe(2335);

      const ignored = computeAccountPassbook({
        openingBalance: 0,
        entries: sampleEntries,
        filters: { project: 'PP Parle', entry_type: 'CREDIT' }
      });
      expect(ignored.hasSubFilter).toBe(false);
      expect(ignored.entries).toHaveLength(sampleEntries.length);
    });
  });

  describe('collectDistinctValues', () => {
    test('deduplicates case-insensitively while preserving defaults', () => {
      const values = collectDistinctValues(
        [{ mode: 'bill' }, { mode: 'Fuel' }, { mode: '  ' }],
        'mode',
        DEFAULT_ACCOUNT_MODES
      );
      expect(values).toContain('Bill');
      expect(values).toContain('Fuel');
      expect(values.filter((v) => v.toLowerCase() === 'bill')).toHaveLength(1);
    });
  });

  describe('paginated passbook helpers', () => {
    const rows = [
      { id: '1', date: '2020-09-03T00:00:00.000Z', entry_type: 'CREDIT', amount: 5000 },
      { id: '2', date: '2020-09-03T00:00:00.000Z', entry_type: 'DEBIT', amount: 40 },
      { id: '3', date: '2020-09-03T00:00:00.000Z', entry_type: 'DEBIT', amount: 100 },
      { id: '4', date: '2020-09-04T00:00:00.000Z', entry_type: 'DEBIT', amount: 25 }
    ];

    test('buildPassbookPageRows computes exact balances and sr_no for asc pages', () => {
      const page1 = buildPassbookPageRows({
        rows: rows.slice(0, 2),
        pageOpeningBalance: 0,
        sort: 'asc',
        skip: 0,
        totalCount: 4
      });
      expect(page1.map((r) => [r.sr_no, r.balance])).toEqual([[1, 5000], [2, 4960]]);

      const page2 = buildPassbookPageRows({
        rows: rows.slice(2, 4),
        pageOpeningBalance: 4960,
        sort: 'asc',
        skip: 2,
        totalCount: 4
      });
      expect(page2.map((r) => [r.sr_no, r.balance])).toEqual([[3, 4860], [4, 4835]]);
    });

    test('buildPassbookPageRows computes exact balances and sr_no for desc pages', () => {
      // Desc page 1 returns newest 2 rows: id '4' then id '3'
      const descPage1 = buildPassbookPageRows({
        rows: [rows[3], rows[2]],
        pageOpeningBalance: 4960,
        sort: 'desc',
        skip: 0,
        totalCount: 4
      });
      expect(descPage1.map((r) => [r.sr_no, r.id, r.balance])).toEqual([
        [4, '4', 4835],
        [3, '3', 4860]
      ]);
    });

    test('extractCreditDebitTotals sums credit, debit, and count from groupBy rows', () => {
      const totals = extractCreditDebitTotals([
        { entry_type: 'CREDIT', _sum: { amount: 4554259 }, _count: { _all: 300 } },
        { entry_type: 'DEBIT', _sum: { amount: 4497512 }, _count: { _all: 2092 } }
      ]);
      expect(totals).toEqual({ credit: 4554259, debit: 4497512, count: 2392 });
    });

    test('buildPassbookWhereClauses builds DB filter clauses for mode and search only', () => {
      const result = buildPassbookWhereClauses({
        companyId: 'c1',
        accountId: 'a1',
        filters: { mode: 'Bill', search: 'hard', project: 'PP Parle', entry_type: 'DEBIT' }
      });
      expect(result.hasSubFilter).toBe(true);
      expect(result.subFilterConditions).toHaveLength(2);
      expect(buildStrictlyBeforeFilter({ date: new Date('2020-09-03'), created_at: new Date('2020-09-03T01:00:00Z'), id: '2' }).OR).toHaveLength(3);

      const ignored = buildPassbookWhereClauses({
        companyId: 'c1',
        accountId: 'a1',
        filters: { project: 'PP Parle', entry_type: 'CREDIT' }
      });
      expect(ignored.hasSubFilter).toBe(false);
      expect(ignored.subFilterConditions).toHaveLength(0);
    });

    test('buildModeFilteredRows formats rows without calculating running balances', () => {
      const formatted = buildModeFilteredRows({ rows: rows.slice(0, 2), skip: 50 });
      expect(formatted).toEqual([
        expect.objectContaining({ id: '1', sr_no: 51, credit: 5000, debit: null, balance: null }),
        expect.objectContaining({ id: '2', sr_no: 52, credit: null, debit: 40, balance: null })
      ]);
    });
  });
});
