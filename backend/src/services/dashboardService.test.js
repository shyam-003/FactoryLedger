const {
  resolveProfitTrendWindow,
  summarizeSaleGroups,
  summarizePurchaseGroups,
  summarizeLedgerGroups,
  normalizeDueRows,
  buildProfitTrend,
  getDashboardStats
} = require('./dashboardService');
const {
  buildDateRange,
  istStartOfDay,
  istEndOfDay,
  toUtcDateRangeFromIst
} = require('../utils/dateFilter');
const { round2 } = require('../utils/amount');

/**
 * Reference implementation of the legacy JS dashboard totals/dues logic
 * used to verify Phase 1 parity against the new PostgreSQL-aggregated path.
 */
function computeLegacyCardAndDuesTotals({
  companyId,
  role,
  startDate,
  endDate,
  sales,
  purchases,
  salaries,
  expenses,
  ledgerEntries
}) {
  const inTsRange = (dt) => {
    const t = new Date(dt).getTime();
    if (startDate && t < startDate.getTime()) return false;
    if (endDate && t > endDate.getTime()) return false;
    return true;
  };
  const expRange = toUtcDateRangeFromIst(startDate, endDate);
  const inExpRange = (dt) => {
    const t = new Date(dt).getTime();
    if (expRange.startDate && t < expRange.startDate.getTime()) return false;
    if (expRange.endDate && t > expRange.endDate.getTime()) return false;
    return true;
  };

  const activeSales = sales.filter(
    (s) => s.company_id === companyId && s.is_active && s.client.is_active && inTsRange(s.date)
  );
  const activePurchases = purchases.filter(
    (p) => p.company_id === companyId && p.is_active && p.vendor.is_active && inTsRange(p.date)
  );
  const activeSalaries =
    role === 'OWNER'
      ? salaries.filter(
          (s) => s.company_id === companyId && s.employee.is_active && inTsRange(s.payment_date)
        )
      : [];
  const activeExpenses = expenses.filter(
    (e) => e.company_id === companyId && e.is_active && inExpRange(e.date)
  );
  const activeLedger = ledgerEntries.filter(
    (l) => l.company_id === companyId && l.is_active && inTsRange(l.transaction_date)
  );

  let total_sales = 0;
  let total_received = 0;
  let raw_pending_receivables = 0;
  for (const s of activeSales) {
    if (s.document_type === 'CREDIT_NOTE') {
      total_sales = round2(total_sales - s.total_amount);
      raw_pending_receivables = round2(raw_pending_receivables - s.total_amount);
    } else {
      total_sales = round2(total_sales + s.total_amount);
      total_received = round2(total_received + s.received_amount);
      raw_pending_receivables = round2(raw_pending_receivables + s.pending_amount);
    }
  }
  const total_pending_receivables = Math.max(0, raw_pending_receivables);

  let total_purchases = 0;
  let total_purchases_paid = 0;
  let raw_pending_payables = 0;
  for (const p of activePurchases) {
    const isNote = p.document_type === 'DEBIT_NOTE' || p.document_type === 'CREDIT_NOTE';
    if (isNote) {
      total_purchases = round2(total_purchases - p.total_amount);
      raw_pending_payables = round2(raw_pending_payables - p.total_amount);
    } else {
      total_purchases = round2(total_purchases + p.total_amount);
      total_purchases_paid = round2(total_purchases_paid + p.paid_amount);
      raw_pending_payables = round2(raw_pending_payables + p.pending_amount);
    }
  }
  const total_pending_payables = Math.max(0, raw_pending_payables);

  let total_salaries_paid = 0;
  for (const s of activeSalaries) total_salaries_paid = round2(total_salaries_paid + s.amount_paid);
  let total_expenses = 0;
  for (const e of activeExpenses) total_expenses = round2(total_expenses + e.amount);

  const net_profit = round2(
    total_received - total_purchases_paid - total_expenses - total_salaries_paid
  );

  let money_in = 0;
  let money_out = 0;
  for (const l of activeLedger) {
    if (l.transaction_type === 'INCOME') money_in = round2(money_in + l.amount);
    else if (l.transaction_type === 'OUTGOING') money_out = round2(money_out + l.amount);
  }
  const net_position = round2(money_in - money_out);

  const clientMap = new Map();
  for (const s of sales) {
    if (s.company_id !== companyId || !s.is_active || !s.client.is_active) continue;
    if (!(s.pending_amount > 0 || s.document_type === 'CREDIT_NOTE')) continue;
    const id = s.client.id;
    const cur = clientMap.get(id) || { id, name: s.client.name, amount: 0 };
    const delta = s.document_type === 'CREDIT_NOTE' ? -s.total_amount : s.pending_amount;
    cur.amount = round2(cur.amount + delta);
    clientMap.set(id, cur);
  }
  const pending_collections = Array.from(clientMap.values())
    .filter((i) => i.amount > 0.001)
    .sort((a, b) => b.amount - a.amount);
  const total_pending_collections = round2(pending_collections.reduce((s, i) => s + i.amount, 0));

  const vendorMap = new Map();
  for (const p of purchases) {
    if (p.company_id !== companyId || !p.is_active || !p.vendor.is_active) continue;
    const isNote = p.document_type === 'DEBIT_NOTE' || p.document_type === 'CREDIT_NOTE';
    if (!(p.pending_amount > 0 || isNote)) continue;
    const id = p.vendor.id;
    const cur = vendorMap.get(id) || { id, name: p.vendor.name, amount: 0 };
    const delta = isNote ? -p.total_amount : p.pending_amount;
    cur.amount = round2(cur.amount + delta);
    vendorMap.set(id, cur);
  }
  const vendor_dues = Array.from(vendorMap.values())
    .filter((i) => i.amount > 0.001)
    .sort((a, b) => b.amount - a.amount);
  const total_vendor_dues = round2(vendor_dues.reduce((s, i) => s + i.amount, 0));

  return {
    total_sales,
    total_received,
    total_pending: total_pending_receivables,
    total_pending_receivables,
    total_purchases,
    total_vendor_total: total_purchases,
    total_purchases_paid,
    total_vendor_paid: total_purchases_paid,
    total_pending_payables,
    total_vendor_pending: total_pending_payables,
    total_salaries_paid,
    total_operational_expenses: total_expenses,
    total_expenses: round2(total_expenses + total_salaries_paid),
    net_profit,
    money_in,
    money_out,
    net_position,
    pending_collections,
    total_pending_collections,
    vendor_dues,
    total_vendor_dues
  };
}

