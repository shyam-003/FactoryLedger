const express = require('express');
const prisma = require('../db');
const { auth } = require('../middleware/auth');

const router = express.Router();
router.use(auth);

// Get all vendors
router.get('/', async (req, res) => {
  try {
    const vendors = await prisma.vendor.findMany({
      where: { company_id: req.user.company_id },
      orderBy: { created_at: 'desc' },
      include: {
        purchases: {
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
    const vendor = await prisma.vendor.findFirst({
      where: { id, company_id: req.user.company_id },
      include: {
        purchases: {
          orderBy: { date: 'desc' },
          include: {
            payments: {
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
    const newVendor = await prisma.vendor.create({
      data: {
        company_id: req.user.company_id,
        name,
        company_name,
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

module.exports = router;
