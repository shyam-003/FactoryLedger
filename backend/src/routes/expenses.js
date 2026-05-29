const express = require('express');
const prisma = require('../db');
const { auth } = require('../middleware/auth');
const { buildDateRange, applyDateFilter } = require('../utils/dateFilter');
const { createOutgoingEntry } = require('../services/ledgerService');

const router = express.Router();
router.use(auth);

// Get all expenses
router.get('/', async (req, res) => {
  try {
    const { start, end } = req.query;
    const { startDate, endDate } = buildDateRange('custom', start, end);
    
    const query = { where: { company_id: req.user.company_id } };
    const filteredQuery = applyDateFilter(query, startDate, endDate, 'date');

    const expenses = await prisma.expense.findMany({
      ...filteredQuery,
      orderBy: { date: 'desc' }
    });

    let totalExpenses = 0;
    const categoryTotals = {};
    expenses.forEach(exp => {
      totalExpenses += exp.amount || 0;
      categoryTotals[exp.category] = (categoryTotals[exp.category] || 0) + (exp.amount || 0);
    });

    let topCategory = 'N/A';
    let maxCatAmount = 0;
    for (const [cat, amt] of Object.entries(categoryTotals)) {
      if (amt > maxCatAmount) {
        maxCatAmount = amt;
        topCategory = cat;
      }
    }

    const summary = {
      totalExpenses,
      topCategory,
      averageExpense: expenses.length ? totalExpenses / expenses.length : 0,
      count: expenses.length
    };

    res.json({ expenses, summary });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Failed to fetch expenses' });
  }
});

// Create new expense
router.post('/', async (req, res) => {
  const { category, title, amount, payment_method, date, notes } = req.body;
  try {
    const result = await prisma.$transaction(async (tx) => {
      const newExpense = await tx.expense.create({
        data: {
          company_id: req.user.company_id,
          category,
          title,
          amount: parseFloat(amount),
          payment_method,
          date: date ? new Date(date) : undefined,
          notes
        }
      });

      await createOutgoingEntry(tx, {
        company_id: req.user.company_id,
        amount: parseFloat(amount),
        reference_type: 'Expense',
        reference_id: newExpense.id,
        description: `Expense: ${title} (${category})`,
        transaction_date: date ? new Date(date) : undefined,
      });

      return newExpense;
    });

    res.status(201).json(result);
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Failed to create expense' });
  }
});

module.exports = router;
