const express = require('express');
const { format } = require('date-fns');
const prisma = require('../db');
const { auth } = require('../middleware/auth');
const { buildDateRange } = require('../utils/dateFilter');
const { requireOwner, sameOptionalText, sameText } = require('../utils/recordGuards');
const { generateCustomerStatement } = require('../services/statementService');
const { buildExportFilename } = require('../utils/exportFilename');
const logger = require('../utils/logger');

const router = express.Router();
router.use(auth);

// Get all clients
router.get('/', async (req, res) => {
  try {
    const clients = await prisma.client.findMany({
      where: { company_id: req.user.company_id, is_active: true },
      orderBy: { created_at: 'desc' },
      include: {
        sales: {
          where: { is_active: true },
          select: {
            total_amount: true,
            received_amount: true,
            pending_amount: true
          }
        }
      }
    });

    // Compute total values for each client for the list view
    const enhancedClients = clients.map(client => {
      let total_work_value = 0;
      let total_received = 0;
      let total_pending = 0;

      client.sales.forEach(sale => {
        total_work_value += sale.total_amount;
        total_received += sale.received_amount;
        total_pending += sale.pending_amount;
      });

      // Remove raw sales from list payload to keep it small
      const { sales, ...clientData } = client;
      
      return {
        ...clientData,
        total_work_value,
        total_received,
        total_pending
      };
    });

    res.json(enhancedClients);
  } catch (error) {
    logger.error('Failed to fetch clients', error);
    res.status(500).json({ error: 'Failed to fetch clients' });
  }
});

// Get single client by ID (with full history)
router.get('/:id', async (req, res) => {
  const { id } = req.params;
  try {
    const { start, end } = req.query;
    const { startDate, endDate } = buildDateRange('custom', start, end);
    const dateFilter = {};
    if (startDate) dateFilter.gte = startDate;
    if (endDate) dateFilter.lte = endDate;
    
    const saleCondition = { is_active: true, ...((startDate || endDate) ? { date: dateFilter } : {}) };
    const allocationCondition = (startDate || endDate)
      ? { payment: { payment_date: dateFilter } }
      : undefined;

    const client = await prisma.client.findFirst({
      where: { id, company_id: req.user.company_id, is_active: true },
      include: {
        sales: {
          where: saleCondition,
          orderBy: { date: 'desc' },
          include: {
            allocations: {
              where: allocationCondition,
              orderBy: { payment: { payment_date: 'desc' } },
              include: { payment: true }
            },
            payments: {
              where: (startDate || endDate) ? { payment_date: dateFilter } : undefined,
              orderBy: { payment_date: 'desc' }
            }
          }
        }
      }
    });

    if (!client) {
      return res.status(404).json({ error: 'Client not found' });
    }

    // Payment history for the period across ALL of the client's invoices —
    // not just invoices dated inside the period. A payment received this
    // month against last year's invoice must still appear here (the export
    // statement already works this way).
    const [periodAllocations, periodLegacyPayments] = await Promise.all([
      prisma.paymentAllocation.findMany({
        where: {
          sale: { client_id: id, company_id: req.user.company_id, is_active: true },
          ...((startDate || endDate) ? { payment: { payment_date: dateFilter } } : {})
        },
        orderBy: { payment: { payment_date: 'desc' } },
        include: { payment: true, sale: { select: { work_description: true } } }
      }),
      prisma.payment.findMany({
        where: {
          client_id: id,
          ...((startDate || endDate) ? { payment_date: dateFilter } : {})
        },
        orderBy: { payment_date: 'desc' },
        include: { sale: { select: { work_description: true } } }
      })
    ]);

    const allocatedPaymentIds = new Set(periodAllocations.map(a => a.payment_id));
    const payment_history = [
      ...periodAllocations.map(a => ({
        id: a.id,
        payment_id: a.payment_id,
        amount: a.allocated_amount,
        payment_amount: a.payment.amount,
        payment_method: a.payment.payment_method,
        payment_date: a.payment.payment_date,
        reference_number: a.payment.reference_number,
        notes: a.payment.notes,
        work_ref: a.sale.work_description
      })),
      // Payments that predate the allocation model and have no allocation rows
      ...periodLegacyPayments
        .filter(p => !allocatedPaymentIds.has(p.id))
        .map(p => ({
          id: p.id,
          payment_id: p.id,
          amount: p.amount,
          payment_amount: p.amount,
          payment_method: p.payment_method,
          payment_date: p.payment_date,
          reference_number: p.reference_number,
          notes: p.notes,
          work_ref: p.sale?.work_description || '—'
        }))
    ].sort((a, b) => new Date(b.payment_date) - new Date(a.payment_date));

    // Compute totals
    let total_work_value = 0;
    let total_received = 0;
    let total_pending = 0;

    // Present each sale's allocations in the payments shape the UI expects,
    // with amount = the slice of the payment applied to this invoice.
    const sales = client.sales.map(sale => {
      total_work_value += sale.total_amount;
      total_received += sale.received_amount;
      total_pending += sale.pending_amount;

      const { allocations, payments: legacyPayments, ...saleData } = sale;
      
      const mappedAllocations = allocations.map(a => ({
        id: a.id,
        payment_id: a.payment_id,
        amount: a.allocated_amount,
        payment_amount: a.payment.amount,
        payment_method: a.payment.payment_method,
        payment_date: a.payment.payment_date,
        reference_number: a.payment.reference_number,
        notes: a.payment.notes
      }));

      const mappedLegacy = legacyPayments.map(p => ({
        id: p.id,
        payment_id: p.id,
        amount: p.amount,
        payment_amount: p.amount,
        payment_method: p.payment_method,
        payment_date: p.payment_date,
        reference_number: p.reference_number,
        notes: p.notes
      }));

      // Combine both lists, deduplicating by payment_id
      const combinedPaymentsMap = new Map();
      mappedLegacy.forEach(pay => combinedPaymentsMap.set(pay.payment_id, pay));
      mappedAllocations.forEach(pay => combinedPaymentsMap.set(pay.payment_id, pay));

      const payments = Array.from(combinedPaymentsMap.values());

      return {
        ...saleData,
        payments
      };
    });

    res.json({
      ...client,
      sales,
      payment_history,
      total_work_value,
      total_received,
      total_pending
    });
  } catch (error) {
    logger.error('Failed to fetch client details', error);
    res.status(500).json({ error: 'Failed to fetch client details' });
  }
});

