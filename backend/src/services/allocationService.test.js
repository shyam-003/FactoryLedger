const {
  planFifoAllocation,
  validateManualAllocations,
  AllocationError,
  planVendorFifoAllocation,
  validateManualVendorAllocations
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

  test('rejects under-allocated payments (no advance credit yet)', () => {
    expect(() =>
      validateManualAllocations(pending, [{ sale_id: 'inv1', allocated_amount: 14700 }], 50000)
    ).toThrow(/fully allocated/i);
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
});
