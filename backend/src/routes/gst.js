const express = require('express');
const prisma = require('../db');
const { auth } = require('../middleware/auth');
const { buildDateRange, applyDateFilter } = require('../utils/dateFilter');
const { buildReportFilename } = require('../utils/exportFilename');
const { buildGstSummary } = require('../services/gstService');
const { buildGstWorkbook } = require('../services/gstExportService');
const logger = require('../utils/logger');

const router = express.Router();
router.use(auth);

function resolveGstPeriod(query) {
  const { month, filterType, startDate, endDate, start, end } = query;

  // Dedicated YYYY-MM month selector (e.g. "2026-11")
  if (typeof month === 'string' && /^\d{4}-\d{2}$/.test(month.trim())) {
    const [year, mon] = month.trim().split('-').map(Number);
    if (mon >= 1 && mon <= 12) {
      const rangeStart = new Date(year, mon - 1, 1, 0, 0, 0, 0);
      const rangeEnd = new Date(year, mon, 0, 23, 59, 59, 999);
      return {
        startDate: rangeStart,
        endDate: rangeEnd,
        periodMeta: {
          mode: 'month',
          month: month.trim(),
          startDate: rangeStart.toISOString(),
          endDate: rangeEnd.toISOString(),
        },
      };
    }
  }

  if (filterType === 'prev_month') {
    const now = new Date();
    const rangeStart = new Date(now.getFullYear(), now.getMonth() - 1, 1, 0, 0, 0, 0);
    const rangeEnd = new Date(now.getFullYear(), now.getMonth(), 0, 23, 59, 59, 999);
    return {
      startDate: rangeStart,
      endDate: rangeEnd,
      periodMeta: {
        mode: 'prev_month',
        startDate: rangeStart.toISOString(),
        endDate: rangeEnd.toISOString(),
      },
    };
  }

  const effectiveStart = startDate || start;
  const effectiveEnd = endDate || end;
  const effectiveType = filterType || (!effectiveStart && !effectiveEnd ? 'month' : undefined);
  const { startDate: rangeStart, endDate: rangeEnd } = buildDateRange(
    effectiveType,
    effectiveStart,
    effectiveEnd
  );

  return {
    startDate: rangeStart,
    endDate: rangeEnd,
    periodMeta: {
      mode: effectiveType || 'custom',
      startDate: rangeStart ? rangeStart.toISOString() : null,
      endDate: rangeEnd ? rangeEnd.toISOString() : null,
    },
  };
}

async function loadGstSummaryForCompany(companyId, query) {
  const { startDate, endDate, periodMeta } = resolveGstPeriod(query);

  const salesQuery = applyDateFilter(
    {
      where: {
        company_id: companyId,
        is_active: true,
      },
      orderBy: [{ date: 'desc' }, { created_at: 'desc' }],
      select: {
        id: true,
        client_id: true,
        document_type: true,
        invoice_number: true,
        work_description: true,
        date: true,
        taxable_amount: true,
        cgst_rate: true,
        cgst_amount: true,
        sgst_rate: true,
        sgst_amount: true,
        igst_rate: true,
        igst_amount: true,
        transport_amount: true,
        round_off: true,
        total_amount: true,
        client: {
          select: {
            id: true,
            name: true,
            company_name: true,
            gst_number: true,
          },
        },
      },
    },
    startDate,
    endDate,
    'date'
  );

  const purchasesQuery = applyDateFilter(
    {
      where: {
        company_id: companyId,
        is_active: true,
      },
      orderBy: [{ date: 'desc' }, { created_at: 'desc' }],
      select: {
        id: true,
        vendor_id: true,
        document_type: true,
        invoice_number: true,
        category: true,
        description: true,
        date: true,
        taxable_amount: true,
        cgst_rate: true,
        cgst_amount: true,
        sgst_rate: true,
        sgst_amount: true,
        igst_rate: true,
        igst_amount: true,
        transport_amount: true,
        round_off: true,
        total_amount: true,
        vendor: {
          select: {
            id: true,
            name: true,
            company_name: true,
            gst_number: true,
          },
        },
      },
    },
    startDate,
    endDate,
    'date'
  );

  const [company, sales, purchases] = await Promise.all([
    prisma.company.findUnique({
      where: { id: companyId },
      select: { name: true, gst_number: true, state: true },
    }),
    prisma.sale.findMany(salesQuery),
    prisma.purchase.findMany(purchasesQuery),
  ]);

  return buildGstSummary({
    sales,
    purchases,
    company,
    period: periodMeta,
  });
}

// GET /api/gst/summary — JSON summary, slabs, registers, and pre-filing warnings
router.get('/summary', async (req, res) => {
  try {
    const summary = await loadGstSummaryForCompany(req.user.company_id, req.query);
    res.json(summary);
  } catch (error) {
    logger.error('Failed to compute GST summary', error);
    res.status(500).json({ error: 'Failed to load GST summary.' });
  }
});

// GET /api/gst/export — 5-sheet CA-ready Excel (.xlsx) workbook
router.get('/export', async (req, res) => {
  try {
    const summary = await loadGstSummaryForCompany(req.user.company_id, req.query);
    const timeZone = typeof req.query.tz === 'string' ? req.query.tz : null;
    const workbook = await buildGstWorkbook(summary, { timeZone });

    const filename = buildReportFilename({
      reportName: 'GST-Report',
      month: summary.period?.month || null,
      startDate: summary.period?.startDate || null,
      endDate: summary.period?.endDate || null,
    });

    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.setHeader('Access-Control-Expose-Headers', 'Content-Disposition');

    await workbook.xlsx.write(res);
    res.end();
  } catch (error) {
    logger.error('Failed to export GST Excel report', error);
    if (!res.headersSent) {
      res.status(500).json({ error: 'Failed to export GST Excel report.' });
    }
  }
});

module.exports = router;
