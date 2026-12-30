const express = require('express');
const prisma = require('../db');
const { auth } = require('../middleware/auth');
const {
  AllocationError,
  planFifoAllocation,
  getClientAccountBalances,
  receivePayment,
  recordClientRefund,
  reallocateClientUnallocatedPayments
} = require('../services/allocationService');
const logger = require('../utils/logger');
const { AMOUNT_EPSILON, parseAmount, round2 } = require('../utils/amount');
const { requireNotFutureDate } = require('../utils/recordGuards');
const { computeDiff, formatRupees, recordAuditLog } = require('../services/auditService');

const PAYMENT_AUDIT_FIELDS = [
  { key: 'payment_method', label: 'Payment Method' },
  { key: 'payment_date', label: 'Payment Date' },
  { key: 'reference_number', label: 'Reference #' },
  { key: 'notes', label: 'Notes' }
];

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

    const {
      pendingSales,
      outstanding,
      advanceBalance,
      totalRefunded
    } = await getClientAccountBalances(prisma, {
      company_id: req.user.company_id,
      client_id
    });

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

    res.json({
      client,
      pending_sales: pendingSales,
      outstanding,
      advance_balance: advanceBalance,
      total_refunded: totalRefunded,
      preview
    });
  } catch (error) {
    handleAllocationError(res, error, 'Failed to build allocation preview');
  }
});

// Receive a customer payment (auto FIFO or manual allocation) or record a client refund
router.post('/', async (req, res) => {
  const {
    client_id, amount, payment_method, payment_date, reference_number, notes, mode, allocations, transaction_type
  } = req.body;
  try {
    if (String(transaction_type || '').toUpperCase() === 'REFUND') {
      const result = await recordClientRefund({
        company_id: req.user.company_id,
        client_id,
        amount,
        payment_method,
        payment_date,
        reference_number,
        notes
      });
      logger.info(`Refund of ₹${result.payment.amount} paid to client ${client_id} by user ${req.user.email}`);
      const refundClient = await prisma.client.findUnique({ where: { id: client_id }, select: { name: true } }).catch(() => null);
      await recordAuditLog({
        req,
        action: 'REFUND',
        entityType: 'PAYMENT',
        entityId: result.payment.id,
        summary: `Recorded refund of ${formatRupees(result.payment.amount)} to ${refundClient?.name || 'client'} (${payment_method || 'N/A'})`,
      });
      return res.status(201).json(result);
    }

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
    const payClient = await prisma.client.findUnique({ where: { id: client_id }, select: { name: true } }).catch(() => null);
    await recordAuditLog({
      req,
      action: 'PAYMENT',
      entityType: 'PAYMENT',
      entityId: result.payment.id,
      summary: `Received payment of ${formatRupees(result.payment.amount)} from ${payClient?.name || 'client'} (${payment_method || 'N/A'}, ${result.allocations.length} allocation${result.allocations.length === 1 ? '' : 's'})`,
    });
    res.status(201).json(result);
  } catch (error) {
    handleAllocationError(res, error, 'Failed to record payment');
  }
});

// Record a client refund (money returned to customer)
router.post('/refund', async (req, res) => {
  const { client_id, amount, payment_method, payment_date, reference_number, notes } = req.body;
  try {
    const result = await recordClientRefund({
      company_id: req.user.company_id,
      client_id,
      amount,
      payment_method,
      payment_date,
      reference_number,
      notes
    });
    logger.info(`Refund of ₹${result.payment.amount} paid to client ${client_id} by user ${req.user.email}`);
    const refundClient = await prisma.client.findUnique({ where: { id: client_id }, select: { name: true } }).catch(() => null);
    await recordAuditLog({
      req,
      action: 'REFUND',
      entityType: 'PAYMENT',
      entityId: result.payment.id,
      summary: `Recorded refund of ${formatRupees(result.payment.amount)} to ${refundClient?.name || 'client'} (${payment_method || 'N/A'})`,
    });
    res.status(201).json(result);
  } catch (error) {
    handleAllocationError(res, error, 'Failed to record client refund');
  }
});

