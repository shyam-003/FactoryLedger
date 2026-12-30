const express = require('express');
const prisma = require('../db');
const { auth } = require('../middleware/auth');
const { buildDateRange, handleDateRangeError } = require('../utils/dateFilter');
const { getDashboardStats } = require('../services/dashboardService');

const router = express.Router();
router.use(auth);

router.get('/', async (req, res) => {
  try {
    const { start, end } = req.query;
    const { startDate, endDate } = buildDateRange('custom', start, end);

    const stats = await getDashboardStats(prisma, {
      companyId: req.user.company_id,
      role: req.user.role,
      startDate,
      endDate
    });

    res.json(stats);
  } catch (error) {
    if (handleDateRangeError(res, error)) return;
    console.error(error);
    res.status(500).json({ error: 'Failed to fetch dashboard stats' });
  }
});

module.exports = router;
