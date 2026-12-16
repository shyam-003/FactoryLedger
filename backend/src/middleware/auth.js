const jwt = require('jsonwebtoken');
const prisma = require('../db');

const verifyToken = (req, res) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Access denied. Token missing or malformed.' });
    return null;
  }
  try {
    const token = authHeader.split(' ')[1];
    return jwt.verify(token, process.env.JWT_SECRET);
  } catch (error) {
    console.error('Auth middleware error:', error);
    res.status(401).json({ error: 'Access denied. Invalid or expired token.' });
    return null;
  }
};

// Verifies JWT without requiring an approved company (used by /auth/me and /admin/*)
const authOnly = (req, res, next) => {
  const decoded = verifyToken(req, res);
  if (!decoded) return;
  req.user = decoded; // { id, email, role, company_id, name }
  next();
};

// Verifies JWT AND ensures the user belongs to an APPROVED company
const auth = async (req, res, next) => {
  const decoded = verifyToken(req, res);
  if (!decoded) return;
  req.user = decoded;

  if (!req.user.company_id) {
    return res.status(403).json({ error: 'Access denied. Company membership required.' });
  }

  try {
    const company = await prisma.company.findUnique({
      where: { id: req.user.company_id },
      select: { id: true, approval_status: true, rejection_reason: true },
    });

    if (!company) {
      return res.status(401).json({ error: 'Company account not found.' });
    }

    if (company.approval_status === 'PENDING') {
      return res.status(403).json({
        code: 'COMPANY_PENDING',
        error: 'Your request to create a company is still awaiting admin approval.',
      });
    }

    if (company.approval_status === 'REJECTED') {
      return res.status(403).json({
        code: 'COMPANY_REJECTED',
        error: 'Your request to create a company was rejected.',
        reason: company.rejection_reason || null,
      });
    }

    next();
  } catch (error) {
    console.error('Company approval check failed:', error);
    return res.status(500).json({ error: 'Failed to verify company access.' });
  }
};

const isOwner = (req, res, next) => {
  if (!req.user || req.user.role !== 'OWNER') {
    return res.status(403).json({ error: 'Access denied. Owner privileges required.' });
  }
  next();
};

const isSuperAdmin = (req, res, next) => {
  if (!req.user || req.user.role !== 'SUPER_ADMIN') {
    return res.status(403).json({ error: 'Access denied. Super admin privileges required.' });
  }
  next();
};

module.exports = { auth, authOnly, isOwner, isSuperAdmin };
