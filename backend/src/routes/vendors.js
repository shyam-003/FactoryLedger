const express = require('express');
const { format } = require('date-fns');
const prisma = require('../db');
const { auth } = require('../middleware/auth');
const { buildDateRange, handleDateRangeError } = require('../utils/dateFilter');
const { requireOwner, sameOptionalText, sameText } = require('../utils/recordGuards');
const { generateVendorStatement } = require('../services/statementService');
const { reallocateVendorUnallocatedPayments } = require('../services/allocationService');
const { buildReportFilename } = require('../utils/exportFilename');
const { buildPeriodLabel } = require('../utils/exportDates');
const logger = require('../utils/logger');
const { round2 } = require('../utils/amount');
const { sortInvoices } = require('../utils/invoiceSort');
const { parseOptionalPagination } = require('../utils/pagination');
const { DEFAULT_PARTY_PAGE_SIZE, buildPaginatedPartyResponse } = require('../services/partyListService');
const { computeDiff, recordAuditLog } = require('../services/auditService');

const VENDOR_AUDIT_FIELDS = [
  { key: 'name', label: 'Name' },
  { key: 'company_name', label: 'Company Name' },
  { key: 'gst_number', label: 'GSTIN' },
  { key: 'phone', label: 'Phone' },
  { key: 'address', label: 'Address' },
  { key: 'notes', label: 'Notes' }
];

const router = express.Router();
router.use(auth);

// Get all vendors. Supply page, pageSize, or all=true to opt into structured paginated/filtered response (default 30/page).
router.get('/', async (req, res) => {
  const fetchAll = String(req.query.all || '').toLowerCase() === 'true';
  const { pagination, error } = fetchAll
    ? { pagination: null, error: null }
    : parseOptionalPagination(req.query, { defaultPageSize: DEFAULT_PARTY_PAGE_SIZE, maxPageSize: 200 });
  if (error) return res.status(400).json({ error });

  try {
    const loadVendors = () =>
      prisma.vendor.findMany({
        where: { company_id: req.user.company_id, is_active: true },
        orderBy: { created_at: 'desc' },
        include: {
          purchases: {
            where: { is_active: true },
            select: {
              document_type: true,
              total_amount: true,
              paid_amount: true,
              pending_amount: true
            }
          },
          payments: {
            select: {
              transaction_type: true,
              amount: true,
              purchase_id: true,
              allocations: {
                where: { purchase: { is_active: true } },
                select: { allocated_amount: true }
              }
            }
          }
        }
      });

    const summarizeVendors = (list) =>
      list.map(vendor => {
        let total_purchased_amount = 0;
        let purchases_paid = 0;
        let invoice_pending = 0;
        let debit_notes_total = 0;
        let unallocated_payments = 0;
        let total_refunded = 0;

        vendor.purchases.forEach(purchase => {
          const isNote = purchase.document_type === 'DEBIT_NOTE' || purchase.document_type === 'CREDIT_NOTE';
          if (isNote) {
            total_purchased_amount = round2(total_purchased_amount - purchase.total_amount);
            debit_notes_total = round2(debit_notes_total + purchase.total_amount);
          } else {
            total_purchased_amount = round2(total_purchased_amount + purchase.total_amount);
            purchases_paid = round2(purchases_paid + purchase.paid_amount);
            invoice_pending = round2(invoice_pending + purchase.pending_amount);
          }
        });

        (vendor.payments || []).forEach(p => {
          if (p.transaction_type === 'REFUND') {
            total_refunded = round2(total_refunded + (p.amount || 0));
          } else if (p.allocations && p.allocations.length > 0) {
            const allocated = round2(p.allocations.reduce((s, a) => s + (a.allocated_amount || 0), 0));
            const excess = round2(p.amount - allocated);
            if (excess > 0.001) unallocated_payments = round2(unallocated_payments + excess);
          } else if (!p.purchase_id) {
            unallocated_payments = round2(unallocated_payments + (p.amount || 0));
          }
        });

        const total_paid_amount = round2(purchases_paid + unallocated_payments - total_refunded);
        const net_balance = round2(invoice_pending - debit_notes_total - unallocated_payments + total_refunded);
        const total_pending = Math.max(0, net_balance);
        const advance_balance = Math.max(0, round2(-net_balance));
        const allocatable_unallocated = Math.max(
          0,
          round2(unallocated_payments - Math.max(0, round2(total_refunded - debit_notes_total)))
        );
        const { purchases, payments, ...vendorData } = vendor;

        return {
          ...vendorData,
          total_purchased_amount,
          total_paid_amount,
          total_refunded,
          total_pending,
          advance_balance,
          _hasUnallocatedWithPending: invoice_pending > 0.001 && allocatable_unallocated > 0.001
        };
      });

    let enhancedVendors = summarizeVendors(await loadVendors());

    // Auto-heal any vendor that has both unallocated payment balance and pending purchases
    const vendorsNeedingRealloc = enhancedVendors.filter(v => v._hasUnallocatedWithPending);
    if (vendorsNeedingRealloc.length > 0) {
      for (const v of vendorsNeedingRealloc) {
        await reallocateVendorUnallocatedPayments(prisma, {
          company_id: req.user.company_id,
          vendor_id: v.id
        });
      }
      enhancedVendors = summarizeVendors(await loadVendors());
    }

    const cleanVendors = enhancedVendors.map(({ _hasUnallocatedWithPending, ...v }) => v);

    if (!pagination && !fetchAll) {
      return res.json(cleanVendors);
    }

    res.json(
      buildPaginatedPartyResponse(cleanVendors, {
        listKey: 'vendors',
        workField: 'total_purchased_amount',
        workTotalKey: 'purchased',
        paidField: 'total_paid_amount',
        search: req.query.search,
        balanceFilter: req.query.balanceFilter,
        sortBy: req.query.sortBy,
        pagination,
        all: fetchAll
      })
    );
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Failed to fetch vendors' });
  }
});

