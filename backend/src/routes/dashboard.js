const express = require('express');
const prisma = require('../db');
const { auth } = require('../middleware/auth');

const router = express.Router();
router.use(auth);

const { buildDateRange, applyDateFilter, toUtcDateRangeFromIst, handleDateRangeError } = require('../utils/dateFilter');
const { round2 } = require('../utils/amount');

const getGroupKey = (date, diffDays) => {
  const d = new Date(date);
  if (diffDays <= 60) { // Group by day if <= 2 months
    return d.toISOString().split('T')[0];
  }
  // Group by month
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
};

router.get('/', async (req, res) => {
  try {
    const { start, end } = req.query;
    const { startDate, endDate } = buildDateRange('custom', start, end);

    // For chart grouping
    let diffDays = 999; // default to a large number so "All Time" groups by month
    if (startDate && endDate) {
      diffDays = Math.ceil((endDate - startDate) / (1000 * 60 * 60 * 24));
    }

    const saleCondition = (startDate || endDate) ? { date: { gte: startDate, lte: endDate } } : {};
    const purchaseCondition = (startDate || endDate) ? { date: { gte: startDate, lte: endDate } } : {};
    const salaryCondition = (startDate || endDate) ? { payment_date: { gte: startDate, lte: endDate } } : {};
    const expenseRange = toUtcDateRangeFromIst(startDate, endDate);
    const expenseCondition = (expenseRange.startDate || expenseRange.endDate)
      ? {
          date: {
            ...(expenseRange.startDate ? { gte: expenseRange.startDate } : {}),
            ...(expenseRange.endDate ? { lte: expenseRange.endDate } : {})
          }
        }
      : {};

    // Aggregate overall stats
    const [allSales, allPurchases, allSalaries, allExpenses, ledgerEntries] = await Promise.all([
      prisma.sale.findMany({
        where: { company_id: req.user.company_id, is_active: true, client: { is: { is_active: true } }, ...saleCondition },
        select: { document_type: true, total_amount: true, received_amount: true, pending_amount: true, date: true }
      }),
      prisma.purchase.findMany({
        where: { company_id: req.user.company_id, is_active: true, vendor: { is: { is_active: true } }, ...purchaseCondition },
        select: { document_type: true, total_amount: true, paid_amount: true, pending_amount: true, date: true, category: true }
      }),
      req.user.role === 'OWNER' ? prisma.salaryPayment.findMany({
        where: { company_id: req.user.company_id, employee: { is: { is_active: true } }, ...salaryCondition },
        select: { amount_paid: true, payment_date: true }
      }) : Promise.resolve([]),
      prisma.expense.findMany({
        where: { company_id: req.user.company_id, is_active: true, ...expenseCondition },
        select: { amount: true, date: true, category: true }
      }),
      prisma.ledgerEntry.findMany({
        where: { company_id: req.user.company_id, is_active: true, ...(startDate || endDate ? { transaction_date: { gte: startDate, lte: endDate } } : {}) }
      })
    ]);

    let total_sales = 0;
    let total_received = 0;
    let raw_pending_receivables = 0;

    allSales.forEach(sale => {
      const isCN = sale.document_type === 'CREDIT_NOTE';
      if (isCN) {
        total_sales = round2(total_sales - sale.total_amount);
        raw_pending_receivables = round2(raw_pending_receivables - sale.total_amount);
      } else {
        total_sales = round2(total_sales + sale.total_amount);
        total_received = round2(total_received + sale.received_amount);
        raw_pending_receivables = round2(raw_pending_receivables + sale.pending_amount);
      }
    });
    const total_pending_receivables = Math.max(0, raw_pending_receivables);

    let total_purchases = 0;
    let total_purchases_paid = 0;
    let raw_pending_payables = 0;

    allPurchases.forEach(purchase => {
      const isNote = purchase.document_type === 'DEBIT_NOTE' || purchase.document_type === 'CREDIT_NOTE';
      if (isNote) {
        total_purchases = round2(total_purchases - purchase.total_amount);
        raw_pending_payables = round2(raw_pending_payables - purchase.total_amount);
      } else {
        total_purchases = round2(total_purchases + purchase.total_amount);
        total_purchases_paid = round2(total_purchases_paid + purchase.paid_amount);
        raw_pending_payables = round2(raw_pending_payables + purchase.pending_amount);
      }
    });
    const total_pending_payables = Math.max(0, raw_pending_payables);

    let total_salaries_paid = 0;
    allSalaries.forEach(salary => {
      total_salaries_paid = round2(total_salaries_paid + salary.amount_paid);
    });

    let total_expenses = 0;
    allExpenses.forEach(exp => {
      total_expenses = round2(total_expenses + exp.amount);
    });

    // Net Profit = Sales Received - Purchases Paid - Expenses (including salaries)
    const net_profit = round2(total_received - total_purchases_paid - total_expenses - total_salaries_paid);

    // Ledger totals
    let money_in = 0;
    let money_out = 0;
    ledgerEntries.forEach(entry => {
      if (entry.transaction_type === 'INCOME') money_in = round2(money_in + entry.amount);
      else if (entry.transaction_type === 'OUTGOING') money_out = round2(money_out + entry.amount);
    });
    const net_position = round2(money_in - money_out);

    // Chart population for Cash Flow Trend
    const chartMap = {};
    const addToChart = (date, type, amount) => {
      const key = getGroupKey(date, diffDays);
      if (!chartMap[key]) chartMap[key] = { name: key, revenue: 0, pending: 0, expense: 0 };
      chartMap[key][type] = round2(chartMap[key][type] + amount);
    };

    allSales.forEach(sale => {
      addToChart(sale.date, 'revenue', sale.received_amount);
      addToChart(sale.date, 'pending', sale.pending_amount);
    });

    allPurchases.forEach(p => addToChart(p.date, 'expense', p.paid_amount));
    allSalaries.forEach(s => addToChart(s.payment_date, 'expense', s.amount_paid));
    allExpenses.forEach(e => addToChart(e.date, 'expense', e.amount));

    const monthlyData = Object.values(chartMap).sort((a, b) => a.name.localeCompare(b.name));

    // Map to Cash Flow Trend format
    const cash_flow_trend = monthlyData.map(item => ({
      name: item.name,
      money_in: round2(item.revenue),
      money_out: round2(item.expense),
      net_cash_flow: round2(item.revenue - item.expense)
    }));

    // 2. Contiguous Monthly Profit Trend (minimum 6 months rolling trend fallback)
    const trendEndDate = endDate || new Date();
    let trendStartDate = startDate;
    if (!trendStartDate || Math.ceil((trendEndDate - trendStartDate) / (1000 * 60 * 60 * 24)) < 90) {
      trendStartDate = new Date(trendEndDate);
      trendStartDate.setMonth(trendStartDate.getMonth() - 5); // 6 months total
      trendStartDate.setDate(1);
      trendStartDate.setHours(0, 0, 0, 0);
    }

    const trendExpenseRange = toUtcDateRangeFromIst(trendStartDate, trendEndDate);
    const [trendSales, trendPurchases, trendSalaries, trendExpenses] = await Promise.all([
      prisma.sale.findMany({
        where: { company_id: req.user.company_id, is_active: true, client: { is: { is_active: true } }, date: { gte: trendStartDate, lte: trendEndDate } },
        select: { received_amount: true, date: true }
      }),
      prisma.purchase.findMany({
        where: { company_id: req.user.company_id, is_active: true, vendor: { is: { is_active: true } }, date: { gte: trendStartDate, lte: trendEndDate } },
        select: { paid_amount: true, date: true }
      }),
      req.user.role === 'OWNER' ? prisma.salaryPayment.findMany({
        where: { company_id: req.user.company_id, employee: { is: { is_active: true } }, payment_date: { gte: trendStartDate, lte: trendEndDate } },
        select: { amount_paid: true, payment_date: true }
      }) : Promise.resolve([]),
      prisma.expense.findMany({
        where: {
          company_id: req.user.company_id,
          is_active: true,
          date: { gte: trendExpenseRange.startDate, lte: trendExpenseRange.endDate }
        },
        select: { amount: true, date: true }
      })
    ]);

    const profitTrendMap = {};
    const addProfitToMap = (date, amount, isRevenue) => {
      const d = new Date(date);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      if (!profitTrendMap[key]) {
        profitTrendMap[key] = { name: key, profit: 0 };
      }
      if (isRevenue) {
        profitTrendMap[key].profit = round2(profitTrendMap[key].profit + amount);
      } else {
        profitTrendMap[key].profit = round2(profitTrendMap[key].profit - amount);
      }
    };

    trendSales.forEach(s => addProfitToMap(s.date, s.received_amount, true));
    trendPurchases.forEach(p => addProfitToMap(p.date, p.paid_amount, false));
    trendSalaries.forEach(s => addProfitToMap(s.payment_date, s.amount_paid, false));
    trendExpenses.forEach(e => addProfitToMap(e.date, e.amount, false));

    // Populate all months in the trend window
    let currentMonth = new Date(trendStartDate);
    while (currentMonth <= trendEndDate) {
      const key = `${currentMonth.getFullYear()}-${String(currentMonth.getMonth() + 1).padStart(2, '0')}`;
      if (!profitTrendMap[key]) {
        profitTrendMap[key] = { name: key, profit: 0 };
      }
      currentMonth.setMonth(currentMonth.getMonth() + 1);
    }

    const profit_trend = Object.values(profitTrendMap)
      .sort((a, b) => a.name.localeCompare(b.name))
      .map(item => ({
        name: item.name,
        profit: item.profit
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

    // 3. Pending Collections by Client (highest first, subtracting Credit Notes)
    const salesForPending = await prisma.sale.findMany({
      where: {
        company_id: req.user.company_id,
        is_active: true,
        client: { is: { is_active: true } },
        OR: [{ pending_amount: { gt: 0 } }, { document_type: 'CREDIT_NOTE' }]
      },
      select: { document_type: true, total_amount: true, pending_amount: true, client: { select: { name: true } } }
    });
    const clientPendingMap = {};
    salesForPending.forEach(sale => {
      const clientName = sale.client?.name || 'Unknown Client';
      const delta = sale.document_type === 'CREDIT_NOTE' ? -sale.total_amount : sale.pending_amount;
      clientPendingMap[clientName] = round2((clientPendingMap[clientName] || 0) + delta);
    });
    const pending_collections = Object.entries(clientPendingMap)
      .map(([name, amount]) => ({ name, amount: round2(amount) }))
      .filter(item => item.amount > 0.001)
      .sort((a, b) => b.amount - a.amount);
    const total_pending_collections = round2(pending_collections.reduce((sum, item) => sum + item.amount, 0));

    // 4. Vendor Dues (highest first, subtracting Debit Notes)
    const purchasesForPending = await prisma.purchase.findMany({
      where: {
        company_id: req.user.company_id,
        is_active: true,
        vendor: { is: { is_active: true } },
        OR: [{ pending_amount: { gt: 0 } }, { document_type: { in: ['DEBIT_NOTE', 'CREDIT_NOTE'] } }]
      },
      select: { document_type: true, total_amount: true, pending_amount: true, vendor: { select: { name: true } } }
    });
    const vendorPendingMap = {};
    purchasesForPending.forEach(purchase => {
      const vendorName = purchase.vendor?.name || 'Unknown Vendor';
      const isNote = purchase.document_type === 'DEBIT_NOTE' || purchase.document_type === 'CREDIT_NOTE';
      const delta = isNote ? -purchase.total_amount : purchase.pending_amount;
      vendorPendingMap[vendorName] = round2((vendorPendingMap[vendorName] || 0) + delta);
    });
    const vendor_dues = Object.entries(vendorPendingMap)
      .map(([name, amount]) => ({ name, amount: round2(amount) }))
      .filter(item => item.amount > 0.001)
      .sort((a, b) => b.amount - a.amount);
    const total_vendor_dues = round2(vendor_dues.reduce((sum, item) => sum + item.amount, 0));

    // 5. Recent Ledger Activity (latest 10 entries)
    const recent_ledger = await prisma.ledgerEntry.findMany({
      where: {
        company_id: req.user.company_id,
        is_active: true,
        ...(startDate || endDate ? { transaction_date: { gte: startDate, lte: endDate } } : {})
      },
      take: 10,
      orderBy: { transaction_date: 'desc' }
    });

    // 6. Recent Sales (take 10)
    const recent_sales = await prisma.sale.findMany({
      where: { company_id: req.user.company_id, is_active: true, client: { is: { is_active: true } } },
      take: 10,
      orderBy: { date: 'desc' },
      include: { client: { select: { name: true } } }
    });

    res.json({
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
      total_vendor_dues,
      recent_ledger,
      recent_sales
    });
  } catch (error) {
    if (handleDateRangeError(res, error)) return;
    console.error(error);
    res.status(500).json({ error: 'Failed to fetch dashboard stats' });
  }
});

module.exports = router;
