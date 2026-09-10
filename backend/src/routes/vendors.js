const express = require('express');
const { format } = require('date-fns');
const prisma = require('../db');
const { auth } = require('../middleware/auth');
const { buildDateRange } = require('../utils/dateFilter');
const { requireOwner, sameOptionalText, sameText } = require('../utils/recordGuards');
const { generateVendorStatement } = require('../services/statementService');
const { buildExportFilename } = require('../utils/exportFilename');
const { buildPeriodLabel } = require('../utils/exportDates');
const logger = require('../utils/logger');

const router = express.Router();
router.use(auth);

// Get all vendors
router.get('/', async (req, res) => {
  try {
    const vendors = await prisma.vendor.findMany({
      where: { company_id: req.user.company_id, is_active: true },
      orderBy: { created_at: 'desc' },
      include: {
        purchases: {
          where: { is_active: true },
          select: {
            total_amount: true,
            paid_amount: true,
            pending_amount: true
          }
        }
      }
    });

    const enhancedVendors = vendors.map(vendor => {
      let total_purchased_amount = 0;
      let total_paid_amount = 0;
      let total_pending = 0;

      vendor.purchases.forEach(purchase => {
        total_purchased_amount += purchase.total_amount;
        total_paid_amount += purchase.paid_amount;
        total_pending += purchase.pending_amount;
      });

      const { purchases, ...vendorData } = vendor;
      
      return {
        ...vendorData,
        total_purchased_amount,
        total_paid_amount,
        total_pending
      };
    });

    res.json(enhancedVendors);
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
        include: { payment: true, purchase: { select: { description: true } } }
      }),
      prisma.vendorPayment.findMany({
        where: {
          vendor_id: id,
          ...((startDate || endDate) ? { payment_date: dateFilter } : {})
        },
        orderBy: { payment_date: 'desc' },
        include: { purchase: { select: { description: true } } }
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
        purchase_ref: a.purchase.description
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
          purchase_ref: p.purchase?.description || '—'
        }))
    ].sort((a, b) => new Date(b.payment_date) - new Date(a.payment_date));

    let total_purchased_amount = 0;
    let total_paid_amount = 0;
    let total_pending = 0;

    const purchases = vendor.purchases.map(purchase => {
      total_purchased_amount += purchase.total_amount;
      total_paid_amount += purchase.paid_amount;
      total_pending += purchase.pending_amount;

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

    res.json({
      ...vendor,
      purchases,
      payment_history,
      total_purchased_amount,
      total_paid_amount,
      total_pending
    });
  } catch (error) {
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
  year: 'This Year'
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
        include: { payment: true }
      }),
      prisma.vendorPayment.findMany({
        where: paymentCondition,
        orderBy: { payment_date: 'asc' }
      })
    ]);

    // Map purchases into the invoice shape the statement builder expects
    const purchasesForStatement = purchases.map(purchase => ({
      id: purchase.id,
      work_description: purchase.description,
      total_amount: purchase.total_amount,
      status: purchase.status,
      date: purchase.date,
      notes: purchase.notes
    }));

    // One statement row per payment. A payment can be allocated across
    // several bills, so its slices are summed back into the full payment
    // amount and every settled bill is referenced on the row.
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
      entry.sale_ids.push(a.purchase_id);
    }

    // Payments that predate the allocation model and have no allocation rows
    for (const p of legacyPayments) {
      if (paymentsById.has(p.id)) continue;
      paymentsById.set(p.id, {
        id: p.id,
        sale_ids: p.purchase_id ? [p.purchase_id] : [],
        amount: p.amount,
        payment_method: p.payment_method,
        payment_date: p.payment_date,
        reference_number: p.reference_number,
        notes: p.notes
      });
    }

    const payments = Array.from(paymentsById.values());

    // Opening balance: this vendor's outstanding as of just before the period.
    let openingBalance = 0;
    if (startDate) {
      const [priorBills, priorAllocations] = await Promise.all([
        prisma.purchase.aggregate({
          where: { vendor_id: id, company_id: req.user.company_id, is_active: true, date: { lt: startDate } },
          _sum: { total_amount: true }
        }),
        prisma.vendorPaymentAllocation.aggregate({
          where: {
            purchase: { vendor_id: id, company_id: req.user.company_id, is_active: true },
            payment: { payment_date: { lt: startDate } }
          },
          _sum: { allocated_amount: true }
        })
      ]);
      openingBalance = (priorBills._sum.total_amount || 0) - (priorAllocations._sum.allocated_amount || 0);
    }

    const company = await prisma.company.findUnique({
      where: { id: req.user.company_id }
    });

    const periodLabel = buildPeriodLabel(period, startDate, endDate, tz);

    const workbook = generateVendorStatement({
      company,
      client: vendor,
      invoices: purchasesForStatement,
      payments,
      openingBalance,
      periodLabel,
      timezone: tz
    });

    const filename = buildExportFilename(company.name, vendor.name);

    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    await workbook.xlsx.write(res);
    res.end();

    logger.info(`Statement exported for vendor "${vendor.name}" (${period}) by user ${req.user.email}`);
  } catch (error) {
    logger.error('Failed to export vendor statement', error);
    if (!res.headersSent) {
      res.status(500).json({ error: 'Failed to export vendor statement' });
    }
  }
});

// Create a new vendor
router.post('/', async (req, res) => {
  const { name, company_name, phone, address, notes } = req.body;
  try {
    const trimmedName = (name || '').trim();
    const trimmedCompanyName = (company_name || '').trim();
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

    const newVendor = await prisma.vendor.create({
      data: {
        company_id: req.user.company_id,
        name: trimmedName,
        company_name: trimmedCompanyName || null,
        phone,
        address,
        notes
      }
    });
    res.status(201).json(newVendor);
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Failed to create vendor' });
  }
});

router.put('/:id', async (req, res) => {
  const { id } = req.params;
  const { name, company_name, phone, address, notes } = req.body;
  try {
    const vendor = await prisma.vendor.findFirst({
      where: { id, company_id: req.user.company_id, is_active: true }
    });
    if (!vendor) return res.status(404).json({ error: 'Vendor not found' });

    const trimmedName = (name || '').trim();
    const trimmedCompanyName = (company_name || '').trim();
    if (!trimmedName) {
      return res.status(400).json({ error: 'Vendor name is required' });
    }

    // Name and phone are identity/contact fields — only the owner can
    // change them. Accountants can still update company name, address, notes.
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

    const updatedVendor = await prisma.vendor.update({
      where: { id },
      data: { name: trimmedName, company_name: trimmedCompanyName || null, phone, address, notes }
    });
    res.json(updatedVendor);
  } catch (error) {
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
          where: { company_id: req.user.company_id, reference_type: 'VendorPayment', reference_id: { in: payments.map(p => p.id) } },
          data: { is_active: false }
        });
      }
    });
    res.json({ message: 'Vendor removed' });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Failed to remove vendor' });
  }
});

module.exports = router;
