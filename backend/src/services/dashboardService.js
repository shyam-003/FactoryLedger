const { Prisma } = require('@prisma/client');
const {
  getIstCalendarParts,
  istStartOfDay,
  toUtcDateRangeFromIst
} = require('../utils/dateFilter');
const { round2 } = require('../utils/amount');

function buildPrismaDateCondition(field, startDate, endDate) {
  if (!startDate && !endDate) return {};
  const range = {};
  if (startDate) range.gte = startDate;
  if (endDate) range.lte = endDate;
  return { [field]: range };
}

function formatYearMonth(year, month) {
  return `${year}-${String(month).padStart(2, '0')}`;
}

/**
 * Resolves the contiguous IST monthly window for `profit_trend`.
 * - For open-ended ("All Time") or ranges < 90 days: always returns exactly 6 IST
 *   calendar months ending on `endDate || referenceDate` (safe on 31st-of-month dates).
 * - For ranges >= 90 days (e.g. Indian Financial Year starting April 1): uses pure
 *   IST `(year, month)` bounds so UTC servers never emit a spurious March or skip months.
 */
function resolveProfitTrendWindow(startDate, endDate, referenceDate = new Date()) {
  const trendEndDate = endDate || referenceDate;
  const endParts = getIstCalendarParts(trendEndDate);
  const endMonthIndex = endParts.year * 12 + (endParts.month - 1);

  const useSixMonthFallback =
    !startDate || Math.ceil((trendEndDate - startDate) / (1000 * 60 * 60 * 24)) < 90;

  let startMonthIndex;
  let trendStartDate;

  if (useSixMonthFallback) {
    startMonthIndex = endMonthIndex - 5;
    const startYear = Math.floor(startMonthIndex / 12);
    const startMonth = (startMonthIndex % 12) + 1;
    trendStartDate = istStartOfDay(startYear, startMonth, 1);
  } else {
    const startParts = getIstCalendarParts(startDate);
    startMonthIndex = startParts.year * 12 + (startParts.month - 1);
    trendStartDate = startDate;
  }

  const monthKeys = [];
  for (let idx = startMonthIndex; idx <= endMonthIndex; idx++) {
    const year = Math.floor(idx / 12);
    const month = (idx % 12) + 1;
    monthKeys.push(formatYearMonth(year, month));
  }

  return { trendStartDate, trendEndDate, monthKeys };
}

function summarizeSaleGroups(saleGroups = []) {
  let total_sales = 0;
  let total_received = 0;
  let raw_pending_receivables = 0;

  for (const row of saleGroups) {
    const totalAmt = round2(row._sum?.total_amount || 0);
    const receivedAmt = round2(row._sum?.received_amount || 0);
    const pendingAmt = round2(row._sum?.pending_amount || 0);

    if (row.document_type === 'CREDIT_NOTE') {
      total_sales = round2(total_sales - totalAmt);
      raw_pending_receivables = round2(raw_pending_receivables - totalAmt);
    } else {
      total_sales = round2(total_sales + totalAmt);
      total_received = round2(total_received + receivedAmt);
      raw_pending_receivables = round2(raw_pending_receivables + pendingAmt);
    }
  }

  return {
    total_sales,
    total_received,
    total_pending_receivables: Math.max(0, raw_pending_receivables)
  };
}

function summarizePurchaseGroups(purchaseGroups = []) {
  let total_purchases = 0;
  let total_purchases_paid = 0;
  let raw_pending_payables = 0;

  for (const row of purchaseGroups) {
    const isNote = row.document_type === 'DEBIT_NOTE' || row.document_type === 'CREDIT_NOTE';
    const totalAmt = round2(row._sum?.total_amount || 0);
    const paidAmt = round2(row._sum?.paid_amount || 0);
    const pendingAmt = round2(row._sum?.pending_amount || 0);

    if (isNote) {
      total_purchases = round2(total_purchases - totalAmt);
      raw_pending_payables = round2(raw_pending_payables - totalAmt);
    } else {
      total_purchases = round2(total_purchases + totalAmt);
      total_purchases_paid = round2(total_purchases_paid + paidAmt);
      raw_pending_payables = round2(raw_pending_payables + pendingAmt);
    }
  }

  return {
    total_purchases,
    total_purchases_paid,
    total_pending_payables: Math.max(0, raw_pending_payables)
  };
}

