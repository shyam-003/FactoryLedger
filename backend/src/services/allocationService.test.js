const {
  planFifoAllocation,
  validateManualAllocations,
  AllocationError,
  planVendorFifoAllocation,
  validateManualVendorAllocations,
  recordClientRefund,
  recordVendorRefund,
  reallocateClientUnallocatedPayments,
  trimSaleAllocationsToCap,
  reallocateVendorUnallocatedPayments,
  trimPurchaseAllocationsToCap
} = require('./allocationService');

const sale = (id, pending, overrides = {}) => ({
  id,
  work_description: `Job ${id}`,
  pending_amount: pending,
  total_amount: pending,
  ...overrides
});

describe('planFifoAllocation', () => {
  test('allocates across invoices oldest-first until payment is exhausted (spec example)', () => {
    const pending = [
      sale('inv1', 14700),
      sale('inv2', 9600),
      sale('inv3', 50200),
      sale('inv4', 1100),
      sale('inv5', 18300)
    ];

    // full outstanding = 14700+9600+50200+1100+18300 = 93900
    const { allocations, unallocated } = planFifoAllocation(pending, 93900);

    expect(allocations).toEqual([
      { sale_id: 'inv1', allocated_amount: 14700 },
      { sale_id: 'inv2', allocated_amount: 9600 },
      { sale_id: 'inv3', allocated_amount: 50200 },
      { sale_id: 'inv4', allocated_amount: 1100 },
      { sale_id: 'inv5', allocated_amount: 18300 }
    ]);
    expect(unallocated).toBe(0);
  });

  test('partial payment fills oldest invoices first, last one partially (spec example)', () => {
    const pending = [
      sale('inv1', 14700),
      sale('inv2', 9600),
      sale('inv3', 50200),
      sale('inv4', 1100),
      sale('inv5', 18300)
    ];

    const { allocations, unallocated } = planFifoAllocation(pending, 60000);

    expect(allocations).toEqual([
      { sale_id: 'inv1', allocated_amount: 14700 },
      { sale_id: 'inv2', allocated_amount: 9600 },
      { sale_id: 'inv3', allocated_amount: 35700 }
    ]);
    expect(unallocated).toBe(0);
  });

  test('reports unallocated remainder when payment exceeds outstanding', () => {
    const { allocations, unallocated } = planFifoAllocation([sale('inv1', 5000)], 8000);
    expect(allocations).toEqual([{ sale_id: 'inv1', allocated_amount: 5000 }]);
    expect(unallocated).toBe(3000);
  });

  test('handles no pending invoices', () => {
    const { allocations, unallocated } = planFifoAllocation([], 5000);
    expect(allocations).toEqual([]);
    expect(unallocated).toBe(5000);
  });

  test('handles floating point amounts without drift', () => {
    const { allocations, unallocated } = planFifoAllocation(
      [sale('a', 0.1), sale('b', 0.2)],
      0.3
    );
    expect(allocations).toEqual([
      { sale_id: 'a', allocated_amount: 0.1 },
      { sale_id: 'b', allocated_amount: 0.2 }
    ]);
    expect(unallocated).toBe(0);
  });

  test('supports 1 paisa (0.01) balances and payments accurately', () => {
    const { allocations, unallocated } = planFifoAllocation(
      [sale('a', 100.01), sale('b', 0.01)],
      100.02
    );
    expect(allocations).toEqual([
      { sale_id: 'a', allocated_amount: 100.01 },
      { sale_id: 'b', allocated_amount: 0.01 }
    ]);
    expect(unallocated).toBe(0);
  });
});