// Get single vendor by ID
router.get('/:id', async (req, res) => {
  const { id } = req.params;
  try {
    const { start, end } = req.query;
    const { startDate, endDate } = buildDateRange('custom', start, end);

    // Ensure any unallocated/freed vendor payments are applied FIFO to pending purchases
    await reallocateVendorUnallocatedPayments(prisma, {
      company_id: req.user.company_id,
      vendor_id: id
    });

    const dateFilter = {};
    if (startDate) dateFilter.gte = startDate;
    if (endDate) dateFilter.lte = endDate;
    
    const purchaseCondition = { is_active: true, ...((startDate || endDate) ? { date: dateFilter } : {}) };
    const allocationCondition = (startDate || endDate)
      ? { payment: { payment_date: dateFilter } }
      : undefined;

    const vendor = await prisma.vendor.findFirst({
      where: { id, company_id: req.user.company_id, is_active: true },
      include: {
        purchases: {
          where: purchaseCondition,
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

    if (!vendor) return res.status(404).json({ error: 'Vendor not found' });

    // Payment history for the period across ALL of the vendor's bills — not
    // just bills dated inside the period. A payment made this month against
    // last year's bill must still appear here (the export statement already
    // works this way).
    const [periodAllocations, periodLegacyPayments] = await Promise.all([
      prisma.vendorPaymentAllocation.findMany({
        where: {
          purchase: { vendor_id: id, company_id: req.user.company_id, is_active: true },
          ...((startDate || endDate) ? { payment: { payment_date: dateFilter } } : {})
        },
        orderBy: { payment: { payment_date: 'desc' } },
        include: { payment: true, purchase: { select: { id: true, invoice_number: true, description: true } } }
      }),
      prisma.vendorPayment.findMany({
        where: {
          vendor_id: id,
          ...((startDate || endDate) ? { payment_date: dateFilter } : {})
        },
        orderBy: { payment_date: 'desc' },
        include: { purchase: { select: { id: true, invoice_number: true, description: true } } }
      })
    ]);

    // Group allocations by payment_id so each vendor payment appears as a
    // single consolidated row (matching the exported vendor statement).
    const paymentHistoryById = new Map();
    for (const a of periodAllocations) {
      let entry = paymentHistoryById.get(a.payment_id);
      if (!entry) {
        entry = {
          id: a.payment_id,
          payment_id: a.payment_id,
          transaction_type: a.payment.transaction_type || 'PAYMENT',
          amount: round2(a.payment.amount),
          allocated_amount: 0,
          payment_amount: round2(a.payment.amount),
          payment_method: a.payment.payment_method,
          payment_date: a.payment.payment_date,
          reference_number: a.payment.reference_number,
          notes: a.payment.notes,
          _refs: []
        };
        paymentHistoryById.set(a.payment_id, entry);
      }
      entry.allocated_amount = round2(entry.allocated_amount + a.allocated_amount);
      const refLabel = a.purchase.invoice_number
        ? `#${a.purchase.invoice_number}`
        : (a.purchase.description || `PUR-${String(a.purchase.id).slice(0, 8).toUpperCase()}`);
      if (refLabel && !entry._refs.includes(refLabel)) {
        entry._refs.push(refLabel);
      }
    }

    // Payments without allocation rows (legacy direct-linked, pure advance payments, or refunds)
    for (const p of periodLegacyPayments) {
      if (paymentHistoryById.has(p.id)) continue;
      const isRefund = p.transaction_type === 'REFUND';
      const isPureAdvance = !isRefund && !p.purchase_id;
      const refLabel = isRefund
        ? 'Refund from Vendor'
        : p.purchase?.invoice_number
          ? `#${p.purchase.invoice_number}`
          : (p.purchase?.description || (isPureAdvance ? 'Advance / On Account' : '—'));
      paymentHistoryById.set(p.id, {
        id: p.id,
        payment_id: p.id,
        transaction_type: p.transaction_type || 'PAYMENT',
        amount: round2(p.amount),
        allocated_amount: isRefund || isPureAdvance ? 0 : round2(p.amount),
        payment_amount: round2(p.amount),
        payment_method: p.payment_method,
        payment_date: p.payment_date,
        reference_number: p.reference_number,
        notes: p.notes,
        _refs: [refLabel]
      });
    }

    let unallocated_advance = 0;
    let total_refunded = 0;
    const payment_history = Array.from(paymentHistoryById.values())
      .map(({ _refs, ...entry }) => {
        if (entry.transaction_type === 'REFUND') {
          total_refunded = round2(total_refunded + entry.payment_amount);
          return {
            ...entry,
            unallocated_amount: 0,
            purchase_ref: _refs.length > 0 ? _refs.join(', ') : 'Refund from Vendor'
          };
        }
        const unallocated = Math.max(0, round2(entry.payment_amount - entry.allocated_amount));
        if (unallocated > 0.001) {
          unallocated_advance = round2(unallocated_advance + unallocated);
          if (entry.allocated_amount > 0.001) {
            _refs.push(`₹${unallocated.toLocaleString('en-IN')} Advance`);
          }
        }
        return {
          ...entry,
          unallocated_amount: unallocated,
          purchase_ref: _refs.length > 0 ? _refs.join(', ') : '—'
        };
      })
      .sort((a, b) => new Date(b.payment_date) - new Date(a.payment_date));

    let total_purchased_amount = 0;
    let total_paid_amount = 0;
    let invoice_pending = 0;
    let debit_notes_total = 0;

    const purchases = vendor.purchases.map(purchase => {
      const isNote = purchase.document_type === 'DEBIT_NOTE' || purchase.document_type === 'CREDIT_NOTE';
      if (isNote) {
        total_purchased_amount = round2(total_purchased_amount - purchase.total_amount);
        debit_notes_total = round2(debit_notes_total + purchase.total_amount);
      } else {
        total_purchased_amount = round2(total_purchased_amount + purchase.total_amount);
        total_paid_amount = round2(total_paid_amount + purchase.paid_amount);
        invoice_pending = round2(invoice_pending + purchase.pending_amount);
      }

      const { allocations, payments: legacyPayments, ...purchaseData } = purchase;
      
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
        ...purchaseData,
        payments
      };
    });

    total_paid_amount = round2(total_paid_amount + unallocated_advance - total_refunded);
    const net_balance = round2(invoice_pending - debit_notes_total - unallocated_advance + total_refunded);
    const total_pending = Math.max(0, net_balance);
    const advance_balance = Math.max(0, round2(-net_balance));

    res.json({
      ...vendor,
      purchases: sortInvoices(purchases, 'desc'),
      payment_history,
      total_purchased_amount,
      total_paid_amount,
      total_refunded,
      total_pending,
      advance_balance
    });
  } catch (error) {
    if (handleDateRangeError(res, error)) return;
    console.error(error);
    res.status(500).json({ error: 'Failed to fetch vendor details' });
  }
});

const PERIOD_LABELS = {
  all: 'All Time',
  today: 'Today',
  week: 'This Week',
  month: 'This Month',
  quarter: 'This Quarter',
  year: 'This Financial Year'
};

// Export a vendor account statement as an Excel file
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

    const vendor = await prisma.vendor.findFirst({
      where: { id, company_id: req.user.company_id, is_active: true }
    });
    if (!vendor) {
      return res.status(404).json({ error: 'Vendor not found' });
    }

    const billCondition = { vendor_id: id, company_id: req.user.company_id, is_active: true };
    if (startDate || endDate) {
      billCondition.date = {};
      if (startDate) billCondition.date.gte = startDate;
      if (endDate) billCondition.date.lte = endDate;
    }

    // Payments made in this period against ANY of the vendor's bills —
    // including bills raised before the period — so a payment never
    // disappears just because its bill falls outside the selected range.
    const allocationCondition = { purchase: { vendor_id: id, company_id: req.user.company_id, is_active: true } };
    if (startDate || endDate) {
      allocationCondition.payment = { payment_date: {} };
      if (startDate) allocationCondition.payment.payment_date.gte = startDate;
      if (endDate) allocationCondition.payment.payment_date.lte = endDate;
    }

    const paymentCondition = { vendor_id: id, company_id: req.user.company_id };
    if (startDate || endDate) {
      paymentCondition.payment_date = {};
      if (startDate) paymentCondition.payment_date.gte = startDate;
      if (endDate) paymentCondition.payment_date.lte = endDate;
    }

    const [purchases, allocations, legacyPayments] = await Promise.all([
      prisma.purchase.findMany({ where: billCondition, orderBy: { date: 'asc' } }),
      prisma.vendorPaymentAllocation.findMany({
        where: allocationCondition,
        orderBy: { payment: { payment_date: 'asc' } },
        include: { payment: true, purchase: { select: { id: true, invoice_number: true } } }
      }),
      prisma.vendorPayment.findMany({
        where: paymentCondition,
        orderBy: { payment_date: 'asc' },
        include: { purchase: { select: { id: true, invoice_number: true } } }
      })
    ]);

    // Map purchases into the invoice shape the statement builder expects
    const purchasesForStatement = purchases.map(purchase => ({
      id: purchase.id,
      document_type: purchase.document_type,
      invoice_number: purchase.invoice_number,
      work_description: purchase.description,
      taxable_amount: purchase.taxable_amount,
      cgst_amount: purchase.cgst_amount,
      sgst_amount: purchase.sgst_amount,
      igst_amount: purchase.igst_amount,
      transport_amount: purchase.transport_amount,
      round_off: purchase.round_off,
      total_amount: purchase.total_amount,
      status: purchase.status,
      date: purchase.date,
      notes: purchase.notes,
      created_at: purchase.created_at
    }));

    const formatPurchaseRef = (purchaseId, purchaseObj) => {
      const invNo = purchaseObj?.invoice_number && String(purchaseObj.invoice_number).trim();
      return invNo || `BILL-${String(purchaseId).slice(0, 8).toUpperCase()}`;
    };

    // One statement row per payment. A payment can be allocated across
    // several bills, so its slices are summed back into the full payment
    // amount and every settled bill is referenced on the row.
    const paymentsById = new Map();
    for (const a of allocations) {
      let entry = paymentsById.get(a.payment_id);
      if (!entry) {
        entry = {
          id: a.payment_id,
          transaction_type: a.payment.transaction_type || 'PAYMENT',
          sale_ids: [],
          invoice_refs: [],
          amount: 0,
          payment_method: a.payment.payment_method,
          payment_date: a.payment.payment_date,
          reference_number: a.payment.reference_number,
          notes: a.payment.notes,
          created_at: a.payment.created_at
        };
        paymentsById.set(a.payment_id, entry);
      }
      entry.amount = Math.round((entry.amount + a.allocated_amount) * 100) / 100;
      entry.sale_ids.push(a.purchase_id);
      entry.invoice_refs.push(formatPurchaseRef(a.purchase_id, a.purchase));
    }

    // Payments that predate the allocation model, advances, or refunds without allocation rows
    for (const p of legacyPayments) {
      if (paymentsById.has(p.id)) {
        const existing = paymentsById.get(p.id);
        existing.amount = round2(p.amount);
        continue;
      }
      paymentsById.set(p.id, {
        id: p.id,
        transaction_type: p.transaction_type || 'PAYMENT',
        sale_ids: p.purchase_id ? [p.purchase_id] : [],
        invoice_refs: p.purchase_id ? [formatPurchaseRef(p.purchase_id, p.purchase)] : [],
        amount: p.amount,
        payment_method: p.payment_method,
        payment_date: p.payment_date,
        reference_number: p.reference_number,
        notes: p.notes,
        created_at: p.created_at
      });
    }

    const payments = Array.from(paymentsById.values());

    // Opening balance: this vendor's outstanding as of just before the period.
    let openingBalance = 0;
    if (startDate) {
      const [priorBills, priorCreditNotes, priorPayments, priorRefunds] = await Promise.all([
        prisma.purchase.aggregate({
          where: { vendor_id: id, company_id: req.user.company_id, is_active: true, document_type: 'INVOICE', date: { lt: startDate } },
          _sum: { total_amount: true }
        }),
        prisma.purchase.aggregate({
          where: { vendor_id: id, company_id: req.user.company_id, is_active: true, document_type: { in: ['DEBIT_NOTE', 'CREDIT_NOTE'] }, date: { lt: startDate } },
          _sum: { total_amount: true }
        }),
        prisma.vendorPayment.aggregate({
          where: {
            vendor_id: id,
            transaction_type: 'PAYMENT',
            OR: [{ company_id: req.user.company_id }, { vendor: { company_id: req.user.company_id } }],
            payment_date: { lt: startDate }
          },
          _sum: { amount: true }
        }),
        prisma.vendorPayment.aggregate({
          where: {
            vendor_id: id,
            transaction_type: 'REFUND',
            OR: [{ company_id: req.user.company_id }, { vendor: { company_id: req.user.company_id } }],
            payment_date: { lt: startDate }
          },
          _sum: { amount: true }
        })
      ]);
      openingBalance = round2(
        (priorBills._sum.total_amount || 0) -
        (priorCreditNotes._sum.total_amount || 0) -
        (priorPayments._sum.amount || 0) +
        (priorRefunds._sum.amount || 0)
      );
    }

    const company = await prisma.company.findUnique({
      where: { id: req.user.company_id }
    });

    const periodLabel = buildPeriodLabel(period, startDate, endDate);

    const workbook = generateVendorStatement({
      company,
      client: vendor,
      invoices: purchasesForStatement,
      payments,
      openingBalance,
      periodLabel,
      timezone: tz,
      columns: req.query.columns,
      headerFields: req.query.header_fields
    });

    const filename = buildReportFilename({
      reportName: 'Vendor-Statement',
      partyName: vendor.name,
      startDate,
      endDate,
      fallbackDates: [
        ...purchasesForStatement.map((p) => p.date),
        ...payments.map((p) => p.payment_date),
      ],
    });

    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    await workbook.xlsx.write(res);
    res.end();

    logger.info(`Statement exported for vendor "${vendor.name}" (${period}) by user ${req.user.email}`);
  } catch (error) {
    if (!res.headersSent && handleDateRangeError(res, error)) return;
    logger.error('Failed to export vendor statement', error);
    if (!res.headersSent) {
      res.status(500).json({ error: 'Failed to export vendor statement' });
    }
  }
});