const PERIOD_LABELS = {
  all: 'All Time',
  today: 'Today',
  week: 'This Week',
  month: 'This Month',
  quarter: 'This Quarter',
  year: 'This Year'
};

// Export a customer account statement as an Excel file
router.get('/:id/export', async (req, res) => {
  const { id } = req.params;
  const { period = 'all', start, end, tz } = req.query;
  try {
    if (period !== 'custom' && !PERIOD_LABELS[period]) {
      return res.status(400).json({ error: 'Invalid statement period' });
    }
    if (period === 'custom' && !start && !end) {
      return res.status(400).json({ error: 'Custom period requires a start or end date' });
    }

    const { startDate, endDate } = period === 'custom'
      ? buildDateRange('custom', start, end)
      : buildDateRange(period);

    const client = await prisma.client.findFirst({
      where: { id, company_id: req.user.company_id, is_active: true }
    });
    if (!client) {
      return res.status(404).json({ error: 'Client not found' });
    }

    const invoiceCondition = { client_id: id, company_id: req.user.company_id, is_active: true };
    if (startDate || endDate) {
      invoiceCondition.date = {};
      if (startDate) invoiceCondition.date.gte = startDate;
      if (endDate) invoiceCondition.date.lte = endDate;
    }

    // Payments received in this period against ANY of the client's invoices
    // — including invoices raised before the period — so a payment never
    // disappears just because its invoice falls outside the selected range.
    const allocationCondition = { sale: { client_id: id, company_id: req.user.company_id, is_active: true } };
    if (startDate || endDate) {
      allocationCondition.payment = { payment_date: {} };
      if (startDate) allocationCondition.payment.payment_date.gte = startDate;
      if (endDate) allocationCondition.payment.payment_date.lte = endDate;
    }

    const paymentCondition = { client_id: id, company_id: req.user.company_id };
    if (startDate || endDate) {
      paymentCondition.payment_date = {};
      if (startDate) paymentCondition.payment_date.gte = startDate;
      if (endDate) paymentCondition.payment_date.lte = endDate;
    }

    const [invoices, allocations, legacyPayments] = await Promise.all([
      prisma.sale.findMany({ where: invoiceCondition, orderBy: { date: 'asc' } }),
      prisma.paymentAllocation.findMany({
        where: allocationCondition,
        orderBy: { payment: { payment_date: 'asc' } },
        include: { payment: true }
      }),
      prisma.payment.findMany({
        where: paymentCondition,
        orderBy: { payment_date: 'asc' }
      })
    ]);

    // One statement row per payment. A payment can be allocated across
    // several invoices, so its slices are summed back into the full payment
    // amount and every settled invoice is referenced on the row.
    const paymentsById = new Map();
    for (const a of allocations) {
      let entry = paymentsById.get(a.payment_id);
      if (!entry) {
        entry = {
          id: a.payment_id,
          sale_ids: [],
          amount: 0,
          payment_method: a.payment.payment_method,
          payment_date: a.payment.payment_date,
          reference_number: a.payment.reference_number,
          notes: a.payment.notes
        };
        paymentsById.set(a.payment_id, entry);
      }
      entry.amount = Math.round((entry.amount + a.allocated_amount) * 100) / 100;
      entry.sale_ids.push(a.sale_id);
    }

    // Payments that predate the allocation model and have no allocation rows
    for (const p of legacyPayments) {
      if (paymentsById.has(p.id)) continue;
      paymentsById.set(p.id, {
        id: p.id,
        sale_ids: p.sale_id ? [p.sale_id] : [],
        amount: p.amount,
        payment_method: p.payment_method,
        payment_date: p.payment_date,
        reference_number: p.reference_number,
        notes: p.notes
      });
    }

    const payments = Array.from(paymentsById.values());

    // Opening balance: this client's outstanding as of just before the period.
    let openingBalance = 0;
    if (startDate) {
      const [priorInvoices, priorAllocations] = await Promise.all([
        prisma.sale.aggregate({
          where: { client_id: id, company_id: req.user.company_id, is_active: true, date: { lt: startDate } },
          _sum: { total_amount: true }
        }),
        prisma.paymentAllocation.aggregate({
          where: {
            sale: { client_id: id, company_id: req.user.company_id, is_active: true },
            payment: { payment_date: { lt: startDate } }
          },
          _sum: { allocated_amount: true }
        })
      ]);
      openingBalance = (priorInvoices._sum.total_amount || 0) - (priorAllocations._sum.allocated_amount || 0);
    }

    const company = await prisma.company.findUnique({
      where: { id: req.user.company_id }
    });

    let periodLabel = PERIOD_LABELS[period];
    if (period === 'custom') {
      const fmt = (d) => format(d, 'dd MMM yyyy');
      periodLabel = `${startDate ? fmt(startDate) : 'Beginning'} to ${endDate ? fmt(endDate) : 'Today'}`;
    }

    const workbook = generateCustomerStatement({
      company,
      client,
      invoices,
      payments,
      openingBalance,
      periodLabel,
      timezone: tz
    });

    const filename = buildExportFilename(company.name, client.name);

    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    await workbook.xlsx.write(res);
    res.end();

    logger.info(`Statement exported for client "${client.name}" (${period}) by user ${req.user.email}`);
  } catch (error) {
    logger.error('Failed to export client statement', error);
    if (!res.headersSent) {
      res.status(500).json({ error: 'Failed to export client statement' });
    }
  }
});

