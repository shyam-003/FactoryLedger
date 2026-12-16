const express = require('express');
const prisma = require('../db');
const { auth, isOwner } = require('../middleware/auth');
const logger = require('../utils/logger');
const { extractPayrollSettings, validatePayrollSettings } = require('../services/payrollService');
const { computeDiff, recordAuditLog } = require('../services/auditService');

const COMPANY_PROFILE_AUDIT_FIELDS = [
  { key: 'name', label: 'Company Name' },
  { key: 'gst_number', label: 'GSTIN' },
  { key: 'phone', label: 'Phone' },
  { key: 'email', label: 'Email' },
  { key: 'address_line1', label: 'Address Line 1' },
  { key: 'address_line2', label: 'Address Line 2' },
  { key: 'city', label: 'City' },
  { key: 'state', label: 'State' },
  { key: 'country', label: 'Country' },
  { key: 'pincode', label: 'Pincode' },
  { key: 'website', label: 'Website' }
];

const PAYROLL_SETTINGS_AUDIT_FIELDS = [
  { key: 'payroll_monthly_day_basis', label: 'Monthly Day Basis' },
  { key: 'payroll_paid_leaves_per_month', label: 'Paid Leaves / Month' },
  { key: 'payroll_shift_hours', label: 'Shift Hours' },
  { key: 'payroll_ot_rate_type', label: 'OT Rate Type' },
  { key: 'payroll_ot_rate_value', label: 'OT Rate Value' }
];

const router = express.Router();
router.use(auth);

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// Fields the owner is allowed to update. invite_code is excluded.
const EDITABLE_FIELDS = [
  'name',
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

    const beforeCompany = await prisma.company.findUnique({
      where: { id: req.user.company_id },
      select: {
        name: true,
        gst_number: true,
        phone: true,
        email: true,
        address_line1: true,
        address_line2: true,
        city: true,
        state: true,
        country: true,
        pincode: true,
        website: true
      }
    });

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
    const profileDiff = computeDiff(beforeCompany, company, COMPANY_PROFILE_AUDIT_FIELDS);
    await recordAuditLog({
      req,
      action: 'UPDATE',
      entityType: 'COMPANY',
      entityId: company.id,
      summary: `Updated company profile for "${company.name}"`,
      changes: profileDiff,
    });
    res.json({ ...company, role: req.user.role });
  } catch (error) {
    logger.error('Failed to update company profile', error);
    res.status(500).json({ error: 'Failed to update company profile' });
  }
});

// Get payroll calculation settings (owner only)
router.get('/payroll-settings', isOwner, async (req, res) => {
  try {
    const company = await prisma.company.findUnique({
      where: { id: req.user.company_id },
      select: {
        payroll_monthly_day_basis: true,
        payroll_paid_leaves_per_month: true,
        payroll_shift_hours: true,
        payroll_ot_rate_type: true,
        payroll_ot_rate_value: true
      }
    });
    if (!company) return res.status(404).json({ error: 'Company not found' });
    res.json(extractPayrollSettings(company));
  } catch (error) {
    logger.error('Failed to fetch payroll settings', error);
    res.status(500).json({ error: 'Failed to fetch payroll settings' });
  }
});

// Update payroll calculation settings (owner only)
router.put('/payroll-settings', isOwner, async (req, res) => {
  try {
    const parsed = validatePayrollSettings(req.body);
    if (parsed.error) {
      return res.status(400).json({ error: parsed.error });
    }
    const v = parsed.value;
    const beforeSettings = await prisma.company.findUnique({
      where: { id: req.user.company_id },
      select: {
        payroll_monthly_day_basis: true,
        payroll_paid_leaves_per_month: true,
        payroll_shift_hours: true,
        payroll_ot_rate_type: true,
        payroll_ot_rate_value: true
      }
    });
    const updated = await prisma.company.update({
      where: { id: req.user.company_id },
      data: {
        payroll_monthly_day_basis: v.monthly_day_basis,
        payroll_monthly_calc_mode: 'WORKED_DAYS',
        payroll_paid_leaves_per_month: v.paid_leaves_per_month,
        payroll_shift_hours: v.shift_hours,
        payroll_ot_rate_type: v.ot_rate_type,
        payroll_ot_rate_value: v.ot_rate_value
      },
      select: {
        payroll_monthly_day_basis: true,
        payroll_paid_leaves_per_month: true,
        payroll_shift_hours: true,
        payroll_ot_rate_type: true,
        payroll_ot_rate_value: true
      }
    });
    logger.info(`Payroll settings updated for company ${req.user.company_id} by user ${req.user.email}`);
    const settingsDiff = computeDiff(beforeSettings, updated, PAYROLL_SETTINGS_AUDIT_FIELDS);
    await recordAuditLog({
      req,
      action: 'UPDATE',
      entityType: 'COMPANY',
      entityId: req.user.company_id,
      summary: 'Updated company payroll calculation settings',
      changes: settingsDiff,
    });
    res.json(extractPayrollSettings(updated));
  } catch (error) {
    logger.error('Failed to update payroll settings', error);
    res.status(500).json({ error: 'Failed to update payroll settings' });
  }
});

module.exports = router;