// Update payment or refund details
router.put('/:id', async (req, res) => {
  const { id } = req.params;
  const { payment_method, payment_date, reference_number, notes } = req.body;
  try {
    const payment = await prisma.payment.findFirst({
      where: {
        id,
        OR: [{ company_id: req.user.company_id }, { client: { company_id: req.user.company_id } }]
      },
      include: { client: { select: { name: true } } }
    });
    if (!payment) return res.status(404).json({ error: 'Payment record not found' });

    if (payment_date && !requireNotFutureDate(res, payment_date, 'Payment date')) return;
    const isRefund = payment.transaction_type === 'REFUND';
    const nextMethod = payment_method || payment.payment_method;
    const nextDate = payment_date ? new Date(payment_date) : payment.payment_date;
    const nextRef = reference_number !== undefined ? (String(reference_number).trim() || null) : payment.reference_number;

    const updated = await prisma.$transaction(async (tx) => {
      const p = await tx.payment.update({
        where: { id },
        data: {
          payment_method: nextMethod,
          payment_date: nextDate,
          reference_number: nextRef,
          notes: notes !== undefined ? notes : payment.notes
        }
      });
      await tx.ledgerEntry.updateMany({
        where: {
          company_id: req.user.company_id,
          reference_type: { in: ['CustomerPayment', 'Payment', 'ClientRefund'] },
          reference_id: id
        },
        data: {
          transaction_date: nextDate,
          description: isRefund
            ? `Refund paid to ${payment.client?.name || 'client'}${nextRef ? ` (Ref: ${nextRef})` : ''}`
            : `Customer Payment received (${nextMethod})`
        }
      });
      return p;
    });

    const payDiff = computeDiff(payment, updated, PAYMENT_AUDIT_FIELDS);
    await recordAuditLog({
      req,
      action: 'UPDATE',
      entityType: 'PAYMENT',
      entityId: id,
      summary: `Updated ${isRefund ? 'client refund' : 'client payment'} of ${formatRupees(payment.amount)} for ${payment.client?.name || 'client'}`,
      changes: payDiff,
    });

    res.json(updated);
  } catch (error) {
    logger.error('Failed to update payment', error);
    res.status(500).json({ error: 'Failed to update payment' });
  }
});

// Delete customer payment or refund and reverse allocations
router.delete('/:id', async (req, res) => {
  const { id } = req.params;
  try {
    const payment = await prisma.payment.findFirst({
      where: {
        id,
        OR: [{ company_id: req.user.company_id }, { client: { company_id: req.user.company_id } }]
      },
      include: { allocations: true, client: { select: { name: true } } }
    });
    if (!payment) return res.status(404).json({ error: 'Payment record not found' });

    await prisma.$transaction(async (tx) => {
      // Revert allocated sales amounts (including legacy direct-linked sale_id payments)
      if (payment.allocations.length > 0) {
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
      } else if (payment.sale_id) {
        const sale = await tx.sale.findUnique({ where: { id: payment.sale_id } });
        if (sale) {
          const newReceived = Math.max(0, round2(sale.received_amount - payment.amount));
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
        where: {
          company_id: req.user.company_id,
          reference_type: { in: ['CustomerPayment', 'Payment', 'ClientRefund'] },
          reference_id: id
        }
      });

      // Reallocate any other unallocated/advance customer payments FIFO onto reopened invoices
      if (payment.client_id) {
        await reallocateClientUnallocatedPayments(tx, {
          company_id: req.user.company_id,
          client_id: payment.client_id
        });
      }
    });

    await recordAuditLog({
      req,
      action: 'DELETE',
      entityType: 'PAYMENT',
      entityId: id,
      summary: `Deleted ${payment.transaction_type === 'REFUND' ? 'client refund' : 'client payment'} of ${formatRupees(payment.amount)} for ${payment.client?.name || 'client'}`,
    });

    res.json({
      message: payment.transaction_type === 'REFUND'
        ? 'Client refund deleted successfully'
        : 'Payment deleted and allocations reversed'
    });
  } catch (error) {
    logger.error('Failed to delete payment', error);
    res.status(500).json({ error: 'Failed to delete payment' });
  }
});

module.exports = router;