describe('validateManualAllocations', () => {
  const pending = [sale('inv1', 14700), sale('inv2', 9600), sale('inv3', 50200)];

  test('accepts a fully allocated plan and drops zero rows', () => {
    const plan = validateManualAllocations(
      pending,
      [
        { sale_id: 'inv1', allocated_amount: 14700 },
        { sale_id: 'inv2', allocated_amount: 0 },
        { sale_id: 'inv3', allocated_amount: 35300 }
      ],
      50000
    );
    expect(plan).toEqual([
      { sale_id: 'inv1', allocated_amount: 14700 },
      { sale_id: 'inv3', allocated_amount: 35300 }
    ]);
  });

  test('rejects allocation above an invoice pending amount', () => {
    expect(() =>
      validateManualAllocations(pending, [{ sale_id: 'inv2', allocated_amount: 9601 }], 9601)
    ).toThrow(AllocationError);
  });

  test('rejects allocations totalling more than the payment', () => {
    expect(() =>
      validateManualAllocations(pending, [{ sale_id: 'inv3', allocated_amount: 50200 }], 50000)
    ).toThrow(/exceed/i);
  });

  test('allows under-allocated payments so excess can be recorded as advance credit', () => {
    const plan = validateManualAllocations(
      pending,
      [{ sale_id: 'inv1', allocated_amount: 14700 }],
      50000
    );
    expect(plan).toEqual([{ sale_id: 'inv1', allocated_amount: 14700 }]);

    const pureAdvance = validateManualAllocations(pending, [], 20000);
    expect(pureAdvance).toEqual([]);
  });

  test('rejects unknown or duplicate invoices and negative amounts', () => {
    expect(() =>
      validateManualAllocations(pending, [{ sale_id: 'nope', allocated_amount: 100 }], 100)
    ).toThrow(/not a pending invoice/i);
    expect(() =>
      validateManualAllocations(
        pending,
        [
          { sale_id: 'inv1', allocated_amount: 100 },
          { sale_id: 'inv1', allocated_amount: 100 }
        ],
        200
      )
    ).toThrow(/distinct/i);
    expect(() =>
      validateManualAllocations(pending, [{ sale_id: 'inv1', allocated_amount: -5 }], 100)
    ).toThrow(/zero or positive/i);
    expect(() =>
      validateManualAllocations(pending, [{ sale_id: 'inv1', allocated_amount: '100.123' }], 100.12)
    ).toThrow(/at most 2 decimal places/i);
  });
});

describe('planVendorFifoAllocation', () => {
  const purchase = (id, pending) => ({ id, description: `Job ${id}`, pending_amount: pending });

  test('allocates vendor payment FIFO', () => {
    const pending = [purchase('p1', 10000), purchase('p2', 5000)];
    const { allocations, unallocated } = planVendorFifoAllocation(pending, 12000);
    expect(allocations).toEqual([
      { purchase_id: 'p1', allocated_amount: 10000 },
      { purchase_id: 'p2', allocated_amount: 2000 }
    ]);
    expect(unallocated).toBe(0);
  });
});

describe('validateManualVendorAllocations', () => {
  const purchase = (id, pending) => ({ id, description: `Job ${id}`, pending_amount: pending });
  const pending = [purchase('p1', 10000), purchase('p2', 5000)];

  test('accepts valid manual vendor allocation plan', () => {
    const plan = validateManualVendorAllocations(
      pending,
      [
        { purchase_id: 'p1', allocated_amount: 8000 },
        { purchase_id: 'p2', allocated_amount: 2000 }
      ],
      10000
    );
    expect(plan).toEqual([
      { purchase_id: 'p1', allocated_amount: 8000 },
      { purchase_id: 'p2', allocated_amount: 2000 }
    ]);
  });

  test('allows under-allocated and pure advance vendor payments', () => {
    const partial = validateManualVendorAllocations(
      pending,
      [{ purchase_id: 'p1', allocated_amount: 5345.83 }],
      5346
    );
    expect(partial).toEqual([{ purchase_id: 'p1', allocated_amount: 5345.83 }]);

    const pureAdvance = validateManualVendorAllocations(pending, [], 10000);
    expect(pureAdvance).toEqual([]);
  });
});

