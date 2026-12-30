const express = require('express');
const prisma = require('../db');
const { auth } = require('../middleware/auth');
const {
  AllocationError,
  planVendorFifoAllocation,
  getVendorAccountBalances,
  recordVendorPayment,
  recordVendorRefund,
  reallocateVendorUnallocatedPayments
} = require('../services/allocationService');
const logger = require('../utils/logger');
const { AMOUNT_EPSILON, parseAmount, round2 } = require('../utils/amount');
const { requireNotFutureDate } = require('../utils/recordGuards');
const { computeDiff, formatRupees, recordAuditLog } = require('../services/auditService');

const VENDOR_PAYMENT_AUDIT_FIELDS = [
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

// Pending bills/purchases + FIFO preview for a vendor.
// Used by the Pay Vendor dialog for both the preview step (auto)
// and the purchase list (manual).
router.get('/preview', async (req, res) => {
  const { vendor_id, amount } = req.query;
  try {
    if (!vendor_id) {
      return res.status(400).json({ error: 'vendor_id is required' });
    }
    const vendor = await prisma.vendor.findFirst({
      where: { id: vendor_id, company_id: req.user.company_id, is_active: true },
      select: { id: true, name: true }
    });
    if (!vendor) {
      return res.status(404).json({ error: 'Vendor not found' });
    }

    const {
      pendingPurchases,
      outstanding,
      advanceBalance,
      totalRefunded
    } = await getVendorAccountBalances(prisma, {
      company_id: req.user.company_id,
      vendor_id
    });

    let preview = null;
    if (amount !== undefined && amount !== null && String(amount).trim() !== '') {
      const amountResult = parseAmount(amount, { fieldName: 'Payment amount' });
      if (amountResult.error) {
        return res.status(400).json({ error: amountResult.error });
      }
      const parsedAmount = amountResult.value;
      const { allocations, unallocated } = planVendorFifoAllocation(pendingPurchases, parsedAmount);
      const purchaseById = new Map(pendingPurchases.map(p => [p.id, p]));
      preview = {
        allocations: allocations.map(a => ({
          ...a,
          description: purchaseById.get(a.purchase_id)?.description,
          date: purchaseById.get(a.purchase_id)?.date,
          pending_amount: purchaseById.get(a.purchase_id)?.pending_amount,
          will_be_paid: Math.abs(purchaseById.get(a.purchase_id)?.pending_amount - a.allocated_amount) <= AMOUNT_EPSILON
        })),
        unallocated
      };
    }

    res.json({
      vendor,
      pending_purchases: pendingPurchases,
      outstanding,
      advance_balance: advanceBalance,
      total_refunded: totalRefunded,
      preview
    });
  } catch (error) {
    handleAllocationError(res, error, 'Failed to build allocation preview');
  }
});

// Record a vendor payment (auto FIFO or manual allocation) or vendor refund
router.post('/', async (req, res) => {
  const {
    vendor_id, amount, payment_method, payment_date, reference_number, notes, mode, allocations, transaction_type
  } = req.body;
  try {
    if (String(transaction_type || '').toUpperCase() === 'REFUND') {
      const result = await recordVendorRefund({
        company_id: req.user.company_id,
        vendor_id,
        amount,
        payment_method,
        payment_date,
        reference_number,
        notes
      });
      logger.info(`Refund of ₹${result.payment.amount} received from vendor ${vendor_id} by user ${req.user.email}`);
      const refundVendor = await prisma.vendor.findUnique({ where: { id: vendor_id }, select: { name: true } }).catch(() => null);
      await recordAuditLog({
        req,
        action: 'REFUND',
        entityType: 'VENDOR_PAYMENT',
        entityId: result.payment.id,
        summary: `Recorded vendor refund of ${formatRupees(result.payment.amount)} from ${refundVendor?.name || 'vendor'} (${payment_method || 'N/A'})`,
      });
      return res.status(201).json(result);
    }

    const result = await recordVendorPayment({
      company_id: req.user.company_id,
      vendor_id,
      amount,
      payment_method,
      payment_date,
      reference_number,
      notes,
      mode,
      allocations
    });
    logger.info(
      `Payment of ₹${result.payment.amount} made to vendor ${vendor_id} ` +
      `(${result.allocations.length} allocation(s), mode: ${mode || 'auto'}) by user ${req.user.email}`
    );
    const payVendor = await prisma.vendor.findUnique({ where: { id: vendor_id }, select: { name: true } }).catch(() => null);
    await recordAuditLog({
      req,
      action: 'PAYMENT',
      entityType: 'VENDOR_PAYMENT',
      entityId: result.payment.id,
      summary: `Paid ${formatRupees(result.payment.amount)} to ${payVendor?.name || 'vendor'} (${payment_method || 'N/A'}, ${result.allocations.length} allocation${result.allocations.length === 1 ? '' : 's'})`,
    });
    res.status(201).json(result);
  } catch (error) {
    handleAllocationError(res, error, 'Failed to record payment');
  }
});

// Record a vendor refund (money received back from vendor)
router.post('/refund', async (req, res) => {
  const { vendor_id, amount, payment_method, payment_date, reference_number, notes } = req.body;
  try {
    const result = await recordVendorRefund({
      company_id: req.user.company_id,
      vendor_id,
      amount,
      payment_method,
      payment_date,
      reference_number,
      notes
    });
    logger.info(`Refund of ₹${result.payment.amount} received from vendor ${vendor_id} by user ${req.user.email}`);
    const refundVendor = await prisma.vendor.findUnique({ where: { id: vendor_id }, select: { name: true } }).catch(() => null);
    await recordAuditLog({
      req,
      action: 'REFUND',
      entityType: 'VENDOR_PAYMENT',
      entityId: result.payment.id,
      summary: `Recorded vendor refund of ${formatRupees(result.payment.amount)} from ${refundVendor?.name || 'vendor'} (${payment_method || 'N/A'})`,
    });
    res.status(201).json(result);
  } catch (error) {
    handleAllocationError(res, error, 'Failed to record vendor refund');
  }
});

// Update vendor payment or refund details
router.put('/:id', async (req, res) => {
  const { id } = req.params;
  const { payment_method, payment_date, reference_number, notes } = req.body;
  try {
    const payment = await prisma.vendorPayment.findFirst({
      where: {
        id,
        OR: [{ company_id: req.user.company_id }, { vendor: { company_id: req.user.company_id } }]
      },
      include: { vendor: { select: { name: true } } }
    });
    if (!payment) return res.status(404).json({ error: 'Vendor payment record not found' });

    if (payment_date && !requireNotFutureDate(res, payment_date, 'Payment date')) return;
    const isRefund = payment.transaction_type === 'REFUND';
    const nextMethod = payment_method || payment.payment_method;
    const nextDate = payment_date ? new Date(payment_date) : payment.payment_date;
    const nextRef = reference_number !== undefined ? (String(reference_number).trim() || null) : payment.reference_number;

    const updated = await prisma.$transaction(async (tx) => {
      const p = await tx.vendorPayment.update({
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
          reference_type: { in: ['VendorPayment', 'VendorRefund'] },
          reference_id: id
        },
        data: {
          transaction_date: nextDate,
          description: isRefund
            ? `Refund received from ${payment.vendor?.name || 'vendor'}${nextRef ? ` (Ref: ${nextRef})` : ''}`
            : `Vendor Payment made (${nextMethod})`
        }
      });
      return p;
    });

    const vpDiff = computeDiff(payment, updated, VENDOR_PAYMENT_AUDIT_FIELDS);
    await recordAuditLog({
      req,
      action: 'UPDATE',
      entityType: 'VENDOR_PAYMENT',
      entityId: id,
      summary: `Updated ${isRefund ? 'vendor refund' : 'vendor payment'} of ${formatRupees(payment.amount)} for ${payment.vendor?.name || 'vendor'}`,
      changes: vpDiff,
    });

    res.json(updated);
  } catch (error) {
    logger.error('Failed to update vendor payment', error);
    res.status(500).json({ error: 'Failed to update vendor payment' });
  }
});

