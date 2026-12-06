const { createIncomeEntry, createOutgoingEntry, getUnifiedDaybookEntries } = require('./ledgerService');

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
            payment_date: new Date('2026-03-02'),
            amount: 20000,
            payment_method: 'NEFT',
            reference_number: 'NEFT-999',
            client: { id: 'c1', name: 'Tata Motors' },
            allocations: [{ sale_id: 'sale-101', allocated_amount: 20000 }]
          }
        ]),
        aggregate: jest.fn().mockResolvedValue({ _sum: { amount: 10000 } })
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
            payment_date: new Date('2026-03-04'),
            amount: 15000,
            payment_method: 'UPI',
            vendor: { id: 'v1', name: 'Steel Corp' },
            allocations: [{ purchase_id: 'pur-301', allocated_amount: 15000 }]
          }
        ]),
        aggregate: jest.fn().mockResolvedValue({ _sum: { amount: 5000 } })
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
});

