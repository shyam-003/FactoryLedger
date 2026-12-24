const express = require('express');
const prisma = require('../db');
const { auth } = require('../middleware/auth');
const { buildDateRange, applyDateFilter, handleDateRangeError } = require('../utils/dateFilter');
const { createOutgoingEntry } = require('../services/ledgerService');
const { requireNotFutureDate, requireOwner, sameOptionalText, sameText, startOfDay } = require('../utils/recordGuards');
const { parseAmount, round2 } = require('../utils/amount');
const { computeDiff, formatRupees, recordAuditLog } = require('../services/auditService');

const EXPENSE_AUDIT_FIELDS = [
  { key: 'title', label: 'Title' },
  { key: 'category', label: 'Category' },
  { key: 'amount', label: 'Amount' },
  { key: 'payment_method', label: 'Payment Method' },
  { key: 'date', label: 'Date' },
  { key: 'notes', label: 'Notes' }
];

const router = express.Router();
router.use(auth);

// Get all expenses
router.get('/', async (req, res) => {
  try {
    const { start, end } = req.query;
    const { startDate, endDate } = buildDateRange('custom', start, end);

    const query = { where: { company_id: req.user.company_id, is_active: true } };
    const filteredQuery = applyDateFilter(query, startDate, endDate, 'date');

    const expenses = await prisma.expense.findMany({
      ...filteredQuery,
      orderBy: { date: 'desc' }
    });

    let totalExpenses = 0;
    const categoryTotals = {};
    expenses.forEach(exp => {
      totalExpenses = round2(totalExpenses + (exp.amount || 0));
      categoryTotals[exp.category] = round2((categoryTotals[exp.category] || 0) + (exp.amount || 0));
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
      averageExpense: expenses.length ? round2(totalExpenses / expenses.length) : 0,
      count: expenses.length
    };

    res.json({ expenses, summary });
  } catch (error) {
    if (handleDateRangeError(res, error)) return;
    console.error(error);
    res.status(500).json({ error: 'Failed to fetch expenses' });
  }
});

// Create new expense
router.post('/', async (req, res) => {
  const { category, title, amount, payment_method, date, notes } = req.body;
  try {
    if (!requireNotFutureDate(res, date, 'Expense date')) return;
    const amountResult = parseAmount(amount, { fieldName: 'Expense amount' });
    if (amountResult.error) {
      return res.status(400).json({ error: amountResult.error });
    }
    const parsedAmount = amountResult.value;
    const trimmedTitle = (title || '').trim();
    if (!trimmedTitle) return res.status(400).json({ error: 'Expense title is required' });

    const expenseDate = date ? startOfDay(date) : startOfDay();
    const possibleMatches = await prisma.expense.findMany({
      where: {
        company_id: req.user.company_id,
        category,
        is_active: true,
        date: {
          gte: expenseDate,
          lt: new Date(expenseDate.getTime() + 24 * 60 * 60 * 1000)
        },
        amount: parsedAmount
      }
    });
    const duplicate = possibleMatches.find(expense =>
      sameText(expense.title, trimmedTitle) && sameOptionalText(expense.notes, notes)
    );
    if (duplicate) {
      return res.status(409).json({ error: 'Expense already exists for this date, title, category, notes, and amount' });
    }

    const result = await prisma.$transaction(async (tx) => {
      const newExpense = await tx.expense.create({
        data: {
          company_id: req.user.company_id,
          category,
          title: trimmedTitle,
          amount: parsedAmount,
          payment_method,
          date: date ? new Date(date) : undefined,
          notes
        }
      });

      await createOutgoingEntry(tx, {
        company_id: req.user.company_id,
        amount: parsedAmount,
        reference_type: 'Expense',
        reference_id: newExpense.id,
        description: `Expense: ${trimmedTitle} (${category})`,
        transaction_date: date ? new Date(date) : undefined,
      });

      return newExpense;
    });

    await recordAuditLog({
      req,
      action: 'CREATE',
      entityType: 'EXPENSE',
      entityId: result.id,
      summary: `Created expense "${result.title}" (${result.category}) for ${formatRupees(result.amount)}`,
    });

    res.status(201).json(result);
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Failed to create expense' });
  }
});

router.put('/:id', async (req, res) => {
  const { id } = req.params;
  const { title, category, amount, payment_method, date, notes } = req.body;
  try {
    const expense = await prisma.expense.findFirst({
      where: { id, company_id: req.user.company_id, is_active: true }
    });
    if (!expense) return res.status(404).json({ error: 'Expense not found' });

    const trimmedTitle = title !== undefined ? (title || '').trim() : expense.title;
    if (!trimmedTitle) return res.status(400).json({ error: 'Expense title is required' });

    const newCategory = category !== undefined ? category : expense.category;
    let newAmount = expense.amount;
    if (amount !== undefined && amount !== null && amount !== '') {
      const amountResult = parseAmount(amount, { fieldName: 'Expense amount' });
      if (amountResult.error) {
        return res.status(400).json({ error: amountResult.error });
      }
      newAmount = amountResult.value;
    }

    if (date !== undefined && date !== null) {
      if (!requireNotFutureDate(res, date, 'Expense date')) return;
    }

    const updatedExpense = await prisma.$transaction(async (tx) => {
      const updated = await tx.expense.update({
        where: { id },
        data: {
          title: trimmedTitle,
          category: newCategory,
          amount: newAmount,
          payment_method: payment_method !== undefined ? payment_method : expense.payment_method,
          date: date ? new Date(date) : undefined,
          notes: notes !== undefined ? notes : expense.notes
        }
      });
      await tx.ledgerEntry.updateMany({
        where: { company_id: req.user.company_id, reference_type: 'Expense', reference_id: id },
        data: {
          amount: newAmount,
          transaction_date: date ? new Date(date) : undefined,
          description: `Expense: ${trimmedTitle} (${newCategory})`
        }
      });
      return updated;
    });

    const expDiff = computeDiff(expense, updatedExpense, EXPENSE_AUDIT_FIELDS);
    await recordAuditLog({
      req,
      action: 'UPDATE',
      entityType: 'EXPENSE',
      entityId: id,
      summary: `Updated expense "${updatedExpense.title}" (${formatRupees(updatedExpense.amount)})`,
      changes: expDiff,
    });

    res.json(updatedExpense);
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Failed to update expense' });
  }
});

router.delete('/:id', async (req, res) => {
  if (!requireOwner(req, res)) return;
  const { id } = req.params;
  try {
    const expense = await prisma.expense.findFirst({
      where: { id, company_id: req.user.company_id, is_active: true }
    });
    if (!expense) return res.status(404).json({ error: 'Expense not found' });

    await prisma.$transaction(async (tx) => {
      await tx.expense.update({ where: { id }, data: { is_active: false } });
      await tx.ledgerEntry.updateMany({
        where: { company_id: req.user.company_id, reference_type: 'Expense', reference_id: id },
        data: { is_active: false }
      });
    });

    await recordAuditLog({
      req,
      action: 'DELETE',
      entityType: 'EXPENSE',
      entityId: id,
      summary: `Deleted expense "${expense.title}" (${expense.category}, ${formatRupees(expense.amount)})`,
    });

    res.json({ message: 'Expense removed' });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Failed to remove expense' });
  }
});

module.exports = router;
