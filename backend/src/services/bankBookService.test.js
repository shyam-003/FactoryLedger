const { isBankPaymentMethod, getBankBookEntries } = require('./bankBookService');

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
});
