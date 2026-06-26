const express = require('express');
const prisma = require('../db');
const { auth } = require('../middleware/auth');
const { buildDateRange } = require('../utils/dateFilter');
const { requireOwner, sameOptionalText, sameText } = require('../utils/recordGuards');
const logger = require('../utils/logger');

const router = express.Router();
router.use(auth);

// Get all clients
router.get('/', async (req, res) => {
  try {
    const clients = await prisma.client.findMany({
      where: { company_id: req.user.company_id, is_active: true },
      orderBy: { created_at: 'desc' },
      include: {
        sales: {
          where: { is_active: true },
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
    const dateFilter = {};
    if (startDate) dateFilter.gte = startDate;
    if (endDate) dateFilter.lte = endDate;
    
    const saleCondition = { is_active: true, ...((startDate || endDate) ? { date: dateFilter } : {}) };
    const paymentCondition = (startDate || endDate) ? { payment_date: dateFilter } : undefined;

    const client = await prisma.client.findFirst({
      where: { id, company_id: req.user.company_id, is_active: true },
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
    logger.error('Failed to fetch client details', error);
    res.status(500).json({ error: 'Failed to fetch client details' });
  }
});

// Create a new client
router.post('/', async (req, res) => {
  const { name, company_name, phone, address, notes } = req.body;
  try {
    const trimmedName = (name || '').trim();
    const trimmedCompanyName = (company_name || '').trim();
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

    const newClient = await prisma.client.create({
      data: {
        company_id: req.user.company_id,
        name: trimmedName,
        company_name: trimmedCompanyName || null,
        phone,
        address,
        notes
      }
    });
    logger.info(`Client created: "${newClient.name}" (ID: ${newClient.id}) by user ${req.user.email}`);
    res.status(201).json(newClient);
  } catch (error) {
    logger.error('Failed to create client', error);
    res.status(500).json({ error: 'Failed to create client' });
  }
});

// Update a client
router.put('/:id', async (req, res) => {
  const { id } = req.params;
  const { name, company_name, phone, address, notes } = req.body;
  try {
    const client = await prisma.client.findFirst({
      where: { id, company_id: req.user.company_id, is_active: true }
    });
    if (!client) {
      return res.status(404).json({ error: 'Client not found' });
    }

    const trimmedName = (name || '').trim();
    const trimmedCompanyName = (company_name || '').trim();
    if (!trimmedName) {
      return res.status(400).json({ error: 'Client name is required' });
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

    const updatedClient = await prisma.client.update({
      where: { id },
      data: { name: trimmedName, company_name: trimmedCompanyName || null, phone, address, notes }
    });
    logger.info(`Client updated: "${updatedClient.name}" (ID: ${updatedClient.id}) by user ${req.user.email}`);
    res.json(updatedClient);
  } catch (error) {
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
    });
    logger.info(`Client soft-deleted: "${client.name}" (ID: ${id}) by user ${req.user.email}`);
    res.json({ message: 'Client removed' });
  } catch (error) {
    logger.error('Failed to remove client', error);
    res.status(500).json({ error: 'Failed to remove client' });
  }
});

module.exports = router;
