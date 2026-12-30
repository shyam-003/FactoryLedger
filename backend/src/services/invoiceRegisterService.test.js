const {
  buildPurchaseSummary,
  buildSalesSummary,
  listPurchases,
  listSales,
  parseRegisterPagination
} = require('./invoiceRegisterService');
const { istStartOfDay, istEndOfDay } = require('../utils/dateFilter');

describe('parseRegisterPagination', () => {
  test('opts in when either pagination parameter is present', () => {
    expect(parseRegisterPagination({})).toEqual({ pagination: null });
    expect(parseRegisterPagination({ page: '2' })).toEqual({ pagination: { page: 2, pageSize: 50 } });
    expect(parseRegisterPagination({ pageSize: '500' })).toEqual({ pagination: { page: 1, pageSize: 200 } });
  });

  test.each(['0', '-1', '2.5', '3foo', '9007199254740992', ['2', '3']])('rejects invalid page value %p', (value) => {
    expect(parseRegisterPagination({ page: value })).toEqual({ error: expect.any(String) });
    expect(parseRegisterPagination({ pageSize: value })).toEqual({ error: expect.any(String) });
  });
});

describe.each([
  { model: 'sale', relation: 'client', key: 'sales', list: listSales, summarize: buildSalesSummary, payment: 'received_amount', note: 'CREDIT_NOTE' },
  { model: 'purchase', relation: 'vendor', key: 'purchases', list: listPurchases, summarize: buildPurchaseSummary, payment: 'paid_amount', note: 'DEBIT_NOTE' }
])('$key register', ({ model, relation, key, list, summarize, payment, note }) => {
  const date = new Date('2026-06-01T00:00:00Z');
  const invoice = { id: 'ordinary', invoice_number: '29', date, document_type: 'INVOICE', taxable_amount: 100, cgst_amount: 9, sgst_amount: 9, total_amount: 118, [payment]: 30, pending_amount: 88 };
  const oldInvoice = { id: 'legacy', invoice_number: '100', date, document_type: 'INVOICE', taxable_amount: 0, total_amount: 25, [payment]: 0, pending_amount: 25 };
  const adjustmentAmounts = { taxable_amount: 20, igst_amount: 3.6, total_amount: 23.6, [payment]: 4, pending_amount: 0 };
  const adjustment = { id: 'note', invoice_number: '2', date, document_type: note, ...adjustmentAmounts };

  let db;
  let delegate;
  beforeEach(() => {
    delegate = { findMany: jest.fn(), groupBy: jest.fn() };
    db = { [model]: delegate, $transaction: jest.fn((run) => run({ [model]: delegate })) };
  });

  test('keeps the legacy natural invoice order for full-list and report callers', async () => {
    delegate.findMany.mockResolvedValue([invoice, oldInvoice, adjustment]);

    expect(await list(db, { companyId: 'company-a' })).toEqual({
      [key]: [oldInvoice, invoice, adjustment],
      summary: summarize([oldInvoice, invoice, adjustment])
    });
    expect(db.$transaction).not.toHaveBeenCalled();
    expect(delegate.findMany.mock.calls[0][0]).not.toHaveProperty('take');
  });

  test('reads one stable page and keeps company-scoped totals for the whole date range', async () => {
    delegate.groupBy
      .mockResolvedValueOnce([
        { document_type: 'INVOICE', _count: { _all: 2 }, _sum: { taxable_amount: 100, cgst_amount: 9, sgst_amount: 9, total_amount: 143, [payment]: 30, pending_amount: 113 } },
        { document_type: note, _count: { _all: 1 }, _sum: adjustmentAmounts }
      ])
      .mockResolvedValueOnce([{ document_type: 'INVOICE', _sum: { total_amount: 25 } }]);
    delegate.findMany.mockResolvedValue([adjustment]);

    const result = await list(db, {
      companyId: 'company-a',
      start: '2026-06-01',
      end: '2026-06-30',
      pagination: { page: 99, pageSize: 2 }
    });

    expect(result).toEqual({
      [key]: [adjustment],
      summary: summarize([invoice, oldInvoice, adjustment]),
      pagination: { page: 2, pageSize: 2, totalCount: 3, totalPages: 2 }
    });
    const { where } = delegate.findMany.mock.calls[0][0];
    expect(where).toEqual({
      company_id: 'company-a',
      is_active: true,
      [relation]: { is: { is_active: true } },
      date: { gte: istStartOfDay(2026, 6, 1), lte: istEndOfDay(2026, 6, 30) }
    });
    expect(delegate.findMany).toHaveBeenCalledWith(expect.objectContaining({
      orderBy: [{ date: 'desc' }, { created_at: 'desc' }, { id: 'desc' }],
      skip: 2,
      take: 2
    }));
    expect(delegate.groupBy.mock.calls[0][0].where).toEqual(where);
    expect(delegate.groupBy.mock.calls[1][0].where).toEqual({ ...where, taxable_amount: 0 });
    expect(db.$transaction).toHaveBeenCalledWith(expect.any(Function), { isolationLevel: 'RepeatableRead' });
  });

  test('returns empty results and resets the requested page when there are no matches', async () => {
    delegate.groupBy.mockResolvedValue([]);

    expect(await list(db, { companyId: 'company-a', pagination: { page: 2, pageSize: 10 } })).toEqual({
      [key]: [],
      summary: summarize([]),
      pagination: { page: 1, pageSize: 10, totalCount: 0, totalPages: 1 }
    });
    expect(delegate.findMany).not.toHaveBeenCalled();
  });

  test('applies case-insensitive search and optional category filters to paginated queries', async () => {
    delegate.groupBy
      .mockResolvedValueOnce([
        { document_type: 'INVOICE', _count: { _all: 1 }, _sum: { taxable_amount: 100, cgst_amount: 9, sgst_amount: 9, total_amount: 118, [payment]: 30, pending_amount: 88 } }
      ])
      .mockResolvedValueOnce([]);
    delegate.findMany.mockResolvedValue([invoice]);

    const result = await list(db, {
      companyId: 'company-a',
      search: '  INV-29  ',
      category: 'Raw Material',
      pagination: { page: 1, pageSize: 50 }
    });

    expect(result[key]).toEqual([invoice]);
    const descriptionField = model === 'sale' ? 'work_description' : 'description';
    const expectedWhere = {
      company_id: 'company-a',
      is_active: true,
      [relation]: { is: { is_active: true } },
      ...(model === 'purchase' ? { category: 'Raw Material' } : {}),
      OR: [
        { [relation]: { is: { name: { contains: 'INV-29', mode: 'insensitive' } } } },
        { [descriptionField]: { contains: 'INV-29', mode: 'insensitive' } },
        { invoice_number: { contains: 'INV-29', mode: 'insensitive' } }
      ]
    };
    expect(delegate.findMany.mock.calls[0][0].where).toEqual(expectedWhere);
    expect(delegate.groupBy.mock.calls[0][0].where).toEqual(expectedWhere);
  });
});
