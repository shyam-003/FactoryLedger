const express = require('express');
const prisma = require('../db');
const { auth } = require('../middleware/auth');

const router = express.Router();
router.use(auth);

// Get all purchases
router.get('/', async (req, res) => {
  try {
    const purchases = await prisma.purchase.findMany({
      where: { company_id: req.user.company_id },
      orderBy: { date: 'desc' },
      include: {
        vendor: {
          select: { name: true, company_name: true }
        }
      }
    });
    res.json(purchases);
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Failed to fetch purchases' });
  }
});

// Create a new purchase
router.post('/', async (req, res) => {
  const { vendor_id, category, description, total_amount, paid_amount, payment_method, date, notes } = req.body;
  
  const parsedTotal = parseFloat(total_amount);
  const parsedPaid = parseFloat(paid_amount || 0);
  const pending_amount = parsedTotal - parsedPaid;
  
  let status = 'PENDING';
  if (pending_amount <= 0) status = 'PAID';
  else if (parsedPaid > 0) status = 'PARTIAL';

  try {
    // Verify vendor belongs to this company
    const vendor = await prisma.vendor.findFirst({
      where: { id: vendor_id, company_id: req.user.company_id }
    });
    if (!vendor) {
      return res.status(404).json({ error: 'Vendor not found for this company' });
    }

    const result = await prisma.$transaction(async (tx) => {
      const newPurchase = await tx.purchase.create({
        data: {
          company_id: req.user.company_id,
          vendor_id,
          category,
          description,
          total_amount: parsedTotal,
          paid_amount: parsedPaid,
          pending_amount,
          payment_method,
          status,
          date: date ? new Date(date) : undefined,
          notes
        }
      });

      if (parsedPaid > 0) {
        await tx.vendorPayment.create({
          data: {
            purchase_id: newPurchase.id,
            amount: parsedPaid,
            payment_method,
            payment_date: date ? new Date(date) : undefined,
            notes: 'Initial payment upon creating purchase'
          }
        });
      }
      
      return newPurchase;
    });

    res.status(201).json(result);
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Failed to create purchase' });
  }
});

// Add a payment to an existing purchase
router.post('/:id/payments', async (req, res) => {
  const { id } = req.params;
  const { amount, payment_method, payment_date, notes } = req.body;
  
  const parsedAmount = parseFloat(amount);

  try {
    const result = await prisma.$transaction(async (tx) => {
      // Find purchase and ensure it belongs to the user's company
      const purchase = await tx.purchase.findFirst({
        where: { id, company_id: req.user.company_id }
      });
      if (!purchase) throw new Error('Purchase not found');

      const newPaid = purchase.paid_amount + parsedAmount;
      const newPending = purchase.total_amount - newPaid;
      
      let newStatus = 'PENDING';
      if (newPending <= 0) newStatus = 'PAID';
      else if (newPaid > 0) newStatus = 'PARTIAL';

      const updatedPurchase = await tx.purchase.update({
        where: { id },
        data: {
          paid_amount: newPaid,
          pending_amount: newPending,
          status: newStatus
        }
      });

      const newPayment = await tx.vendorPayment.create({
        data: {
          purchase_id: id,
          amount: parsedAmount,
          payment_method,
          payment_date: payment_date ? new Date(payment_date) : undefined,
          notes
        }
      });

      return { updatedPurchase, newPayment };
    });

    res.status(201).json(result);
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: error.message || 'Failed to record vendor payment' });
  }
});

module.exports = router;
