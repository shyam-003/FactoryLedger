const express = require('express');
const prisma = require('../db');
const { auth } = require('../middleware/auth');
const { buildDateRange, applyDateFilter } = require('../utils/dateFilter');
const { createOutgoingEntry } = require('../services/ledgerService');
const { requireNotFutureDate, requireOwner, sameText, startOfDay } = require('../utils/recordGuards');

const router = express.Router();
router.use(auth);

// Get all purchases
router.get('/', async (req, res) => {
  try {
    const { start, end } = req.query;
    // console.log('[BACKEND] GET /purchases called with query params:', req.query);

    const { startDate, endDate } = buildDateRange('custom', start, end);
    // console.log('[BACKEND] Computed date filters for purchases:', { startDate, endDate });

    const query = { where: { company_id: req.user.company_id, is_active: true, vendor: { is: { is_active: true } } } };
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
  if (!requireNotFutureDate(res, date, 'Purchase date')) return;

  const parsedTotal = parseFloat(total_amount);
  const parsedPaid = parseFloat(paid_amount || 0);
  if (!Number.isFinite(parsedTotal) || parsedTotal <= 0) {
    return res.status(400).json({ error: 'Total amount must be greater than zero' });
  }
  if (!Number.isFinite(parsedPaid) || parsedPaid < 0 || parsedPaid > parsedTotal) {
    return res.status(400).json({ error: 'Paid amount must be between zero and total amount' });
  }
  const pending_amount = parsedTotal - parsedPaid;

  let status = 'PENDING';
  if (pending_amount <= 0) status = 'PAID';
  else if (parsedPaid > 0) status = 'PARTIAL';

  // console.log('[BACKEND] Computed purchase values:', { parsedTotal, parsedPaid, pending_amount, status });

  try {
    // Verify vendor belongs to this company
    const vendor = await prisma.vendor.findFirst({
      where: { id: vendor_id, company_id: req.user.company_id, is_active: true }
    });

    if (!vendor) {
      console.error(`[BACKEND] Error: Vendor ID ${vendor_id} not found for Company ID ${req.user.company_id}`);
      return res.status(404).json({ error: 'Vendor not found for this company' });
    }

    const purchaseDate = date ? startOfDay(date) : startOfDay();
    const possibleMatches = await prisma.purchase.findMany({
      where: {
        company_id: req.user.company_id,
        vendor_id,
        category,
        is_active: true,
        date: {
          gte: purchaseDate,
          lt: new Date(purchaseDate.getTime() + 24 * 60 * 60 * 1000)
        },
        total_amount: parsedTotal
      }
    });
    const duplicate = possibleMatches.find(purchase => sameText(purchase.description, description));
    if (duplicate) {
      return res.status(409).json({ error: 'Purchase entry already exists for this vendor, date, description, category, and amount' });
    }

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
  if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
    return res.status(400).json({ error: 'Payment amount must be greater than zero' });
  }
  if (!requireNotFutureDate(res, payment_date, 'Payment date')) return;

  try {
    const result = await prisma.$transaction(async (tx) => {
      // Find purchase and ensure it belongs to the user's company
      const purchase = await tx.purchase.findFirst({
        where: { id, company_id: req.user.company_id, is_active: true },
        include: { vendor: { select: { name: true, is_active: true } } }
      });
      if (!purchase) throw new Error('Purchase not found');
      if (!purchase.vendor?.is_active) throw new Error('Vendor is not active');
      if (payment_date && startOfDay(payment_date) < startOfDay(purchase.date)) {
        throw new Error('Payment date cannot be before the purchase date');
      }
      if (parsedAmount > purchase.pending_amount) {
        throw new Error('Payment amount cannot exceed the pending amount');
      }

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
        description: `Payment to ${purchase.vendor.name} for ${purchase.description}`,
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

router.put('/:id', async (req, res) => {
  const { id } = req.params;
  const { description, notes } = req.body;
  try {
    const purchase = await prisma.purchase.findFirst({
      where: { id, company_id: req.user.company_id, is_active: true }
    });
    if (!purchase) return res.status(404).json({ error: 'Purchase not found' });

    const trimmedDescription = (description || '').trim();
    if (!trimmedDescription) {
      return res.status(400).json({ error: 'Purchase description is required' });
    }

    const purchaseDate = startOfDay(purchase.date);
    const possibleMatches = await prisma.purchase.findMany({
      where: {
        company_id: req.user.company_id,
        vendor_id: purchase.vendor_id,
        category: purchase.category,
        is_active: true,
        NOT: { id },
        date: {
          gte: purchaseDate,
          lt: new Date(purchaseDate.getTime() + 24 * 60 * 60 * 1000)
        },
        total_amount: purchase.total_amount
      }
    });
    const duplicate = possibleMatches.find(existing => sameText(existing.description, trimmedDescription));
    if (duplicate) {
      return res.status(409).json({ error: 'Purchase entry already exists for this vendor, date, description, category, and amount' });
    }

    const updatedPurchase = await prisma.purchase.update({
      where: { id },
      data: { description: trimmedDescription, notes }
    });
    res.json(updatedPurchase);
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Failed to update purchase' });
  }
});

router.delete('/:id', async (req, res) => {
  if (!requireOwner(req, res)) return;
  const { id } = req.params;
  try {
    const purchase = await prisma.purchase.findFirst({
      where: { id, company_id: req.user.company_id, is_active: true }
    });
    if (!purchase) return res.status(404).json({ error: 'Purchase not found' });

    await prisma.$transaction(async (tx) => {
      await tx.purchase.update({ where: { id }, data: { is_active: false } });
      await tx.ledgerEntry.updateMany({
        where: { company_id: req.user.company_id, reference_type: 'Purchase', reference_id: id },
        data: { is_active: false }
      });
    });
    res.json({ message: 'Purchase removed' });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Failed to remove purchase' });
  }
});

module.exports = router;
