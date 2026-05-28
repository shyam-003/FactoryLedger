const express = require('express');
const prisma = require('../db');
const { auth } = require('../middleware/auth');

const router = express.Router();
router.use(auth);

const getGroupKey = (date, mode) => {
  const d = new Date(date);
  if (mode === 'daily' || mode === 'weekly' || mode === 'monthly') {
    return d.toISOString().split('T')[0];
  }
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
};

router.get('/', async (req, res) => {
  const { filter } = req.query; // 'daily', 'weekly', 'monthly', 'yearly', 'all'
  try {
    let startDate = null;
    const now = new Date();
    
    if (filter === 'daily') {
      startDate = new Date();
      startDate.setHours(0, 0, 0, 0);
    } else if (filter === 'weekly') {
      startDate = new Date();
      startDate.setDate(now.getDate() - 6); // past 7 days including today
      startDate.setHours(0, 0, 0, 0);
    } else if (filter === 'monthly') {
      startDate = new Date(now.getFullYear(), now.getMonth(), 1);
    } else if (filter === 'yearly') {
      startDate = new Date(now.getFullYear(), 0, 1);
    }

    // Aggregate overall stats
    const [allSales, allPurchases, allSalaries, allExpenses] = await Promise.all([
      prisma.sale.findMany({
        where: {
          company_id: req.user.company_id,
          ...(startDate ? { date: { gte: startDate } } : {})
        },
        select: {
          total_amount: true,
          received_amount: true,
          pending_amount: true,
          date: true
        }
      }),
      prisma.purchase.findMany({
        where: {
          company_id: req.user.company_id,
          ...(startDate ? { date: { gte: startDate } } : {})
        },
        select: {
          total_amount: true,
          paid_amount: true,
          pending_amount: true,
          date: true,
          category: true
        }
      }),
      req.user.role === 'OWNER' ? prisma.salaryPayment.findMany({
        where: {
          company_id: req.user.company_id,
          ...(startDate ? { payment_date: { gte: startDate } } : {})
        },
        select: { amount_paid: true, payment_date: true }
      }) : Promise.resolve([]),
      prisma.expense.findMany({
        where: {
          company_id: req.user.company_id,
          ...(startDate ? { date: { gte: startDate } } : {})
        },
        select: { amount: true, date: true, category: true }
      })
    ]);

    let total_sales = 0;
    let total_received = 0;
    let total_pending = 0;

    allSales.forEach(sale => {
      total_sales += sale.total_amount;
      total_received += sale.received_amount;
      total_pending += sale.pending_amount;
    });

    let total_vendor_total = 0;
    let total_vendor_paid = 0;
    let total_vendor_pending = 0;
    const expensesByCategory = {};

    allPurchases.forEach(purchase => {
      total_vendor_total += purchase.total_amount;
      total_vendor_paid += purchase.paid_amount;
      total_vendor_pending += purchase.pending_amount;

      if (!expensesByCategory[purchase.category]) {
        expensesByCategory[purchase.category] = 0;
      }
      expensesByCategory[purchase.category] += purchase.total_amount;
    });

    let total_salaries_paid = 0;
    allSalaries.forEach(salary => {
      total_salaries_paid += salary.amount_paid;
    });

    let total_operational_expenses = 0;
    allExpenses.forEach(exp => {
      total_operational_expenses += exp.amount;
      if (!expensesByCategory[exp.category]) {
        expensesByCategory[exp.category] = 0;
      }
      expensesByCategory[exp.category] += exp.amount;
    });

    const total_expenses = total_vendor_paid + total_salaries_paid + total_operational_expenses;
    const net_profit = total_received - total_expenses;

    // Highest expense category
    let highest_expense_category = { category: '-', amount: 0 };
    for (const [category, amount] of Object.entries(expensesByCategory)) {
      if (amount > highest_expense_category.amount) {
        highest_expense_category = { category, amount };
      }
    }

    // Chart pre-population
    const chartMap = {};
    if (filter === 'daily') {
      const key = now.toISOString().split('T')[0];
      chartMap[key] = { revenue: 0, pending: 0, expense: 0 };
    } else if (filter === 'weekly') {
      for (let i = 6; i >= 0; i--) {
        const d = new Date();
        d.setDate(now.getDate() - i);
        const key = d.toISOString().split('T')[0];
        chartMap[key] = { revenue: 0, pending: 0, expense: 0 };
      }
    } else if (filter === 'monthly') {
      const year = now.getFullYear();
      const month = now.getMonth();
      const numDays = new Date(year, month + 1, 0).getDate();
      for (let d = 1; d <= numDays; d++) {
        const key = `${year}-${String(month + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
        chartMap[key] = { revenue: 0, pending: 0, expense: 0 };
      }
    } else if (filter === 'yearly') {
      const year = now.getFullYear();
      for (let m = 0; m < 12; m++) {
        const key = `${year}-${String(m + 1).padStart(2, '0')}`;
        chartMap[key] = { revenue: 0, pending: 0, expense: 0 };
      }
    } else {
      // Last 6 months
      for (let i = 5; i >= 0; i--) {
        const d = new Date();
        d.setMonth(now.getMonth() - i);
        const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
        chartMap[key] = { revenue: 0, pending: 0, expense: 0 };
      }
    }

    // Fill chartMap with actual data
    allSales.forEach(sale => {
      const key = getGroupKey(sale.date, filter);
      if (chartMap[key] !== undefined) {
        chartMap[key].revenue += sale.received_amount;
        chartMap[key].pending += sale.pending_amount;
      }
    });

    allPurchases.forEach(purchase => {
      const key = getGroupKey(purchase.date, filter);
      if (chartMap[key] !== undefined) {
        chartMap[key].expense += purchase.paid_amount;
      }
    });

    allSalaries.forEach(salary => {
      const key = getGroupKey(salary.payment_date, filter);
      if (chartMap[key] !== undefined) {
        chartMap[key].expense += salary.amount_paid;
      }
    });

    allExpenses.forEach(exp => {
      const key = getGroupKey(exp.date, filter);
      if (chartMap[key] !== undefined) {
        chartMap[key].expense += exp.amount;
      }
    });

    const monthlyData = Object.keys(chartMap).sort().map(key => ({
      name: key,
      revenue: chartMap[key].revenue,
      pending: chartMap[key].pending,
      expense: chartMap[key].expense
    }));

    // Recent Sales
    const recent_sales = await prisma.sale.findMany({
      where: { company_id: req.user.company_id },
      take: 5,
      orderBy: { date: 'desc' },
      include: { client: { select: { name: true } } }
    });

    res.json({
      total_sales,
      total_received,
      total_pending,
      total_expenses,
      total_salaries_paid,
      total_operational_expenses,
      total_vendor_total,
      total_vendor_paid,
      total_vendor_pending,
      net_profit,
      highest_expense_category,
      expenses_by_category: expensesByCategory,
      monthly_revenue: monthlyData,
      recent_sales
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Failed to fetch dashboard stats' });
  }
});

module.exports = router;
