const express = require('express');
const prisma = require('../db');
const { auth } = require('../middleware/auth');
const {
  AllocationError,
  planFifoAllocation,
  getPendingSales,
  getClientCreditNotesTotal,
  receivePayment,
  reallocateClientUnallocatedPayments
} = require('../services/allocationService');
const logger = require('../utils/logger');
const { AMOUNT_EPSILON, parseAmount, round2 } = require('../utils/amount');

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

    const [pendingSales, creditNotesTotal] = await Promise.all([
      getPendingSales(prisma, {
        company_id: req.user.company_id,
        client_id
      }),
      getClientCreditNotesTotal(prisma, {
        company_id: req.user.company_id,
        client_id
      })
    ]);
    const invoicePending = round2(pendingSales.reduce((s, sale) => s + sale.pending_amount, 0));
    const outstanding = Math.max(0, round2(invoicePending - creditNotesTotal));

    let preview = null;
    if (amount !== undefined && amount !== null && String(amount).trim() !== '') {
      const amountResult = parseAmount(amount, { fieldName: 'Payment amount' });
      if (amountResult.error) {
        return res.status(400).json({ error: amountResult.error });
      }
      const parsedAmount = amountResult.value;
      const { allocations, unallocated } = planFifoAllocation(pendingSales, parsedAmount);
      const saleById = new Map(pendingSales.map(s => [s.id, s]));
      preview = {
        allocations: allocations.map(a => ({
          ...a,
          work_description: saleById.get(a.sale_id)?.work_description,
          date: saleById.get(a.sale_id)?.date,
          pending_amount: saleById.get(a.sale_id)?.pending_amount,
          will_be_paid: Math.abs(saleById.get(a.sale_id)?.pending_amount - a.allocated_amount) <= AMOUNT_EPSILON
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

// Update payment details
router.put('/:id', async (req, res) => {
  const { id } = req.params;
  const { payment_method, payment_date, notes } = req.body;
  try {
    const payment = await prisma.payment.findFirst({
      where: {
        id,
        OR: [{ company_id: req.user.company_id }, { client: { company_id: req.user.company_id } }]
      }
    });
    if (!payment) return res.status(404).json({ error: 'Payment record not found' });

    const updated = await prisma.$transaction(async (tx) => {
      const p = await tx.payment.update({
        where: { id },
        data: {
          payment_method: payment_method || payment.payment_method,
          payment_date: payment_date ? new Date(payment_date) : payment.payment_date,
          notes: notes !== undefined ? notes : payment.notes
        }
      });
      await tx.ledgerEntry.updateMany({
        where: { company_id: req.user.company_id, reference_type: { in: ['CustomerPayment', 'Payment'] }, reference_id: id },
        data: {
          transaction_date: payment_date ? new Date(payment_date) : payment.payment_date,
          description: `Customer Payment received (${payment_method || payment.payment_method})`
        }
      });
      return p;
    });

    res.json(updated);
  } catch (error) {
    logger.error('Failed to update payment', error);
    res.status(500).json({ error: 'Failed to update payment' });
  }
});

// Delete customer payment and reverse allocations
router.delete('/:id', async (req, res) => {
  const { id } = req.params;
  try {
    const payment = await prisma.payment.findFirst({
      where: {
        id,
        OR: [{ company_id: req.user.company_id }, { client: { company_id: req.user.company_id } }]
      },
      include: { allocations: true }
    });
    if (!payment) return res.status(404).json({ error: 'Payment record not found' });

    await prisma.$transaction(async (tx) => {
      // Revert allocated sales amounts
      for (const alloc of payment.allocations) {
        const sale = await tx.sale.findUnique({ where: { id: alloc.sale_id } });
        if (sale) {
          const newReceived = Math.max(0, round2(sale.received_amount - alloc.allocated_amount));
          const newPending = Math.max(0, round2(sale.total_amount - newReceived));
          let newStatus = 'PENDING';
          if (newPending <= AMOUNT_EPSILON) newStatus = 'PAID';
          else if (newReceived > AMOUNT_EPSILON) newStatus = 'PARTIAL';

          await tx.sale.update({
            where: { id: sale.id },
            data: {
              received_amount: newReceived,
              pending_amount: newPending,
              status: newStatus
            }
          });
        }
      }

      // Delete allocations & payment
      await tx.paymentAllocation.deleteMany({ where: { payment_id: id } });
      await tx.payment.delete({ where: { id } });

      // Deactivate/delete ledger entries
      await tx.ledgerEntry.deleteMany({
        where: { company_id: req.user.company_id, reference_type: { in: ['CustomerPayment', 'Payment'] }, reference_id: id }
      });

      // Reallocate any other unallocated/advance customer payments FIFO onto reopened invoices
      if (payment.client_id) {
        await reallocateClientUnallocatedPayments(tx, {
          company_id: req.user.company_id,
          client_id: payment.client_id
        });
      }
    });

    res.json({ message: 'Payment deleted and allocations reversed' });
  } catch (error) {
    logger.error('Failed to delete payment', error);
    res.status(500).json({ error: 'Failed to delete payment' });
  }
});

module.exports = router;