describe('reallocateClientUnallocatedPayments', () => {
  test('reallocates freed payment amount FIFO onto next pending invoice (Jangid Decors scenario)', async () => {
    const salesState = new Map([
      ['sale-273', { id: 'sale-273', total_amount: 6608, received_amount: 6608, pending_amount: 0, status: 'PAID', is_active: true, date: new Date('2026-04-15') }],
      ['sale-310', { id: 'sale-310', total_amount: 23069, received_amount: 0, pending_amount: 23069, status: 'PENDING', is_active: true, date: new Date('2026-06-09') }]
    ]);
    const allocationsState = [
      { id: 'alloc-1', payment_id: 'pay-1', sale_id: 'sale-273', allocated_amount: 6608, sale: { is_active: true } }
    ];

    const mockTx = {
      payment: {
        findMany: jest.fn(async () => [
          {
            id: 'pay-1',
            amount: 25000,
            sale_id: null,
            allocations: allocationsState.filter(a => a.payment_id === 'pay-1')
          }
        ])
      },
      sale: {
        findMany: jest.fn(async () =>
          Array.from(salesState.values()).filter(s => s.is_active && s.pending_amount > 0.001)
        ),
        findUnique: jest.fn(async ({ where }) => salesState.get(where.id)),
        update: jest.fn(async ({ where, data }) => {
          const updated = { ...salesState.get(where.id), ...data };
          salesState.set(where.id, updated);
          return updated;
        })
      },
      paymentAllocation: {
        deleteMany: jest.fn(async () => ({ count: 0 })),
        create: jest.fn(async ({ data }) => {
          const row = { id: `alloc-${allocationsState.length + 1}`, ...data, sale: { is_active: true } };
          allocationsState.push(row);
          return row;
        }),
        update: jest.fn(async ({ where, data }) => {
          const row = allocationsState.find(a => a.id === where.id);
          Object.assign(row, data);
          return row;
        }),
        aggregate: jest.fn(async ({ where }) => ({
          _sum: {
            allocated_amount: allocationsState
              .filter(a => a.sale_id === where.sale_id)
              .reduce((s, a) => s + a.allocated_amount, 0)
          }
        }))
      }
    };

    const res = await reallocateClientUnallocatedPayments(mockTx, {
      company_id: 'comp-1',
      client_id: 'client-1'
    });

    expect(res.totalReallocated).toBe(18392);
    expect(salesState.get('sale-310').received_amount).toBe(18392);
    expect(salesState.get('sale-310').pending_amount).toBe(4677);
    expect(salesState.get('sale-310').status).toBe('PARTIAL');
  });
});

