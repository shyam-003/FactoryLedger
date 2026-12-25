const { round2 } = require('../utils/amount');
const { formatDateOnlyYmd } = require('../utils/dateFilter');

const EXPENSE_ORDER_BY = [{ date: 'desc' }, { created_at: 'desc' }, { id: 'desc' }];

const serializeExpense = (exp) => (exp ? { ...exp, date: formatDateOnlyYmd(exp.date) } : exp);

function buildExpenseWhere({ companyId, startDate = null, endDate = null, category = '', search = '' }) {
  const where = {
    company_id: companyId,
    is_active: true
  };

  if (startDate || endDate) {
    where.date = {};
    if (startDate) where.date.gte = startDate;
    if (endDate) where.date.lte = endDate;
  }

  const trimmedCategory = typeof category === 'string' ? category.trim() : '';
  if (trimmedCategory && trimmedCategory.toUpperCase() !== 'ALL') {
    where.category = trimmedCategory;
  }

  const trimmedSearch = typeof search === 'string' ? search.trim() : '';
  if (trimmedSearch) {
    where.OR = [
      { title: { contains: trimmedSearch, mode: 'insensitive' } },
      { notes: { contains: trimmedSearch, mode: 'insensitive' } }
    ];
  }

  return where;
}

function buildExpenseSummary(categoryGroups = []) {
  let totalExpenses = 0;
  let count = 0;
  let topCategory = 'N/A';
  let maxCatAmount = 0;

  for (const group of categoryGroups) {
    const groupAmount = round2(group?._sum?.amount || 0);
    const groupCount = group?._count?._all || 0;
    totalExpenses = round2(totalExpenses + groupAmount);
    count += groupCount;
    if (groupAmount > maxCatAmount && group?.category) {
      maxCatAmount = groupAmount;
      topCategory = group.category;
    }
  }

  return {
    totalExpenses,
    topCategory,
    averageExpense: count > 0 ? round2(totalExpenses / count) : 0,
    count
  };
}

async function getPaginatedExpenses(
  prisma,
  {
    companyId,
    startDate = null,
    endDate = null,
    category = '',
    search = '',
    page = 1,
    pageSize = 50,
    all = false
  }
) {
  const fetchAll = Boolean(all);
  const parsedPage = Math.max(1, parseInt(page, 10) || 1);
  const parsedPageSize = Math.min(200, Math.max(1, parseInt(pageSize, 10) || 50));

  const where = buildExpenseWhere({ companyId, startDate, endDate, category, search });

  const categoryGroups = await prisma.expense.groupBy({
    by: ['category'],
    where,
    _sum: { amount: true },
    _count: { _all: true }
  });

  const summary = buildExpenseSummary(categoryGroups);
  const totalCount = summary.count;
  const totalPages = fetchAll ? 1 : Math.max(1, Math.ceil(totalCount / parsedPageSize));
  const effectivePage = fetchAll ? 1 : Math.min(parsedPage, totalPages);
  const effectivePageSize = fetchAll ? Math.max(totalCount, 1) : parsedPageSize;
  const skip = fetchAll ? 0 : (effectivePage - 1) * effectivePageSize;

  const rawExpenses =
    totalCount > 0
      ? await prisma.expense.findMany({
          where,
          orderBy: EXPENSE_ORDER_BY,
          ...(fetchAll ? {} : { skip, take: effectivePageSize })
        })
      : [];

  return {
    expenses: rawExpenses.map(serializeExpense),
    summary,
    pagination: {
      page: effectivePage,
      pageSize: fetchAll ? effectivePageSize : parsedPageSize,
      totalCount,
      totalPages,
      hasPrevPage: !fetchAll && effectivePage > 1,
      hasNextPage: !fetchAll && effectivePage < totalPages
    }
  };
}

module.exports = {
  EXPENSE_ORDER_BY,
  serializeExpense,
  buildExpenseWhere,
  buildExpenseSummary,
  getPaginatedExpenses
};
