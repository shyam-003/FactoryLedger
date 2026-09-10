const express = require('express');
const { format } = require('date-fns');
const prisma = require('../db');
const { auth } = require('../middleware/auth');
const { buildDateRange, applyDateFilter } = require('../utils/dateFilter');
const { AllocationError, receivePayment } = require('../services/allocationService');
const { requireNotFutureDate, requireOwner, sameText, startOfDay } = require('../utils/recordGuards');
const { generateSalesStatement } = require('../services/statementService');
const { buildExportFilename } = require('../utils/exportFilename');
const { buildPeriodLabel } = require('../utils/exportDates');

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

// Export sales report as Excel file
router.get('/export', async (req, res) => {
  const { period = 'all', start, end, tz } = req.query;
  try {
    const { startDate, endDate } = period === 'custom'
      ? buildDateRange('custom', start, end)
      : buildDateRange(period);

    const query = { where: { company_id: req.user.company_id, is_active: true, client: { is: { is_active: true } } } };
    const filteredQuery = applyDateFilter(query, startDate, endDate, 'date');

    const sales = await prisma.sale.findMany({
      ...filteredQuery,
      orderBy: { date: 'asc' }, // chronological for statement
      include: {
        client: {
          select: { name: true }
        }
      }
    });

    const summary = sales.reduce((acc, sale) => {
      acc.totalSales += sale.total_amount || 0;
      acc.totalReceived += sale.received_amount || 0;
      acc.totalPending += sale.pending_amount || 0;
      return acc;
    }, { totalSales: 0, totalReceived: 0, totalPending: 0, count: sales.length });

    const company = await prisma.company.findUnique({
      where: { id: req.user.company_id }
    });

    const periodLabel = buildPeriodLabel(period, startDate, endDate, tz);

    const workbook = generateSalesStatement({
      company,
      sales,
      summary,
      periodLabel,
      timezone: tz
    });

    const filename = buildExportFilename(company.name, 'Sales Report');

    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    await workbook.xlsx.write(res);
    res.end();
  } catch (error) {
    console.error('Failed to export sales', error);
    if (!res.headersSent) {
      res.status(500).json({ error: 'Failed to export sales report' });
    }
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

    // Create the sale, then settle any advance through the allocation
    // service so the initial payment follows the same path as all others.
    const result = await prisma.$transaction(async (tx) => {
      const newSale = await tx.sale.create({
        data: {
          company_id: req.user.company_id,
          client_id,
          work_description,
          total_amount: parsedTotal,
          received_amount: 0,
          pending_amount: parsedTotal,
          payment_method,
          status: 'PENDING',
          date: date ? new Date(date) : undefined,
          notes
        }
      });

      if (parsedReceived > 0) {
        const { updatedSales } = await receivePayment({
          company_id: req.user.company_id,
          client_id,
          amount: parsedReceived,
          payment_method,
          payment_date: date,
          notes: 'Initial payment upon creating sale',
          mode: 'manual',
          allocations: [{ sale_id: newSale.id, allocated_amount: parsedReceived }]
        }, tx);
        return updatedSales[0];
      }

      return newSale;
    });

    res.status(201).json(result);
  } catch (error) {
    if (error instanceof AllocationError) {
      return res.status(error.statusCode).json({ error: error.message });
    }
    console.error('[BACKEND] Error in POST /sales:', error);
    res.status(500).json({ error: 'Failed to create sale' });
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
    const sale = await prisma.sale.findFirst({
      where: { id, company_id: req.user.company_id, is_active: true },
      include: { client: { select: { id: true, is_active: true } } }
    });
    if (!sale) return res.status(404).json({ error: 'Sale not found' });
    if (!sale.client?.is_active) return res.status(400).json({ error: 'Client is not active' });
    if (payment_date && startOfDay(payment_date) < startOfDay(sale.date)) {
      return res.status(400).json({ error: 'Payment date cannot be before the sale date' });
    }

    // Route the invoice-specific payment through the allocation service as
    // a manual allocation targeting just this sale.
    const { payment, updatedSales } = await receivePayment({
      company_id: req.user.company_id,
      client_id: sale.client.id,
      amount: parsedAmount,
      payment_method,
      payment_date,
      notes,
      mode: 'manual',
      allocations: [{ sale_id: id, allocated_amount: parsedAmount }]
    });

    res.status(201).json({ updatedSale: updatedSales[0], newPayment: payment });
  } catch (error) {
    if (error instanceof AllocationError) {
      return res.status(error.statusCode).json({ error: error.message });
    }
    console.error(error);
    res.status(500).json({ error: 'Failed to add payment' });
  }
});