describe('trimSaleAllocationsToCap', () => {
  test('trims excess allocation when invoice total is lowered and reallocates FIFO to next pending bill', async () => {
    const salesState = new Map([
      ['sale-278', { id: 'sale-278', total_amount: 17700, received_amount: 18290, pending_amount: 0, status: 'PAID', is_active: true, date: new Date('2026-04-21') }],
      ['sale-279', { id: 'sale-279', total_amount: 5000, received_amount: 0, pending_amount: 5000, status: 'PENDING', is_active: true, date: new Date('2026-04-25') }]
    ]);
    const allocationsState = [
      { id: 'alloc-1', payment_id: 'pay-1', sale_id: 'sale-278', allocated_amount: 18290, sale: { is_active: true } }
    ];

    const mockTx = {
      payment: {
        findMany: jest.fn(async () => [
          {
            id: 'pay-1',
            amount: 18290,
            sale_id: null,
            allocations: allocationsState.filter(a => a.payment_id === 'pay-1')
          }
        ])
      },
      sale: {
        findMany: jest.fn(async () =>
          Array.from(salesState.values()).filter(s => s.is_active && s.pending_amount > 0.001)
        ),
        findUnique: jest.fn(async ({ where }) => salesState.get(where.id)),
        update: jest.fn(async ({ where, data }) => {
          const updated = { ...salesState.get(where.id), ...data };
          salesState.set(where.id, updated);
          return updated;
        })
      },
      paymentAllocation: {
        findMany: jest.fn(async ({ where }) => allocationsState.filter(a => a.sale_id === where.sale_id)),
        deleteMany: jest.fn(async () => ({ count: 0 })),
        delete: jest.fn(async ({ where }) => {
          const idx = allocationsState.findIndex(a => a.id === where.id);
          if (idx >= 0) allocationsState.splice(idx, 1);
        }),
        create: jest.fn(async ({ data }) => {
          const row = { id: `alloc-${allocationsState.length + 1}`, ...data, sale: { is_active: true } };
          allocationsState.push(row);
          return row;
        }),
        update: jest.fn(async ({ where, data }) => {
          const row = allocationsState.find(a => a.id === where.id);
          Object.assign(row, data);
          return row;
        }),
        aggregate: jest.fn(async ({ where }) => ({
          _sum: {
            allocated_amount: allocationsState
              .filter(a => a.sale_id === where.sale_id)
              .reduce((s, a) => s + a.allocated_amount, 0)
          }
        }))
      }
    };

    const result = await trimSaleAllocationsToCap(mockTx, {
      company_id: 'comp-1',
      client_id: 'client-1',
      sale_id: 'sale-278',
      newTotal: 17700
    });

    expect(result.freedAmount).toBe(590);
    expect(result.totalReallocated).toBe(590);
    expect(salesState.get('sale-278').received_amount).toBe(17700);
    expect(salesState.get('sale-278').pending_amount).toBe(0);
    expect(salesState.get('sale-278').status).toBe('PAID');
    expect(salesState.get('sale-279').received_amount).toBe(590);
    expect(salesState.get('sale-279').pending_amount).toBe(4410);
    expect(salesState.get('sale-279').status).toBe('PARTIAL');
  });
});

