const { parseCliArgs, runPartyReallocation } = require('./reallocateParties');

describe('reallocateParties script', () => {
  test('parseCliArgs defaults to dry-run and parses --apply, --company, and --json', () => {
    expect(parseCliArgs([])).toMatchObject({ dryRun: true, apply: false, companyId: null, json: false });
    expect(parseCliArgs(['--dry-run'])).toMatchObject({ dryRun: true, apply: false });
    expect(parseCliArgs(['--apply', '--company', 'comp-1', '--json'])).toMatchObject({
      dryRun: false,
      apply: true,
      companyId: 'comp-1',
      json: true
    });
    expect(parseCliArgs(['--company=comp-2'])).toMatchObject({ dryRun: true, companyId: 'comp-2' });
  });

  test('dry-run reports changes without performing any database writes', async () => {
    const db = {
      company: { findMany: jest.fn(async () => [{ id: 'comp-1', name: 'Acme' }]) },
      client: { findMany: jest.fn(async () => [{ id: 'c1', name: 'Client One' }]) },
      vendor: { findMany: jest.fn(async () => [{ id: 'v1', name: 'Vendor One' }]) },
      payment: {
        findMany: jest.fn(async () => [
          { id: 'p1', transaction_type: 'PAYMENT', amount: 2500, sale_id: null, allocations: [] }
        ])
      },
      sale: {
        findMany: jest.fn(async () => [
          { id: 's1', invoice_number: 'INV-1', total_amount: 4000, received_amount: 0, pending_amount: 4000, status: 'PENDING' }
        ]),
        update: jest.fn()
      },
      vendorPayment: {
        findMany: jest.fn(async () => [])
      },
      purchase: {
        findMany: jest.fn(async () => []),
        update: jest.fn()
      },
      paymentAllocation: { create: jest.fn(), update: jest.fn(), deleteMany: jest.fn() },
      $transaction: jest.fn()
    };

    const report = await runPartyReallocation(db, { dryRun: true });
    expect(report.mode).toBe('dry-run');
    expect(report.clientsChanged).toHaveLength(1);
    expect(report.clientsChanged[0].totalReallocated).toBe(2500);
    expect(report.vendorsChanged).toHaveLength(0);
    expect(report.totalClientAmountReallocated).toBe(2500);
    expect(db.$transaction).not.toHaveBeenCalled();
    expect(db.sale.update).not.toHaveBeenCalled();
    expect(db.paymentAllocation.create).not.toHaveBeenCalled();
  });

  test('apply mode executes transactions only for parties needing reallocation', async () => {
    const saleRow = {
      id: 's1',
      invoice_number: 'INV-1',
      total_amount: 4000,
      received_amount: 0,
      pending_amount: 4000,
      status: 'PENDING'
    };
    const allocations = [];
    const db = {
      company: { findMany: jest.fn(async () => [{ id: 'comp-1', name: 'Acme' }]) },
      client: { findMany: jest.fn(async () => [{ id: 'c1', name: 'Client One' }]) },
      vendor: { findMany: jest.fn(async () => [{ id: 'v1', name: 'Vendor Clean' }]) },
      payment: {
        findMany: jest.fn(async () => [
          { id: 'p1', transaction_type: 'PAYMENT', amount: 2500, sale_id: null, allocations }
        ])
      },
      sale: {
        findMany: jest.fn(async () => (saleRow.pending_amount > 0.001 ? [saleRow] : [])),
        findUnique: jest.fn(async () => saleRow),
        update: jest.fn(async ({ data }) => Object.assign(saleRow, data))
      },
      paymentAllocation: {
        deleteMany: jest.fn(async () => ({ count: 0 })),
        create: jest.fn(async ({ data }) => {
          const row = { id: 'a1', ...data, sale: { is_active: true } };
          allocations.push(row);
          return row;
        }),
        aggregate: jest.fn(async () => ({
          _sum: { allocated_amount: allocations.reduce((s, a) => s + a.allocated_amount, 0) }
        }))
      },
      vendorPayment: { findMany: jest.fn(async () => []) },
      purchase: { findMany: jest.fn(async () => []) },
      $transaction: jest.fn((fn) => fn(db))
    };

    const report = await runPartyReallocation(db, { dryRun: false });
    expect(report.mode).toBe('apply');
    expect(report.clientsChanged).toHaveLength(1);
    expect(report.clientsChanged[0].totalReallocated).toBe(2500);
    expect(report.vendorsChanged).toHaveLength(0);
    expect(db.$transaction).toHaveBeenCalledTimes(1);
    expect(saleRow.received_amount).toBe(2500);
    expect(saleRow.pending_amount).toBe(1500);
    expect(saleRow.status).toBe('PARTIAL');
  });
});
