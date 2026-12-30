const express = require('express');
const prisma = require('../db');
const { auth } = require('../middleware/auth');
const { buildDateRange, handleDateRangeError } = require('../utils/dateFilter');
const { parseOptionalPagination } = require('../utils/pagination');
const { getUnifiedDaybookEntries, paginateDaybookResult } = require('../services/ledgerService');
const { generateLedgerStatement } = require('../services/statementService');
const { buildReportFilename } = require('../utils/exportFilename');
const { buildPeriodLabel } = require('../utils/exportDates');
const logger = require('../utils/logger');

const router = express.Router();
router.use(auth);

// Get unified master daybook / ledger entries. Supply page or pageSize to opt into pagination.
router.get('/', async (req, res) => {
  const { pagination, error } = parseOptionalPagination(req.query, { defaultPageSize: 50, maxPageSize: 200 });
  if (error) return res.status(400).json({ error });

  try {
    const { start, end, type, search } = req.query;
    const { startDate, endDate } = buildDateRange('custom', start, end);

    const data = await getUnifiedDaybookEntries(prisma, {
      company_id: req.user.company_id,
      startDate,
      endDate
    });

    res.json(paginateDaybookResult(data, { type, search, pagination }));
  } catch (error) {
    if (handleDateRangeError(res, error)) return;
    console.error('[BACKEND] Error in GET /ledger:', error);
    res.status(500).json({ error: 'Failed to fetch ledger entries' });
  }
});

// Export master daybook / ledger entries as an Excel file
router.get('/export', async (req, res) => {
  const { period = 'all', start, end, tz } = req.query;
  try {
    const { startDate, endDate } = period === 'custom'
      ? buildDateRange('custom', start, end)
      : buildDateRange(period);

    const { entries, summary } = await getUnifiedDaybookEntries(prisma, {
      company_id: req.user.company_id,
      startDate,
      endDate
    });

    const company = await prisma.company.findUnique({
      where: { id: req.user.company_id }
    });

    const periodLabel = buildPeriodLabel(period, startDate, endDate);

    const workbook = generateLedgerStatement({
      company,
      entries,
      summary,
      periodLabel,
      timezone: tz,
      columns: req.query.columns,
      headerFields: req.query.header_fields
    });

    const filename = buildReportFilename({
      reportName: 'Master-Ledger',
      startDate,
      endDate,
      fallbackDates: entries.map((e) => e.date),
    });

    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    await workbook.xlsx.write(res);
    res.end();

    logger.info(`Master Ledger exported by user ${req.user.email}`);
  } catch (error) {
    if (!res.headersSent && handleDateRangeError(res, error)) return;
    logger.error('Failed to export ledger statement', error);
    if (!res.headersSent) {
      res.status(500).json({ error: 'Failed to export ledger statement' });
    }
  }
});

module.exports = router;