function summarizeLedgerGroups(ledgerGroups = []) {
  let money_in = 0;
  let money_out = 0;

  for (const row of ledgerGroups) {
    const amt = round2(row._sum?.amount || 0);
    if (row.transaction_type === 'INCOME') {
      money_in = round2(money_in + amt);
    } else if (row.transaction_type === 'OUTGOING') {
      money_out = round2(money_out + amt);
    }
  }

  return {
    money_in,
    money_out,
    net_position: round2(money_in - money_out)
  };
}

function normalizeDueRows(rows = []) {
  const items = rows
    .map((row) => ({
      id: row.id,
      name: row.name,
      amount: round2(Number(row.amount || 0))
    }))
    .filter((item) => item.amount > 0.001)
    .sort((a, b) => b.amount - a.amount);

  const total = round2(items.reduce((sum, item) => sum + item.amount, 0));
  return { items, total };
}

function buildProfitTrend(monthKeys = [], profitRows = []) {
  const byMonth = new Map();
  for (const row of profitRows) {
    byMonth.set(row.name, round2(Number(row.profit || 0)));
  }

  const profit_trend = monthKeys.map((name) => ({
    name,
    profit: byMonth.has(name) ? byMonth.get(name) : 0
  }));

  let trend_direction = 'stable';
  if (profit_trend.length >= 2) {
    const lastProfit = profit_trend[profit_trend.length - 1].profit;
    const prevProfit = profit_trend[profit_trend.length - 2].profit;
    if (lastProfit > prevProfit) {
      trend_direction = 'increasing';
    } else if (lastProfit < prevProfit) {
      trend_direction = 'decreasing';
    }
  }

  return { profit_trend, trend_direction };
}

function getCashFlowSeriesSql(
  db,
  { companyId, isOwner, startDate, endDate, expenseRange, bucketFormat }
) {
  const saleStart = startDate ? Prisma.sql`AND s.date >= (${startDate} AT TIME ZONE 'UTC')` : Prisma.empty;
  const saleEnd = endDate ? Prisma.sql`AND s.date <= (${endDate} AT TIME ZONE 'UTC')` : Prisma.empty;
  const purchaseStart = startDate ? Prisma.sql`AND p.date >= (${startDate} AT TIME ZONE 'UTC')` : Prisma.empty;
  const purchaseEnd = endDate ? Prisma.sql`AND p.date <= (${endDate} AT TIME ZONE 'UTC')` : Prisma.empty;
  const expenseStart = expenseRange.startDate
    ? Prisma.sql`AND e.date >= (${expenseRange.startDate} AT TIME ZONE 'UTC')::date`
    : Prisma.empty;
  const expenseEnd = expenseRange.endDate
    ? Prisma.sql`AND e.date <= (${expenseRange.endDate} AT TIME ZONE 'UTC')::date`
    : Prisma.empty;
  const salaryStart = startDate
    ? Prisma.sql`AND sp.payment_date >= (${startDate} AT TIME ZONE 'UTC')`
    : Prisma.empty;
  const salaryEnd = endDate
    ? Prisma.sql`AND sp.payment_date <= (${endDate} AT TIME ZONE 'UTC')`
    : Prisma.empty;

  const salaryBranch = isOwner
    ? Prisma.sql`
        UNION ALL
        SELECT
          TO_CHAR((sp.payment_date AT TIME ZONE 'UTC') AT TIME ZONE 'Asia/Kolkata', ${bucketFormat}) AS bucket,
          0::double precision AS revenue,
          0::double precision AS pending,
          COALESCE(sp.amount_paid, 0) AS expense
        FROM "SalaryPayment" sp
        INNER JOIN "Employee" emp
          ON emp.id = sp.employee_id
          AND emp.company_id = ${companyId}
          AND emp.is_active = true
        WHERE sp.company_id = ${companyId}
          ${salaryStart}
          ${salaryEnd}
      `
    : Prisma.empty;

  return db.$queryRaw(Prisma.sql`
    SELECT
      bucket AS name,
      COALESCE(SUM(revenue), 0)::double precision AS revenue,
      COALESCE(SUM(pending), 0)::double precision AS pending,
      COALESCE(SUM(expense), 0)::double precision AS expense
    FROM (
      SELECT
        TO_CHAR((s.date AT TIME ZONE 'UTC') AT TIME ZONE 'Asia/Kolkata', ${bucketFormat}) AS bucket,
        COALESCE(s.received_amount, 0) AS revenue,
        COALESCE(s.pending_amount, 0) AS pending,
        0::double precision AS expense
      FROM "Sale" s
      INNER JOIN "Client" c
        ON c.id = s.client_id
        AND c.company_id = ${companyId}
        AND c.is_active = true
      WHERE s.company_id = ${companyId}
        AND s.is_active = true
        ${saleStart}
        ${saleEnd}

      UNION ALL

      SELECT
        TO_CHAR((p.date AT TIME ZONE 'UTC') AT TIME ZONE 'Asia/Kolkata', ${bucketFormat}) AS bucket,
        0::double precision AS revenue,
        0::double precision AS pending,
        COALESCE(p.paid_amount, 0) AS expense
      FROM "Purchase" p
      INNER JOIN "Vendor" v
        ON v.id = p.vendor_id
        AND v.company_id = ${companyId}
        AND v.is_active = true
      WHERE p.company_id = ${companyId}
        AND p.is_active = true
        ${purchaseStart}
        ${purchaseEnd}

      UNION ALL

      SELECT
        TO_CHAR(e.date, ${bucketFormat}) AS bucket,
        0::double precision AS revenue,
        0::double precision AS pending,
        COALESCE(e.amount, 0) AS expense
      FROM "Expense" e
      WHERE e.company_id = ${companyId}
        AND e.is_active = true
        ${expenseStart}
        ${expenseEnd}

      ${salaryBranch}
    ) combined
    GROUP BY bucket
    ORDER BY bucket ASC
  `);
}

