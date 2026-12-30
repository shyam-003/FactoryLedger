const {
  createIncomeEntry,
  createOutgoingEntry,
  getUnifiedDaybookEntries,
  filterDaybookEntries,
  paginateDaybookResult
} = require('./ledgerService');

function makeMockTx() {
  return {
    ledgerEntry: {
      create: jest.fn(({ data }) => Promise.resolve({ id: 'entry-1', ...data })),
    },
  };
}

describe('ledgerService', () => {
  test('createIncomeEntry records an INCOME entry with the given amount', async () => {
    const tx = makeMockTx();
    const result = await createIncomeEntry(tx, {
      company_id: 'company-1',
      amount: 500,
      reference_type: 'Sale',
      reference_id: 'sale-1',
      description: 'Payment received',
    });

    expect(tx.ledgerEntry.create).toHaveBeenCalledTimes(1);
    expect(result).toMatchObject({
      transaction_type: 'INCOME',
      category: 'Revenue',
      amount: 500,
      reference_type: 'Sale',
      reference_id: 'sale-1',
    });
  });

  test('createOutgoingEntry records an OUTGOING entry with the given amount', async () => {
    const tx = makeMockTx();
    const result = await createOutgoingEntry(tx, {
      company_id: 'company-1',
      amount: 250,
      reference_type: 'Expense',
      reference_id: 'expense-1',
      description: 'Rent payment',
    });

    expect(result).toMatchObject({
      transaction_type: 'OUTGOING',
      category: 'Expense',
      amount: 250,
      reference_type: 'Expense',
      reference_id: 'expense-1',
    });
  });

  test('uses provided category instead of the default when given', async () => {
    const tx = makeMockTx();
    const result = await createOutgoingEntry(tx, {
      company_id: 'company-1',
      amount: 100,
      reference_type: 'Purchase',
      description: 'Raw materials',
      category: 'Materials',
    });

    expect(result.category).toBe('Materials');
  });

  test('defaults transaction_date to now when not provided', async () => {
    const tx = makeMockTx();
    const before = Date.now();
    const result = await createIncomeEntry(tx, {
      company_id: 'company-1',
      amount: 100,
      reference_type: 'Sale',
      description: 'Test',
    });
    const after = Date.now();

    expect(result.transaction_date.getTime()).toBeGreaterThanOrEqual(before);
    expect(result.transaction_date.getTime()).toBeLessThanOrEqual(after);
  });

  test('getUnifiedDaybookEntries gathers sales, payments, purchases, expenses, and computes running balance', async () => {
    const mockPrisma = {
      sale: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'sale-101',
            date: new Date('2026-03-01'),
            total_amount: 50000,
            received_amount: 20000,
            pending_amount: 30000,
            work_description: 'Shaft machining',
            status: 'PARTIAL',
            payment_method: 'Bank Transfer',
            client: { id: 'c1', name: 'Tata Motors' }
          }
        ])
      },
      payment: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'pay-201',
            transaction_type: 'PAYMENT',
            payment_date: new Date('2026-03-02'),
            amount: 20000,
            payment_method: 'NEFT',
            reference_number: 'NEFT-999',
            client: { id: 'c1', name: 'Tata Motors' },
            allocations: [{ sale_id: 'sale-101', allocated_amount: 20000 }]
          }
        ]),
        aggregate: jest.fn(({ where }) => Promise.resolve({
          _sum: { amount: where?.transaction_type === 'REFUND' ? 0 : 10000 }
        }))
      },
      purchase: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'pur-301',
            date: new Date('2026-03-03'),
            total_amount: 15000,
            paid_amount: 15000,
            pending_amount: 0,
            description: 'Steel stock',
            status: 'PAID',
            vendor: { id: 'v1', name: 'Steel Corp' }
          }
        ])
      },
      vendorPayment: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'vpay-401',
            transaction_type: 'PAYMENT',
            payment_date: new Date('2026-03-04'),
            amount: 15000,
            payment_method: 'UPI',
            vendor: { id: 'v1', name: 'Steel Corp' },
            allocations: [{ purchase_id: 'pur-301', allocated_amount: 15000 }]
          }
        ]),
        aggregate: jest.fn(({ where }) => Promise.resolve({
          _sum: { amount: where?.transaction_type === 'REFUND' ? 0 : 5000 }
        }))
      },
      expense: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'exp-501',
            date: new Date('2026-03-05'),
            amount: 2000,
            title: 'Electricity bill',
            category: 'Utilities',
            payment_method: 'UPI'
          }
        ]),
        aggregate: jest.fn().mockResolvedValue({ _sum: { amount: 1000 } })
      },
      salaryPayment: {
        findMany: jest.fn().mockResolvedValue([]),
        aggregate: jest.fn().mockResolvedValue({ _sum: { amount_paid: 0 } })
      },
      ledgerEntry: {
        findMany: jest.fn().mockResolvedValue([]),
        aggregate: jest.fn().mockResolvedValue({ _sum: { amount: 0 } })
      }
    };

    const result = await getUnifiedDaybookEntries(mockPrisma, {
      company_id: 'company-1',
      startDate: new Date('2026-03-01'),
      endDate: new Date('2026-03-31')
    });

    expect(result.summary.openingBalance).toBe(4000); // 10000 - (5000 + 1000)
    expect(result.summary.totalSales).toBe(50000);
    expect(result.summary.totalPurchases).toBe(15000);
    expect(result.summary.moneyIn).toBe(20000);
    expect(result.summary.moneyOut).toBe(17000); // 15000 + 2000
    expect(result.summary.closingBalance).toBe(7000); // 4000 + 20000 - 17000

    expect(result.entries).toHaveLength(5);
    expect(result.entries.map(e => e.type)).toEqual([
      'SALE',
      'PAYMENT_IN',
      'PURCHASE',
      'PAYMENT_OUT',
      'EXPENSE'
    ]);
  });

  test('getUnifiedDaybookEntries records client refunds as debit (money out) and vendor refunds as credit (money in)', async () => {
    const mockPrisma = {
      sale: { findMany: jest.fn().mockResolvedValue([]) },
      payment: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'crf-1',
            transaction_type: 'REFUND',
            payment_date: new Date('2026-04-02'),
            amount: 3000,
            payment_method: 'UPI',
            reference_number: 'UPI-RF',
            notes: 'Returned client advance',
            client_id: 'c1',
            client: { id: 'c1', name: 'Tata Motors' },
            allocations: []
          }
        ]),
        aggregate: jest.fn(({ where }) => Promise.resolve({
          _sum: { amount: where?.transaction_type === 'REFUND' ? 1000 : 10000 }
        }))
      },
      purchase: { findMany: jest.fn().mockResolvedValue([]) },
      vendorPayment: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'vrf-1',
            transaction_type: 'REFUND',
            payment_date: new Date('2026-04-03'),
            amount: 1500,
            payment_method: 'NEFT',
            reference_number: 'NEFT-VRF',
            notes: 'Vendor refunded excess',
            vendor_id: 'v1',
            vendor: { id: 'v1', name: 'Steel Corp' },
            allocations: []
          }
        ]),
        aggregate: jest.fn(({ where }) => Promise.resolve({
          _sum: { amount: where?.transaction_type === 'REFUND' ? 500 : 4000 }
        }))
      },
      expense: {
        findMany: jest.fn().mockResolvedValue([]),
        aggregate: jest.fn().mockResolvedValue({ _sum: { amount: 0 } })
      },
      salaryPayment: {
        findMany: jest.fn().mockResolvedValue([]),
        aggregate: jest.fn().mockResolvedValue({ _sum: { amount_paid: 0 } })
      },
      ledgerEntry: {
        findMany: jest.fn().mockResolvedValue([]),
        aggregate: jest.fn().mockResolvedValue({ _sum: { amount: 0 } })
      }
    };

    const result = await getUnifiedDaybookEntries(mockPrisma, {
      company_id: 'company-1',
      startDate: new Date('2026-04-01'),
      endDate: new Date('2026-04-30')
    });

    // Opening = (10000 + 500) - (4000 + 1000) = 5500
    expect(result.summary.openingBalance).toBe(5500);
    expect(result.summary.moneyIn).toBe(1500);
    expect(result.summary.moneyOut).toBe(3000);
    expect(result.summary.closingBalance).toBe(4000); // 5500 - 3000 + 1500
    expect(result.entries.map(e => [e.type, e.debit, e.credit, e.balance])).toEqual([
      ['CLIENT_REFUND', 3000, null, 2500],
      ['VENDOR_REFUND', null, 1500, 4000]
    ]);
  });

  test('paginateDaybookResult filters by type/search, computes pageOpeningBalance, and preserves full-list mode when unpaginated', () => {
    const entries = [
      { id: '1', type: 'SALE', type_label: 'Sales Invoice', party: 'Alpha', reference: 'INV-1', description: 'Machining', balance: 1000 },
      { id: '2', type: 'PAYMENT_IN', type_label: 'Payment Received', party: 'Alpha', reference: 'RCPT-1', description: 'NEFT', balance: 3500 },
      { id: '3', type: 'EXPENSE', type_label: 'Direct Expense', party: 'Rent', reference: 'EXP-1', description: 'Factory rent', balance: 2500 },
      { id: '4', type: 'CLIENT_REFUND', type_label: 'Client Refund', party: 'Alpha', reference: 'CRFD-1', description: 'Advance return', balance: 2000 }
    ];
    const summary = { openingBalance: 1000, closingBalance: 2000, count: 4 };

    expect(filterDaybookEntries(entries, { type: 'REFUNDS' }).map((e) => e.id)).toEqual(['4']);
    expect(filterDaybookEntries(entries, { type: 'PAYMENTS', search: 'rent' }).map((e) => e.id)).toEqual(['3']);

    const unpaginated = paginateDaybookResult({ entries, summary });
    expect(unpaginated).toEqual({ entries, summary });

    const page1 = paginateDaybookResult({ entries, summary }, { pagination: { page: 1, pageSize: 2 } });
    expect(page1.entries.map((e) => e.id)).toEqual(['1', '2']);
    expect(page1.pagination).toEqual({
      page: 1,
      pageSize: 2,
      totalCount: 4,
      totalPages: 2,
      hasPrevPage: false,
      hasNextPage: true,
      pageOpeningBalance: 1000
    });

    const page2 = paginateDaybookResult({ entries, summary }, { pagination: { page: 2, pageSize: 2 } });
    expect(page2.entries.map((e) => e.id)).toEqual(['3', '4']);
    expect(page2.pagination.pageOpeningBalance).toBe(3500);

    const filteredPaginated = paginateDaybookResult(
      { entries, summary },
      { type: 'PAYMENTS', pagination: { page: 1, pageSize: 1 } }
    );
    expect(filteredPaginated.entries.map((e) => e.id)).toEqual(['3']);
    expect(filteredPaginated.pagination.totalCount).toBe(2);
    expect(filteredPaginated.pagination.pageOpeningBalance).toBeNull();
  });
});