function makeDbFromFixture({ sales = [], purchases = [], salaries = [], expenses = [], ledgerEntries = [] }) {
  const matchesDateRange = (val, range) => {
    if (!range) return true;
    const t = new Date(val).getTime();
    if (range.gte && t < new Date(range.gte).getTime()) return false;
    if (range.lte && t > new Date(range.lte).getTime()) return false;
    return true;
  };

  return {
    sale: {
      groupBy: jest.fn(async ({ where }) => {
        const filtered = sales.filter(
          (s) =>
            s.company_id === where.company_id &&
            s.is_active === where.is_active &&
            s.client.company_id === where.client.is.company_id &&
            s.client.is_active === where.client.is.is_active &&
            matchesDateRange(s.date, where.date)
        );
        const byType = new Map();
        for (const s of filtered) {
          const cur = byType.get(s.document_type) || {
            document_type: s.document_type,
            _sum: { total_amount: 0, received_amount: 0, pending_amount: 0 }
          };
          cur._sum.total_amount += s.total_amount;
          cur._sum.received_amount += s.received_amount;
          cur._sum.pending_amount += s.pending_amount;
          byType.set(s.document_type, cur);
        }
        return Array.from(byType.values());
      })
    },
    purchase: {
      groupBy: jest.fn(async ({ where }) => {
        const filtered = purchases.filter(
          (p) =>
            p.company_id === where.company_id &&
            p.is_active === where.is_active &&
            p.vendor.company_id === where.vendor.is.company_id &&
            p.vendor.is_active === where.vendor.is.is_active &&
            matchesDateRange(p.date, where.date)
        );
        const byType = new Map();
        for (const p of filtered) {
          const cur = byType.get(p.document_type) || {
            document_type: p.document_type,
            _sum: { total_amount: 0, paid_amount: 0, pending_amount: 0 }
          };
          cur._sum.total_amount += p.total_amount;
          cur._sum.paid_amount += p.paid_amount;
          cur._sum.pending_amount += p.pending_amount;
          byType.set(p.document_type, cur);
        }
        return Array.from(byType.values());
      })
    },
    salaryPayment: {
      aggregate: jest.fn(async ({ where }) => {
        const filtered = salaries.filter(
          (s) =>
            s.company_id === where.company_id &&
            s.employee.company_id === where.employee.is.company_id &&
            s.employee.is_active === where.employee.is.is_active &&
            matchesDateRange(s.payment_date, where.payment_date)
        );
        return {
          _sum: {
            amount_paid: filtered.length ? filtered.reduce((acc, s) => acc + s.amount_paid, 0) : null
          }
        };
      })
    },
    expense: {
      aggregate: jest.fn(async ({ where }) => {
        const filtered = expenses.filter(
          (e) =>
            e.company_id === where.company_id &&
            e.is_active === where.is_active &&
            matchesDateRange(e.date, where.date)
        );
        return {
          _sum: {
            amount: filtered.length ? filtered.reduce((acc, e) => acc + e.amount, 0) : null
          }
        };
      })
    },
    ledgerEntry: {
      groupBy: jest.fn(async ({ where }) => {
        const filtered = ledgerEntries.filter(
          (l) =>
            l.company_id === where.company_id &&
            l.is_active === where.is_active &&
            matchesDateRange(l.transaction_date, where.transaction_date)
        );
        const byType = new Map();
        for (const l of filtered) {
          const cur = byType.get(l.transaction_type) || {
            transaction_type: l.transaction_type,
            _sum: { amount: 0 }
          };
          cur._sum.amount += l.amount;
          byType.set(l.transaction_type, cur);
        }
        return Array.from(byType.values());
      })
    },
    $queryRaw: jest.fn(async (sqlObj) => {
      const text = sqlObj.strings.join('?');
      const companyId = sqlObj.values.find((v) => typeof v === 'string' && v.startsWith('comp-'));
      if (text.includes('AS revenue')) return [];
      if (text.includes('AS profit')) return [];
      if (text.includes('GROUP BY c.id, c.name')) {
        const map = new Map();
        for (const s of sales) {
          if (s.company_id !== companyId || !s.is_active || !s.client.is_active || s.client.company_id !== companyId) continue;
          if (!(s.pending_amount > 0 || s.document_type === 'CREDIT_NOTE')) continue;
          const cur = map.get(s.client.id) || { id: s.client.id, name: s.client.name, amount: 0 };
          const delta = s.document_type === 'CREDIT_NOTE' ? -s.total_amount : s.pending_amount;
          cur.amount += delta;
          map.set(s.client.id, cur);
        }
        return Array.from(map.values())
          .filter((r) => r.amount > 0.001)
          .sort((a, b) => b.amount - a.amount);
      }
      if (text.includes('GROUP BY v.id, v.name')) {
        const map = new Map();
        for (const p of purchases) {
          if (p.company_id !== companyId || !p.is_active || !p.vendor.is_active || p.vendor.company_id !== companyId) continue;
          const isNote = p.document_type === 'DEBIT_NOTE' || p.document_type === 'CREDIT_NOTE';
          if (!(p.pending_amount > 0 || isNote)) continue;
          const cur = map.get(p.vendor.id) || { id: p.vendor.id, name: p.vendor.name, amount: 0 };
          const delta = isNote ? -p.total_amount : p.pending_amount;
          cur.amount += delta;
          map.set(p.vendor.id, cur);
        }
        return Array.from(map.values())
          .filter((r) => r.amount > 0.001)
          .sort((a, b) => b.amount - a.amount);
      }
      return [];
    })
  };
}