router.put('/:id', async (req, res) => {
  const { id } = req.params;
  const { invoice_number, work_description, total_amount, date, notes } = req.body;
  try {
    const sale = await prisma.sale.findFirst({
      where: { id, company_id: req.user.company_id, is_active: true }
    });
    if (!sale) return res.status(404).json({ error: 'Sale not found' });

    const trimmedDescription = work_description !== undefined ? (work_description || '').trim() : sale.work_description;
    if (!trimmedDescription) {
      return res.status(400).json({ error: 'Work description is required' });
    }

    let newTotal = sale.total_amount;
    if (total_amount !== undefined && total_amount !== null && total_amount !== '') {
      newTotal = parseFloat(total_amount);
      if (!Number.isFinite(newTotal) || newTotal <= 0) {
        return res.status(400).json({ error: 'Total amount must be greater than zero' });
      }
      if (newTotal < sale.received_amount) {
        return res.status(400).json({ error: `Total amount cannot be less than already received amount (₹${sale.received_amount})` });
      }
    }

    if (date !== undefined && date !== null) {
      if (!requireNotFutureDate(res, date, 'Sale date')) return;
    }

    const newPending = Math.max(0, Math.round((newTotal - sale.received_amount) * 100) / 100);
    let newStatus = 'PENDING';
    if (newPending <= 0.01) newStatus = 'PAID';
    else if (sale.received_amount > 0.01) newStatus = 'PARTIAL';

    const saleDate = date ? startOfDay(date) : startOfDay(sale.date);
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
        total_amount: newTotal
      }
    });
    const duplicate = possibleMatches.find(existing => sameText(existing.work_description, trimmedDescription));
    if (duplicate) {
      return res.status(409).json({ error: 'Sale entry already exists for this client, date, description, and amount' });
    }

    const updatedSale = await prisma.sale.update({
      where: { id },
      data: {
        work_description: trimmedDescription,
        total_amount: newTotal,
        pending_amount: newPending,
        status: newStatus,
        date: date ? new Date(date) : undefined,
        notes: notes !== undefined ? notes : sale.notes
      }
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
      // 1. Mark sale as inactive
      await tx.sale.update({ where: { id }, data: { is_active: false } });

      // 2. Delete ledger entries for this sale
      await tx.ledgerEntry.deleteMany({
        where: { company_id: req.user.company_id, reference_type: 'Sale', reference_id: id }
      });

      // 3. Find payment allocations associated with this sale
      const allocations = await tx.paymentAllocation.findMany({
        where: { sale_id: id }
      });
      const paymentIds = [...new Set(allocations.map(a => a.payment_id))];

      // 4. Delete allocations for this sale
      await tx.paymentAllocation.deleteMany({
        where: { sale_id: id }
      });

      // 5. For payments that only served this sale, delete the payment & its ledger entry
      for (const paymentId of paymentIds) {
        const remainingAllocations = await tx.paymentAllocation.count({
          where: { payment_id: paymentId }
        });
        if (remainingAllocations === 0) {
          await tx.payment.deleteMany({ where: { id: paymentId } });
          await tx.ledgerEntry.deleteMany({
            where: { company_id: req.user.company_id, reference_type: 'Payment', reference_id: paymentId }
          });
        }
      }
    });

    res.json({ message: 'Sale removed successfully' });
  } catch (error) {
    console.error('[BACKEND] Failed to delete sale:', error);
    res.status(500).json({ error: 'Failed to remove sale' });
  }
});

module.exports = router;
