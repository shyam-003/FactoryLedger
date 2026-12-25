const express = require('express');
const prisma = require('../db');
const { auth } = require('../middleware/auth');
const {
  buildUtcDateRange,
  formatDateOnlyYmd,
  handleDateRangeError
} = require('../utils/dateFilter');
const { createOutgoingEntry } = require('../services/ledgerService');
const { getPaginatedExpenses, serializeExpense } = require('../services/expenseService');
const {
  parseValidatedDate,
  requireOwner,
  sameOptionalText,
  sameText,
  startOfDay
} = require('../utils/recordGuards');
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

// Get distinct expense categories for dropdowns (e.g. Bank Book)
router.get('/categories', async (req, res) => {
  try {
    const rows = await prisma.expense.findMany({
      where: { company_id: req.user.company_id, is_active: true },
      select: { category: true },
      distinct: ['category']
    });
    const categories = rows
      .map((r) => (r.category || '').trim())
      .filter(Boolean)
      .sort((a, b) => a.localeCompare(b));
    res.json({ categories });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Failed to fetch expense categories' });
  }
});

// Get expenses with PostgreSQL-side filtering, totals, and pagination (or all=true for export/print)
router.get('/', async (req, res) => {
  try {
    const {
      start,
      end,
      category,
      search,
      page = '1',
      pageSize = '50',
      all = 'false'
    } = req.query;
    const { startDate, endDate } = buildUtcDateRange('custom', start, end);
    const fetchAll = String(all).toLowerCase() === 'true';

    const result = await getPaginatedExpenses(prisma, {
      companyId: req.user.company_id,
      startDate,
      endDate,
      category,
      search,
      page,
      pageSize,
      all: fetchAll
    });

    res.json(result);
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
    const dateResult = parseValidatedDate(date, {
      label: 'Expense date',
      allowEmpty: true,
      allowFuture: false,
      asUtcMidnight: true
    });
    if (dateResult.error) {
      return res.status(400).json({ error: dateResult.error });
    }
    const expenseDate = dateResult.date;
    const ledgerDate = startOfDay(dateResult.ymd);

    const amountResult = parseAmount(amount, { fieldName: 'Expense amount' });
    if (amountResult.error) {
      return res.status(400).json({ error: amountResult.error });
    }
    const parsedAmount = amountResult.value;
    const trimmedTitle = (title || '').trim();
    if (!trimmedTitle) return res.status(400).json({ error: 'Expense title is required' });

    const possibleMatches = await prisma.expense.findMany({
      where: {
        company_id: req.user.company_id,
        category,
        is_active: true,
        date: expenseDate,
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
          date: expenseDate,
          notes
        }
      });

      await createOutgoingEntry(tx, {
        company_id: req.user.company_id,
        amount: parsedAmount,
        reference_type: 'Expense',
        reference_id: newExpense.id,
        description: `Expense: ${trimmedTitle} (${category})`,
        transaction_date: ledgerDate,
      });

      return newExpense;
    });

    const serialized = serializeExpense(result);
    await recordAuditLog({
      req,
      action: 'CREATE',
      entityType: 'EXPENSE',
      entityId: result.id,
      summary: `Created expense "${result.title}" (${result.category}) for ${formatRupees(result.amount)}`,
    });

    res.status(201).json(serialized);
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

    const existingYmd = formatDateOnlyYmd(expense.date);
    let nextDateResult = null;
    if (date !== undefined && date !== null && String(date).trim() !== '') {
      nextDateResult = parseValidatedDate(date, {
        label: 'Expense date',
        allowEmpty: false,
        allowFuture: false,
        asUtcMidnight: true
      });
      if (nextDateResult.error) {
        return res.status(400).json({ error: nextDateResult.error });
      }
    }
    const dateChanged = Boolean(nextDateResult && nextDateResult.ymd !== existingYmd);

    const updatedExpense = await prisma.$transaction(async (tx) => {
      const updated = await tx.expense.update({
        where: { id },
        data: {
          title: trimmedTitle,
          category: newCategory,
          amount: newAmount,
          payment_method: payment_method !== undefined ? payment_method : expense.payment_method,
          ...(dateChanged ? { date: nextDateResult.date } : {}),
          notes: notes !== undefined ? notes : expense.notes
        }
      });
      await tx.ledgerEntry.updateMany({
        where: { company_id: req.user.company_id, reference_type: 'Expense', reference_id: id },
        data: {
          amount: newAmount,
          ...(dateChanged ? { transaction_date: startOfDay(nextDateResult.ymd) } : {}),
          description: `Expense: ${trimmedTitle} (${newCategory})`
        }
      });
      return updated;
    });

    const serializedBefore = serializeExpense(expense);
    const serializedAfter = serializeExpense(updatedExpense);
    const expDiff = computeDiff(serializedBefore, serializedAfter, EXPENSE_AUDIT_FIELDS);
    await recordAuditLog({
      req,
      action: 'UPDATE',
      entityType: 'EXPENSE',
      entityId: id,
      summary: `Updated expense "${updatedExpense.title}" (${formatRupees(updatedExpense.amount)})`,
      changes: expDiff,
    });

    res.json(serializedAfter);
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
