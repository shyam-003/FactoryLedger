const express = require('express');
const prisma = require('../db');
const { auth, isOwner } = require('../middleware/auth');

const router = express.Router();

// Restrict to OWNER
router.use(auth);
router.use(isOwner);

// Record salary payment
router.post('/', async (req, res) => {
  const { employee_id, month, amount_paid, payment_date, notes } = req.body;
  try {
    // Verify employee belongs to this company
    const employee = await prisma.employee.findFirst({
      where: { id: employee_id, company_id: req.user.company_id }
    });
    if (!employee) {
      return res.status(404).json({ error: 'Employee not found in your company.' });
    }

    const newPayment = await prisma.salaryPayment.create({
      data: {
        company_id: req.user.company_id,
        employee_id,
        month,
        amount_paid: parseFloat(amount_paid),
        payment_date: payment_date ? new Date(payment_date) : undefined,
        notes
      }
    });
    res.status(201).json(newPayment);
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Failed to record salary payment' });
  }
});

module.exports = router;