function getProfitTrendSeriesSql(
  db,
  { companyId, isOwner, trendStartDate, trendEndDate, trendExpenseRange }
) {
  const salaryBranch = isOwner
    ? Prisma.sql`
        UNION ALL
        SELECT
          TO_CHAR((sp.payment_date AT TIME ZONE 'UTC') AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM') AS bucket,
          -COALESCE(sp.amount_paid, 0) AS delta
        FROM "SalaryPayment" sp
        INNER JOIN "Employee" emp
          ON emp.id = sp.employee_id
          AND emp.company_id = ${companyId}
          AND emp.is_active = true
        WHERE sp.company_id = ${companyId}
          AND sp.payment_date >= (${trendStartDate} AT TIME ZONE 'UTC')
          AND sp.payment_date <= (${trendEndDate} AT TIME ZONE 'UTC')
      `
    : Prisma.empty;

  return db.$queryRaw(Prisma.sql`
    SELECT
      bucket AS name,
      COALESCE(SUM(delta), 0)::double precision AS profit
    FROM (
      SELECT
        TO_CHAR((s.date AT TIME ZONE 'UTC') AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM') AS bucket,
        COALESCE(s.received_amount, 0) AS delta
      FROM "Sale" s
      INNER JOIN "Client" c
        ON c.id = s.client_id
        AND c.company_id = ${companyId}
        AND c.is_active = true
      WHERE s.company_id = ${companyId}
        AND s.is_active = true
        AND s.date >= (${trendStartDate} AT TIME ZONE 'UTC')
        AND s.date <= (${trendEndDate} AT TIME ZONE 'UTC')

      UNION ALL

      SELECT
        TO_CHAR((p.date AT TIME ZONE 'UTC') AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM') AS bucket,
        -COALESCE(p.paid_amount, 0) AS delta
      FROM "Purchase" p
      INNER JOIN "Vendor" v
        ON v.id = p.vendor_id
        AND v.company_id = ${companyId}
        AND v.is_active = true
      WHERE p.company_id = ${companyId}
        AND p.is_active = true
        AND p.date >= (${trendStartDate} AT TIME ZONE 'UTC')
        AND p.date <= (${trendEndDate} AT TIME ZONE 'UTC')

      UNION ALL

      SELECT
        TO_CHAR(e.date, 'YYYY-MM') AS bucket,
        -COALESCE(e.amount, 0) AS delta
      FROM "Expense" e
      WHERE e.company_id = ${companyId}
        AND e.is_active = true
        AND e.date >= (${trendExpenseRange.startDate} AT TIME ZONE 'UTC')::date
        AND e.date <= (${trendExpenseRange.endDate} AT TIME ZONE 'UTC')::date

      ${salaryBranch}
    ) combined
    GROUP BY bucket
    ORDER BY bucket ASC
  `);
}

