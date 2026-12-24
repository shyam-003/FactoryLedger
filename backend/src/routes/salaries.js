const express = require('express');
const prisma = require('../db');
const { auth, isOwner } = require('../middleware/auth');
const { createOutgoingEntry } = require('../services/ledgerService');
const { requireNotFutureDate } = require('../utils/recordGuards');
const { parseAmount } = require('../utils/amount');
const { computeDiff, formatRupees, recordAuditLog } = require('../services/auditService');

const SALARY_AUDIT_FIELDS = [
  { key: 'month', label: 'Month' },
  { key: 'amount_paid', label: 'Amount Paid' },
  { key: 'payment_method', label: 'Payment Method' },
  { key: 'payment_date', label: 'Payment Date' },
  { key: 'notes', label: 'Notes' }
];

const router = express.Router();

// Restrict to OWNER
router.use(auth);
router.use(isOwner);

// Record salary payment
router.post('/', async (req, res) => {
  const { employee_id, month, amount_paid, payment_method, payment_date, notes } = req.body;
  try {
    if (!requireNotFutureDate(res, payment_date, 'Payment date')) return;
    const amountResult = parseAmount(amount_paid, { fieldName: 'Salary amount' });
    if (amountResult.error) {
      return res.status(400).json({ error: amountResult.error });
    }
    const parsedAmount = amountResult.value;
    // Verify employee belongs to this company
    const employee = await prisma.employee.findFirst({
      where: { id: employee_id, company_id: req.user.company_id, is_active: true }
    });
    if (!employee) {
      return res.status(404).json({ error: 'Employee not found in your company.' });
    }

    const trimmedMonth = (month || '').trim();
    const result = await prisma.$transaction(async (tx) => {
      const newPayment = await tx.salaryPayment.create({
        data: {
          company_id: req.user.company_id,
          employee_id,
          month: trimmedMonth,
          amount_paid: parsedAmount,
          payment_method: payment_method || 'BANK',
          payment_date: payment_date ? new Date(payment_date) : undefined,
          notes
        }
      });

      await createOutgoingEntry(tx, {
        company_id: req.user.company_id,
        amount: parsedAmount,
        reference_type: 'Salary',
        reference_id: newPayment.id,
        description: trimmedMonth
          ? `Salary paid to ${employee.name} for ${trimmedMonth}`
          : `Salary paid to ${employee.name}`,
        transaction_date: payment_date ? new Date(payment_date) : undefined,
      });

      return newPayment;
    });
    await recordAuditLog({
      req,
      action: 'PAYMENT',
      entityType: 'EMPLOYEE',
      entityId: result.id,
      summary: `Paid salary of ${formatRupees(result.amount_paid)} to ${employee.name}${trimmedMonth ? ` (${trimmedMonth})` : ''} via ${result.payment_method || 'BANK'}`,
    });
    res.status(201).json(result);
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Failed to record salary payment' });
  }
});

// Update salary payment
router.put('/:id', async (req, res) => {
  const { id } = req.params;
  const { month, amount_paid, payment_method, payment_date, notes } = req.body;
  try {
    const payment = await prisma.salaryPayment.findFirst({
      where: { id, company_id: req.user.company_id },
      include: { employee: true }
    });
    if (!payment) return res.status(404).json({ error: 'Salary payment not found' });

    let newAmount = payment.amount_paid;
    if (amount_paid !== undefined && amount_paid !== null && amount_paid !== '') {
      const amountResult = parseAmount(amount_paid, { fieldName: 'Salary amount' });
      if (amountResult.error) {
        return res.status(400).json({ error: amountResult.error });
      }
      newAmount = amountResult.value;
    }
    if (payment_date && !requireNotFutureDate(res, payment_date, 'Payment date')) return;
    const newMonth = month !== undefined ? month : payment.month;
    const newDate = payment_date ? new Date(payment_date) : payment.payment_date;

    const updated = await prisma.$transaction(async (tx) => {
      const sp = await tx.salaryPayment.update({
        where: { id },
        data: {
          month: newMonth,
          amount_paid: newAmount,
          payment_method: payment_method || payment.payment_method,
          payment_date: newDate,
          notes: notes !== undefined ? notes : payment.notes
        }
      });
      await tx.ledgerEntry.updateMany({
        where: { company_id: req.user.company_id, reference_type: 'Salary', reference_id: id },
        data: {
          amount: newAmount,
          transaction_date: newDate,
          description: `Salary paid to ${payment.employee?.name || 'Employee'} for ${newMonth}`
        }
      });
      return sp;
    });

    const salDiff = computeDiff(payment, updated, SALARY_AUDIT_FIELDS);
    await recordAuditLog({
      req,
      action: 'UPDATE',
      entityType: 'EMPLOYEE',
      entityId: id,
      summary: `Updated salary payment for ${payment.employee?.name || 'employee'} (${formatRupees(updated.amount_paid)})`,
      changes: salDiff,
    });

    res.json(updated);
  } catch (error) {
    console.error('Failed to update salary payment', error);
    res.status(500).json({ error: 'Failed to update salary payment' });
  }
});

// Delete salary payment
router.delete('/:id', async (req, res) => {
  const { id } = req.params;
  try {
    const payment = await prisma.salaryPayment.findFirst({
      where: { id, company_id: req.user.company_id },
      include: { employee: { select: { name: true } } }
    });
    if (!payment) return res.status(404).json({ error: 'Salary payment not found' });

    await prisma.$transaction(async (tx) => {
      await tx.salaryPayment.delete({ where: { id } });
      await tx.ledgerEntry.deleteMany({
        where: { company_id: req.user.company_id, reference_type: 'Salary', reference_id: id }
      });
    });

    await recordAuditLog({
      req,
      action: 'DELETE',
      entityType: 'EMPLOYEE',
      entityId: id,
      summary: `Deleted salary payment of ${formatRupees(payment.amount_paid)} for ${payment.employee?.name || 'employee'}${payment.month ? ` (${payment.month})` : ''}`,
    });

    res.json({ message: 'Salary payment deleted' });
  } catch (error) {
    console.error('Failed to delete salary payment', error);
    res.status(500).json({ error: 'Failed to delete salary payment' });
  }
});

module.exports = router;
