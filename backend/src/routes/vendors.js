const express = require('express');
const prisma = require('../db');
const { auth } = require('../middleware/auth');
const { buildDateRange } = require('../utils/dateFilter');
const { requireOwner, sameOptionalText, sameText } = require('../utils/recordGuards');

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
    const paymentCondition = (startDate || endDate) ? { payment_date: dateFilter } : undefined;

    const vendor = await prisma.vendor.findFirst({
      where: { id, company_id: req.user.company_id, is_active: true },
      include: {
        purchases: {
          where: purchaseCondition,
          orderBy: { date: 'desc' },
          include: {
            payments: {
              where: paymentCondition,
              orderBy: { payment_date: 'desc' }
            }
          }
        }
      }
    });

    if (!vendor) return res.status(404).json({ error: 'Vendor not found' });

    let total_purchased_amount = 0;
    let total_paid_amount = 0;
    let total_pending = 0;

    vendor.purchases.forEach(purchase => {
      total_purchased_amount += purchase.total_amount;
      total_paid_amount += purchase.paid_amount;
      total_pending += purchase.pending_amount;
    });

    res.json({
      ...vendor,
      total_purchased_amount,
      total_paid_amount,
      total_pending
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Failed to fetch vendor details' });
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
    });
    res.json({ message: 'Vendor removed' });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Failed to remove vendor' });
  }
});

module.exports = router;
