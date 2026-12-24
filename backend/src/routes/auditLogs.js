const express = require('express');
const prisma = require('../db');
const { auth, isOwner } = require('../middleware/auth');
const { buildDateRange, applyDateFilter, handleDateRangeError } = require('../utils/dateFilter');
const logger = require('../utils/logger');

const router = express.Router();
router.use(auth, isOwner);

// Owner-only paginated, filterable activity log
router.get('/', async (req, res) => {
  try {
    const {
      userId,
      entityType,
      action,
      search,
      filterType,
      startDate,
      endDate,
      start,
      end,
    } = req.query;

    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 30));
    const skip = (page - 1) * limit;

    const effectiveStart = startDate || start;
    const effectiveEnd = endDate || end;
    const effectiveFilterType = filterType || (!effectiveStart && !effectiveEnd ? 'all' : undefined);
    const { startDate: rangeStart, endDate: rangeEnd } = buildDateRange(
      effectiveFilterType,
      effectiveStart,
      effectiveEnd
    );

    const where = { company_id: req.user.company_id };

    if (userId && userId !== 'ALL') {
      where.user_id = String(userId);
    }
    if (entityType && entityType !== 'ALL') {
      where.entity_type = String(entityType).toUpperCase();
    }
    if (action && action !== 'ALL') {
      where.action = String(action).toUpperCase();
    }
    if (typeof search === 'string' && search.trim()) {
      const q = search.trim();
      where.OR = [
        { summary: { contains: q, mode: 'insensitive' } },
        { user_name: { contains: q, mode: 'insensitive' } },
        { user_email: { contains: q, mode: 'insensitive' } },
      ];
    }

    const queryObj = applyDateFilter({ where }, rangeStart, rangeEnd, 'created_at');

    const [logs, total, users] = await Promise.all([
      prisma.auditLog.findMany({
        where: queryObj.where,
        orderBy: { created_at: 'desc' },
        skip,
        take: limit,
      }),
      prisma.auditLog.count({ where: queryObj.where }),
      prisma.user.findMany({
        where: { company_id: req.user.company_id },
        select: { id: true, name: true, email: true, role: true },
        orderBy: { name: 'asc' },
      }),
    ]);

    res.json({
      logs,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
      users,
    });
  } catch (error) {
    if (handleDateRangeError(res, error)) return;
    logger.error('Failed to fetch audit logs', error);
    res.status(500).json({ error: 'Failed to load activity log.' });
  }
});

module.exports = router;
