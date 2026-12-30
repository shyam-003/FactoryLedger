const express = require('express');
const { format } = require('date-fns');
const prisma = require('../db');
const { auth } = require('../middleware/auth');
const { buildDateRange, handleDateRangeError } = require('../utils/dateFilter');
const { requireOwner, sameOptionalText, sameText } = require('../utils/recordGuards');
const { generateCustomerStatement } = require('../services/statementService');
const { reallocateClientUnallocatedPayments } = require('../services/allocationService');
const { buildReportFilename } = require('../utils/exportFilename');
const { buildPeriodLabel } = require('../utils/exportDates');
const logger = require('../utils/logger');
const { round2 } = require('../utils/amount');
const { sortInvoices } = require('../utils/invoiceSort');
const { parseOptionalPagination } = require('../utils/pagination');
const { DEFAULT_PARTY_PAGE_SIZE, buildPaginatedPartyResponse } = require('../services/partyListService');
const { computeDiff, recordAuditLog } = require('../services/auditService');

const CLIENT_AUDIT_FIELDS = [
  { key: 'name', label: 'Name' },
  { key: 'company_name', label: 'Company Name' },
  { key: 'gst_number', label: 'GSTIN' },
  { key: 'phone', label: 'Phone' },
  { key: 'address', label: 'Address' },
  { key: 'notes', label: 'Notes' }
];

const router = express.Router();
router.use(auth);