// Create a new client
router.post('/', async (req, res) => {
  const { name, company_name, phone, address, notes } = req.body;
  try {
    const trimmedName = (name || '').trim();
    const trimmedCompanyName = (company_name || '').trim();
    if (!trimmedName) {
      return res.status(400).json({ error: 'Client name is required' });
    }

    const possibleMatches = await prisma.client.findMany({
      where: { company_id: req.user.company_id, is_active: true }
    });
    const duplicate = possibleMatches.find(client =>
      sameText(client.name, trimmedName)
    );
    if (duplicate) {
      return res.status(409).json({ error: 'Client already exists with this name' });
    }

    const newClient = await prisma.client.create({
      data: {
        company_id: req.user.company_id,
        name: trimmedName,
        company_name: trimmedCompanyName || null,
        phone,
        address,
        notes
      }
    });
    logger.info(`Client created: "${newClient.name}" (ID: ${newClient.id}) by user ${req.user.email}`);
    res.status(201).json(newClient);
  } catch (error) {
    logger.error('Failed to create client', error);
    res.status(500).json({ error: 'Failed to create client' });
  }
});

// Update a client
router.put('/:id', async (req, res) => {
  const { id } = req.params;
  const { name, company_name, phone, address, notes } = req.body;
  try {
    const client = await prisma.client.findFirst({
      where: { id, company_id: req.user.company_id, is_active: true }
    });
    if (!client) {
      return res.status(404).json({ error: 'Client not found' });
    }

    const trimmedName = (name || '').trim();
    const trimmedCompanyName = (company_name || '').trim();
    if (!trimmedName) {
      return res.status(400).json({ error: 'Client name is required' });
    }

    // Name and phone are identity/contact fields — only the owner can
    // change them. Accountants can still update company name, address, notes.
    if (req.user.role !== 'OWNER') {
      if (trimmedName !== client.name) {
        return res.status(403).json({ error: 'Only the company owner can change the client name' });
      }
      if ((phone || '') !== (client.phone || '')) {
        return res.status(403).json({ error: 'Only the company owner can change the phone number' });
      }
    }

    const possibleMatches = await prisma.client.findMany({
      where: { company_id: req.user.company_id, is_active: true, NOT: { id } }
    });
    const duplicate = possibleMatches.find(existing =>
      sameText(existing.name, trimmedName)
    );
    if (duplicate) {
      return res.status(409).json({ error: 'Client already exists with this name' });
    }

    const updatedClient = await prisma.client.update({
      where: { id },
      data: { name: trimmedName, company_name: trimmedCompanyName || null, phone, address, notes }
    });
    logger.info(`Client updated: "${updatedClient.name}" (ID: ${updatedClient.id}) by user ${req.user.email}`);
    res.json(updatedClient);
  } catch (error) {
    logger.error('Failed to update client', error);
    res.status(500).json({ error: 'Failed to update client' });
  }
});

