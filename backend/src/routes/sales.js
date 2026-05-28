const express = require('express');
const prisma = require('../db');
const { auth } = require('../middleware/auth');

const router = express.Router();
router.use(auth);

// Get all sales
router.get('/', async (req, res) => {
  try {
    const sales = await prisma.sale.findMany({
      where: { company_id: req.user.company_id },
      orderBy: { date: 'desc' },
      include: {
        client: {
          select: { name: true, company_name: true }
        }
      }
    });
    res.json(sales);
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Failed to fetch sales' });
  }
});

// Create a new sale
router.post('/', async (req, res) => {
  const { client_id, work_description, total_amount, received_amount, payment_method, date, notes } = req.body;
  
  const parsedTotal = parseFloat(total_amount);
  const parsedReceived = parseFloat(received_amount || 0);
  const pending_amount = parsedTotal - parsedReceived;
  
  let status = 'PENDING';
  if (pending_amount <= 0) status = 'PAID';
  else if (parsedReceived > 0) status = 'PARTIAL';

  try {
    // Verify client belongs to this company
    const client = await prisma.client.findFirst({
      where: { id: client_id, company_id: req.user.company_id }
    });
    if (!client) {
      return res.status(404).json({ error: 'Client not found for this company' });
    }

    // We use a transaction to create the sale and initial payment if applicable
    const result = await prisma.$transaction(async (tx) => {
      const newSale = await tx.sale.create({
        data: {
          company_id: req.user.company_id,
          client_id,
          work_description,
          total_amount: parsedTotal,
          received_amount: parsedReceived,
          pending_amount,
          payment_method,
          status,
          date: date ? new Date(date) : undefined,
          notes
        }
      });

      if (parsedReceived > 0) {
        await tx.payment.create({
          data: {
            sale_id: newSale.id,
            amount: parsedReceived,
            payment_method,
            payment_date: date ? new Date(date) : undefined,
            notes: 'Initial payment upon creating sale'
          }
        });
      }
      
      return newSale;
    });

    res.status(201).json(result);
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Failed to create sale' });
  }
});

// Add a payment to an existing sale
router.post('/:id/payments', async (req, res) => {
  const { id } = req.params;
  const { amount, payment_method, payment_date, notes } = req.body;
  
  const parsedAmount = parseFloat(amount);

  try {
    const result = await prisma.$transaction(async (tx) => {
      // Find sale and ensure it belongs to the user's company
      const sale = await tx.sale.findFirst({
        where: { id, company_id: req.user.company_id }
      });
      if (!sale) throw new Error('Sale not found');

      const newReceived = sale.received_amount + parsedAmount;
      const newPending = sale.total_amount - newReceived;
      
      let newStatus = 'PENDING';
      if (newPending <= 0) newStatus = 'PAID';
      else if (newReceived > 0) newStatus = 'PARTIAL';

      const updatedSale = await tx.sale.update({
        where: { id },
        data: {
          received_amount: newReceived,
          pending_amount: newPending,
          status: newStatus
        }
      });

      const newPayment = await tx.payment.create({
        data: {
          sale_id: id,
          amount: parsedAmount,
          payment_method,
          payment_date: payment_date ? new Date(payment_date) : undefined,
          notes
        }
      });

      return { updatedSale, newPayment };
    });

    res.status(201).json(result);
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: error.message || 'Failed to add payment' });
  }
});

module.exports = router;
