const express = require('express');
const prisma = require('../db');
const { auth } = require('../middleware/auth');
const {
  AllocationError,
  planVendorFifoAllocation,
  getPendingPurchases,
  recordVendorPayment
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

    const pendingPurchases = await getPendingPurchases(prisma, {
      company_id: req.user.company_id,
      vendor_id
    });
    const outstanding = Math.round(pendingPurchases.reduce((s, p) => s + p.pending_amount, 0) * 100) / 100;

    let preview = null;
    const parsedAmount = parseFloat(amount);
    if (Number.isFinite(parsedAmount) && parsedAmount > 0) {
      const { allocations, unallocated } = planVendorFifoAllocation(pendingPurchases, parsedAmount);
      const purchaseById = new Map(pendingPurchases.map(p => [p.id, p]));
      preview = {
        allocations: allocations.map(a => ({
          ...a,
          description: purchaseById.get(a.purchase_id)?.description,
          date: purchaseById.get(a.purchase_id)?.date,
          pending_amount: purchaseById.get(a.purchase_id)?.pending_amount,
          will_be_paid: Math.abs(purchaseById.get(a.purchase_id)?.pending_amount - a.allocated_amount) <= 0.01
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

module.exports = router;