function getPendingCollectionsSql(db, companyId) {
  return db.$queryRaw(Prisma.sql`
    SELECT
      c.id,
      c.name,
      COALESCE(SUM(
        CASE
          WHEN s.document_type = 'CREDIT_NOTE' THEN -COALESCE(s.total_amount, 0)
          ELSE COALESCE(s.pending_amount, 0)
        END
      ), 0)::double precision AS amount
    FROM "Sale" s
    INNER JOIN "Client" c
      ON c.id = s.client_id
      AND c.company_id = ${companyId}
      AND c.is_active = true
    WHERE s.company_id = ${companyId}
      AND s.is_active = true
      AND (s.pending_amount > 0 OR s.document_type = 'CREDIT_NOTE')
    GROUP BY c.id, c.name
    HAVING SUM(
      CASE
        WHEN s.document_type = 'CREDIT_NOTE' THEN -COALESCE(s.total_amount, 0)
        ELSE COALESCE(s.pending_amount, 0)
      END
    ) > 0.001
    ORDER BY amount DESC, c.name ASC, c.id ASC
  `);
}

function getVendorDuesSql(db, companyId) {
  return db.$queryRaw(Prisma.sql`
    SELECT
      v.id,
      v.name,
      COALESCE(SUM(
        CASE
          WHEN p.document_type IN ('DEBIT_NOTE', 'CREDIT_NOTE') THEN -COALESCE(p.total_amount, 0)
          ELSE COALESCE(p.pending_amount, 0)
        END
      ), 0)::double precision AS amount
    FROM "Purchase" p
    INNER JOIN "Vendor" v
      ON v.id = p.vendor_id
      AND v.company_id = ${companyId}
      AND v.is_active = true
    WHERE p.company_id = ${companyId}
      AND p.is_active = true
      AND (p.pending_amount > 0 OR p.document_type IN ('DEBIT_NOTE', 'CREDIT_NOTE'))
    GROUP BY v.id, v.name
    HAVING SUM(
      CASE
        WHEN p.document_type IN ('DEBIT_NOTE', 'CREDIT_NOTE') THEN -COALESCE(p.total_amount, 0)
        ELSE COALESCE(p.pending_amount, 0)
      END
    ) > 0.001
    ORDER BY amount DESC, v.name ASC, v.id ASC
  `);
}