router.delete('/:id', async (req, res) => {
  if (!requireOwner(req, res)) return;
  const { id } = req.params;
  try {
    const client = await prisma.client.findFirst({
      where: { id, company_id: req.user.company_id, is_active: true }
    });
    if (!client) return res.status(404).json({ error: 'Client not found' });

    await prisma.$transaction(async (tx) => {
      const sales = await tx.sale.findMany({
        where: { client_id: id, company_id: req.user.company_id, is_active: true },
        select: { id: true }
      });
      const saleIds = sales.map(sale => sale.id);

      await tx.client.update({
        where: { id },
        data: { is_active: false }
      });

      if (saleIds.length) {
        await tx.sale.updateMany({
          where: { id: { in: saleIds }, company_id: req.user.company_id },
          data: { is_active: false }
        });
        await tx.ledgerEntry.updateMany({
          where: { company_id: req.user.company_id, reference_type: 'Sale', reference_id: { in: saleIds } },
          data: { is_active: false }
        });
      }

      // Also deactivate ledger entries for this client's customer-level payments
      const payments = await tx.payment.findMany({
        where: { client_id: id, company_id: req.user.company_id },
        select: { id: true }
      });
      if (payments.length) {
        await tx.ledgerEntry.updateMany({
          where: {
            company_id: req.user.company_id,
            reference_type: 'Payment',
            reference_id: { in: payments.map(p => p.id) }
          },
          data: { is_active: false }
        });
      }
    });
    logger.info(`Client soft-deleted: "${client.name}" (ID: ${id}) by user ${req.user.email}`);
    res.json({ message: 'Client removed' });
  } catch (error) {
    logger.error('Failed to remove client', error);
    res.status(500).json({ error: 'Failed to remove client' });
  }
});

module.exports = router;
