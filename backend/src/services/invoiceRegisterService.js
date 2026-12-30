const { round2 } = require('../utils/amount');
const { buildDateRange, applyDateFilter } = require('../utils/dateFilter');
const { sortInvoices } = require('../utils/invoiceSort');
const { parseOptionalPagination } = require('../utils/pagination');

const SALES = {
  model: 'sale',
  relation: 'client',
  resultKey: 'sales',
  totalKey: 'totalSales',
  paymentField: 'received_amount',
  paymentTotalKey: 'totalReceived',
  noteTypes: ['CREDIT_NOTE'],
  descriptionField: 'work_description',
  supportsCategory: false
};

const PURCHASES = {
  model: 'purchase',
  relation: 'vendor',
  resultKey: 'purchases',
  totalKey: 'totalPurchased',
  paymentField: 'paid_amount',
  paymentTotalKey: 'totalPaid',
  noteTypes: ['DEBIT_NOTE', 'CREDIT_NOTE'],
  descriptionField: 'description',
  supportsCategory: true
};

function parseRegisterPagination(query) {
  return parseOptionalPagination(query, { defaultPageSize: 50, maxPageSize: 200 });
}

function createSummary(register, count) {
  return {
    totalTaxable: 0,
    totalCgst: 0,
    totalSgst: 0,
    totalIgst: 0,
    totalGst: 0,
    totalTransport: 0,
    totalRoundOff: 0,
    [register.totalKey]: 0,
    [register.paymentTotalKey]: 0,
    totalPending: 0,
    count
  };
}

function addInvoiceTotals(summary, invoice, taxable, register) {
  const isNote = register.noteTypes.includes(invoice.document_type);
  const sign = isNote ? -1 : 1;
  const cgst = invoice.cgst_amount || 0;
  const sgst = invoice.sgst_amount || 0;
  const igst = invoice.igst_amount || 0;
  const amount = invoice.total_amount || 0;

  summary.totalTaxable = round2(summary.totalTaxable + sign * taxable);
  summary.totalCgst = round2(summary.totalCgst + sign * cgst);
  summary.totalSgst = round2(summary.totalSgst + sign * sgst);
  summary.totalIgst = round2(summary.totalIgst + sign * igst);
  summary.totalGst = round2(summary.totalGst + sign * (cgst + sgst + igst));
  summary.totalTransport = round2(summary.totalTransport + sign * (invoice.transport_amount || 0));
  summary.totalRoundOff = round2(summary.totalRoundOff + sign * (invoice.round_off || 0));
  summary[register.totalKey] = round2(summary[register.totalKey] + sign * amount);
  summary[register.paymentTotalKey] = round2(summary[register.paymentTotalKey] + (isNote ? 0 : (invoice[register.paymentField] || 0)));
  summary.totalPending = round2(summary.totalPending + (isNote ? -amount : (invoice.pending_amount || 0)));
}

function buildSummary(invoices, register) {
  const summary = createSummary(register, invoices.length);
  for (const invoice of invoices) {
    addInvoiceTotals(summary, invoice, invoice.taxable_amount || invoice.total_amount || 0, register);
  }
  summary.totalPending = Math.max(0, summary.totalPending);
  return summary;
}

async function getRegisterSummary(model, where, register) {
  const [totals, legacyTaxableTotals] = await Promise.all([
    model.groupBy({
      by: ['document_type'],
      where,
      _count: { _all: true },
      _sum: {
        taxable_amount: true,
        cgst_amount: true,
        sgst_amount: true,
        igst_amount: true,
        transport_amount: true,
        round_off: true,
        total_amount: true,
        pending_amount: true,
        [register.paymentField]: true
      }
    }),
    // Older records with zero taxable_amount use total_amount as their taxable value.
    model.groupBy({
      by: ['document_type'],
      where: { ...where, taxable_amount: 0 },
      _sum: { total_amount: true }
    })
  ]);
  const fallbackByType = new Map(
    legacyTaxableTotals.map(({ document_type, _sum }) => [document_type, _sum.total_amount || 0])
  );
  const count = totals.reduce((sum, row) => sum + row._count._all, 0);
  const summary = createSummary(register, count);
  for (const { document_type, _sum } of totals) {
    const taxable = (_sum.taxable_amount || 0) + (fallbackByType.get(document_type) || 0);
    addInvoiceTotals(summary, { document_type, ..._sum }, taxable, register);
  }
  summary.totalPending = Math.max(0, summary.totalPending);
  return summary;
}

async function listRegister(prisma, { companyId, start, end, search, category, pagination }, register) {
  const { startDate, endDate } = buildDateRange('custom', start, end);
  const where = {
    company_id: companyId,
    is_active: true,
    [register.relation]: { is: { is_active: true } }
  };

  const trimmedCategory = typeof category === 'string' ? category.trim() : '';
  if (register.supportsCategory && trimmedCategory && trimmedCategory.toUpperCase() !== 'ALL') {
    where.category = trimmedCategory;
  }

  const trimmedSearch = typeof search === 'string' ? search.trim() : '';
  if (trimmedSearch) {
    where.OR = [
      { [register.relation]: { is: { name: { contains: trimmedSearch, mode: 'insensitive' } } } },
      { [register.descriptionField]: { contains: trimmedSearch, mode: 'insensitive' } },
      { invoice_number: { contains: trimmedSearch, mode: 'insensitive' } }
    ];
  }

  const query = applyDateFilter({
    where,
    orderBy: [{ date: 'desc' }, { created_at: 'desc' }],
    include: {
      [register.relation]: { select: { name: true, company_name: true, gst_number: true } }
    }
  }, startDate, endDate, 'date');

  if (!pagination) {
    const rows = sortInvoices(await prisma[register.model].findMany(query), 'desc');
    return { [register.resultKey]: rows, summary: buildSummary(rows, register) };
  }

  // Read totals and page rows from the same database snapshot.
  return prisma.$transaction(async (tx) => {
    const model = tx[register.model];
    const summary = await getRegisterSummary(model, query.where, register);
    const { pageSize } = pagination;
    const totalCount = summary.count;
    const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
    const page = Math.min(pagination.page, totalPages);

    const rows = totalCount === 0 ? [] : await model.findMany({
      ...query,
      orderBy: [...query.orderBy, { id: 'desc' }],
      skip: (page - 1) * pageSize,
      take: pageSize
    });

    return {
      [register.resultKey]: rows,
      summary,
      pagination: { page, pageSize, totalCount, totalPages }
    };
  }, { isolationLevel: 'RepeatableRead' });
}

module.exports = {
  parseRegisterPagination,
  listSales: (prisma, options) => listRegister(prisma, options, SALES),
  listPurchases: (prisma, options) => listRegister(prisma, options, PURCHASES),
  buildSalesSummary: (sales) => buildSummary(sales, SALES),
  buildPurchaseSummary: (purchases) => buildSummary(purchases, PURCHASES)
};
