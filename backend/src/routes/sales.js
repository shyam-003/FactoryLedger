const express = require('express');
const { format } = require('date-fns');
const prisma = require('../db');
const { auth } = require('../middleware/auth');
const { buildDateRange, applyDateFilter } = require('../utils/dateFilter');
const {
  AllocationError,
  receivePayment,
  reallocateClientUnallocatedPayments,
  trimSaleAllocationsToCap
} = require('../services/allocationService');
const { requireNotFutureDate, requireOwner, sameOptionalText, sameText, startOfDay } = require('../utils/recordGuards');
const { generateSalesStatement } = require('../services/statementService');
const { buildReportFilename } = require('../utils/exportFilename');
const { buildPeriodLabel } = require('../utils/exportDates');
const { AMOUNT_EPSILON, parseAmount, round2 } = require('../utils/amount');
const { calculateTaxBreakdown } = require('../utils/tax');
const { sortInvoices } = require('../utils/invoiceSort');
const { computeDiff, formatRupees, recordAuditLog } = require('../services/auditService');

const SALE_AUDIT_FIELDS = [
  { key: 'invoice_number', label: 'Invoice #' },
  { key: 'work_description', label: 'Description' },
  { key: 'taxable_amount', label: 'Taxable Amount' },
  { key: 'cgst_amount', label: 'CGST' },
  { key: 'sgst_amount', label: 'SGST' },
  { key: 'igst_amount', label: 'IGST' },
  { key: 'transport_amount', label: 'Transport' },
  { key: 'round_off', label: 'Round Off' },
  { key: 'total_amount', label: 'Total Amount' },
  { key: 'date', label: 'Date' },
  { key: 'notes', label: 'Notes' }
];

