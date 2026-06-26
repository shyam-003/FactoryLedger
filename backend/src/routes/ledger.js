const express = require('express');
const prisma = require('../db');
const { auth } = require('../middleware/auth');
const { buildDateRange, applyDateFilter } = require('../utils/dateFilter');

const router = express.Router();
router.use(auth);

// Get ledger entries
router.get('/', async (req, res) => {
  try {
    const { start, end } = req.query;
    // console.log('[BACKEND] GET /ledger called with query params:', req.query);

    const { startDate, endDate } = buildDateRange('custom', start, end);
    // console.log('[BACKEND] Computed date filters for ledger:', { startDate, endDate });

    const query = { where: { company_id: req.user.company_id, is_active: true } };
    const filteredQuery = applyDateFilter(query, startDate, endDate, 'transaction_date');
    // console.log('[BACKEND] Prisma query for ledger:', JSON.stringify(filteredQuery, null, 2));

    const entries = await prisma.ledgerEntry.findMany({
      ...filteredQuery,
      orderBy: { transaction_date: 'desc' }
    });
    // console.log(`[BACKEND] Found ${entries.length} ledger entries in database for company:`, req.user.company_id);

    let moneyIn = 0;
    let moneyOut = 0;

    entries.forEach(entry => {
      if (entry.transaction_type === 'INCOME') moneyIn += entry.amount;
      else if (entry.transaction_type === 'OUTGOING') moneyOut += entry.amount;
    });

    const summary = {
      moneyIn,
      moneyOut,
      netPosition: moneyIn - moneyOut,
      count: entries.length
    };

    // console.log('[BACKEND] Calculated ledger summary:', summary);

    res.json({ entries, summary });
  } catch (error) {
    console.error('[BACKEND] Error in GET /ledger:', error);
    res.status(500).json({ error: 'Failed to fetch ledger entries' });
  }
});

module.exports = router;
