const express = require('express');
const prisma = require('../db');
const { auth } = require('../middleware/auth');
const {
  AllocationError,
  planFifoAllocation,
  getPendingSales,
  receivePayment
} = require('../services/allocationService');
const logger = require('../utils/logger');

const router = express.Router();
router.use(auth);

const handleAllocationError = (res, error, fallback) => {
  if (error instanceof AllocationError) {
    return res.status(error.statusCode).json({ error: error.message });
  }
  logger.error(fallback, error);
  return res.status(500).json({ error: fallback });
};

// Pending invoices + FIFO preview for a client.
// Used by the Receive Payment dialog for both the preview step (auto)
// and the invoice list (manual).
router.get('/preview', async (req, res) => {
  const { client_id, amount } = req.query;
  try {
    if (!client_id) {
      return res.status(400).json({ error: 'client_id is required' });
    }
    const client = await prisma.client.findFirst({
      where: { id: client_id, company_id: req.user.company_id, is_active: true },
      select: { id: true, name: true }
    });
    if (!client) {
      return res.status(404).json({ error: 'Client not found' });
    }

    const pendingSales = await getPendingSales(prisma, {
      company_id: req.user.company_id,
      client_id
    });
    const outstanding = Math.round(pendingSales.reduce((s, sale) => s + sale.pending_amount, 0) * 100) / 100;

    let preview = null;
    const parsedAmount = parseFloat(amount);
    if (Number.isFinite(parsedAmount) && parsedAmount > 0) {
      const { allocations, unallocated } = planFifoAllocation(pendingSales, parsedAmount);
      const saleById = new Map(pendingSales.map(s => [s.id, s]));
      preview = {
        allocations: allocations.map(a => ({
          ...a,
          work_description: saleById.get(a.sale_id)?.work_description,
          date: saleById.get(a.sale_id)?.date,
          pending_amount: saleById.get(a.sale_id)?.pending_amount,
          will_be_paid: Math.abs(saleById.get(a.sale_id)?.pending_amount - a.allocated_amount) <= 0.01
        })),
        unallocated
      };
    }

    res.json({ client, pending_sales: pendingSales, outstanding, preview });
  } catch (error) {
    handleAllocationError(res, error, 'Failed to build allocation preview');
  }
});

// Receive a customer payment (auto FIFO or manual allocation)
router.post('/', async (req, res) => {
  const { client_id, amount, payment_method, payment_date, reference_number, notes, mode, allocations } = req.body;
  try {
    const result = await receivePayment({
      company_id: req.user.company_id,
      client_id,
      amount,
      payment_method,
      payment_date,
      reference_number,
      notes,
      mode,
      allocations
    });
    logger.info(
      `Payment of ₹${result.payment.amount} received from client ${client_id} ` +
      `(${result.allocations.length} allocation(s), mode: ${mode || 'auto'}) by user ${req.user.email}`
    );
    res.status(201).json(result);
  } catch (error) {
    handleAllocationError(res, error, 'Failed to record payment');
  }
});

module.exports = router;
