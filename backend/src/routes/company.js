const express = require('express');
const prisma = require('../db');
const { auth, isOwner } = require('../middleware/auth');
const logger = require('../utils/logger');

const router = express.Router();
router.use(auth);

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// Fields the owner is allowed to update. Name and invite_code are
// intentionally excluded — they must never change through this endpoint.
const EDITABLE_FIELDS = [
  'gst_number',
  'phone',
  'email',
  'address_line1',
  'address_line2',
  'city',
  'state',
  'country',
  'pincode',
  'website',
  'logo_url'
];

// Get company profile
router.get('/profile', async (req, res) => {
  try {
    const company = await prisma.company.findUnique({
      where: { id: req.user.company_id },
      select: {
        id: true,
        name: true,
        invite_code: true,
        gst_number: true,
        phone: true,
        email: true,
        address_line1: true,
        address_line2: true,
        city: true,
        state: true,
        country: true,
        pincode: true,
        website: true,
        logo_url: true,
        created_at: true,
        updated_at: true
      }
    });
    if (!company) {
      return res.status(404).json({ error: 'Company not found' });
    }
    res.json({ ...company, role: req.user.role });
  } catch (error) {
    logger.error('Failed to fetch company profile', error);
    res.status(500).json({ error: 'Failed to fetch company profile' });
  }
});

// Update company profile (owner only, editable fields only)
router.put('/profile', isOwner, async (req, res) => {
  try {
    const data = {};
    for (const field of EDITABLE_FIELDS) {
      if (field in req.body) {
        const value = typeof req.body[field] === 'string' ? req.body[field].trim() : req.body[field];
        data[field] = value === '' ? null : value;
      }
    }

    if (Object.keys(data).length === 0) {
      return res.status(400).json({ error: 'No editable fields provided' });
    }
    if (data.email && !EMAIL_REGEX.test(data.email)) {
      return res.status(400).json({ error: 'Please provide a valid email address' });
    }
    if (data.pincode && !/^[A-Za-z0-9 -]{3,10}$/.test(data.pincode)) {
      return res.status(400).json({ error: 'Please provide a valid pincode / ZIP code' });
    }
    if (data.phone && !/^[0-9+()\- ]{7,20}$/.test(data.phone)) {
      return res.status(400).json({ error: 'Please provide a valid phone number' });
    }

    const company = await prisma.company.update({
      where: { id: req.user.company_id },
      data,
      select: {
        id: true,
        name: true,
        invite_code: true,
        gst_number: true,
        phone: true,
        email: true,
        address_line1: true,
        address_line2: true,
        city: true,
        state: true,
        country: true,
        pincode: true,
        website: true,
        logo_url: true,
        updated_at: true
      }
    });

    logger.info(`Company profile updated (ID: ${company.id}) by user ${req.user.email}`);
    res.json({ ...company, role: req.user.role });
  } catch (error) {
    logger.error('Failed to update company profile', error);
    res.status(500).json({ error: 'Failed to update company profile' });
  }
});

module.exports = router;