describe('vendor purchase reallocation on edit/delete', () => {
  test('reallocateVendorUnallocatedPayments applies freed payment FIFO after a purchase is deleted', async () => {
    const purchasesState = new Map([
      ['pur-1', { id: 'pur-1', total_amount: 5000, paid_amount: 5000, pending_amount: 0, status: 'PAID', is_active: true, date: new Date('2026-04-10') }],
      ['pur-2', { id: 'pur-2', total_amount: 12000, paid_amount: 0, pending_amount: 12000, status: 'PENDING', is_active: true, date: new Date('2026-04-20') }]
    ]);
    const allocationsState = [
      { id: 'valloc-1', payment_id: 'vpay-1', purchase_id: 'pur-1', allocated_amount: 5000, purchase: { is_active: true } }
    ];

    const mockTx = {
      vendorPayment: {
        findMany: jest.fn(async () => [
          {
            id: 'vpay-1',
            amount: 15000,
            purchase_id: null,
            allocations: allocationsState.filter(a => a.payment_id === 'vpay-1')
          }
        ])
      },
      purchase: {
        findMany: jest.fn(async () =>
          Array.from(purchasesState.values()).filter(p => p.is_active && p.pending_amount > 0.001)
        ),
        findUnique: jest.fn(async ({ where }) => purchasesState.get(where.id)),
        update: jest.fn(async ({ where, data }) => {
          const updated = { ...purchasesState.get(where.id), ...data };
          purchasesState.set(where.id, updated);
          return updated;
        })
      },
      vendorPaymentAllocation: {
        deleteMany: jest.fn(async () => ({ count: 0 })),
        create: jest.fn(async ({ data }) => {
          const row = { id: `valloc-${allocationsState.length + 1}`, ...data, purchase: { is_active: true } };
          allocationsState.push(row);
          return row;
        }),
        update: jest.fn(async ({ where, data }) => {
          const row = allocationsState.find(a => a.id === where.id);
          Object.assign(row, data);
          return row;
        }),
        aggregate: jest.fn(async ({ where }) => ({
          _sum: {
            allocated_amount: allocationsState
              .filter(a => a.purchase_id === where.purchase_id)
              .reduce((s, a) => s + a.allocated_amount, 0)
          }
        }))
      }
    };

    const res = await reallocateVendorUnallocatedPayments(mockTx, {
      company_id: 'comp-1',
      vendor_id: 'vendor-1'
    });

    expect(res.totalReallocated).toBe(10000);
    expect(purchasesState.get('pur-2').paid_amount).toBe(10000);
    expect(purchasesState.get('pur-2').pending_amount).toBe(2000);
    expect(purchasesState.get('pur-2').status).toBe('PARTIAL');
  });

  test('trimPurchaseAllocationsToCap trims excess when purchase total is lowered and reallocates FIFO', async () => {
    const purchasesState = new Map([
      ['pur-1', { id: 'pur-1', total_amount: 8000, paid_amount: 10000, pending_amount: 0, status: 'PAID', is_active: true, date: new Date('2026-04-10') }],
      ['pur-2', { id: 'pur-2', total_amount: 5000, paid_amount: 0, pending_amount: 5000, status: 'PENDING', is_active: true, date: new Date('2026-04-18') }]
    ]);
    const allocationsState = [
      { id: 'valloc-1', payment_id: 'vpay-1', purchase_id: 'pur-1', allocated_amount: 10000, purchase: { is_active: true } }
    ];

    const mockTx = {
      vendorPayment: {
        findMany: jest.fn(async () => [
          {
            id: 'vpay-1',
            amount: 10000,
            purchase_id: null,
            allocations: allocationsState.filter(a => a.payment_id === 'vpay-1')
          }
        ])
      },
      purchase: {
        findMany: jest.fn(async () =>
          Array.from(purchasesState.values()).filter(p => p.is_active && p.pending_amount > 0.001)
        ),
        findUnique: jest.fn(async ({ where }) => purchasesState.get(where.id)),
        update: jest.fn(async ({ where, data }) => {
          const updated = { ...purchasesState.get(where.id), ...data };
          purchasesState.set(where.id, updated);
          return updated;
        })
      },
      vendorPaymentAllocation: {
        findMany: jest.fn(async ({ where }) => allocationsState.filter(a => a.purchase_id === where.purchase_id)),
        deleteMany: jest.fn(async () => ({ count: 0 })),
        delete: jest.fn(async ({ where }) => {
          const idx = allocationsState.findIndex(a => a.id === where.id);
          if (idx >= 0) allocationsState.splice(idx, 1);
        }),
        create: jest.fn(async ({ data }) => {
          const row = { id: `valloc-${allocationsState.length + 1}`, ...data, purchase: { is_active: true } };
          allocationsState.push(row);
          return row;
        }),
        update: jest.fn(async ({ where, data }) => {
          const row = allocationsState.find(a => a.id === where.id);
          Object.assign(row, data);
          return row;
        }),
        aggregate: jest.fn(async ({ where }) => ({
          _sum: {
            allocated_amount: allocationsState
              .filter(a => a.purchase_id === where.purchase_id)
              .reduce((s, a) => s + a.allocated_amount, 0)
          }
        }))
      }
    };

    const res = await trimPurchaseAllocationsToCap(mockTx, {
      company_id: 'comp-1',
      vendor_id: 'vendor-1',
      purchase_id: 'pur-1',
      newTotal: 8000
    });

    expect(res.freedAmount).toBe(2000);
    expect(res.totalReallocated).toBe(2000);
    expect(purchasesState.get('pur-1').paid_amount).toBe(8000);
    expect(purchasesState.get('pur-1').pending_amount).toBe(0);
    expect(purchasesState.get('pur-1').status).toBe('PAID');
    expect(purchasesState.get('pur-2').paid_amount).toBe(2000);
    expect(purchasesState.get('pur-2').pending_amount).toBe(3000);
    expect(purchasesState.get('pur-2').status).toBe('PARTIAL');
  });
});