// Create a new vendor
router.post('/', async (req, res) => {
  const { name, company_name, gst_number, phone, address, notes } = req.body;
  try {
    const trimmedName = (name || '').trim();
    const trimmedCompanyName = (company_name || '').trim();
    const trimmedGst = (gst_number || '').trim().toUpperCase();
    if (!trimmedName) {
      return res.status(400).json({ error: 'Vendor name is required' });
    }

    const possibleMatches = await prisma.vendor.findMany({
      where: { company_id: req.user.company_id, is_active: true }
    });
    const duplicate = possibleMatches.find(vendor =>
      sameText(vendor.name, trimmedName) && sameOptionalText(vendor.company_name, trimmedCompanyName)
    );
    if (duplicate) {
      return res.status(409).json({ error: 'Vendor already exists with this name and company name' });
    }
    if (trimmedGst) {
      const duplicateGst = possibleMatches.find(vendor =>
        vendor.gst_number && sameText(vendor.gst_number, trimmedGst)
      );
      if (duplicateGst) {
        return res.status(409).json({ error: `A vendor with GST number "${trimmedGst}" already exists (${duplicateGst.name})` });
      }
    }

    const newVendor = await prisma.vendor.create({
      data: {
        company_id: req.user.company_id,
        name: trimmedName,
        company_name: trimmedCompanyName || null,
        gst_number: trimmedGst || null,
        phone,
        address,
        notes
      }
    });
    await recordAuditLog({
      req,
      action: 'CREATE',
      entityType: 'VENDOR',
      entityId: newVendor.id,
      summary: `Added vendor "${newVendor.name}"${newVendor.gst_number ? ` (GSTIN: ${newVendor.gst_number})` : ''}`,
    });
    res.status(201).json(newVendor);
  } catch (error) {
    if (error?.code === 'P2002') {
      return res.status(409).json({ error: 'A vendor with this GST number already exists' });
    }
    console.error(error);
    res.status(500).json({ error: 'Failed to create vendor' });
  }
});

