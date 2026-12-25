const {
  EXPENSE_ORDER_BY,
  buildExpenseWhere,
  buildExpenseSummary,
  getPaginatedExpenses
} = require('./expenseService');

describe('expenseService', () => {
  test('buildExpenseWhere builds PostgreSQL date, category, and case-insensitive search filters', () => {
    const startDate = new Date('2026-11-01T00:00:00.000Z');
    const endDate = new Date('2026-11-30T23:59:59.999Z');

    const where = buildExpenseWhere({
      companyId: 'comp-1',
      startDate,
      endDate,
      category: 'Rent',
      search: '  office  '
    });

    expect(where).toEqual({
      company_id: 'comp-1',
      is_active: true,
      date: { gte: startDate, lte: endDate },
      category: 'Rent',
      OR: [
        { title: { contains: 'office', mode: 'insensitive' } },
        { notes: { contains: 'office', mode: 'insensitive' } }
      ]
    });
  });

  test('buildExpenseWhere ignores ALL/empty category and blank search', () => {
    const where = buildExpenseWhere({
      companyId: 'comp-1',
      category: 'ALL',
      search: '   '
    });

    expect(where).toEqual({
      company_id: 'comp-1',
      is_active: true
    });
  });

  test('buildExpenseSummary aggregates totals, counts, average, and topCategory across groups', () => {
    const summary = buildExpenseSummary([
      { category: 'Bank Charges', _sum: { amount: 1500.5 }, _count: { _all: 10 } },
      { category: 'Rent', _sum: { amount: 50000 }, _count: { _all: 55 } }
    ]);

    expect(summary).toEqual({
      totalExpenses: 51500.5,
      topCategory: 'Rent',
      averageExpense: 792.32,
      count: 65
    });

    expect(buildExpenseSummary([])).toEqual({
      totalExpenses: 0,
      topCategory: 'N/A',
      averageExpense: 0,
      count: 0
    });
  });

  test('getPaginatedExpenses pages 65 matching rows as 50 on page 1, 15 on page 2, and clamps out-of-range page', async () => {
    const page1Rows = Array.from({ length: 50 }, (_, i) => ({
      id: `exp-${i + 1}`,
      title: `Expense ${i + 1}`,
      category: 'Rent',
      amount: 100,
      date: new Date('2026-11-15T00:00:00.000Z')
    }));
    const page2Rows = Array.from({ length: 15 }, (_, i) => ({
      id: `exp-${i + 51}`,
      title: `Expense ${i + 51}`,
      category: 'Rent',
      amount: 100,
      date: new Date('2026-11-14T00:00:00.000Z')
    }));

    const mockPrisma = {
      expense: {
        groupBy: jest.fn().mockResolvedValue([
          { category: 'Rent', _sum: { amount: 6500 }, _count: { _all: 65 } }
        ]),
        findMany: jest
          .fn()
          .mockResolvedValueOnce(page1Rows)
          .mockResolvedValueOnce(page2Rows)
          .mockResolvedValueOnce(page2Rows)
      }
    };

    // Page 1
    const res1 = await getPaginatedExpenses(mockPrisma, {
      companyId: 'comp-1',
      category: 'Rent',
      page: 1,
      pageSize: 50
    });
    expect(mockPrisma.expense.findMany).toHaveBeenNthCalledWith(1, {
      where: { company_id: 'comp-1', is_active: true, category: 'Rent' },
      orderBy: EXPENSE_ORDER_BY,
      skip: 0,
      take: 50
    });
    expect(res1.expenses).toHaveLength(50);
    expect(res1.expenses[0].date).toBe('2026-11-15');
    expect(res1.summary).toEqual({
      totalExpenses: 6500,
      topCategory: 'Rent',
      averageExpense: 100,
      count: 65
    });
    expect(res1.pagination).toEqual({
      page: 1,
      pageSize: 50,
      totalCount: 65,
      totalPages: 2,
      hasPrevPage: false,
      hasNextPage: true
    });

    // Page 2
    const res2 = await getPaginatedExpenses(mockPrisma, {
      companyId: 'comp-1',
      category: 'Rent',
      page: 2,
      pageSize: 50
    });
    expect(mockPrisma.expense.findMany).toHaveBeenNthCalledWith(2, {
      where: { company_id: 'comp-1', is_active: true, category: 'Rent' },
      orderBy: EXPENSE_ORDER_BY,
      skip: 50,
      take: 50
    });
    expect(res2.expenses).toHaveLength(15);
    expect(res2.pagination).toEqual({
      page: 2,
      pageSize: 50,
      totalCount: 65,
      totalPages: 2,
      hasPrevPage: true,
      hasNextPage: false
    });

    // Requesting page 5 clamps to page 2
    const resClamped = await getPaginatedExpenses(mockPrisma, {
      companyId: 'comp-1',
      category: 'Rent',
      page: 5,
      pageSize: 50
    });
    expect(resClamped.pagination.page).toBe(2);
    expect(mockPrisma.expense.findMany).toHaveBeenNthCalledWith(3, {
      where: { company_id: 'comp-1', is_active: true, category: 'Rent' },
      orderBy: EXPENSE_ORDER_BY,
      skip: 50,
      take: 50
    });
  });

  test('getPaginatedExpenses fetches all matching rows without skip/take when all=true', async () => {
    const allRows = Array.from({ length: 65 }, (_, i) => ({
      id: `exp-${i + 1}`,
      title: `Expense ${i + 1}`,
      category: 'Rent',
      amount: 100,
      date: new Date('2026-11-15T00:00:00.000Z')
    }));
    const mockPrisma = {
      expense: {
        groupBy: jest.fn().mockResolvedValue([
          { category: 'Rent', _sum: { amount: 6500 }, _count: { _all: 65 } }
        ]),
        findMany: jest.fn().mockResolvedValue(allRows)
      }
    };

    const res = await getPaginatedExpenses(mockPrisma, {
      companyId: 'comp-1',
      all: true
    });

    expect(mockPrisma.expense.findMany).toHaveBeenCalledWith({
      where: { company_id: 'comp-1', is_active: true },
      orderBy: EXPENSE_ORDER_BY
    });
    expect(res.expenses).toHaveLength(65);
    expect(res.summary.count).toBe(65);
    expect(res.pagination.totalPages).toBe(1);
    expect(res.pagination.hasNextPage).toBe(false);
  });

  test('getPaginatedExpenses skips findMany when groupBy returns zero matching rows', async () => {
    const mockPrisma = {
      expense: {
        groupBy: jest.fn().mockResolvedValue([]),
        findMany: jest.fn()
      }
    };

    const res = await getPaginatedExpenses(mockPrisma, {
      companyId: 'comp-1',
      search: 'nonexistent',
      page: 3
    });

    expect(mockPrisma.expense.findMany).not.toHaveBeenCalled();
    expect(res.expenses).toEqual([]);
    expect(res.summary).toEqual({
      totalExpenses: 0,
      topCategory: 'N/A',
      averageExpense: 0,
      count: 0
    });
    expect(res.pagination).toEqual({
      page: 1,
      pageSize: 50,
      totalCount: 0,
      totalPages: 1,
      hasPrevPage: false,
      hasNextPage: false
    });
  });
});
