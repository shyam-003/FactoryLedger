const {
  isBankPaymentMethod,
  getBankBookEntries,
  filterBankBookEntries,
  extractPersonalOutCategories,
  paginateBankBookResult
} = require('./bankBookService');

describe('bankBookService', () => {
  test('isBankPaymentMethod excludes cash and includes bank/UPI/cheque methods', () => {
    expect(isBankPaymentMethod('CASH')).toBe(false);
    expect(isBankPaymentMethod('Cash')).toBe(false);
    expect(isBankPaymentMethod('')).toBe(false);
    expect(isBankPaymentMethod(null)).toBe(false);
    expect(isBankPaymentMethod(null, { defaultToBank: true })).toBe(true);
    expect(isBankPaymentMethod('BANK')).toBe(true);
    expect(isBankPaymentMethod('Bank Transfer')).toBe(true);
    expect(isBankPaymentMethod('UPI')).toBe(true);
    expect(isBankPaymentMethod('Cheque')).toBe(true);
  });

  test('getBankBookEntries combines non-cash entries and computes running balance from opening balance', async () => {
    const mockPrisma = {
      company: {
        findUnique: jest.fn().mockResolvedValue({ opening_bank_balance: 10000 })
      },
      payment: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'p1',
            amount: 5000,
            payment_method: 'UPI',
            payment_date: new Date('2026-05-02'),
            reference_number: 'UTR-1',
            notes: '',
            client_id: 'c1',
            client: { id: 'c1', name: 'Driftwood' },
            allocations: [{ sale_id: 's1', sale: { id: 's1', invoice_number: '281', work_description: '' } }]
          },
          {
            id: 'p2',
            amount: 2000,
            payment_method: 'CASH', // excluded from bank book
            payment_date: new Date('2026-05-02'),
            client_id: 'c1',
            client: { id: 'c1', name: 'Driftwood' },
            allocations: []
          }
        ])
      },
      vendorPayment: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'vp1',
            amount: 3000.5,
            payment_method: 'Bank Transfer',
            payment_date: new Date('2026-05-03'),
            reference_number: 'NEFT-2',
            notes: '',
            vendor_id: 'v1',
            vendor: { id: 'v1', name: 'Laxmi Wood World' },
            allocations: []
          }
        ])
      },
      expense: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'e1',
            amount: 118,
            category: 'Bank Charges',
            title: 'NEFT Fee',
            payment_method: 'BANK',
            date: new Date('2026-05-04'),
            notes: ''
          }
        ])
      },
      salaryPayment: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'sal1',
            amount_paid: 4000,
            month: '2026-05',
            payment_method: 'BANK',
            payment_date: new Date('2026-05-05'),
            employee_id: 'emp1',
            employee: { id: 'emp1', name: 'Ramesh', role: 'Operator' },
            notes: ''
          }
        ])
      },
      bankTransaction: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'bt1',
            transaction_type: 'CREDIT',
            category: 'Cash Deposit',
            amount: 1500,
            payment_method: 'BANK',
            reference_number: 'DEP-1',
            description: 'Cash deposited to bank',
            transaction_date: new Date('2026-05-06'),
            notes: ''
          }
        ])
      }
    };

    const result = await getBankBookEntries(mockPrisma, { company_id: 'comp-1' });

    expect(result.entries).toHaveLength(5);
    expect(result.entries.map(e => e.source)).toEqual([
      'CLIENT_PAYMENT',
      'VENDOR_PAYMENT',
      'EXPENSE',
      'SALARY',
      'BANK_TX'
    ]);
    expect(result.summary).toEqual({
      companyOpeningBalance: 10000,
      openingBalance: 10000,
      totalIn: 6500,
      totalOut: 7118.5,
      netChange: -618.5,
      closingBalance: 9381.5,
      count: 5
    });
    expect(result.entries[4].balance).toBe(9381.5);
  });

  test('getBankBookEntries treats client refunds as debit (money out) and vendor refunds as credit (money in)', async () => {
    const mockPrisma = {
      company: {
        findUnique: jest.fn().mockResolvedValue({ opening_bank_balance: 20000 })
      },
      payment: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'rf-1',
            transaction_type: 'REFUND',
            amount: 2500,
            payment_method: 'NEFT',
            payment_date: new Date('2026-05-03'),
            reference_number: 'NEFT-RF1',
            notes: 'Excess advance returned',
            client_id: 'c1',
            client: { id: 'c1', name: 'Driftwood' },
            allocations: []
          },
          {
            id: 'rf-cash',
            transaction_type: 'REFUND',
            amount: 500,
            payment_method: 'Cash', // excluded from bank book
            payment_date: new Date('2026-05-03'),
            client_id: 'c1',
            client: { id: 'c1', name: 'Driftwood' },
            allocations: []
          }
        ])
      },
      vendorPayment: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'vrf-1',
            transaction_type: 'REFUND',
            amount: 1200,
            payment_method: 'UPI',
            payment_date: new Date('2026-05-04'),
            reference_number: 'UPI-VRF1',
            notes: 'Vendor refunded excess',
            vendor_id: 'v1',
            vendor: { id: 'v1', name: 'Laxmi Wood World' },
            allocations: []
          }
        ])
      },
      expense: { findMany: jest.fn().mockResolvedValue([]) },
      salaryPayment: { findMany: jest.fn().mockResolvedValue([]) },
      bankTransaction: { findMany: jest.fn().mockResolvedValue([]) }
    };

    const result = await getBankBookEntries(mockPrisma, { company_id: 'comp-1' });

    expect(result.entries).toHaveLength(2);
    expect(result.entries[0]).toMatchObject({
      source: 'CLIENT_REFUND',
      type_label: 'Client Refund',
      debit: 2500,
      credit: null,
      balance: 17500
    });
    expect(result.entries[1]).toMatchObject({
      source: 'VENDOR_REFUND',
      type_label: 'Vendor Refund',
      debit: null,
      credit: 1200,
      balance: 18700
    });
    expect(result.summary).toMatchObject({
      openingBalance: 20000,
      totalIn: 1200,
      totalOut: 2500,
      closingBalance: 18700
    });
  });

  test('getBankBookEntries computes prior opening balance using DB groupBy aggregates when startDate is set', async () => {
    const mockPrisma = {
      company: { findUnique: jest.fn().mockResolvedValue({ opening_bank_balance: 10000 }) },
      payment: {
        groupBy: jest.fn().mockResolvedValue([
          { payment_method: 'UPI', transaction_type: 'PAYMENT', _sum: { amount: 5000 } },
          { payment_method: 'CASH', transaction_type: 'PAYMENT', _sum: { amount: 9000 } },
          { payment_method: 'NEFT', transaction_type: 'REFUND', _sum: { amount: 500 } }
        ]),
        findMany: jest.fn().mockResolvedValue([])
      },
      vendorPayment: {
        groupBy: jest.fn().mockResolvedValue([
          { payment_method: 'BANK', transaction_type: 'PAYMENT', _sum: { amount: 2000 } },
          { payment_method: 'UPI', transaction_type: 'REFUND', _sum: { amount: 300 } }
        ]),
        findMany: jest.fn().mockResolvedValue([])
      },
      expense: {
        groupBy: jest.fn().mockResolvedValue([
          { payment_method: 'BANK', _sum: { amount: 100 } },
          { payment_method: 'CASH', _sum: { amount: 400 } }
        ]),
        findMany: jest.fn().mockResolvedValue([])
      },
      salaryPayment: {
        groupBy: jest.fn().mockResolvedValue([
          { payment_method: null, _sum: { amount_paid: 1200 } }
        ]),
        findMany: jest.fn().mockResolvedValue([])
      },
      bankTransaction: {
        groupBy: jest.fn().mockResolvedValue([
          { transaction_type: 'CREDIT', _sum: { amount: 800 } },
          { transaction_type: 'DEBIT', _sum: { amount: 300 } }
        ]),
        findMany: jest.fn().mockResolvedValue([])
      }
    };

    const result = await getBankBookEntries(mockPrisma, {
      company_id: 'comp-1',
      startDate: new Date('2026-06-01T00:00:00.000Z')
    });

    // 10000 + (5000 + 300 + 800) - (500 + 2000 + 100 + 1200 + 300) = 10000 + 6100 - 4100 = 12000
    expect(result.summary.openingBalance).toBe(12000);
    expect(result.summary.closingBalance).toBe(12000);
    expect(mockPrisma.payment.groupBy).toHaveBeenCalledTimes(1);
    expect(mockPrisma.vendorPayment.groupBy).toHaveBeenCalledTimes(1);
    expect(mockPrisma.expense.groupBy).toHaveBeenCalledTimes(1);
    expect(mockPrisma.salaryPayment.groupBy).toHaveBeenCalledTimes(1);
    expect(mockPrisma.bankTransaction.groupBy).toHaveBeenCalledTimes(1);
  });

  test('getBankBookEntries converts IST range to UTC calendar date for DATE-column Expense queries and returns YYYY-MM-DD', async () => {
    const mockPrisma = {
      company: { findUnique: jest.fn().mockResolvedValue({ opening_bank_balance: 0 }) },
      payment: { groupBy: jest.fn().mockResolvedValue([]), findMany: jest.fn().mockResolvedValue([]) },
      vendorPayment: { groupBy: jest.fn().mockResolvedValue([]), findMany: jest.fn().mockResolvedValue([]) },
      expense: {
        groupBy: jest.fn().mockResolvedValue([]),
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'e-nov15',
            amount: 125.5,
            category: 'Bank Charges',
            title: '2AM IST Expense',
            payment_method: 'BANK',
            date: new Date('2026-11-15T00:00:00.000Z'),
            created_at: new Date('2026-11-14T20:30:00.000Z'),
            notes: ''
          }
        ])
      },
      salaryPayment: { groupBy: jest.fn().mockResolvedValue([]), findMany: jest.fn().mockResolvedValue([]) },
      bankTransaction: { groupBy: jest.fn().mockResolvedValue([]), findMany: jest.fn().mockResolvedValue([]) }
    };

    const result = await getBankBookEntries(mockPrisma, {
      company_id: 'comp-1',
      startDate: new Date('2026-11-14T18:30:00.000Z'), // 2026-11-15 00:00:00 IST
      endDate: new Date('2026-11-15T18:29:59.999Z') // 2026-11-15 23:59:59.999 IST
    });

    expect(mockPrisma.expense.groupBy).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          date: { lt: new Date('2026-11-15T00:00:00.000Z') }
        })
      })
    );
    expect(mockPrisma.expense.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          date: {
            gte: new Date('2026-11-15T00:00:00.000Z'),
            lte: new Date('2026-11-15T23:59:59.999Z')
          }
        })
      })
    );
    expect(result.entries).toHaveLength(1);
    expect(result.entries[0].date).toBe('2026-11-15');
  });

  test('paginateBankBookResult returns newest-first pages, applies source/search filters, and preserves personalOutCategories across pages', () => {
    const ascEntries = [
      { id: '1', source: 'BANK_TX', category: 'Custom EMI', debit: 1000, credit: null, party: 'Custom EMI', description: 'Car EMI', reference: 'BNK-1', type_label: 'Custom EMI', payment_method: 'NEFT', balance: 9000 },
      { id: '2', source: 'CLIENT_PAYMENT', category: 'Client Receipt', debit: null, credit: 5000, party: 'Alpha', description: 'Payment', reference: 'UTR-2', type_label: 'Client Receipt', payment_method: 'UPI', balance: 14000 },
      { id: '3', source: 'CLIENT_REFUND', category: 'Client Refund', debit: 500, credit: null, party: 'Alpha', description: 'Refund', reference: 'CRFD-3', type_label: 'Client Refund', payment_method: 'NEFT', balance: 13500 }
    ];
    const summary = { openingBalance: 10000, closingBalance: 13500, count: 3 };

    expect(extractPersonalOutCategories(ascEntries)).toEqual(['Custom EMI']);
    expect(filterBankBookEntries(ascEntries, { source: 'REFUNDS' }).map((e) => e.id)).toEqual(['3']);
    expect(filterBankBookEntries(ascEntries, { search: 'utr-2' }).map((e) => e.id)).toEqual(['2']);

    const unpaginated = paginateBankBookResult({ entries: ascEntries, summary });
    expect(unpaginated.entries.map((e) => e.id)).toEqual(['3', '2', '1']);
    expect(unpaginated).not.toHaveProperty('pagination');

    const page1 = paginateBankBookResult(
      { entries: ascEntries, summary },
      { pagination: { page: 1, pageSize: 2 } }
    );
    expect(page1.entries.map((e) => e.id)).toEqual(['3', '2']);
    expect(page1.personalOutCategories).toEqual(['Custom EMI']);
    expect(page1.pagination).toEqual({
      page: 1,
      pageSize: 2,
      totalCount: 3,
      totalPages: 2,
      hasPrevPage: false,
      hasNextPage: true
    });

    const filteredPage = paginateBankBookResult(
      { entries: ascEntries, summary },
      { source: 'REFUNDS', search: 'alpha', pagination: { page: 5, pageSize: 10 } }
    );
    expect(filteredPage.entries.map((e) => e.id)).toEqual(['3']);
    expect(filteredPage.pagination.page).toBe(1);
    expect(filteredPage.pagination.totalCount).toBe(1);
  });
});