router.put('/:id', async (req, res) => {
  const { id } = req.params;
  const { name, company_name, gst_number, phone, address, notes } = req.body;
  try {
    const vendor = await prisma.vendor.findFirst({
      where: { id, company_id: req.user.company_id, is_active: true }
    });
    if (!vendor) return res.status(404).json({ error: 'Vendor not found' });

    const trimmedName = (name || '').trim();
    const trimmedCompanyName = (company_name || '').trim();
    const trimmedGst = (gst_number || '').trim().toUpperCase();
    if (!trimmedName) {
      return res.status(400).json({ error: 'Vendor name is required' });
    }

    // Name and phone are identity/contact fields — only the owner can
    // change them. Accountants can still update company name, GST, address, notes.
    if (req.user.role !== 'OWNER') {
      if (trimmedName !== vendor.name) {
        return res.status(403).json({ error: 'Only the company owner can change the vendor name' });
      }
      if ((phone || '') !== (vendor.phone || '')) {
        return res.status(403).json({ error: 'Only the company owner can change the phone number' });
      }
    }

    const possibleMatches = await prisma.vendor.findMany({
      where: { company_id: req.user.company_id, is_active: true, NOT: { id } }
    });
    const duplicate = possibleMatches.find(existing =>
      sameText(existing.name, trimmedName) && sameOptionalText(existing.company_name, trimmedCompanyName)
    );
    if (duplicate) {
      return res.status(409).json({ error: 'Vendor already exists with this name and company name' });
    }
    if (trimmedGst) {
      const duplicateGst = possibleMatches.find(existing =>
        existing.gst_number && sameText(existing.gst_number, trimmedGst)
      );
      if (duplicateGst) {
        return res.status(409).json({ error: `A vendor with GST number "${trimmedGst}" already exists (${duplicateGst.name})` });
      }
    }

    const updatedVendor = await prisma.vendor.update({
      where: { id },
      data: {
        name: trimmedName,
        company_name: trimmedCompanyName || null,
        gst_number: trimmedGst || null,
        phone,
        address,
        notes
      }
    });
    const vendorDiff = computeDiff(vendor, updatedVendor, VENDOR_AUDIT_FIELDS);
    await recordAuditLog({
      req,
      action: 'UPDATE',
      entityType: 'VENDOR',
      entityId: id,
      summary: `Updated vendor "${updatedVendor.name}"`,
      changes: vendorDiff,
    });
    res.json(updatedVendor);
  } catch (error) {
    if (error?.code === 'P2002') {
      return res.status(409).json({ error: 'A vendor with this GST number already exists' });
    }
    console.error(error);
    res.status(500).json({ error: 'Failed to update vendor' });
  }
});

