const express = require('express');
const prisma = require('../db');
const { auth } = require('../middleware/auth');

const router = express.Router();
router.use(auth);

// Get all expenses
router.get('/', async (req, res) => {
  try {
    const expenses = await prisma.expense.findMany({
      where: { company_id: req.user.company_id },
      orderBy: { date: 'desc' }
    });
    res.json(expenses);
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Failed to fetch expenses' });
  }
});

// Create new expense
router.post('/', async (req, res) => {
  const { category, title, amount, payment_method, date, notes } = req.body;
  try {
    const newExpense = await prisma.expense.create({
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
    res.status(201).json(newExpense);
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Failed to create expense' });
  }
});

module.exports = router;
