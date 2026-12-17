const express = require('express');
const { format } = require('date-fns');
const prisma = require('../db');
const { auth } = require('../middleware/auth');
const { buildDateRange, applyDateFilter } = require('../utils/dateFilter');
const {
  AllocationError,
  recordVendorPayment,
  reallocateVendorUnallocatedPayments,
  trimPurchaseAllocationsToCap
} = require('../services/allocationService');
const { requireNotFutureDate, requireOwner, sameOptionalText, sameText, startOfDay } = require('../utils/recordGuards');
const { generatePurchasesStatement } = require('../services/statementService');
const { buildReportFilename } = require('../utils/exportFilename');
const { buildPeriodLabel } = require('../utils/exportDates');
const { AMOUNT_EPSILON, parseAmount, round2 } = require('../utils/amount');
const { calculateTaxBreakdown } = require('../utils/tax');
const { sortInvoices } = require('../utils/invoiceSort');
const { computeDiff, formatRupees, recordAuditLog } = require('../services/auditService');

const PURCHASE_AUDIT_FIELDS = [
  { key: 'invoice_number', label: 'Bill / Invoice #' },
  { key: 'category', label: 'Category' },
  { key: 'description', label: 'Description' },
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

const isPurchaseNote = (purchase) =>
  purchase?.document_type === 'DEBIT_NOTE' || purchase?.document_type === 'CREDIT_NOTE';

const buildPurchaseSummary = (purchases) => {
  const summary = purchases.reduce((acc, purchase) => {
    const isNote = isPurchaseNote(purchase);
    const sign = isNote ? -1 : 1;
    const taxable = purchase.taxable_amount || purchase.total_amount || 0;
    const cgst = purchase.cgst_amount || 0;
    const sgst = purchase.sgst_amount || 0;
    const igst = purchase.igst_amount || 0;
    acc.totalTaxable = round2(acc.totalTaxable + sign * taxable);
    acc.totalCgst = round2(acc.totalCgst + sign * cgst);
    acc.totalSgst = round2(acc.totalSgst + sign * sgst);
    acc.totalIgst = round2(acc.totalIgst + sign * igst);
    acc.totalGst = round2(acc.totalGst + sign * (cgst + sgst + igst));
    acc.totalTransport = round2(acc.totalTransport + sign * (purchase.transport_amount || 0));
    acc.totalRoundOff = round2(acc.totalRoundOff + sign * (purchase.round_off || 0));
    acc.totalPurchased = round2(acc.totalPurchased + sign * (purchase.total_amount || 0));
    acc.totalPaid = round2(acc.totalPaid + (isNote ? 0 : (purchase.paid_amount || 0)));
    acc.totalPending = round2(acc.totalPending + (isNote ? -(purchase.total_amount || 0) : (purchase.pending_amount || 0)));
    return acc;
  }, {
    totalTaxable: 0,
    totalCgst: 0,
    totalSgst: 0,
    totalIgst: 0,
    totalGst: 0,
    totalTransport: 0,
    totalRoundOff: 0,
    totalPurchased: 0,
    totalPaid: 0,
    totalPending: 0,
    count: purchases.length
  });
  summary.totalPending = Math.max(0, summary.totalPending);
  return summary;
};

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

    const rawPurchases = await prisma.purchase.findMany({
      ...filteredQuery,
      orderBy: [{ date: 'desc' }, { created_at: 'desc' }],
      include: {
        vendor: {
          select: { name: true, company_name: true, gst_number: true }
        }
      }
    });
    const purchases = sortInvoices(rawPurchases, 'desc');
    // console.log(`[BACKEND] Found ${purchases.length} purchases in database for company:`, req.user.company_id);

    // Calculate summary
    const summary = buildPurchaseSummary(purchases);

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

    const rawPurchases = await prisma.purchase.findMany({
      ...filteredQuery,
      orderBy: [{ date: 'asc' }, { created_at: 'asc' }], // chronological for statement
      include: {
        vendor: {
          select: { name: true }
        }
      }
    });
    const purchases = sortInvoices(rawPurchases, 'asc');

    const summary = buildPurchaseSummary(purchases);

    const company = await prisma.company.findUnique({
      where: { id: req.user.company_id }
    });

    const periodLabel = buildPeriodLabel(period, startDate, endDate, tz);

    const workbook = generatePurchasesStatement({
      company,
      purchases,
      summary,
      periodLabel,
      timezone: tz,
      columns: req.query.columns,
      headerFields: req.query.header_fields
    });

    const filename = buildReportFilename({
      reportName: 'Purchase-Report',
      startDate,
      endDate,
      fallbackDates: purchases.map((p) => p.date),
    });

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

  const {
    vendor_id,
    document_type,
    invoice_number,
    category,
    description,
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
    paid_amount,
    payment_method,
    date,
    notes
  } = req.body;

  const normalizedDocType = String(document_type || 'INVOICE').toUpperCase();
  const isCreditNote = normalizedDocType === 'CREDIT_NOTE' || normalizedDocType === 'DEBIT_NOTE';
  const docType = isCreditNote ? 'CREDIT_NOTE' : 'INVOICE';

  if (!vendor_id) {
    console.error('[BACKEND] Error: vendor_id is missing!');
    return res.status(400).json({ error: 'vendor_id is required' });
  }
  if (!requireNotFutureDate(res, date, 'Purchase date')) return;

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

  const paidInput = isCreditNote || paid_amount === undefined || paid_amount === null || paid_amount === '' ? 0 : paid_amount;
  const paidResult = parseAmount(paidInput, { allowZero: true, fieldName: 'Paid amount' });
  if (paidResult.error) {
    return res.status(400).json({ error: paidResult.error });
  }
  const parsedTotal = breakdown.total_amount;
  const parsedPaid = isCreditNote ? 0 : paidResult.value;
  if (parsedPaid > parsedTotal) {
    return res.status(400).json({ error: 'Paid amount must be between zero and total amount' });
  }

  try {
    const vendor = await prisma.vendor.findFirst({
      where: { id: vendor_id, company_id: req.user.company_id, is_active: true }
    });

    if (!vendor) {
      console.error(`[BACKEND] Error: Vendor ID ${vendor_id} not found for Company ID ${req.user.company_id}`);
      return res.status(404).json({ error: 'Vendor not found for this company' });
    }

    const trimmedDescription = (description || '').trim();
    const trimmedInvoiceNumber = invoice_number ? String(invoice_number).trim() || null : null;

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
    const duplicate = possibleMatches.find(purchase =>
      sameText(purchase.description, trimmedDescription) &&
      sameOptionalText(purchase.invoice_number, trimmedInvoiceNumber)
    );
    if (duplicate) {
      return res.status(409).json({ error: 'Purchase entry already exists for this vendor, date, description, category, and amount' });
    }

    const result = await prisma.$transaction(async (tx) => {
      const newPurchase = await tx.purchase.create({
        data: {
          company_id: req.user.company_id,
          vendor_id,
          document_type: docType,
          invoice_number: trimmedInvoiceNumber,
          category: category || (isCreditNote ? 'Credit Note' : 'Miscellaneous'),
          description: trimmedDescription,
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
          paid_amount: 0,
          pending_amount: isCreditNote ? 0 : parsedTotal,
          payment_method: isCreditNote ? null : payment_method,
          status: isCreditNote ? 'CREDIT_NOTE' : 'PENDING',
          date: date ? new Date(date) : undefined,
          notes
        }
      });
      // console.log('[BACKEND] Purchase created inside transaction:', newPurchase.id);

      if (!isCreditNote && parsedPaid > 0) {
        await recordVendorPayment({
          company_id: req.user.company_id,
          vendor_id,
          amount: parsedPaid,
          payment_method,
          payment_date: date,
          notes: 'Initial payment upon creating purchase',
          mode: 'manual',
          allocations: [{ purchase_id: newPurchase.id, allocated_amount: parsedPaid }]
        }, tx);
      }

      if (!isCreditNote) {
        await reallocateVendorUnallocatedPayments(tx, {
          company_id: req.user.company_id,
          vendor_id
        });
      }

      return tx.purchase.findUnique({ where: { id: newPurchase.id } });
    });

    const docLabel = isCreditNote ? 'Purchase Credit/Debit Note' : 'Purchase Bill';
    const refPart = result.invoice_number ? ` ${result.invoice_number}` : '';
    await recordAuditLog({
      req,
      action: 'CREATE',
      entityType: 'PURCHASE',
      entityId: result.id,
      summary: `Created ${docLabel}${refPart} from ${vendor.name} (${formatRupees(result.total_amount)})`,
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

  const amountResult = parseAmount(amount, { fieldName: 'Payment amount' });
  if (amountResult.error) {
    return res.status(400).json({ error: amountResult.error });
  }
  const parsedAmount = amountResult.value;
  if (!requireNotFutureDate(res, payment_date, 'Payment date')) return;

  try {
    const purchase = await prisma.purchase.findFirst({
      where: { id, company_id: req.user.company_id, is_active: true },
      include: { vendor: { select: { id: true, name: true, is_active: true } } }
    });
    if (!purchase) return res.status(404).json({ error: 'Purchase not found' });
    if (isPurchaseNote(purchase)) {
      return res.status(400).json({ error: 'Cannot record a payment against a Credit Note' });
    }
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

    const refPart = purchase.invoice_number ? ` ${purchase.invoice_number}` : '';
    await recordAuditLog({
      req,
      action: 'PAYMENT',
      entityType: 'VENDOR_PAYMENT',
      entityId: payment.id,
      summary: `Paid ${formatRupees(parsedAmount)} to ${purchase.vendor.name} for Purchase${refPart} (${payment_method || 'N/A'})`,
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
  const {
    invoice_number,
    category,
    description,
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
    const purchase = await prisma.purchase.findFirst({
      where: { id, company_id: req.user.company_id, is_active: true },
      include: { vendor: { select: { name: true } } }
    });
    if (!purchase) return res.status(404).json({ error: 'Purchase not found' });

    const trimmedDescription = description !== undefined ? (description || '').trim() : purchase.description;
    const trimmedInvoiceNumber = invoice_number !== undefined
      ? (invoice_number ? String(invoice_number).trim() || null : null)
      : purchase.invoice_number;

    const newCategory = category !== undefined ? category : purchase.category;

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
      taxable_amount: purchase.taxable_amount || purchase.total_amount,
      cgst_rate: purchase.cgst_rate || 0,
      cgst_amount: purchase.cgst_amount || 0,
      sgst_rate: purchase.sgst_rate || 0,
      sgst_amount: purchase.sgst_amount || 0,
      igst_rate: purchase.igst_rate || 0,
      igst_amount: purchase.igst_amount || 0,
      transport_amount: purchase.transport_amount || 0,
      round_off: purchase.round_off || 0,
      total_amount: purchase.total_amount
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
      if (!requireNotFutureDate(res, date, 'Purchase date')) return;
    }

    const isCreditNote = isPurchaseNote(purchase);
    const needsAllocationTrim = !isCreditNote && newTotal < round2(purchase.paid_amount) - AMOUNT_EPSILON;
    const newPending = isCreditNote ? 0 : Math.max(0, round2(newTotal - purchase.paid_amount));
    let newStatus = isCreditNote ? 'CREDIT_NOTE' : 'PENDING';
    if (!isCreditNote) {
      if (newPending <= AMOUNT_EPSILON) newStatus = 'PAID';
      else if (purchase.paid_amount > AMOUNT_EPSILON) newStatus = 'PARTIAL';
    }

    const purchaseDate = date ? startOfDay(date) : startOfDay(purchase.date);
    const possibleMatches = await prisma.purchase.findMany({
      where: {
        company_id: req.user.company_id,
        vendor_id: purchase.vendor_id,
        category: newCategory,
        is_active: true,
        NOT: { id },
        date: {
          gte: purchaseDate,
          lt: new Date(purchaseDate.getTime() + 24 * 60 * 60 * 1000)
        },
        total_amount: newTotal
      }
    });
    const duplicate = possibleMatches.find(existing =>
      sameText(existing.description, trimmedDescription) &&
      sameOptionalText(existing.invoice_number, trimmedInvoiceNumber)
    );
    if (duplicate) {
      return res.status(409).json({ error: 'Purchase entry already exists for this vendor, date, description, category, and amount' });
    }

    const updatedPurchase = await prisma.$transaction(async (tx) => {
      await tx.purchase.update({
        where: { id },
        data: {
          invoice_number: trimmedInvoiceNumber,
          category: newCategory,
          description: trimmedDescription,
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
          notes: notes !== undefined ? notes : purchase.notes
        }
      });

      if (needsAllocationTrim) {
        await trimPurchaseAllocationsToCap(tx, {
          company_id: req.user.company_id,
          vendor_id: purchase.vendor_id,
          purchase_id: id,
          newTotal
        });
      } else if (!isCreditNote && newPending > AMOUNT_EPSILON) {
        await reallocateVendorUnallocatedPayments(tx, {
          company_id: req.user.company_id,
          vendor_id: purchase.vendor_id
        });
      }

      return tx.purchase.findUnique({ where: { id } });
    });

    const purchDiff = computeDiff(purchase, updatedPurchase, PURCHASE_AUDIT_FIELDS);
    const editLabel = isPurchaseNote(purchase) ? 'Purchase Note' : 'Purchase Bill';
    const editRef = updatedPurchase.invoice_number || purchase.invoice_number;
    await recordAuditLog({
      req,
      action: 'UPDATE',
      entityType: 'PURCHASE',
      entityId: id,
      summary: `Updated ${editLabel}${editRef ? ` ${editRef}` : ''} from ${purchase.vendor?.name || 'vendor'} (${formatRupees(updatedPurchase.total_amount)})`,
      changes: purchDiff,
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
      where: { id, company_id: req.user.company_id, is_active: true },
      include: { vendor: { select: { name: true } } }
    });
    if (!purchase) return res.status(404).json({ error: 'Purchase not found' });

    await prisma.$transaction(async (tx) => {
      // 1. Mark purchase as inactive
      await tx.purchase.update({ where: { id }, data: { is_active: false } });

      // 2. Delete ledger entries for this purchase
      await tx.ledgerEntry.deleteMany({
        where: { company_id: req.user.company_id, reference_type: 'Purchase', reference_id: id }
      });

      // 3. Find payment allocations associated with this purchase
      const allocations = await tx.vendorPaymentAllocation.findMany({
        where: { purchase_id: id }
      });
      const paymentIds = [...new Set(allocations.map(a => a.payment_id))];

      // 4. Delete allocations for this purchase
      await tx.vendorPaymentAllocation.deleteMany({
        where: { purchase_id: id }
      });

      // 5. Only delete an initial payment created inside this purchase if it no longer covers any bill;
      //    real vendor payments stay intact and reallocate FIFO onto remaining pending bills.
      for (const paymentId of paymentIds) {
        const remainingAllocations = await tx.vendorPaymentAllocation.count({
          where: { payment_id: paymentId }
        });
        if (remainingAllocations === 0) {
          const pay = await tx.vendorPayment.findUnique({ where: { id: paymentId } });
          if (pay && pay.notes === 'Initial payment upon creating purchase') {
            await tx.vendorPayment.deleteMany({ where: { id: paymentId } });
            await tx.ledgerEntry.deleteMany({
              where: { company_id: req.user.company_id, reference_type: 'VendorPayment', reference_id: paymentId }
            });
          }
        }
      }

      // 6. Automatically reallocate any freed vendor payment balance FIFO onto remaining pending purchases
      await reallocateVendorUnallocatedPayments(tx, {
        company_id: req.user.company_id,
        vendor_id: purchase.vendor_id
      });
    });

    const delLabel = isPurchaseNote(purchase) ? 'Purchase Note' : 'Purchase Bill';
    await recordAuditLog({
      req,
      action: 'DELETE',
      entityType: 'PURCHASE',
      entityId: id,
      summary: `Deleted ${delLabel}${purchase.invoice_number ? ` ${purchase.invoice_number}` : ''} from ${purchase.vendor?.name || 'vendor'} (${formatRupees(purchase.total_amount)})`,
    });

    res.json({ message: 'Purchase removed successfully' });
  } catch (error) {
    console.error('[BACKEND] Failed to delete purchase:', error);
    res.status(500).json({ error: 'Failed to remove purchase' });
  }
});

module.exports = router;