router.delete('/:id', async (req, res) => {
  if (!requireOwner(req, res)) return;
  const { id } = req.params;
  try {
    const vendor = await prisma.vendor.findFirst({
      where: { id, company_id: req.user.company_id, is_active: true }
    });
    if (!vendor) return res.status(404).json({ error: 'Vendor not found' });

    await prisma.$transaction(async (tx) => {
      const purchases = await tx.purchase.findMany({
        where: { vendor_id: id, company_id: req.user.company_id, is_active: true },
        select: { id: true }
      });
      const purchaseIds = purchases.map(purchase => purchase.id);

      await tx.vendor.update({
        where: { id },
        data: { is_active: false }
      });

      if (purchaseIds.length) {
        await tx.purchase.updateMany({
          where: { id: { in: purchaseIds }, company_id: req.user.company_id },
          data: { is_active: false }
        });
        await tx.ledgerEntry.updateMany({
          where: { company_id: req.user.company_id, reference_type: 'Purchase', reference_id: { in: purchaseIds } },
          data: { is_active: false }
        });
      }

      const payments = await tx.vendorPayment.findMany({
        where: { vendor_id: id, company_id: req.user.company_id },
        select: { id: true }
      });
      if (payments.length) {
        await tx.ledgerEntry.updateMany({
          where: {
            company_id: req.user.company_id,
            reference_type: { in: ['VendorPayment', 'VendorRefund'] },
            reference_id: { in: payments.map(p => p.id) }
          },
          data: { is_active: false }
        });
      }
    });
    await recordAuditLog({
      req,
      action: 'DELETE',
      entityType: 'VENDOR',
      entityId: id,
      summary: `Deleted vendor "${vendor.name}"`,
    });
    res.json({ message: 'Vendor removed' });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Failed to remove vendor' });
  }
});

module.exports = router;
