const express = require('express');
const prisma = require('../db');
const { authOnly, isSuperAdmin } = require('../middleware/auth');
const { generateUniqueInviteCode } = require('../utils/inviteCode');
const {
  notifyApplicantApproved,
  notifyApplicantRejected,
} = require('../services/notificationService');
const logger = require('../utils/logger');

const router = express.Router();
router.use(authOnly, isSuperAdmin);

const VALID_STATUSES = ['PENDING', 'APPROVED', 'REJECTED', 'ALL'];

function formatCompanyRequest(company) {
  const owner = company.users?.find((u) => u.role === 'OWNER') || company.users?.[0] || null;
  return {
    id: company.id,
    name: company.name,
    invite_code: company.invite_code,
    approval_status: company.approval_status,
    rejection_reason: company.rejection_reason,
    reviewed_at: company.reviewed_at,
    reviewed_by: company.reviewed_by,
    created_at: company.created_at,
    owner: owner
      ? {
          id: owner.id,
          name: owner.name,
          email: owner.email,
        }
      : null,
    user_count: company._count?.users ?? company.users?.length ?? 0,
  };
}

// List company requests with status counts and optional search
router.get('/company-requests', async (req, res) => {
  try {
    const rawStatus = typeof req.query.status === 'string' ? req.query.status.toUpperCase() : 'ALL';
    const status = VALID_STATUSES.includes(rawStatus) ? rawStatus : 'ALL';
    const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';

    const where = {};
    if (status !== 'ALL') {
      where.approval_status = status;
    }
    if (search) {
      where.OR = [
        { name: { contains: search, mode: 'insensitive' } },
        {
          users: {
            some: {
              OR: [
                { name: { contains: search, mode: 'insensitive' } },
                { email: { contains: search, mode: 'insensitive' } },
              ],
            },
          },
        },
      ];
    }

    const [companies, groupedCounts] = await Promise.all([
      prisma.company.findMany({
        where,
        orderBy: [{ created_at: 'desc' }],
        include: {
          users: {
            select: { id: true, name: true, email: true, role: true },
          },
          _count: {
            select: { users: true },
          },
        },
      }),
      prisma.company.groupBy({
        by: ['approval_status'],
        _count: { _all: true },
      }),
    ]);

    const counts = { PENDING: 0, APPROVED: 0, REJECTED: 0, ALL: 0 };
    for (const row of groupedCounts) {
      if (row.approval_status in counts) {
        counts[row.approval_status] = row._count._all;
      }
      counts.ALL += row._count._all;
    }

    res.json({
      counts,
      requests: companies.map(formatCompanyRequest),
    });
  } catch (error) {
    logger.error('Failed to list company requests', error);
    res.status(500).json({ error: 'Failed to load company requests.' });
  }
});

// Approve a pending (or previously rejected) company request
router.post('/company-requests/:id/approve', async (req, res) => {
  try {
    const { id } = req.params;
    const company = await prisma.company.findUnique({
      where: { id },
      include: {
        users: {
          select: { id: true, name: true, email: true, role: true },
        },
        _count: { select: { users: true } },
      },
    });

    if (!company) {
      return res.status(404).json({ error: 'Company request not found.' });
    }
    if (company.approval_status === 'APPROVED') {
      return res.status(400).json({ error: 'Company is already approved.' });
    }

    const inviteCode = company.invite_code || (await generateUniqueInviteCode(prisma));
    const updated = await prisma.company.update({
      where: { id },
      data: {
        approval_status: 'APPROVED',
        invite_code: inviteCode,
        rejection_reason: null,
        reviewed_at: new Date(),
        reviewed_by: req.user.id,
      },
      include: {
        users: {
          select: { id: true, name: true, email: true, role: true },
        },
        _count: { select: { users: true } },
      },
    });

    const formatted = formatCompanyRequest(updated);
    logger.info(`Company approved: "${updated.name}" (${updated.id}) by admin ${req.user.email}`);

    if (formatted.owner) {
      notifyApplicantApproved({
        companyName: updated.name,
        ownerName: formatted.owner.name,
        ownerEmail: formatted.owner.email,
        inviteCode: updated.invite_code,
      }).catch((err) => {
        logger.error('Unexpected error sending approval email', err);
      });
    }

    res.json({
      message: 'Company request approved.',
      request: formatted,
    });
  } catch (error) {
    logger.error('Failed to approve company request', error);
    res.status(500).json({ error: 'Failed to approve company request.' });
  }
});

// Reject a company request with an optional reason
router.post('/company-requests/:id/reject', async (req, res) => {
  try {
    const { id } = req.params;
    const rawReason = typeof req.body?.reason === 'string' ? req.body.reason.trim() : '';
    if (rawReason.length > 500) {
      return res.status(400).json({ error: 'Rejection reason must be 500 characters or fewer.' });
    }

    const company = await prisma.company.findUnique({
      where: { id },
      include: {
        users: {
          select: { id: true, name: true, email: true, role: true },
        },
        _count: { select: { users: true } },
      },
    });

    if (!company) {
      return res.status(404).json({ error: 'Company request not found.' });
    }
    if (company.approval_status === 'REJECTED') {
      return res.status(400).json({ error: 'Company request is already rejected.' });
    }

    const updated = await prisma.company.update({
      where: { id },
      data: {
        approval_status: 'REJECTED',
        rejection_reason: rawReason || null,
        reviewed_at: new Date(),
        reviewed_by: req.user.id,
      },
      include: {
        users: {
          select: { id: true, name: true, email: true, role: true },
        },
        _count: { select: { users: true } },
      },
    });

    const formatted = formatCompanyRequest(updated);
    logger.info(`Company rejected: "${updated.name}" (${updated.id}) by admin ${req.user.email}`);

    if (formatted.owner) {
      notifyApplicantRejected({
        companyName: updated.name,
        ownerName: formatted.owner.name,
        ownerEmail: formatted.owner.email,
        reason: updated.rejection_reason,
      }).catch((err) => {
        logger.error('Unexpected error sending rejection email', err);
      });
    }

    res.json({
      message: 'Company request rejected.',
      request: formatted,
    });
  } catch (error) {
    logger.error('Failed to reject company request', error);
    res.status(500).json({ error: 'Failed to reject company request.' });
  }
});

// Delete a rejected company request (frees up the applicant's email if they need to re-apply)
router.delete('/company-requests/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const company = await prisma.company.findUnique({
      where: { id },
      select: { id: true, name: true, approval_status: true },
    });

    if (!company) {
      return res.status(404).json({ error: 'Company request not found.' });
    }
    if (company.approval_status !== 'REJECTED') {
      return res.status(400).json({ error: 'Only rejected company requests can be deleted.' });
    }

    await prisma.company.delete({ where: { id } });
    logger.info(`Rejected company request deleted: "${company.name}" (${company.id}) by admin ${req.user.email}`);
    res.json({ message: 'Rejected company request deleted.' });
  } catch (error) {
    logger.error('Failed to delete rejected company request', error);
    res.status(500).json({ error: 'Failed to delete company request.' });
  }
});

module.exports = router;
