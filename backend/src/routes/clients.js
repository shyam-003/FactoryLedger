const express = require('express');
const prisma = require('../db');
const { auth } = require('../middleware/auth');
const { buildDateRange } = require('../utils/dateFilter');

const router = express.Router();
router.use(auth);

// Get all clients
router.get('/', async (req, res) => {
  try {
    const clients = await prisma.client.findMany({
      where: { company_id: req.user.company_id },
      orderBy: { created_at: 'desc' },
      include: {
        sales: {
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
    console.error(error);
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
    
    const saleCondition = (startDate || endDate) ? { date: dateFilter } : undefined;
    const paymentCondition = (startDate || endDate) ? { payment_date: dateFilter } : undefined;

    const client = await prisma.client.findFirst({
      where: { id, company_id: req.user.company_id },
      include: {
        sales: {
          where: saleCondition,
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

    if (!client) {
      return res.status(404).json({ error: 'Client not found' });
    }

    // Compute totals
    let total_work_value = 0;
    let total_received = 0;
    let total_pending = 0;

    client.sales.forEach(sale => {
      total_work_value += sale.total_amount;
      total_received += sale.received_amount;
      total_pending += sale.pending_amount;
    });

    res.json({
      ...client,
      total_work_value,
      total_received,
      total_pending
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Failed to fetch client details' });
  }
});

// Create a new client
router.post('/', async (req, res) => {
  const { name, company_name, phone, address, notes } = req.body;
  try {
    const newClient = await prisma.client.create({
      data: {
        company_id: req.user.company_id,
        name,
        company_name,
        phone,
        address,
        notes
      }
    });
    res.status(201).json(newClient);
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Failed to create client' });
  }
});

// Update a client
router.put('/:id', async (req, res) => {
  const { id } = req.params;
  const { name, company_name, phone, address, notes } = req.body;
  try {
    const client = await prisma.client.findFirst({
      where: { id, company_id: req.user.company_id }
    });
    if (!client) {
      return res.status(404).json({ error: 'Client not found' });
    }

    const updatedClient = await prisma.client.update({
      where: { id },
      data: { name, company_name, phone, address, notes }
    });
    res.json(updatedClient);
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Failed to update client' });
  }
});

module.exports = router;