async function getDashboardStats(
  db,
  { companyId, role, startDate = null, endDate = null, referenceDate = new Date() }
) {
  const isOwner = role === 'OWNER';

  let diffDays = 999; // default to monthly grouping for "All Time" / open-ended ranges
  if (startDate && endDate) {
    diffDays = Math.ceil((endDate - startDate) / (1000 * 60 * 60 * 24));
  }
  const bucketFormat = diffDays <= 60 ? 'YYYY-MM-DD' : 'YYYY-MM';

  const expenseRange = toUtcDateRangeFromIst(startDate, endDate);
  const { trendStartDate, trendEndDate, monthKeys } = resolveProfitTrendWindow(
    startDate,
    endDate,
    referenceDate
  );
  const trendExpenseRange = toUtcDateRangeFromIst(trendStartDate, trendEndDate);

  const [
    saleGroups,
    purchaseGroups,
    salaryAgg,
    expenseAgg,
    ledgerGroups,
    cashFlowRows,
    profitTrendRows,
    pendingCollectionRows,
    vendorDueRows
  ] = await Promise.all([
    db.sale.groupBy({
      by: ['document_type'],
      where: {
        company_id: companyId,
        is_active: true,
        client: { is: { company_id: companyId, is_active: true } },
        ...buildPrismaDateCondition('date', startDate, endDate)
      },
      _sum: {
        total_amount: true,
        received_amount: true,
        pending_amount: true
      }
    }),
    db.purchase.groupBy({
      by: ['document_type'],
      where: {
        company_id: companyId,
        is_active: true,
        vendor: { is: { company_id: companyId, is_active: true } },
        ...buildPrismaDateCondition('date', startDate, endDate)
      },
      _sum: {
        total_amount: true,
        paid_amount: true,
        pending_amount: true
      }
    }),
    isOwner
      ? db.salaryPayment.aggregate({
          where: {
            company_id: companyId,
            employee: { is: { company_id: companyId, is_active: true } },
            ...buildPrismaDateCondition('payment_date', startDate, endDate)
          },
          _sum: { amount_paid: true }
        })
      : Promise.resolve({ _sum: { amount_paid: 0 } }),
    db.expense.aggregate({
      where: {
        company_id: companyId,
        is_active: true,
        ...buildPrismaDateCondition('date', expenseRange.startDate, expenseRange.endDate)
      },
      _sum: { amount: true }
    }),
    db.ledgerEntry.groupBy({
      by: ['transaction_type'],
      where: {
        company_id: companyId,
        is_active: true,
        ...buildPrismaDateCondition('transaction_date', startDate, endDate)
      },
      _sum: { amount: true }
    }),
    getCashFlowSeriesSql(db, {
      companyId,
      isOwner,
      startDate,
      endDate,
      expenseRange,
      bucketFormat
    }),
    getProfitTrendSeriesSql(db, {
      companyId,
      isOwner,
      trendStartDate,
      trendEndDate,
      trendExpenseRange
    }),
    getPendingCollectionsSql(db, companyId),
    getVendorDuesSql(db, companyId)
  ]);

  const { total_sales, total_received, total_pending_receivables } =
    summarizeSaleGroups(saleGroups);
  const { total_purchases, total_purchases_paid, total_pending_payables } =
    summarizePurchaseGroups(purchaseGroups);
  const total_salaries_paid = isOwner ? round2(salaryAgg?._sum?.amount_paid || 0) : 0;
  const total_expenses = round2(expenseAgg?._sum?.amount || 0);
  const net_profit = round2(
    total_received - total_purchases_paid - total_expenses - total_salaries_paid
  );
  const { money_in, money_out, net_position } = summarizeLedgerGroups(ledgerGroups);

  const monthlyData = cashFlowRows
    .map((row) => ({
      name: row.name,
      revenue: round2(Number(row.revenue || 0)),
      pending: round2(Number(row.pending || 0)),
      expense: round2(Number(row.expense || 0))
    }))
    .sort((a, b) => a.name.localeCompare(b.name));

  const cash_flow_trend = monthlyData.map((item) => ({
    name: item.name,
    money_in: item.revenue,
    money_out: item.expense,
    net_cash_flow: round2(item.revenue - item.expense)
  }));

  const { profit_trend, trend_direction } = buildProfitTrend(monthKeys, profitTrendRows);

  const { items: pending_collections, total: total_pending_collections } =
    normalizeDueRows(pendingCollectionRows);
  const { items: vendor_dues, total: total_vendor_dues } = normalizeDueRows(vendorDueRows);

  return {
    total_sales,
    total_received,
    total_pending: total_pending_receivables,
    total_pending_receivables,
    total_purchases,
    total_vendor_total: total_purchases,
    total_purchases_paid,
    total_vendor_paid: total_purchases_paid,
    total_pending_payables,
    total_vendor_pending: total_pending_payables,
    total_salaries_paid,
    total_operational_expenses: total_expenses,
    total_expenses: round2(total_expenses + total_salaries_paid),
    net_profit,
    money_in,
    money_out,
    net_position,
    monthly_revenue: monthlyData,
    cash_flow_trend,
    profit_trend,
    trend_direction,
    pending_collections,
    total_pending_collections,
    vendor_dues,
    total_vendor_dues
  };
}

module.exports = {
  resolveProfitTrendWindow,
  summarizeSaleGroups,
  summarizePurchaseGroups,
  summarizeLedgerGroups,
  normalizeDueRows,
  buildProfitTrend,
  getDashboardStats
};