// Delete vendor payment or refund and reverse allocations
router.delete('/:id', async (req, res) => {
  const { id } = req.params;
  try {
    const payment = await prisma.vendorPayment.findFirst({
      where: {
        id,
        OR: [{ company_id: req.user.company_id }, { vendor: { company_id: req.user.company_id } }]
      },
      include: { allocations: true, vendor: { select: { name: true } } }
    });
    if (!payment) return res.status(404).json({ error: 'Vendor payment record not found' });

    await prisma.$transaction(async (tx) => {
      // Revert allocated purchase amounts (including legacy direct-linked purchase_id payments)
      if (payment.allocations.length > 0) {
        for (const alloc of payment.allocations) {
          const purchase = await tx.purchase.findUnique({ where: { id: alloc.purchase_id } });
          if (purchase) {
            const newPaid = Math.max(0, round2(purchase.paid_amount - alloc.allocated_amount));
            const newPending = Math.max(0, round2(purchase.total_amount - newPaid));
            let newStatus = 'PENDING';
            if (newPending <= AMOUNT_EPSILON) newStatus = 'PAID';
            else if (newPaid > AMOUNT_EPSILON) newStatus = 'PARTIAL';

            await tx.purchase.update({
              where: { id: purchase.id },
              data: {
                paid_amount: newPaid,
                pending_amount: newPending,
                status: newStatus
              }
            });
          }
        }
      } else if (payment.purchase_id) {
        const purchase = await tx.purchase.findUnique({ where: { id: payment.purchase_id } });
        if (purchase) {
          const newPaid = Math.max(0, round2(purchase.paid_amount - payment.amount));
          const newPending = Math.max(0, round2(purchase.total_amount - newPaid));
          let newStatus = 'PENDING';
          if (newPending <= AMOUNT_EPSILON) newStatus = 'PAID';
          else if (newPaid > AMOUNT_EPSILON) newStatus = 'PARTIAL';

          await tx.purchase.update({
            where: { id: purchase.id },
            data: {
              paid_amount: newPaid,
              pending_amount: newPending,
              status: newStatus
            }
          });
        }
      }

      // Delete allocations & payment
      await tx.vendorPaymentAllocation.deleteMany({ where: { payment_id: id } });
      await tx.vendorPayment.delete({ where: { id } });

      // Deactivate/delete ledger entries
      await tx.ledgerEntry.deleteMany({
        where: {
          company_id: req.user.company_id,
          reference_type: { in: ['VendorPayment', 'VendorRefund'] },
          reference_id: id
        }
      });

      // Reallocate any other unallocated/advance vendor payments FIFO onto reopened purchases
      if (payment.vendor_id) {
        await reallocateVendorUnallocatedPayments(tx, {
          company_id: req.user.company_id,
          vendor_id: payment.vendor_id
        });
      }
    });

    await recordAuditLog({
      req,
      action: 'DELETE',
      entityType: 'VENDOR_PAYMENT',
      entityId: id,
      summary: `Deleted ${payment.transaction_type === 'REFUND' ? 'vendor refund' : 'vendor payment'} of ${formatRupees(payment.amount)} for ${payment.vendor?.name || 'vendor'}`,
    });

    res.json({
      message: payment.transaction_type === 'REFUND'
        ? 'Vendor refund deleted successfully'
        : 'Vendor payment deleted and allocations reversed'
    });
  } catch (error) {
    logger.error('Failed to delete vendor payment', error);
    res.status(500).json({ error: 'Failed to delete vendor payment' });
  }
});

module.exports = router;
