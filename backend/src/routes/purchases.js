const express = require('express');
const prisma = require('../db');
const { auth } = require('../middleware/auth');
const { buildDateRange, applyDateFilter } = require('../utils/dateFilter');
const { createOutgoingEntry } = require('../services/ledgerService');

const router = express.Router();
router.use(auth);

// Get all purchases
router.get('/', async (req, res) => {
  try {
    const { start, end } = req.query;
    // console.log('[BACKEND] GET /purchases called with query params:', req.query);

    const { startDate, endDate } = buildDateRange('custom', start, end);
    // console.log('[BACKEND] Computed date filters for purchases:', { startDate, endDate });

    const query = { where: { company_id: req.user.company_id } };
    const filteredQuery = applyDateFilter(query, startDate, endDate, 'date');
    // console.log('[BACKEND] Prisma query for purchases:', JSON.stringify(filteredQuery, null, 2));

    const purchases = await prisma.purchase.findMany({
      ...filteredQuery,
      orderBy: { date: 'desc' },
      include: {
        vendor: {
          select: { name: true, company_name: true }
        }
      }
    });
    // console.log(`[BACKEND] Found ${purchases.length} purchases in database for company:`, req.user.company_id);

    // Calculate summary
    const summary = purchases.reduce((acc, purchase) => {
      acc.totalPurchased += purchase.total_amount || 0;
      acc.totalPaid += purchase.paid_amount || 0;
      acc.totalPending += purchase.pending_amount || 0;
      return acc;
    }, { totalPurchased: 0, totalPaid: 0, totalPending: 0, count: purchases.length });

    // console.log('[BACKEND] Calculated purchases summary:', summary);

    res.json({ purchases, summary });
  } catch (error) {
    console.error('[BACKEND] Error in GET /purchases:', error);
    res.status(500).json({ error: 'Failed to fetch purchases' });
  }
});

// Create a new purchase
router.post('/', async (req, res) => {
  // console.log('[BACKEND] POST /purchases called with body:', req.body);
  // console.log('[BACKEND] User details from token:', req.user);

  const { vendor_id, category, description, total_amount, paid_amount, payment_method, date, notes } = req.body;

  if (!vendor_id) {
    console.error('[BACKEND] Error: vendor_id is missing!');
    return res.status(400).json({ error: 'vendor_id is required' });
  }

  const parsedTotal = parseFloat(total_amount);
  const parsedPaid = parseFloat(paid_amount || 0);
  const pending_amount = parsedTotal - parsedPaid;

  let status = 'PENDING';
  if (pending_amount <= 0) status = 'PAID';
  else if (parsedPaid > 0) status = 'PARTIAL';

  // console.log('[BACKEND] Computed purchase values:', { parsedTotal, parsedPaid, pending_amount, status });

  try {
    // Verify vendor belongs to this company
    const vendor = await prisma.vendor.findFirst({
      where: { id: vendor_id, company_id: req.user.company_id }
    });

    if (!vendor) {
      console.error(`[BACKEND] Error: Vendor ID ${vendor_id} not found for Company ID ${req.user.company_id}`);
      return res.status(404).json({ error: 'Vendor not found for this company' });
    }

    // console.log('[BACKEND] Found valid vendor:', vendor.name);

    const result = await prisma.$transaction(async (tx) => {
      // console.log('[BACKEND] Starting transaction...');
      const newPurchase = await tx.purchase.create({
        data: {
          company_id: req.user.company_id,
          vendor_id,
          category,
          description,
          total_amount: parsedTotal,
          paid_amount: parsedPaid,
          pending_amount,
          payment_method,
          status,
          date: date ? new Date(date) : undefined,
          notes
        }
      });
      // console.log('[BACKEND] Purchase created inside transaction:', newPurchase.id);

      if (parsedPaid > 0) {
        // console.log('[BACKEND] Creating payment record...');
        await tx.vendorPayment.create({
          data: {
            purchase_id: newPurchase.id,
            amount: parsedPaid,
            payment_method,
            payment_date: date ? new Date(date) : undefined,
            notes: 'Initial payment upon creating purchase'
          }
        });

        // console.log('[BACKEND] Creating ledger outgoing entry...');
        await createOutgoingEntry(tx, {
          company_id: req.user.company_id,
          amount: parsedPaid,
          reference_type: 'Purchase',
          reference_id: newPurchase.id,
          description: `Initial payment for purchase: ${description}`,
          transaction_date: date ? new Date(date) : undefined,
        });
      }

      return newPurchase;
    });

    // console.log('[BACKEND] Transaction committed successfully. Purchase result:', result);
    res.status(201).json(result);
  } catch (error) {
    console.error('[BACKEND] Error in POST /purchases:', error);
    res.status(500).json({
      error: 'Failed to create purchase',
      details: error.message || error,
      stack: error.stack
    });
  }
});

// Add a payment to an existing purchase
router.post('/:id/payments', async (req, res) => {
  const { id } = req.params;
  const { amount, payment_method, payment_date, notes } = req.body;

  const parsedAmount = parseFloat(amount);

  try {
    const result = await prisma.$transaction(async (tx) => {
      // Find purchase and ensure it belongs to the user's company
      const purchase = await tx.purchase.findFirst({
        where: { id, company_id: req.user.company_id }
      });
      if (!purchase) throw new Error('Purchase not found');

      const newPaid = purchase.paid_amount + parsedAmount;
      const newPending = purchase.total_amount - newPaid;

      let newStatus = 'PENDING';
      if (newPending <= 0) newStatus = 'PAID';
      else if (newPaid > 0) newStatus = 'PARTIAL';

      const updatedPurchase = await tx.purchase.update({
        where: { id },
        data: {
          paid_amount: newPaid,
          pending_amount: newPending,
          status: newStatus
        }
      });

      const newPayment = await tx.vendorPayment.create({
        data: {
          purchase_id: id,
          amount: parsedAmount,
          payment_method,
          payment_date: payment_date ? new Date(payment_date) : undefined,
          notes
        }
      });

      await createOutgoingEntry(tx, {
        company_id: req.user.company_id,
        amount: parsedAmount,
        reference_type: 'Purchase',
        reference_id: id,
        description: `Vendor payment for purchase ${id.substring(0, 8)}`,
        transaction_date: payment_date ? new Date(payment_date) : undefined,
      });

      return { updatedPurchase, newPayment };
    });

    res.status(201).json(result);
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: error.message || 'Failed to record vendor payment' });
  }
});

module.exports = router;