// Get all clients. Supply page, pageSize, or all=true to opt into structured paginated/filtered response (default 30/page).
router.get('/', async (req, res) => {
  const fetchAll = String(req.query.all || '').toLowerCase() === 'true';
  const { pagination, error } = fetchAll
    ? { pagination: null, error: null }
    : parseOptionalPagination(req.query, { defaultPageSize: DEFAULT_PARTY_PAGE_SIZE, maxPageSize: 200 });
  if (error) return res.status(400).json({ error });

  try {
    const loadClients = () =>
      prisma.client.findMany({
        where: { company_id: req.user.company_id, is_active: true },
        orderBy: { created_at: 'desc' },
        include: {
          sales: {
            where: { is_active: true },
            select: {
              document_type: true,
              total_amount: true,
              received_amount: true,
              pending_amount: true
            }
          },
          payments: {
            select: {
              transaction_type: true,
              amount: true,
              sale_id: true,
              allocations: {
                where: { sale: { is_active: true } },
                select: { allocated_amount: true }
              }
            }
          }
        }
      });

    const summarizeClients = (list) =>
      list.map(client => {
        let total_work_value = 0;
        let sales_received = 0;
        let invoice_pending = 0;
        let credit_notes_total = 0;
        let unallocated_payments = 0;
        let total_refunded = 0;

        client.sales.forEach(sale => {
          const isCN = sale.document_type === 'CREDIT_NOTE';
          if (isCN) {
            total_work_value = round2(total_work_value - sale.total_amount);
            credit_notes_total = round2(credit_notes_total + sale.total_amount);
          } else {
            total_work_value = round2(total_work_value + sale.total_amount);
            sales_received = round2(sales_received + sale.received_amount);
            invoice_pending = round2(invoice_pending + sale.pending_amount);
          }
        });

        (client.payments || []).forEach(p => {
          if (p.transaction_type === 'REFUND') {
            total_refunded = round2(total_refunded + (p.amount || 0));
          } else if (p.allocations && p.allocations.length > 0) {
            const allocated = round2(p.allocations.reduce((s, a) => s + (a.allocated_amount || 0), 0));
            const excess = round2(p.amount - allocated);
            if (excess > 0.001) unallocated_payments = round2(unallocated_payments + excess);
          } else if (!p.sale_id) {
            unallocated_payments = round2(unallocated_payments + (p.amount || 0));
          }
        });

        const total_received = round2(sales_received + unallocated_payments - total_refunded);
        const net_balance = round2(invoice_pending - credit_notes_total - unallocated_payments + total_refunded);
        const total_pending = Math.max(0, net_balance);
        const advance_balance = Math.max(0, round2(-net_balance));
        const allocatable_unallocated = Math.max(
          0,
          round2(unallocated_payments - Math.max(0, round2(total_refunded - credit_notes_total)))
        );

        // Remove raw sales/payments from list payload to keep it small
        const { sales, payments, ...clientData } = client;

        return {
          ...clientData,
          total_work_value,
          total_received,
          total_refunded,
          total_pending,
          advance_balance,
          _hasUnallocatedWithPending: invoice_pending > 0.001 && allocatable_unallocated > 0.001
        };
      });

    let enhancedClients = summarizeClients(await loadClients());

    // Heal any client that has both unallocated payment credit and pending invoices
    const clientsNeedingRealloc = enhancedClients.filter(c => c._hasUnallocatedWithPending);
    if (clientsNeedingRealloc.length > 0) {
      for (const c of clientsNeedingRealloc) {
        await reallocateClientUnallocatedPayments(prisma, {
          company_id: req.user.company_id,
          client_id: c.id
        });
      }
      enhancedClients = summarizeClients(await loadClients());
    }

    const cleanClients = enhancedClients.map(({ _hasUnallocatedWithPending, ...c }) => c);

    if (!pagination && !fetchAll) {
      return res.json(cleanClients);
    }

    res.json(
      buildPaginatedPartyResponse(cleanClients, {
        listKey: 'clients',
        workField: 'total_work_value',
        workTotalKey: 'work',
        paidField: 'total_received',
        search: req.query.search,
        balanceFilter: req.query.balanceFilter,
        sortBy: req.query.sortBy,
        pagination,
        all: fetchAll
      })
    );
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

    // Ensure any unallocated/freed payments are applied FIFO to pending invoices
    await reallocateClientUnallocatedPayments(prisma, {
      company_id: req.user.company_id,
      client_id: id
    });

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
        include: { payment: true, sale: { select: { id: true, invoice_number: true, work_description: true } } }
      }),
      prisma.payment.findMany({
        where: {
          client_id: id,
          ...((startDate || endDate) ? { payment_date: dateFilter } : {})
        },
        orderBy: { payment_date: 'desc' },
        include: { sale: { select: { id: true, invoice_number: true, work_description: true } } }
      })
    ]);

    // Group allocations by payment_id so each customer payment appears as a
    // single consolidated row with id = payment_id (matching PUT/DELETE /payments/:id).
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
      const refLabel = a.sale.invoice_number
        ? `#${a.sale.invoice_number}`
        : (a.sale.work_description || `INV-${String(a.sale.id).slice(0, 8).toUpperCase()}`);
      if (refLabel && !entry._refs.includes(refLabel)) {
        entry._refs.push(refLabel);
      }
    }

    // Payments without allocation rows (legacy direct-linked, pure advance payments, or refunds)
    for (const p of periodLegacyPayments) {
      if (paymentHistoryById.has(p.id)) continue;
      const isRefund = p.transaction_type === 'REFUND';
      const isPureAdvance = !isRefund && !p.sale_id;
      const refLabel = isRefund
        ? 'Refund to Client'
        : p.sale?.invoice_number
          ? `#${p.sale.invoice_number}`
          : (p.sale?.work_description || (isPureAdvance ? 'Advance / On Account' : '—'));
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

    let advance_balance = 0;
    let total_refunded = 0;
    const payment_history = Array.from(paymentHistoryById.values())
      .map(({ _refs, ...entry }) => {
        if (entry.transaction_type === 'REFUND') {
          total_refunded = round2(total_refunded + entry.payment_amount);
          return {
            ...entry,
            unallocated_amount: 0,
            work_ref: _refs.length > 0 ? _refs.join(', ') : 'Refund to Client'
          };
        }
        const unallocated = Math.max(0, round2(entry.payment_amount - entry.allocated_amount));
        if (unallocated > 0.001) {
          advance_balance = round2(advance_balance + unallocated);
          if (entry.allocated_amount > 0.001) {
            _refs.push(`₹${unallocated.toLocaleString('en-IN')} Advance`);
          }
        }
        return {
          ...entry,
          unallocated_amount: unallocated,
          work_ref: _refs.length > 0 ? _refs.join(', ') : '—'
        };
      })
      .sort((a, b) => new Date(b.payment_date) - new Date(a.payment_date));

    // Compute totals
    let total_work_value = 0;
    let total_received = 0;
    let invoice_pending = 0;
    let credit_notes_total = 0;

    // Present each sale's allocations in the payments shape the UI expects,
    // with amount = the slice of the payment applied to this invoice.
    const sales = client.sales.map(sale => {
      const isCN = sale.document_type === 'CREDIT_NOTE';
      if (isCN) {
        total_work_value = round2(total_work_value - sale.total_amount);
        credit_notes_total = round2(credit_notes_total + sale.total_amount);
      } else {
        total_work_value = round2(total_work_value + sale.total_amount);
        total_received = round2(total_received + sale.received_amount);
        invoice_pending = round2(invoice_pending + sale.pending_amount);
      }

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

    total_received = round2(total_received + advance_balance - total_refunded);
    const net_balance = round2(invoice_pending - credit_notes_total - advance_balance + total_refunded);
    const total_pending = Math.max(0, net_balance);
    const effective_advance = Math.max(0, round2(-net_balance));

    res.json({
      ...client,
      sales: sortInvoices(sales, 'desc'),
      payment_history,
      total_work_value,
      total_received,
      total_refunded,
      total_pending,
      advance_balance: effective_advance
    });
  } catch (error) {
    if (handleDateRangeError(res, error)) return;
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
  year: 'This Financial Year'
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
        include: { payment: true, sale: { select: { id: true, invoice_number: true } } }
      }),
      prisma.payment.findMany({
        where: paymentCondition,
        orderBy: { payment_date: 'asc' },
        include: { sale: { select: { id: true, invoice_number: true } } }
      })
    ]);

    const formatSaleRef = (saleId, saleObj) => {
      const invNo = saleObj?.invoice_number && String(saleObj.invoice_number).trim();
      return invNo || `INV-${String(saleId).slice(0, 8).toUpperCase()}`;
    };

    // One statement row per payment. A payment can be allocated across
    // several invoices, so its slices are summed back into the full payment
    // amount and every settled invoice is referenced on the row.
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
      entry.sale_ids.push(a.sale_id);
      entry.invoice_refs.push(formatSaleRef(a.sale_id, a.sale));
    }

    // Payments that predate the allocation model, advances, or refunds without allocation rows
    for (const p of legacyPayments) {
      if (paymentsById.has(p.id)) {
        // Ensure full payment amount (including any unallocated advance slice) is reflected in statement
        const existing = paymentsById.get(p.id);
        existing.amount = round2(p.amount);
        continue;
      }
      paymentsById.set(p.id, {
        id: p.id,
        transaction_type: p.transaction_type || 'PAYMENT',
        sale_ids: p.sale_id ? [p.sale_id] : [],
        invoice_refs: p.sale_id ? [formatSaleRef(p.sale_id, p.sale)] : [],
        amount: p.amount,
        payment_method: p.payment_method,
        payment_date: p.payment_date,
        reference_number: p.reference_number,
        notes: p.notes,
        created_at: p.created_at
      });
    }

    const payments = Array.from(paymentsById.values());

    // Opening balance: this client's outstanding as of just before the period.
    let openingBalance = 0;
    if (startDate) {
      const [priorInvoices, priorCreditNotes, priorPayments, priorRefunds] = await Promise.all([
        prisma.sale.aggregate({
          where: { client_id: id, company_id: req.user.company_id, is_active: true, document_type: 'INVOICE', date: { lt: startDate } },
          _sum: { total_amount: true }
        }),
        prisma.sale.aggregate({
          where: { client_id: id, company_id: req.user.company_id, is_active: true, document_type: 'CREDIT_NOTE', date: { lt: startDate } },
          _sum: { total_amount: true }
        }),
        prisma.payment.aggregate({
          where: {
            client_id: id,
            transaction_type: 'PAYMENT',
            OR: [{ company_id: req.user.company_id }, { client: { company_id: req.user.company_id } }],
            payment_date: { lt: startDate }
          },
          _sum: { amount: true }
        }),
        prisma.payment.aggregate({
          where: {
            client_id: id,
            transaction_type: 'REFUND',
            OR: [{ company_id: req.user.company_id }, { client: { company_id: req.user.company_id } }],
            payment_date: { lt: startDate }
          },
          _sum: { amount: true }
        })
      ]);
      openingBalance = round2(
        (priorInvoices._sum.total_amount || 0) -
        (priorCreditNotes._sum.total_amount || 0) -
        (priorPayments._sum.amount || 0) +
        (priorRefunds._sum.amount || 0)
      );
    }

    const company = await prisma.company.findUnique({
      where: { id: req.user.company_id }
    });

    const periodLabel = buildPeriodLabel(period, startDate, endDate);

    const workbook = generateCustomerStatement({
      company,
      client,
      invoices,
      payments,
      openingBalance,
      periodLabel,
      timezone: tz,
      columns: req.query.columns,
      headerFields: req.query.header_fields
    });

    const filename = buildReportFilename({
      reportName: 'Customer-Statement',
      partyName: client.name,
      startDate,
      endDate,
      fallbackDates: [
        ...invoices.map((inv) => inv.date),
        ...payments.map((p) => p.payment_date),
      ],
    });

    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    await workbook.xlsx.write(res);
    res.end();

    logger.info(`Statement exported for client "${client.name}" (${period}) by user ${req.user.email}`);
  } catch (error) {
    if (!res.headersSent && handleDateRangeError(res, error)) return;
    logger.error('Failed to export client statement', error);
    if (!res.headersSent) {
      res.status(500).json({ error: 'Failed to export client statement' });
    }
  }
});

