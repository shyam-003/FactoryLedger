const express = require('express');
const { format } = require('date-fns');
const prisma = require('../db');
const { auth } = require('../middleware/auth');
const { buildDateRange, applyDateFilter } = require('../utils/dateFilter');
const { AllocationError, recordVendorPayment } = require('../services/allocationService');
const { requireNotFutureDate, requireOwner, sameText, startOfDay } = require('../utils/recordGuards');
const { generatePurchasesStatement } = require('../services/statementService');
const { buildExportFilename } = require('../utils/exportFilename');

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

// Export purchases report as Excel file
router.get('/export', async (req, res) => {
  const { period = 'all', start, end, tz } = req.query;
  try {
    const { startDate, endDate } = period === 'custom'
      ? buildDateRange('custom', start, end)
      : buildDateRange(period);

    const query = { where: { company_id: req.user.company_id, is_active: true, vendor: { is: { is_active: true } } } };
    const filteredQuery = applyDateFilter(query, startDate, endDate, 'date');

    const purchases = await prisma.purchase.findMany({
      ...filteredQuery,
      orderBy: { date: 'asc' }, // chronological for statement
      include: {
        vendor: {
          select: { name: true }
        }
      }
    });

    const summary = purchases.reduce((acc, p) => {
      acc.totalPurchased += p.total_amount || 0;
      acc.totalPaid += p.paid_amount || 0;
      acc.totalPending += p.pending_amount || 0;
      return acc;
    }, { totalPurchased: 0, totalPaid: 0, totalPending: 0, count: purchases.length });

    const company = await prisma.company.findUnique({
      where: { id: req.user.company_id }
    });

    let periodLabel = 'All Time';
    if (period !== 'all') {
      const fmt = (d) => format(d, 'dd MMM yyyy');
      periodLabel = `${startDate ? fmt(startDate) : 'Beginning'} to ${endDate ? fmt(endDate) : 'Today'}`;
    }

    const workbook = generatePurchasesStatement({
      company,
      purchases,
      summary,
      periodLabel,
      timezone: tz
    });

    const filename = buildExportFilename(company.name, 'Purchases Report');

    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    await workbook.xlsx.write(res);
    res.end();
  } catch (error) {
    console.error('Failed to export purchases', error);
    if (!res.headersSent) {
      res.status(500).json({ error: 'Failed to export purchases report' });
    }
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
          paid_amount: 0,
          pending_amount: parsedTotal,
          payment_method,
          status: 'PENDING',
          date: date ? new Date(date) : undefined,
          notes
        }
      });
      // console.log('[BACKEND] Purchase created inside transaction:', newPurchase.id);

      if (parsedPaid > 0) {
        const { updatedPurchases } = await recordVendorPayment({
          company_id: req.user.company_id,
          vendor_id,
          amount: parsedPaid,
          payment_method,
          payment_date: date,
          notes: 'Initial payment upon creating purchase',
          mode: 'manual',
          allocations: [{ purchase_id: newPurchase.id, allocated_amount: parsedPaid }]
        }, tx);
        return updatedPurchases[0];
      }

      return newPurchase;
    });

    // console.log('[BACKEND] Transaction committed successfully. Purchase result:', result);
    res.status(201).json(result);
  } catch (error) {
    if (error instanceof AllocationError) {
      return res.status(error.statusCode).json({ error: error.message });
    }
    console.error('[BACKEND] Error in POST /purchases:', error);
    res.status(500).json({ error: 'Failed to create purchase' });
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
    const purchase = await prisma.purchase.findFirst({
      where: { id, company_id: req.user.company_id, is_active: true },
      include: { vendor: { select: { id: true, is_active: true } } }
    });
    if (!purchase) return res.status(404).json({ error: 'Purchase not found' });
    if (!purchase.vendor?.is_active) return res.status(400).json({ error: 'Vendor is not active' });
    if (payment_date && startOfDay(payment_date) < startOfDay(purchase.date)) {
      return res.status(400).json({ error: 'Payment date cannot be before the purchase date' });
    }

    const { payment, updatedPurchases } = await recordVendorPayment({
      company_id: req.user.company_id,
      vendor_id: purchase.vendor.id,
      amount: parsedAmount,
      payment_method,
      payment_date,
      notes,
      mode: 'manual',
      allocations: [{ purchase_id: id, allocated_amount: parsedAmount }]
    });

    res.status(201).json({ updatedPurchase: updatedPurchases[0], newPayment: payment });
  } catch (error) {
    if (error instanceof AllocationError) {
      return res.status(error.statusCode).json({ error: error.message });
    }
    console.error(error);
    res.status(500).json({ error: 'Failed to record vendor payment' });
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

    // Purchases with allocated payments cannot be deleted — the money is
    // already applied. Payments must be reversed first.
    const allocationCount = await prisma.vendorPaymentAllocation.count({ where: { purchase_id: id } });
    if (allocationCount > 0) {
      return res.status(409).json({
        error: 'This purchase has payments allocated to it and cannot be deleted. Reverse the payments first.'
      });
    }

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
