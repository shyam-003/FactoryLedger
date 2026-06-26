const express = require('express');
const prisma = require('../db');
const { auth } = require('../middleware/auth');
const { buildDateRange, applyDateFilter } = require('../utils/dateFilter');
const { createIncomeEntry } = require('../services/ledgerService');
const { requireNotFutureDate, requireOwner, sameText, startOfDay } = require('../utils/recordGuards');

const router = express.Router();
router.use(auth);

// Get all sales
router.get('/', async (req, res) => {
  try {
    const { start, end } = req.query;
    // console.log('[BACKEND] GET /sales called with query params:', req.query);

    const { startDate, endDate } = buildDateRange('custom', start, end);
    // console.log('[BACKEND] Computed date filters for sales:', { startDate, endDate });

    const query = { where: { company_id: req.user.company_id, is_active: true, client: { is: { is_active: true } } } };
    const filteredQuery = applyDateFilter(query, startDate, endDate, 'date');
    // console.log('[BACKEND] Prisma query for sales:', JSON.stringify(filteredQuery, null, 2));

    const sales = await prisma.sale.findMany({
      ...filteredQuery,
      orderBy: { date: 'desc' },
      include: {
        client: {
          select: { name: true, company_name: true }
        }
      }
    });
    // console.log(`[BACKEND] Found ${sales.length} sales in database for company:`, req.user.company_id);

    // Calculate summary
    const summary = sales.reduce((acc, sale) => {
      acc.totalSales += sale.total_amount || 0;
      acc.totalReceived += sale.received_amount || 0;
      acc.totalPending += sale.pending_amount || 0;
      return acc;
    }, { totalSales: 0, totalReceived: 0, totalPending: 0, count: sales.length });

    // console.log('[BACKEND] Calculated sales summary:', summary);

    res.json({ sales, summary });
  } catch (error) {
    console.error('[BACKEND] Error in GET /sales:', error);
    res.status(500).json({ error: 'Failed to fetch sales' });
  }
});

// Create a new sale
router.post('/', async (req, res) => {
  // console.log('[BACKEND] POST /sales called with body:', req.body);
  // console.log('[BACKEND] User details from token:', req.user);

  const { client_id, work_description, total_amount, received_amount, payment_method, date, notes } = req.body;

  if (!client_id) {
    console.error('[BACKEND] Error: client_id is missing!');
    return res.status(400).json({ error: 'client_id is required' });
  }
  if (!requireNotFutureDate(res, date, 'Sale date')) return;

  const parsedTotal = parseFloat(total_amount);
  const parsedReceived = parseFloat(received_amount || 0);
  if (!Number.isFinite(parsedTotal) || parsedTotal <= 0) {
    return res.status(400).json({ error: 'Total amount must be greater than zero' });
  }
  if (!Number.isFinite(parsedReceived) || parsedReceived < 0 || parsedReceived > parsedTotal) {
    return res.status(400).json({ error: 'Received amount must be between zero and total amount' });
  }
  const pending_amount = parsedTotal - parsedReceived;

  let status = 'PENDING';
  if (pending_amount <= 0) status = 'PAID';
  else if (parsedReceived > 0) status = 'PARTIAL';

  // console.log('[BACKEND] Computed sale values:', { parsedTotal, parsedReceived, pending_amount, status });

  try {
    // Verify client belongs to this company
    const client = await prisma.client.findFirst({
      where: { id: client_id, company_id: req.user.company_id, is_active: true }
    });

    if (!client) {
      console.error(`[BACKEND] Error: Client ID ${client_id} not found for Company ID ${req.user.company_id}`);
      return res.status(404).json({ error: 'Client not found for this company' });
    }

    const saleDate = date ? startOfDay(date) : startOfDay();
    const possibleMatches = await prisma.sale.findMany({
      where: {
        company_id: req.user.company_id,
        client_id,
        is_active: true,
        date: {
          gte: saleDate,
          lt: new Date(saleDate.getTime() + 24 * 60 * 60 * 1000)
        },
        total_amount: parsedTotal
      }
    });
    const duplicate = possibleMatches.find(sale => sameText(sale.work_description, work_description));
    if (duplicate) {
      return res.status(409).json({ error: 'Sale entry already exists for this client, date, description, and amount' });
    }

    // We use a transaction to create the sale and initial payment if applicable
    const result = await prisma.$transaction(async (tx) => {
      // console.log('[BACKEND] Starting transaction...');
      const newSale = await tx.sale.create({
        data: {
          company_id: req.user.company_id,
          client_id,
          work_description,
          total_amount: parsedTotal,
          received_amount: parsedReceived,
          pending_amount,
          payment_method,
          status,
          date: date ? new Date(date) : undefined,
          notes
        }
      });
      // console.log('[BACKEND] Sale created inside transaction:', newSale.id);

      if (parsedReceived > 0) {
        // console.log('[BACKEND] Creating payment record...');
        await tx.payment.create({
          data: {
            sale_id: newSale.id,
            amount: parsedReceived,
            payment_method,
            payment_date: date ? new Date(date) : undefined,
            notes: 'Initial payment upon creating sale'
          }
        });

        // console.log('[BACKEND] Creating ledger income entry...');
        await createIncomeEntry(tx, {
          company_id: req.user.company_id,
          amount: parsedReceived,
          reference_type: 'Sale',
          reference_id: newSale.id,
          description: `Initial payment for sale: ${work_description}`,
          transaction_date: date ? new Date(date) : undefined,
        });
      }

      return newSale;
    });

    // console.log('[BACKEND] Transaction committed successfully. Sale result:', result);
    res.status(201).json(result);
  } catch (error) {
    console.error('[BACKEND] Error in POST /sales:', error);
    res.status(500).json({
      error: 'Failed to create sale',
      details: error.message || error,
      stack: error.stack
    });
  }
});