// Create a new client
router.post('/', async (req, res) => {
  const { name, company_name, gst_number, phone, address, notes } = req.body;
  try {
    const trimmedName = (name || '').trim();
    const trimmedCompanyName = (company_name || '').trim();
    const trimmedGst = (gst_number || '').trim().toUpperCase();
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
    if (trimmedGst) {
      const duplicateGst = possibleMatches.find(client =>
        client.gst_number && sameText(client.gst_number, trimmedGst)
      );
      if (duplicateGst) {
        return res.status(409).json({ error: `A client with GST number "${trimmedGst}" already exists (${duplicateGst.name})` });
      }
    }

    const newClient = await prisma.client.create({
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
    logger.info(`Client created: "${newClient.name}" (ID: ${newClient.id}) by user ${req.user.email}`);
    await recordAuditLog({
      req,
      action: 'CREATE',
      entityType: 'CLIENT',
      entityId: newClient.id,
      summary: `Added client "${newClient.name}"${newClient.gst_number ? ` (GSTIN: ${newClient.gst_number})` : ''}`,
    });
    res.status(201).json(newClient);
  } catch (error) {
    if (error?.code === 'P2002') {
      return res.status(409).json({ error: 'A client with this GST number already exists' });
    }
    logger.error('Failed to create client', error);
    res.status(500).json({ error: 'Failed to create client' });
  }
});

// Update a client
router.put('/:id', async (req, res) => {
  const { id } = req.params;
  const { name, company_name, gst_number, phone, address, notes } = req.body;
  try {
    const client = await prisma.client.findFirst({
      where: { id, company_id: req.user.company_id, is_active: true }
    });
    if (!client) {
      return res.status(404).json({ error: 'Client not found' });
    }

    const trimmedName = (name || '').trim();
    const trimmedCompanyName = (company_name || '').trim();
    const trimmedGst = (gst_number || '').trim().toUpperCase();
    if (!trimmedName) {
      return res.status(400).json({ error: 'Client name is required' });
    }

    // Name and phone are identity/contact fields — only the owner can
    // change them. Accountants can still update company name, GST, address, notes.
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
    if (trimmedGst) {
      const duplicateGst = possibleMatches.find(existing =>
        existing.gst_number && sameText(existing.gst_number, trimmedGst)
      );
      if (duplicateGst) {
        return res.status(409).json({ error: `A client with GST number "${trimmedGst}" already exists (${duplicateGst.name})` });
      }
    }

    const updatedClient = await prisma.client.update({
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
    logger.info(`Client updated: "${updatedClient.name}" (ID: ${updatedClient.id}) by user ${req.user.email}`);
    const clientDiff = computeDiff(client, updatedClient, CLIENT_AUDIT_FIELDS);
    await recordAuditLog({
      req,
      action: 'UPDATE',
      entityType: 'CLIENT',
      entityId: id,
      summary: `Updated client "${updatedClient.name}"`,
      changes: clientDiff,
    });
    res.json(updatedClient);
  } catch (error) {
    if (error?.code === 'P2002') {
      return res.status(409).json({ error: 'A client with this GST number already exists' });
    }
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
            reference_type: { in: ['Payment', 'CustomerPayment', 'ClientRefund'] },
            reference_id: { in: payments.map(p => p.id) }
          },
          data: { is_active: false }
        });
      }
    });
    logger.info(`Client soft-deleted: "${client.name}" (ID: ${id}) by user ${req.user.email}`);
    await recordAuditLog({
      req,
      action: 'DELETE',
      entityType: 'CLIENT',
      entityId: id,
      summary: `Deleted client "${client.name}"`,
    });
    res.json({ message: 'Client removed' });
  } catch (error) {
    logger.error('Failed to remove client', error);
    res.status(500).json({ error: 'Failed to remove client' });
  }
});

module.exports = router;