const buildSalesSummary = (sales) => {
  const summary = sales.reduce((acc, sale) => {
    const isCN = sale.document_type === 'CREDIT_NOTE';
    const sign = isCN ? -1 : 1;
    const taxable = sale.taxable_amount || sale.total_amount || 0;
    const cgst = sale.cgst_amount || 0;
    const sgst = sale.sgst_amount || 0;
    const igst = sale.igst_amount || 0;
    acc.totalTaxable = round2(acc.totalTaxable + sign * taxable);
    acc.totalCgst = round2(acc.totalCgst + sign * cgst);
    acc.totalSgst = round2(acc.totalSgst + sign * sgst);
    acc.totalIgst = round2(acc.totalIgst + sign * igst);
    acc.totalGst = round2(acc.totalGst + sign * (cgst + sgst + igst));
    acc.totalTransport = round2(acc.totalTransport + sign * (sale.transport_amount || 0));
    acc.totalRoundOff = round2(acc.totalRoundOff + sign * (sale.round_off || 0));
    acc.totalSales = round2(acc.totalSales + sign * (sale.total_amount || 0));
    acc.totalReceived = round2(acc.totalReceived + (isCN ? 0 : (sale.received_amount || 0)));
    acc.totalPending = round2(acc.totalPending + (isCN ? -(sale.total_amount || 0) : (sale.pending_amount || 0)));
    return acc;
  }, {
    totalTaxable: 0,
    totalCgst: 0,
    totalSgst: 0,
    totalIgst: 0,
    totalGst: 0,
    totalTransport: 0,
    totalRoundOff: 0,
    totalSales: 0,
    totalReceived: 0,
    totalPending: 0,
    count: sales.length
  });
  summary.totalPending = Math.max(0, summary.totalPending);
  return summary;
};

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

    const rawSales = await prisma.sale.findMany({
      ...filteredQuery,
      orderBy: [{ date: 'desc' }, { created_at: 'desc' }],
      include: {
        client: {
          select: { name: true, company_name: true, gst_number: true }
        }
      }
    });
    const sales = sortInvoices(rawSales, 'desc');
    // console.log(`[BACKEND] Found ${sales.length} sales in database for company:`, req.user.company_id);

    // Calculate summary
    const summary = buildSalesSummary(sales);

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

    const rawSales = await prisma.sale.findMany({
      ...filteredQuery,
      orderBy: [{ date: 'asc' }, { created_at: 'asc' }], // chronological for statement
      include: {
        client: {
          select: { name: true }
        }
      }
    });
    const sales = sortInvoices(rawSales, 'asc');

    const summary = buildSalesSummary(sales);

    const company = await prisma.company.findUnique({
      where: { id: req.user.company_id }
    });

    const periodLabel = buildPeriodLabel(period, startDate, endDate, tz);

    const workbook = generateSalesStatement({
      company,
      sales,
      summary,
      periodLabel,
      timezone: tz,
      columns: req.query.columns,
      headerFields: req.query.header_fields
    });

    const filename = buildReportFilename({
      reportName: 'Sales-Report',
      startDate,
      endDate,
      fallbackDates: sales.map((s) => s.date),
    });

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

  const {
    client_id,
    document_type,
    invoice_number,
    work_description,
    taxable_amount,
    cgst_rate,
    cgst_amount,
    sgst_rate,
    sgst_amount,
    igst_rate,
    igst_amount,
    transport_amount,
    gst_on_transport,
    round_off,
    auto_round_off,
    total_amount,
    received_amount,
    payment_method,
    date,
    notes
  } = req.body;

  const docType = String(document_type || 'INVOICE').toUpperCase() === 'CREDIT_NOTE' ? 'CREDIT_NOTE' : 'INVOICE';
  const isCreditNote = docType === 'CREDIT_NOTE';

  if (!client_id) {
    console.error('[BACKEND] Error: client_id is missing!');
    return res.status(400).json({ error: 'client_id is required' });
  }
  if (!requireNotFutureDate(res, date, 'Sale date')) return;

  const breakdownResult = calculateTaxBreakdown({
    taxable_amount,
    cgst_rate,
    cgst_amount,
    sgst_rate,
    sgst_amount,
    igst_rate,
    igst_amount,
    transport_amount,
    gst_on_transport,
    round_off,
    auto_round_off,
    total_amount
  });
  if (breakdownResult.error) {
    return res.status(400).json({ error: breakdownResult.error });
  }
  const breakdown = breakdownResult.value;

  const receivedInput = isCreditNote || received_amount === undefined || received_amount === null || received_amount === '' ? 0 : received_amount;
  const receivedResult = parseAmount(receivedInput, { allowZero: true, fieldName: 'Received amount' });
  if (receivedResult.error) {
    return res.status(400).json({ error: receivedResult.error });
  }
  const parsedTotal = breakdown.total_amount;
  const parsedReceived = isCreditNote ? 0 : receivedResult.value;
  if (parsedReceived > parsedTotal) {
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

    const trimmedDescription = (work_description || '').trim();
    const trimmedInvoiceNumber = invoice_number ? String(invoice_number).trim() || null : null;

    if (trimmedInvoiceNumber) {
      const existingInvoice = await prisma.sale.findFirst({
        where: {
          company_id: req.user.company_id,
          is_active: true,
          invoice_number: { equals: trimmedInvoiceNumber, mode: 'insensitive' }
        },
        select: { id: true }
      });
      if (existingInvoice) {
        return res.status(409).json({ error: `Invoice number "${trimmedInvoiceNumber}" already exists in sales` });
      }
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
    const duplicate = possibleMatches.find(sale =>
      sameText(sale.work_description, trimmedDescription) &&
      sameOptionalText(sale.invoice_number, trimmedInvoiceNumber)
    );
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
          document_type: docType,
          invoice_number: trimmedInvoiceNumber,
          work_description: trimmedDescription,
          taxable_amount: breakdown.taxable_amount,
          cgst_rate: breakdown.cgst_rate,
          cgst_amount: breakdown.cgst_amount,
          sgst_rate: breakdown.sgst_rate,
          sgst_amount: breakdown.sgst_amount,
          igst_rate: breakdown.igst_rate,
          igst_amount: breakdown.igst_amount,
          transport_amount: breakdown.transport_amount,
          round_off: breakdown.round_off,
          total_amount: parsedTotal,
          received_amount: 0,
          pending_amount: isCreditNote ? 0 : parsedTotal,
          payment_method: isCreditNote ? null : payment_method,
          status: isCreditNote ? 'CREDIT_NOTE' : 'PENDING',
          date: date ? new Date(date) : undefined,
          notes
        }
      });

      if (!isCreditNote && parsedReceived > 0) {
        await receivePayment({
          company_id: req.user.company_id,
          client_id,
          amount: parsedReceived,
          payment_method,
          payment_date: date,
          notes: 'Initial payment upon creating sale',
          mode: 'manual',
          allocations: [{ sale_id: newSale.id, allocated_amount: parsedReceived }]
        }, tx);
      }

      if (!isCreditNote) {
        // Automatically apply any existing unallocated advance credit to pending sales (including this new one)
        await reallocateClientUnallocatedPayments(tx, {
          company_id: req.user.company_id,
          client_id
        });
      }

      return tx.sale.findUnique({ where: { id: newSale.id } });
    });

    const docLabel = isCreditNote ? 'Sales Credit Note' : 'Sales Invoice';
    const refPart = result.invoice_number ? ` ${result.invoice_number}` : '';
    await recordAuditLog({
      req,
      action: 'CREATE',
      entityType: 'SALE',
      entityId: result.id,
      summary: `Created ${docLabel}${refPart} for ${client.name} (${formatRupees(result.total_amount)})`,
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

  const amountResult = parseAmount(amount, { fieldName: 'Payment amount' });
  if (amountResult.error) {
    return res.status(400).json({ error: amountResult.error });
  }
  const parsedAmount = amountResult.value;
  if (!requireNotFutureDate(res, payment_date, 'Payment date')) return;

  try {
    const sale = await prisma.sale.findFirst({
      where: { id, company_id: req.user.company_id, is_active: true },
      include: { client: { select: { id: true, name: true, is_active: true } } }
    });
    if (!sale) return res.status(404).json({ error: 'Sale not found' });
    if (sale.document_type === 'CREDIT_NOTE') {
      return res.status(400).json({ error: 'Cannot record a payment against a Credit Note' });
    }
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

    const refPart = sale.invoice_number ? ` ${sale.invoice_number}` : '';
    await recordAuditLog({
      req,
      action: 'PAYMENT',
      entityType: 'PAYMENT',
      entityId: payment.id,
      summary: `Recorded payment of ${formatRupees(parsedAmount)} from ${sale.client.name} for Sale${refPart} (${payment_method || 'N/A'})`,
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
  const {
    invoice_number,
    work_description,
    taxable_amount,
    cgst_rate,
    cgst_amount,
    sgst_rate,
    sgst_amount,
    igst_rate,
    igst_amount,
    transport_amount,
    gst_on_transport,
    round_off,
    auto_round_off,
    total_amount,
    date,
    notes
  } = req.body;
  try {
    const sale = await prisma.sale.findFirst({
      where: { id, company_id: req.user.company_id, is_active: true },
      include: { client: { select: { name: true } } }
    });
    if (!sale) return res.status(404).json({ error: 'Sale not found' });

    const trimmedDescription = work_description !== undefined ? (work_description || '').trim() : sale.work_description;
    const trimmedInvoiceNumber = invoice_number !== undefined
      ? (invoice_number ? String(invoice_number).trim() || null : null)
      : sale.invoice_number;

    const hasAmountUpdate = [
      taxable_amount,
      cgst_rate,
      cgst_amount,
      sgst_rate,
      sgst_amount,
      igst_rate,
      igst_amount,
      transport_amount,
      round_off,
      total_amount
    ].some(v => v !== undefined && v !== null && v !== '') || auto_round_off !== undefined;

    let breakdown = {
      taxable_amount: sale.taxable_amount || sale.total_amount,
      cgst_rate: sale.cgst_rate || 0,
      cgst_amount: sale.cgst_amount || 0,
      sgst_rate: sale.sgst_rate || 0,
      sgst_amount: sale.sgst_amount || 0,
      igst_rate: sale.igst_rate || 0,
      igst_amount: sale.igst_amount || 0,
      transport_amount: sale.transport_amount || 0,
      round_off: sale.round_off || 0,
      total_amount: sale.total_amount
    };

    if (hasAmountUpdate) {
      const breakdownResult = calculateTaxBreakdown({
        taxable_amount,
        cgst_rate,
        cgst_amount,
        sgst_rate,
        sgst_amount,
        igst_rate,
        igst_amount,
        transport_amount,
        gst_on_transport,
        round_off,
        auto_round_off,
        total_amount
      });
      if (breakdownResult.error) {
        return res.status(400).json({ error: breakdownResult.error });
      }
      breakdown = breakdownResult.value;
    }

    const newTotal = breakdown.total_amount;

    if (date !== undefined && date !== null) {
      if (!requireNotFutureDate(res, date, 'Sale date')) return;
    }

    const isCreditNote = sale.document_type === 'CREDIT_NOTE';
    const needsAllocationTrim = !isCreditNote && newTotal < round2(sale.received_amount) - AMOUNT_EPSILON;
    const newPending = isCreditNote ? 0 : Math.max(0, round2(newTotal - sale.received_amount));
    let newStatus = isCreditNote ? 'CREDIT_NOTE' : 'PENDING';
    if (!isCreditNote) {
      if (newPending <= AMOUNT_EPSILON) newStatus = 'PAID';
      else if (sale.received_amount > AMOUNT_EPSILON) newStatus = 'PARTIAL';
    }

    if (trimmedInvoiceNumber) {
      const existingInvoice = await prisma.sale.findFirst({
        where: {
          company_id: req.user.company_id,
          is_active: true,
          NOT: { id },
          invoice_number: { equals: trimmedInvoiceNumber, mode: 'insensitive' }
        },
        select: { id: true }
      });
      if (existingInvoice) {
        return res.status(409).json({ error: `Invoice number "${trimmedInvoiceNumber}" already exists in sales` });
      }
    }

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
    const duplicate = possibleMatches.find(existing =>
      sameText(existing.work_description, trimmedDescription) &&
      sameOptionalText(existing.invoice_number, trimmedInvoiceNumber)
    );
    if (duplicate) {
      return res.status(409).json({ error: 'Sale entry already exists for this client, date, description, and amount' });
    }

    const updatedSale = await prisma.$transaction(async (tx) => {
      await tx.sale.update({
        where: { id },
        data: {
          invoice_number: trimmedInvoiceNumber,
          work_description: trimmedDescription,
          taxable_amount: breakdown.taxable_amount,
          cgst_rate: breakdown.cgst_rate,
          cgst_amount: breakdown.cgst_amount,
          sgst_rate: breakdown.sgst_rate,
          sgst_amount: breakdown.sgst_amount,
          igst_rate: breakdown.igst_rate,
          igst_amount: breakdown.igst_amount,
          transport_amount: breakdown.transport_amount,
          round_off: breakdown.round_off,
          total_amount: newTotal,
          pending_amount: newPending,
          status: newStatus,
          date: date ? new Date(date) : undefined,
          notes: notes !== undefined ? notes : sale.notes
        }
      });

      if (needsAllocationTrim) {
        await trimSaleAllocationsToCap(tx, {
          company_id: req.user.company_id,
          client_id: sale.client_id,
          sale_id: id,
          newTotal
        });
      } else if (!isCreditNote && newPending > AMOUNT_EPSILON) {
        await reallocateClientUnallocatedPayments(tx, {
          company_id: req.user.company_id,
          client_id: sale.client_id
        });
      }

      return tx.sale.findUnique({ where: { id } });
    });

    const saleDiff = computeDiff(sale, updatedSale, SALE_AUDIT_FIELDS);
    const editLabel = sale.document_type === 'CREDIT_NOTE' ? 'Sales Credit Note' : 'Sales Invoice';
    const editRef = updatedSale.invoice_number || sale.invoice_number;
    await recordAuditLog({
      req,
      action: 'UPDATE',
      entityType: 'SALE',
      entityId: id,
      summary: `Updated ${editLabel}${editRef ? ` ${editRef}` : ''} for ${sale.client?.name || 'client'} (${formatRupees(updatedSale.total_amount)})`,
      changes: saleDiff,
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
      where: { id, company_id: req.user.company_id, is_active: true },
      include: { client: { select: { name: true } } }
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

      // 5. Only delete an initial payment created inside this sale if it no longer covers any bill;
      //    real customer payments (from Bank Book / Receive Payment) stay intact and reallocate FIFO.
      for (const paymentId of paymentIds) {
        const remainingAllocations = await tx.paymentAllocation.count({
          where: { payment_id: paymentId }
        });
        if (remainingAllocations === 0) {
          const pay = await tx.payment.findUnique({ where: { id: paymentId } });
          if (pay && pay.notes === 'Initial payment upon creating sale') {
            await tx.payment.deleteMany({ where: { id: paymentId } });
            await tx.ledgerEntry.deleteMany({
              where: { company_id: req.user.company_id, reference_type: { in: ['CustomerPayment', 'Payment'] }, reference_id: paymentId }
            });
          }
        }
      }

      // 6. Automatically reallocate any freed payment balance FIFO onto the client's remaining pending bills
      await reallocateClientUnallocatedPayments(tx, {
        company_id: req.user.company_id,
        client_id: sale.client_id
      });
    });

    const delLabel = sale.document_type === 'CREDIT_NOTE' ? 'Sales Credit Note' : 'Sales Invoice';
    await recordAuditLog({
      req,
      action: 'DELETE',
      entityType: 'SALE',
      entityId: id,
      summary: `Deleted ${delLabel}${sale.invoice_number ? ` ${sale.invoice_number}` : ''} for ${sale.client?.name || 'client'} (${formatRupees(sale.total_amount)})`,
    });

    res.json({ message: 'Sale removed successfully' });
  } catch (error) {
    console.error('[BACKEND] Failed to delete sale:', error);
    res.status(500).json({ error: 'Failed to remove sale' });
  }
});

module.exports = router;
