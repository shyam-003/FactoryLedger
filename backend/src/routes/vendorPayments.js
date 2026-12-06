const express = require('express');
const prisma = require('../db');
const { auth } = require('../middleware/auth');
const {
  AllocationError,
  planVendorFifoAllocation,
  getPendingPurchases,
  getVendorCreditNotesTotal,
  recordVendorPayment,
  reallocateVendorUnallocatedPayments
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

    const [pendingPurchases, creditNotesTotal] = await Promise.all([
      getPendingPurchases(prisma, {
        company_id: req.user.company_id,
        vendor_id
      }),
      getVendorCreditNotesTotal(prisma, {
        company_id: req.user.company_id,
        vendor_id
      })
    ]);
    const purchasePending = round2(pendingPurchases.reduce((s, p) => s + p.pending_amount, 0));
    const outstanding = Math.max(0, round2(purchasePending - creditNotesTotal));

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

    res.json({ vendor, pending_purchases: pendingPurchases, outstanding, preview });
  } catch (error) {
    handleAllocationError(res, error, 'Failed to build allocation preview');
  }
});

// Record a vendor payment (auto FIFO or manual allocation)
router.post('/', async (req, res) => {
  const { vendor_id, amount, payment_method, payment_date, reference_number, notes, mode, allocations } = req.body;
  try {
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
    res.status(201).json(result);
  } catch (error) {
    handleAllocationError(res, error, 'Failed to record payment');
  }
});

// Update vendor payment details
router.put('/:id', async (req, res) => {
  const { id } = req.params;
  const { payment_method, payment_date, notes } = req.body;
  try {
    const payment = await prisma.vendorPayment.findFirst({
      where: { id, company_id: req.user.company_id }
    });
    if (!payment) return res.status(404).json({ error: 'Vendor payment record not found' });

    const updated = await prisma.$transaction(async (tx) => {
      const p = await tx.vendorPayment.update({
        where: { id },
        data: {
          payment_method: payment_method || payment.payment_method,
          payment_date: payment_date ? new Date(payment_date) : payment.payment_date,
          notes: notes !== undefined ? notes : payment.notes
        }
      });
      await tx.ledgerEntry.updateMany({
        where: { company_id: req.user.company_id, reference_type: { in: ['VendorPayment'] }, reference_id: id },
        data: {
          transaction_date: payment_date ? new Date(payment_date) : payment.payment_date,
          description: `Vendor Payment made (${payment_method || payment.payment_method})`
        }
      });
      return p;
    });

    res.json(updated);
  } catch (error) {
    logger.error('Failed to update vendor payment', error);
    res.status(500).json({ error: 'Failed to update vendor payment' });
  }
});

// Delete vendor payment and reverse allocations
router.delete('/:id', async (req, res) => {
  const { id } = req.params;
  try {
    const payment = await prisma.vendorPayment.findFirst({
      where: { id, company_id: req.user.company_id },
      include: { allocations: true }
    });
    if (!payment) return res.status(404).json({ error: 'Vendor payment record not found' });

    await prisma.$transaction(async (tx) => {
      // Revert allocated purchase amounts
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

      // Delete allocations & payment
      await tx.vendorPaymentAllocation.deleteMany({ where: { payment_id: id } });
      await tx.vendorPayment.delete({ where: { id } });

      // Deactivate/delete ledger entries
      await tx.ledgerEntry.deleteMany({
        where: { company_id: req.user.company_id, reference_type: { in: ['VendorPayment'] }, reference_id: id }
      });

      // Reallocate any other unallocated/advance vendor payments FIFO onto reopened purchases
      if (payment.vendor_id) {
        await reallocateVendorUnallocatedPayments(tx, {
          company_id: req.user.company_id,
          vendor_id: payment.vendor_id
        });
      }
    });

    res.json({ message: 'Vendor payment deleted and allocations reversed' });
  } catch (error) {
    logger.error('Failed to delete vendor payment', error);
    res.status(500).json({ error: 'Failed to delete vendor payment' });
  }
});

module.exports = router;
