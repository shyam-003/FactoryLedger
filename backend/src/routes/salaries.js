const express = require('express');
const prisma = require('../db');
const { auth, isOwner } = require('../middleware/auth');
const { createOutgoingEntry } = require('../services/ledgerService');
const { requireNotFutureDate } = require('../utils/recordGuards');

const router = express.Router();

// Restrict to OWNER
router.use(auth);
router.use(isOwner);

// Record salary payment
router.post('/', async (req, res) => {
  const { employee_id, month, amount_paid, payment_date, notes } = req.body;
  try {
    if (!requireNotFutureDate(res, payment_date, 'Payment date')) return;
    // Verify employee belongs to this company
    const employee = await prisma.employee.findFirst({
      where: { id: employee_id, company_id: req.user.company_id, is_active: true }
    });
    if (!employee) {
      return res.status(404).json({ error: 'Employee not found in your company.' });
    }

    const result = await prisma.$transaction(async (tx) => {
      const newPayment = await tx.salaryPayment.create({
        data: {
          company_id: req.user.company_id,
          employee_id,
          month,
          amount_paid: parseFloat(amount_paid),
          payment_date: payment_date ? new Date(payment_date) : undefined,
          notes
        }
      });

      await createOutgoingEntry(tx, {
        company_id: req.user.company_id,
        amount: parseFloat(amount_paid),
        reference_type: 'Salary',
        reference_id: newPayment.id,
        description: `Salary paid to ${employee.name} for ${month}`,
        transaction_date: payment_date ? new Date(payment_date) : undefined,
      });

      return newPayment;
    });
    res.status(201).json(result);
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Failed to record salary payment' });
  }
});

module.exports = router;