describe('dashboardService — Phase 1 (PostgreSQL aggregation & IST date fixes)', () => {
  describe('resolveProfitTrendWindow (IST boundaries, 31st-of-month, UTC-safe FY)', () => {
    test('financial year starts cleanly in April with no extra March and no skipped months (even in UTC)', () => {
      // Reference: 2026-12-31 00:30 IST = 2026-12-30T19:00:00.000Z (UTC day is still Dec 30, FY starts 2026-03-31T18:30:00.000Z)
      const ref = new Date('2026-12-30T19:00:00.000Z');
      const { startDate, endDate } = buildDateRange('year', null, null, ref);
      const { trendStartDate, trendEndDate, monthKeys } = resolveProfitTrendWindow(startDate, endDate, ref);

      expect(trendStartDate.toISOString()).toBe('2026-03-31T18:30:00.000Z');
      expect(trendEndDate.toISOString()).toBe('2026-12-31T18:29:59.999Z');
      expect(monthKeys).toEqual([
        '2026-04',
        '2026-05',
        '2026-06',
        '2026-07',
        '2026-08',
        '2026-09',
        '2026-10',
        '2026-11',
        '2026-12'
      ]);
      expect(monthKeys[0]).toBe('2026-04');
      expect(monthKeys).not.toContain('2026-03');
    });

    test('full financial year ending March 31 covers exact 12 months April–March without skipping April', () => {
      const ref = new Date('2027-03-31T10:00:00.000Z');
      const { startDate, endDate } = buildDateRange('year', null, null, ref);
      const { monthKeys } = resolveProfitTrendWindow(startDate, endDate, ref);

      expect(monthKeys).toHaveLength(12);
      expect(monthKeys[0]).toBe('2026-04');
      expect(monthKeys[11]).toBe('2027-03');
    });

    test.each([
      {
        label: 'July 31 (formerly rolled Feb 31 -> Mar 3 giving 5 months)',
        end: istEndOfDay(2026, 7, 31),
        start: istStartOfDay(2026, 7, 1),
        expected: ['2026-02', '2026-03', '2026-04', '2026-05', '2026-06', '2026-07'],
        expectedStartIso: istStartOfDay(2026, 2, 1).toISOString()
      },
      {
        label: 'August 31',
        end: istEndOfDay(2026, 8, 31),
        start: istStartOfDay(2026, 8, 1),
        expected: ['2026-03', '2026-04', '2026-05', '2026-06', '2026-07', '2026-08'],
        expectedStartIso: istStartOfDay(2026, 3, 1).toISOString()
      },
      {
        label: 'March 31 (cross-year boundary)',
        end: istEndOfDay(2026, 3, 31),
        start: istStartOfDay(2026, 3, 1),
        expected: ['2025-10', '2025-11', '2025-12', '2026-01', '2026-02', '2026-03'],
        expectedStartIso: istStartOfDay(2025, 10, 1).toISOString()
      },
      {
        label: 'December 31',
        end: istEndOfDay(2026, 12, 31),
        start: istStartOfDay(2026, 12, 1),
        expected: ['2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12'],
        expectedStartIso: istStartOfDay(2026, 7, 1).toISOString()
      }
    ])('ranges under 90 days show exactly 6 months ending on $label', ({ start, end, expected, expectedStartIso }) => {
      const { trendStartDate, monthKeys } = resolveProfitTrendWindow(start, end, end);
      expect(monthKeys).toEqual(expected);
      expect(monthKeys).toHaveLength(6);
      expect(trendStartDate.toISOString()).toBe(expectedStartIso);
    });

    test('All Time (null start/end) falls back to exactly 6 IST months ending at referenceDate', () => {
      // 2026-04-01 01:00 IST = 2026-03-31T19:30:00.000Z (still March 31 in UTC!)
      const ref = new Date('2026-03-31T19:30:00.000Z');
      const { monthKeys } = resolveProfitTrendWindow(null, null, ref);
      expect(monthKeys).toEqual(['2025-11', '2025-12', '2026-01', '2026-02', '2026-03', '2026-04']);
    });
  });

  describe('pure aggregators', () => {
    test('summarizeSaleGroups subtracts CREDIT_NOTE, excludes it from received, and clamps pending at 0', () => {
      expect(
        summarizeSaleGroups([
          { document_type: 'INVOICE', _sum: { total_amount: 10000, received_amount: 7000, pending_amount: 3000 } },
          { document_type: 'CREDIT_NOTE', _sum: { total_amount: 4000, received_amount: 999, pending_amount: 999 } }
        ])
      ).toEqual({
        total_sales: 6000,
        total_received: 7000,
        total_pending_receivables: 0
      });
    });

    test('summarizePurchaseGroups subtracts both DEBIT_NOTE and CREDIT_NOTE and excludes them from paid', () => {
      expect(
        summarizePurchaseGroups([
          { document_type: 'INVOICE', _sum: { total_amount: 20000, paid_amount: 8000, pending_amount: 12000 } },
          { document_type: 'DEBIT_NOTE', _sum: { total_amount: 2500, paid_amount: 0, pending_amount: 0 } },
          { document_type: 'CREDIT_NOTE', _sum: { total_amount: 1500, paid_amount: 0, pending_amount: 0 } }
        ])
      ).toEqual({
        total_purchases: 16000,
        total_purchases_paid: 8000,
        total_pending_payables: 8000
      });
    });

    test('summarizeLedgerGroups, normalizeDueRows, and buildProfitTrend handle empty, cut-offs, ID pass-through, and missing months', () => {
      expect(summarizeLedgerGroups([])).toEqual({ money_in: 0, money_out: 0, net_position: 0 });
      expect(
        normalizeDueRows([
          { id: 'c-zero', name: 'Zero', amount: 0 },
          { id: 'c-neg', name: 'Negative', amount: -250 },
          { id: 'c-tiny', name: 'A', amount: 0.0005 },
          { id: 'c-b', name: 'B', amount: 500 },
          { id: 'c-c', name: 'C', amount: 1200.456 }
        ])
      ).toEqual({
        items: [
          { id: 'c-c', name: 'C', amount: 1200.46 },
          { id: 'c-b', name: 'B', amount: 500 }
        ],
        total: 1700.46
      });
      expect(
        buildProfitTrend(['2026-04', '2026-05', '2026-06'], [{ name: '2026-04', profit: 1000 }, { name: '2026-06', profit: 500 }])
      ).toEqual({
        profit_trend: [
          { name: '2026-04', profit: 1000 },
          { name: '2026-05', profit: 0 },
          { name: '2026-06', profit: 500 }
        ],
        trend_direction: 'increasing'
      });
    });
  });

  describe('getDashboardStats parity, isolation, empty data, All Time, and OWNER vs ACCOUNTANT', () => {
    const fixture = {
      sales: [
        // Company A active client invoices & credit notes
        {
          company_id: 'comp-a',
          is_active: true,
          document_type: 'INVOICE',
          total_amount: 50000,
          received_amount: 30000,
          pending_amount: 20000,
          date: new Date('2026-04-01T00:15:00.000Z'),
          client: { id: 'client-alpha', company_id: 'comp-a', is_active: true, name: 'Alpha Corp' }
        },
        {
          company_id: 'comp-a',
          is_active: true,
          document_type: 'CREDIT_NOTE',
          total_amount: 5000,
          received_amount: 0,
          pending_amount: 0,
          date: new Date('2026-04-02T00:00:00.000Z'),
          client: { id: 'client-alpha', company_id: 'comp-a', is_active: true, name: 'Alpha Corp' }
        },
        // Inactive client (must be excluded)
        {
          company_id: 'comp-a',
          is_active: true,
          document_type: 'INVOICE',
          total_amount: 99000,
          received_amount: 99000,
          pending_amount: 99000,
          date: new Date('2026-04-02T00:00:00.000Z'),
          client: { id: 'client-inactive', company_id: 'comp-a', is_active: false, name: 'Inactive Client' }
        },
        // Company B (must NEVER leak into Company A)
        {
          company_id: 'comp-b',
          is_active: true,
          document_type: 'INVOICE',
          total_amount: 88000,
          received_amount: 44000,
          pending_amount: 44000,
          date: new Date('2026-04-02T00:00:00.000Z'),
          client: { id: 'client-b', company_id: 'comp-b', is_active: true, name: 'Company B Client' }
        }
      ],
      purchases: [
        {
          company_id: 'comp-a',
          is_active: true,
          document_type: 'INVOICE',
          total_amount: 25000,
          paid_amount: 10000,
          pending_amount: 15000,
          date: new Date('2026-04-03T00:00:00.000Z'),
          vendor: { id: 'vendor-steel', company_id: 'comp-a', is_active: true, name: 'Steel Vendor' }
        },
        {
          company_id: 'comp-a',
          is_active: true,
          document_type: 'DEBIT_NOTE',
          total_amount: 2000,
          paid_amount: 0,
          pending_amount: 0,
          date: new Date('2026-04-04T00:00:00.000Z'),
          vendor: { id: 'vendor-steel', company_id: 'comp-a', is_active: true, name: 'Steel Vendor' }
        },
        {
          company_id: 'comp-a',
          is_active: true,
          document_type: 'CREDIT_NOTE',
          total_amount: 1000,
          paid_amount: 0,
          pending_amount: 0,
          date: new Date('2026-04-05T00:00:00.000Z'),
          vendor: { id: 'vendor-steel', company_id: 'comp-a', is_active: true, name: 'Steel Vendor' }
        },
        // Inactive vendor (must be excluded)
        {
          company_id: 'comp-a',
          is_active: true,
          document_type: 'INVOICE',
          total_amount: 77000,
          paid_amount: 77000,
          pending_amount: 77000,
          date: new Date('2026-04-05T00:00:00.000Z'),
          vendor: { id: 'vendor-inactive', company_id: 'comp-a', is_active: false, name: 'Inactive Vendor' }
        },
        // Company B vendor (must NEVER leak)
        {
          company_id: 'comp-b',
          is_active: true,
          document_type: 'INVOICE',
          total_amount: 66000,
          paid_amount: 33000,
          pending_amount: 33000,
          date: new Date('2026-04-05T00:00:00.000Z'),
          vendor: { id: 'vendor-b', company_id: 'comp-b', is_active: true, name: 'B Vendor' }
        }
      ],
      salaries: [
        {
          company_id: 'comp-a',
          amount_paid: 8000,
          payment_date: new Date('2026-04-06T00:00:00.000Z'),
          employee: { company_id: 'comp-a', is_active: true }
        },
        {
          company_id: 'comp-a',
          amount_paid: 9000,
          payment_date: new Date('2026-04-06T00:00:00.000Z'),
          employee: { company_id: 'comp-a', is_active: false }
        },
        {
          company_id: 'comp-b',
          amount_paid: 50000,
          payment_date: new Date('2026-04-06T00:00:00.000Z'),
          employee: { company_id: 'comp-b', is_active: true }
        }
      ],
      expenses: [
        {
          company_id: 'comp-a',
          is_active: true,
          amount: 3500,
          date: new Date('2026-04-07T00:00:00.000Z')
        },
        {
          company_id: 'comp-b',
          is_active: true,
          amount: 12000,
          date: new Date('2026-04-07T00:00:00.000Z')
        }
      ],
      ledgerEntries: [
        {
          company_id: 'comp-a',
          is_active: true,
          transaction_type: 'INCOME',
          amount: 30000,
          transaction_date: new Date('2026-04-01T12:00:00.000Z')
        },
        {
          company_id: 'comp-a',
          is_active: true,
          transaction_type: 'OUTGOING',
          amount: 21500,
          transaction_date: new Date('2026-04-07T12:00:00.000Z')
        },
        {
          company_id: 'comp-b',
          is_active: true,
          transaction_type: 'INCOME',
          amount: 44000,
          transaction_date: new Date('2026-04-07T12:00:00.000Z')
        }
      ]
    };

    test('matches legacy card and dues totals exactly for OWNER, excludes inactive parties and Company B, and removes recent_ledger/recent_sales', async () => {
      const db = makeDbFromFixture(fixture);
      const startDate = istStartOfDay(2026, 4, 1);
      const endDate = istEndOfDay(2026, 4, 30);

      const legacy = computeLegacyCardAndDuesTotals({
        companyId: 'comp-a',
        role: 'OWNER',
        startDate,
        endDate,
        ...fixture
      });
      const stats = await getDashboardStats(db, {
        companyId: 'comp-a',
        role: 'OWNER',
        startDate,
        endDate,
        referenceDate: endDate
      });

      for (const [key, expected] of Object.entries(legacy)) {
        expect(stats[key]).toEqual(expected);
      }

      // Specific numeric sanity checks
      expect(stats.total_sales).toBe(45000);
      expect(stats.total_received).toBe(30000);
      expect(stats.total_pending).toBe(15000);
      expect(stats.total_purchases).toBe(22000);
      expect(stats.total_vendor_paid).toBe(10000);
      expect(stats.total_pending_payables).toBe(12000);
      expect(stats.total_salaries_paid).toBe(8000);
      expect(stats.total_operational_expenses).toBe(3500);
      expect(stats.total_expenses).toBe(11500);
      expect(stats.net_profit).toBe(8500);
      expect(stats.money_in).toBe(30000);
      expect(stats.money_out).toBe(21500);
      expect(stats.net_position).toBe(8500);
      expect(stats.pending_collections).toEqual([{ id: 'client-alpha', name: 'Alpha Corp', amount: 15000 }]);
      expect(stats.vendor_dues).toEqual([{ id: 'vendor-steel', name: 'Steel Vendor', amount: 12000 }]);

      // Removed unused fields & kept monthly_revenue
      expect(stats).not.toHaveProperty('recent_ledger');
      expect(stats).not.toHaveProperty('recent_sales');
      expect(stats).toHaveProperty('monthly_revenue');

      // Check SQL uses IST conversion on timestamp columns and does NOT shift Expense.date
      const cashFlowSql = db.$queryRaw.mock.calls[0][0];
      const cashFlowText = cashFlowSql.strings.join('?');
      expect(cashFlowText).toContain("AT TIME ZONE 'Asia/Kolkata'");
      expect(cashFlowText).toContain('TO_CHAR(e.date,');
      expect(cashFlowSql.values).toContain('YYYY-MM-DD'); // 30 days <= 60 => daily grouping
      expect(cashFlowText).toContain('"SalaryPayment"');
    });

    test('ACCOUNTANT skips salary query, omits SalaryPayment SQL branch, and matches legacy accountant totals', async () => {
      const db = makeDbFromFixture(fixture);
      const startDate = istStartOfDay(2026, 4, 1);
      const endDate = istEndOfDay(2026, 4, 30);

      const legacy = computeLegacyCardAndDuesTotals({
        companyId: 'comp-a',
        role: 'ACCOUNTANT',
        startDate,
        endDate,
        ...fixture
      });
      const stats = await getDashboardStats(db, {
        companyId: 'comp-a',
        role: 'ACCOUNTANT',
        startDate,
        endDate,
        referenceDate: endDate
      });

      expect(db.salaryPayment.aggregate).not.toHaveBeenCalled();
      expect(stats.total_salaries_paid).toBe(0);
      expect(stats.total_expenses).toBe(3500);
      expect(stats.net_profit).toBe(16500);
      for (const [key, expected] of Object.entries(legacy)) {
        expect(stats[key]).toEqual(expected);
      }

      const cashFlowText = db.$queryRaw.mock.calls[0][0].strings.join('?');
      const profitText = db.$queryRaw.mock.calls[1][0].strings.join('?');
      expect(cashFlowText).not.toContain('"SalaryPayment"');
      expect(profitText).not.toContain('"SalaryPayment"');
    });

    test('All Time groups cash flow chart by month (YYYY-MM) and handles empty data cleanly', async () => {
      const db = makeDbFromFixture({});
      const ref = istEndOfDay(2026, 7, 31);

      const stats = await getDashboardStats(db, {
        companyId: 'comp-empty',
        role: 'OWNER',
        startDate: null,
        endDate: null,
        referenceDate: ref
      });

      expect(stats.total_sales).toBe(0);
      expect(stats.total_purchases).toBe(0);
      expect(stats.net_profit).toBe(0);
      expect(stats.pending_collections).toEqual([]);
      expect(stats.vendor_dues).toEqual([]);
      expect(stats.monthly_revenue).toEqual([]);
      expect(stats.cash_flow_trend).toEqual([]);
      expect(stats.profit_trend).toEqual([
        { name: '2026-02', profit: 0 },
        { name: '2026-03', profit: 0 },
        { name: '2026-04', profit: 0 },
        { name: '2026-05', profit: 0 },
        { name: '2026-06', profit: 0 },
        { name: '2026-07', profit: 0 }
      ]);
      expect(stats.trend_direction).toBe('stable');

      const cashFlowSql = db.$queryRaw.mock.calls[0][0];
      expect(cashFlowSql.values).toContain('YYYY-MM');
      expect(db.sale.groupBy.mock.calls[0][0].where).not.toHaveProperty('date');
      expect(db.expense.aggregate.mock.calls[0][0].where).not.toHaveProperty('date');
    });

    test('company isolation: Company B queries only pass comp-b and never see Company A records', async () => {
      const db = makeDbFromFixture(fixture);
      const statsB = await getDashboardStats(db, {
        companyId: 'comp-b',
        role: 'OWNER',
        startDate: null,
        endDate: null,
        referenceDate: istEndOfDay(2026, 4, 30)
      });

      expect(statsB.total_sales).toBe(88000);
      expect(statsB.total_purchases).toBe(66000);
      expect(statsB.total_salaries_paid).toBe(50000);
      expect(statsB.total_operational_expenses).toBe(12000);
      expect(statsB.pending_collections).toEqual([{ id: 'client-b', name: 'Company B Client', amount: 44000 }]);
      expect(statsB.vendor_dues).toEqual([{ id: 'vendor-b', name: 'B Vendor', amount: 33000 }]);

      // Ensure every $queryRaw call only binds comp-b (never comp-a)
      for (const [sqlArg] of db.$queryRaw.mock.calls) {
        expect(sqlArg.values).toContain('comp-b');
        expect(sqlArg.values).not.toContain('comp-a');
      }
    });

    test('keeps duplicate-named clients and duplicate-named vendors as separate ID-grouped rows, subtracts notes per ID, and excludes zero/negative/inactive/other-company rows', async () => {
      const dupFixture = {
        sales: [
          // Two active clients with the EXACT same name in comp-a
          {
            company_id: 'comp-a',
            is_active: true,
            document_type: 'INVOICE',
            total_amount: 12000,
            received_amount: 2000,
            pending_amount: 10000,
            date: new Date('2026-04-01T00:00:00.000Z'),
            client: { id: 'client-dup-1', company_id: 'comp-a', is_active: true, name: 'Sharma Traders' }
          },
          {
            company_id: 'comp-a',
            is_active: true,
            document_type: 'CREDIT_NOTE',
            total_amount: 1500,
            received_amount: 0,
            pending_amount: 0,
            date: new Date('2026-04-02T00:00:00.000Z'),
            client: { id: 'client-dup-1', company_id: 'comp-a', is_active: true, name: 'Sharma Traders' }
          },
          {
            company_id: 'comp-a',
            is_active: true,
            document_type: 'INVOICE',
            total_amount: 25000,
            received_amount: 5000,
            pending_amount: 20000,
            date: new Date('2026-04-03T00:00:00.000Z'),
            client: { id: 'client-dup-2', company_id: 'comp-a', is_active: true, name: 'Sharma Traders' }
          },
          // Client whose credit note wipes out pending (net <= 0 -> excluded)
          {
            company_id: 'comp-a',
            is_active: true,
            document_type: 'INVOICE',
            total_amount: 4000,
            received_amount: 0,
            pending_amount: 4000,
            date: new Date('2026-04-04T00:00:00.000Z'),
            client: { id: 'client-neg', company_id: 'comp-a', is_active: true, name: 'Over Credited' }
          },
          {
            company_id: 'comp-a',
            is_active: true,
            document_type: 'CREDIT_NOTE',
            total_amount: 4500,
            received_amount: 0,
            pending_amount: 0,
            date: new Date('2026-04-05T00:00:00.000Z'),
            client: { id: 'client-neg', company_id: 'comp-a', is_active: true, name: 'Over Credited' }
          },
          // Inactive client with same name (must be excluded)
          {
            company_id: 'comp-a',
            is_active: true,
            document_type: 'INVOICE',
            total_amount: 50000,
            received_amount: 0,
            pending_amount: 50000,
            date: new Date('2026-04-06T00:00:00.000Z'),
            client: { id: 'client-dup-off', company_id: 'comp-a', is_active: false, name: 'Sharma Traders' }
          },
          // Other company client with same name (must be excluded)
          {
            company_id: 'comp-b',
            is_active: true,
            document_type: 'INVOICE',
            total_amount: 90000,
            received_amount: 0,
            pending_amount: 90000,
            date: new Date('2026-04-06T00:00:00.000Z'),
            client: { id: 'client-dup-comp-b', company_id: 'comp-b', is_active: true, name: 'Sharma Traders' }
          }
        ],
        purchases: [
          // Two active vendors with the EXACT same name in comp-a
          {
            company_id: 'comp-a',
            is_active: true,
            document_type: 'INVOICE',
            total_amount: 18000,
            paid_amount: 3000,
            pending_amount: 15000,
            date: new Date('2026-04-01T00:00:00.000Z'),
            vendor: { id: 'vendor-dup-1', company_id: 'comp-a', is_active: true, name: 'Bharat Metals' }
          },
          {
            company_id: 'comp-a',
            is_active: true,
            document_type: 'DEBIT_NOTE',
            total_amount: 2000,
            paid_amount: 0,
            pending_amount: 0,
            date: new Date('2026-04-02T00:00:00.000Z'),
            vendor: { id: 'vendor-dup-1', company_id: 'comp-a', is_active: true, name: 'Bharat Metals' }
          },
          {
            company_id: 'comp-a',
            is_active: true,
            document_type: 'CREDIT_NOTE',
            total_amount: 500,
            paid_amount: 0,
            pending_amount: 0,
            date: new Date('2026-04-02T00:00:00.000Z'),
            vendor: { id: 'vendor-dup-1', company_id: 'comp-a', is_active: true, name: 'Bharat Metals' }
          },
          {
            company_id: 'comp-a',
            is_active: true,
            document_type: 'INVOICE',
            total_amount: 9000,
            paid_amount: 0,
            pending_amount: 9000,
            date: new Date('2026-04-03T00:00:00.000Z'),
            vendor: { id: 'vendor-dup-2', company_id: 'comp-a', is_active: true, name: 'Bharat Metals' }
          },
          // Vendor whose debit note nets balance to exactly zero (excluded)
          {
            company_id: 'comp-a',
            is_active: true,
            document_type: 'INVOICE',
            total_amount: 3000,
            paid_amount: 0,
            pending_amount: 3000,
            date: new Date('2026-04-04T00:00:00.000Z'),
            vendor: { id: 'vendor-zero', company_id: 'comp-a', is_active: true, name: 'Settled Metals' }
          },
          {
            company_id: 'comp-a',
            is_active: true,
            document_type: 'DEBIT_NOTE',
            total_amount: 3000,
            paid_amount: 0,
            pending_amount: 0,
            date: new Date('2026-04-04T00:00:00.000Z'),
            vendor: { id: 'vendor-zero', company_id: 'comp-a', is_active: true, name: 'Settled Metals' }
          },
          // Inactive vendor & other company vendor with same name (excluded)
          {
            company_id: 'comp-a',
            is_active: true,
            document_type: 'INVOICE',
            total_amount: 60000,
            paid_amount: 0,
            pending_amount: 60000,
            date: new Date('2026-04-05T00:00:00.000Z'),
            vendor: { id: 'vendor-dup-off', company_id: 'comp-a', is_active: false, name: 'Bharat Metals' }
          },
          {
            company_id: 'comp-b',
            is_active: true,
            document_type: 'INVOICE',
            total_amount: 70000,
            paid_amount: 0,
            pending_amount: 70000,
            date: new Date('2026-04-05T00:00:00.000Z'),
            vendor: { id: 'vendor-dup-comp-b', company_id: 'comp-b', is_active: true, name: 'Bharat Metals' }
          }
        ]
      };

      const db = makeDbFromFixture(dupFixture);
      const stats = await getDashboardStats(db, {
        companyId: 'comp-a',
        role: 'OWNER',
        startDate: null,
        endDate: null,
        referenceDate: istEndOfDay(2026, 4, 30)
      });

      // Duplicate-named clients remain two distinct rows with independent balances
      expect(stats.pending_collections).toEqual([
        { id: 'client-dup-2', name: 'Sharma Traders', amount: 20000 },
        { id: 'client-dup-1', name: 'Sharma Traders', amount: 8500 }
      ]);
      expect(stats.total_pending_collections).toBe(28500);

      // Duplicate-named vendors remain two distinct rows with independent balances
      expect(stats.vendor_dues).toEqual([
        { id: 'vendor-dup-1', name: 'Bharat Metals', amount: 12500 },
        { id: 'vendor-dup-2', name: 'Bharat Metals', amount: 9000 }
      ]);
      expect(stats.total_vendor_dues).toBe(21500);

      // Verify SQL groups by ID, has no Unknown fallback, and does not truncate with LIMIT
      const pendingSql = db.$queryRaw.mock.calls[2][0].strings.join('?');
      const vendorSql = db.$queryRaw.mock.calls[3][0].strings.join('?');
      expect(pendingSql).toContain('GROUP BY c.id, c.name');
      expect(pendingSql).not.toContain('Unknown Client');
      expect(pendingSql).not.toMatch(/\bLIMIT\b/i);
      expect(vendorSql).toContain('GROUP BY v.id, v.name');
      expect(vendorSql).not.toContain('Unknown Vendor');
      expect(vendorSql).not.toMatch(/\bLIMIT\b/i);
    });
  });
});