describe('client & vendor refunds', () => {
  test('recordClientRefund creates a REFUND payment and OUTGOING ledger entry', async () => {
    const mockTx = {
      client: {
        findFirst: jest.fn(async () => ({ id: 'client-1', name: 'Acme Corp' }))
      },
      payment: {
        create: jest.fn(async ({ data }) => ({ id: 'rf-1', ...data }))
      },
      ledgerEntry: {
        create: jest.fn(async ({ data }) => ({ id: 'le-1', ...data }))
      }
    };

    const res = await recordClientRefund({
      company_id: 'comp-1',
      client_id: 'client-1',
      amount: 2500,
      payment_method: 'UPI',
      payment_date: '2026-05-10',
      reference_number: 'UTR-77',
      notes: 'Excess advance returned'
    }, mockTx);

    expect(res.payment).toMatchObject({
      id: 'rf-1',
      client_id: 'client-1',
      transaction_type: 'REFUND',
      amount: 2500,
      payment_method: 'UPI'
    });
    expect(mockTx.ledgerEntry.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        transaction_type: 'OUTGOING',
        reference_type: 'ClientRefund',
        reference_id: 'rf-1',
        amount: 2500
      })
    }));
  });

  test('recordVendorRefund creates a REFUND vendorPayment and INCOME ledger entry', async () => {
    const mockTx = {
      vendor: {
        findFirst: jest.fn(async () => ({ id: 'vendor-1', name: 'Steel Corp' }))
      },
      vendorPayment: {
        create: jest.fn(async ({ data }) => ({ id: 'vrf-1', ...data }))
      },
      ledgerEntry: {
        create: jest.fn(async ({ data }) => ({ id: 'le-2', ...data }))
      }
    };

    const res = await recordVendorRefund({
      company_id: 'comp-1',
      vendor_id: 'vendor-1',
      amount: 1800,
      payment_method: 'NEFT',
      payment_date: '2026-05-12',
      reference_number: 'NEFT-88',
      notes: 'Returned damaged rods'
    }, mockTx);

    expect(res.payment).toMatchObject({
      id: 'vrf-1',
      vendor_id: 'vendor-1',
      transaction_type: 'REFUND',
      amount: 1800,
      payment_method: 'NEFT'
    });
    expect(mockTx.ledgerEntry.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        transaction_type: 'INCOME',
        reference_type: 'VendorRefund',
        reference_id: 'vrf-1',
        amount: 1800
      })
    }));
  });

  test('reallocateClientUnallocatedPayments does NOT reallocate already-refunded advance onto new invoices', async () => {
    const salesState = new Map([
      ['sale-1', { id: 'sale-1', total_amount: 10000, received_amount: 10000, pending_amount: 0, status: 'PAID', is_active: true, date: new Date('2026-05-01') }],
      ['sale-2', { id: 'sale-2', total_amount: 8000, received_amount: 0, pending_amount: 8000, status: 'PENDING', is_active: true, date: new Date('2026-05-10') }]
    ]);
    const allocationsState = [
      { id: 'alloc-1', payment_id: 'pay-1', sale_id: 'sale-1', allocated_amount: 10000, sale: { is_active: true } }
    ];

    // Client paid 15000 (10000 allocated, 5000 advance) and was refunded 3000 -> only 2000 remains allocatable
    const mockTx = {
      payment: {
        findMany: jest.fn(async () => [
          {
            id: 'pay-1',
            transaction_type: 'PAYMENT',
            amount: 15000,
            sale_id: null,
            allocations: allocationsState.filter(a => a.payment_id === 'pay-1')
          },
          {
            id: 'rf-1',
            transaction_type: 'REFUND',
            amount: 3000,
            sale_id: null,
            allocations: []
          }
        ])
      },
      sale: {
        aggregate: jest.fn(async () => ({ _sum: { total_amount: 0 } })),
        findMany: jest.fn(async () =>
          Array.from(salesState.values()).filter(s => s.is_active && s.pending_amount > 0.001)
        ),
        findUnique: jest.fn(async ({ where }) => salesState.get(where.id)),
        update: jest.fn(async ({ where, data }) => {
          const updated = { ...salesState.get(where.id), ...data };
          salesState.set(where.id, updated);
          return updated;
        })
      },
      paymentAllocation: {
        deleteMany: jest.fn(async () => ({ count: 0 })),
        create: jest.fn(async ({ data }) => {
          const row = { id: `alloc-${allocationsState.length + 1}`, ...data, sale: { is_active: true } };
          allocationsState.push(row);
          return row;
        }),
        update: jest.fn(async ({ where, data }) => {
          const row = allocationsState.find(a => a.id === where.id);
          Object.assign(row, data);
          return row;
        }),
        aggregate: jest.fn(async ({ where }) => ({
          _sum: {
            allocated_amount: allocationsState
              .filter(a => a.sale_id === where.sale_id)
              .reduce((s, a) => s + a.allocated_amount, 0)
          }
        }))
      }
    };

    const res = await reallocateClientUnallocatedPayments(mockTx, {
      company_id: 'comp-1',
      client_id: 'client-1'
    });

    expect(res.totalReallocated).toBe(2000);
    expect(salesState.get('sale-2').received_amount).toBe(2000);
    expect(salesState.get('sale-2').pending_amount).toBe(6000);
    expect(salesState.get('sale-2').status).toBe('PARTIAL');
  });

  test('reallocateVendorUnallocatedPayments skips fully refunded vendor advance', async () => {
    const purchasesState = new Map([
      ['pur-1', { id: 'pur-1', total_amount: 10000, paid_amount: 10000, pending_amount: 0, status: 'PAID', is_active: true, date: new Date('2026-05-01') }],
      ['pur-2', { id: 'pur-2', total_amount: 6000, paid_amount: 0, pending_amount: 6000, status: 'PENDING', is_active: true, date: new Date('2026-05-12') }]
    ]);
    const allocationsState = [
      { id: 'valloc-1', payment_id: 'vpay-1', purchase_id: 'pur-1', allocated_amount: 10000, purchase: { is_active: true } }
    ];

    // Paid 15000 (5000 advance) and vendor refunded full 5000 -> 0 allocatable to pur-2
    const mockTx = {
      vendorPayment: {
        findMany: jest.fn(async () => [
          {
            id: 'vpay-1',
            transaction_type: 'PAYMENT',
            amount: 15000,
            purchase_id: null,
            allocations: allocationsState.filter(a => a.payment_id === 'vpay-1')
          },
          {
            id: 'vrf-1',
            transaction_type: 'REFUND',
            amount: 5000,
            purchase_id: null,
            allocations: []
          }
        ])
      },
      purchase: {
        aggregate: jest.fn(async () => ({ _sum: { total_amount: 0 } })),
        findMany: jest.fn(async () =>
          Array.from(purchasesState.values()).filter(p => p.is_active && p.pending_amount > 0.001)
        ),
        findUnique: jest.fn(async ({ where }) => purchasesState.get(where.id)),
        update: jest.fn(async ({ where, data }) => {
          const updated = { ...purchasesState.get(where.id), ...data };
          purchasesState.set(where.id, updated);
          return updated;
        })
      },
      vendorPaymentAllocation: {
        deleteMany: jest.fn(async () => ({ count: 0 })),
        create: jest.fn(),
        update: jest.fn(),
        aggregate: jest.fn()
      }
    };

    const res = await reallocateVendorUnallocatedPayments(mockTx, {
      company_id: 'comp-1',
      vendor_id: 'vendor-1'
    });

    expect(res.totalReallocated).toBe(0);
    expect(purchasesState.get('pur-2').paid_amount).toBe(0);
    expect(purchasesState.get('pur-2').pending_amount).toBe(6000);
    expect(mockTx.vendorPaymentAllocation.create).not.toHaveBeenCalled();
  });
});