// Add a payment to an existing sale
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
      // Find sale and ensure it belongs to the user's company
      const sale = await tx.sale.findFirst({
        where: { id, company_id: req.user.company_id, is_active: true },
        include: { client: { select: { name: true, is_active: true } } }
      });
      if (!sale) throw new Error('Sale not found');
      if (!sale.client?.is_active) throw new Error('Client is not active');
      if (payment_date && startOfDay(payment_date) < startOfDay(sale.date)) {
        throw new Error('Payment date cannot be before the sale date');
      }
      if (parsedAmount > sale.pending_amount) {
        throw new Error('Payment amount cannot exceed the pending amount');
      }

      const newReceived = sale.received_amount + parsedAmount;
      const newPending = sale.total_amount - newReceived;

      let newStatus = 'PENDING';
      if (newPending <= 0) newStatus = 'PAID';
      else if (newReceived > 0) newStatus = 'PARTIAL';

      const updatedSale = await tx.sale.update({
        where: { id },
        data: {
          received_amount: newReceived,
          pending_amount: newPending,
          status: newStatus
        }
      });

      const newPayment = await tx.payment.create({
        data: {
          sale_id: id,
          amount: parsedAmount,
          payment_method,
          payment_date: payment_date ? new Date(payment_date) : undefined,
          notes
        }
      });

      await createIncomeEntry(tx, {
        company_id: req.user.company_id,
        amount: parsedAmount,
        reference_type: 'Sale',
        reference_id: id,
        description: `Payment received from ${sale.client.name} for ${sale.work_description}`,
        transaction_date: payment_date ? new Date(payment_date) : undefined,
      });

      return { updatedSale, newPayment };
    });

    res.status(201).json(result);
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: error.message || 'Failed to add payment' });
  }
});

router.put('/:id', async (req, res) => {
  const { id } = req.params;
  const { work_description, notes } = req.body;
  try {
    const sale = await prisma.sale.findFirst({
      where: { id, company_id: req.user.company_id, is_active: true }
    });
    if (!sale) return res.status(404).json({ error: 'Sale not found' });

    const trimmedDescription = (work_description || '').trim();
    if (!trimmedDescription) {
      return res.status(400).json({ error: 'Work description is required' });
    }

    const saleDate = startOfDay(sale.date);
    const possibleMatches = await prisma.sale.findMany({
      where: {
        company_id: req.user.company_id,
        client_id: sale.client_id,
        is_active: true,
        NOT: { id },
        date: {
          gte: saleDate,
          lt: new Date(saleDate.getTime() + 24 * 60 * 60 * 1000)
        },
        total_amount: sale.total_amount
      }
    });
    const duplicate = possibleMatches.find(existing => sameText(existing.work_description, trimmedDescription));
    if (duplicate) {
      return res.status(409).json({ error: 'Sale entry already exists for this client, date, description, and amount' });
    }

    const updatedSale = await prisma.sale.update({
      where: { id },
      data: { work_description: trimmedDescription, notes }
    });
    res.json(updatedSale);
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Failed to update sale' });
  }
});

router.delete('/:id', async (req, res) => {
  if (!requireOwner(req, res)) return;
  const { id } = req.params;
  try {
    const sale = await prisma.sale.findFirst({
      where: { id, company_id: req.user.company_id, is_active: true }
    });
    if (!sale) return res.status(404).json({ error: 'Sale not found' });

    await prisma.$transaction(async (tx) => {
      await tx.sale.update({ where: { id }, data: { is_active: false } });
      await tx.ledgerEntry.updateMany({
        where: { company_id: req.user.company_id, reference_type: 'Sale', reference_id: id },
        data: { is_active: false }
      });
    });
    res.json({ message: 'Sale removed' });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Failed to remove sale' });
  }
});

module.exports = router;
