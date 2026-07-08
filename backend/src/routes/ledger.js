const express = require('express');
const { format } = require('date-fns');
const prisma = require('../db');
const { auth } = require('../middleware/auth');
const { buildDateRange, applyDateFilter } = require('../utils/dateFilter');
const { generateLedgerStatement } = require('../services/statementService');
const { buildExportFilename } = require('../utils/exportFilename');
const logger = require('../utils/logger');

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

// Export ledger entries as an Excel file
router.get('/export', async (req, res) => {
  const { period = 'all', start, end, tz } = req.query;
  try {
    const { startDate, endDate } = period === 'custom'
      ? buildDateRange('custom', start, end)
      : buildDateRange(period);

    const query = { where: { company_id: req.user.company_id, is_active: true } };
    const filteredQuery = applyDateFilter(query, startDate, endDate, 'transaction_date');

    const entries = await prisma.ledgerEntry.findMany({
      ...filteredQuery,
      orderBy: { transaction_date: 'asc' } // chronological for statement
    });

    // Running Position should carry forward from every prior transaction,
    // not restart at 0 just because the export is scoped to a period.
    let openingBalance = 0;
    if (startDate) {
      const [priorIncome, priorOutgoing] = await Promise.all([
        prisma.ledgerEntry.aggregate({
          where: { company_id: req.user.company_id, is_active: true, transaction_type: 'INCOME', transaction_date: { lt: startDate } },
          _sum: { amount: true }
        }),
        prisma.ledgerEntry.aggregate({
          where: { company_id: req.user.company_id, is_active: true, transaction_type: 'OUTGOING', transaction_date: { lt: startDate } },
          _sum: { amount: true }
        })
      ]);
      openingBalance = (priorIncome._sum.amount || 0) - (priorOutgoing._sum.amount || 0);
    }

    let moneyIn = 0;
    let moneyOut = 0;
    entries.forEach(entry => {
      if (entry.transaction_type === 'INCOME') moneyIn += entry.amount;
      else if (entry.transaction_type === 'OUTGOING') moneyOut += entry.amount;
    });

    const summary = {
      moneyIn,
      moneyOut,
      openingBalance,
      closingBalance: openingBalance + moneyIn - moneyOut,
      count: entries.length
    };

    const company = await prisma.company.findUnique({
      where: { id: req.user.company_id }
    });

    let periodLabel = 'All Time';
    if (period !== 'all') {
      const fmt = (d) => format(d, 'dd MMM yyyy');
      periodLabel = `${startDate ? fmt(startDate) : 'Beginning'} to ${endDate ? fmt(endDate) : 'Today'}`;
    }

    const workbook = generateLedgerStatement({
      company,
      entries,
      summary,
      periodLabel,
      timezone: tz
    });

    const filename = buildExportFilename(company.name, 'Ledger Report');

    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    await workbook.xlsx.write(res);
    res.end();

    logger.info(`Ledger exported by user ${req.user.email}`);
  } catch (error) {
    logger.error('Failed to export ledger statement', error);
    if (!res.headersSent) {
      res.status(500).json({ error: 'Failed to export ledger statement' });
    }
  }
});

module.exports = router;
