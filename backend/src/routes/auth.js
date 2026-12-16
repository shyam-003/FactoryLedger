const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const prisma = require('../db');
const { authOnly } = require('../middleware/auth');
const {
  isCompanyApprovalRequired,
  isEmailVerificationRequired,
} = require('../utils/approvalConfig');
const { generateUniqueInviteCode } = require('../utils/inviteCode');
const {
  OTP_TTL_MINUTES,
  OTP_RESEND_COOLDOWN_SECONDS,
  OTP_MAX_ATTEMPTS,
  generateOtp,
  hashOtp,
  verifyOtpHash,
  getRetryAfterSeconds,
} = require('../utils/otp');
const {
  sendRegistrationOtp,
  sendPasswordResetOtp,
  sendPasswordChangedNotice,
  notifyAdminNewCompanyRequest,
} = require('../services/notificationService');
const logger = require('../utils/logger');

const router = express.Router();

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const OTP_REGEX = /^\d{6}$/;

function validateRegistrationInput(body) {
  const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';
  const name = typeof body?.name === 'string' ? body.name.trim() : '';
  const password = typeof body?.password === 'string' ? body.password : '';
  const role = typeof body?.role === 'string' ? body.role.trim() : '';
  const companyName = typeof body?.company_name === 'string' ? body.company_name.trim() : '';
  const inviteCode = typeof body?.invite_code === 'string' ? body.invite_code.trim() : '';

  if (!email || !password || !name || !role) {
    return { error: 'Please provide email, password, name, and role.' };
  }
  if (!EMAIL_REGEX.test(email)) {
    return { error: 'Please provide a valid email address.' };
  }
  if (password.length < 8) {
    return { error: 'Password must be at least 8 characters long.' };
  }
  if (role === 'OWNER') {
    if (!companyName) {
      return { error: 'Company name is required for owners.' };
    }
  } else if (role === 'ACCOUNTANT') {
    if (!inviteCode) {
      return { error: 'Invite code is required for accountants.' };
    }
  } else {
    return { error: 'Invalid role.' };
  }

  return {
    value: {
      email,
      name,
      password,
      role,
      companyName: role === 'OWNER' ? companyName : null,
      inviteCode: role === 'ACCOUNTANT' ? inviteCode : null,
    },
  };
}

async function completeRegistration({
  email,
  name,
  passwordHash,
  role,
  companyName,
  inviteCode,
  deletePendingId = null,
}) {
  const existingUser = await prisma.user.findFirst({
    where: { email: { equals: email, mode: 'insensitive' } },
    select: { id: true },
  });
  if (existingUser) {
    return { statusCode: 400, body: { error: 'Email already registered.' } };
  }

  if (role === 'OWNER') {
    const approvalRequired = isCompanyApprovalRequired();

    const { company, user } = await prisma.$transaction(async (tx) => {
      const inviteCodeValue = approvalRequired ? null : await generateUniqueInviteCode(tx);
      const createdCompany = await tx.company.create({
        data: {
          name: companyName,
          invite_code: inviteCodeValue,
          approval_status: approvalRequired ? 'PENDING' : 'APPROVED',
        },
      });

      const createdUser = await tx.user.create({
        data: {
          email,
          password: passwordHash,
          name,
          role: 'OWNER',
          email_verified: true,
          company_id: createdCompany.id,
        },
        include: { company: true },
      });

      if (deletePendingId) {
        await tx.pendingRegistration.delete({ where: { id: deletePendingId } }).catch(() => {});
      }

      return { company: createdCompany, user: createdUser };
    });

    if (approvalRequired) {
      logger.info(`New verified company approval request: "${company.name}" (${company.id}) by ${user.email}`);

      notifyAdminNewCompanyRequest({
        companyName: company.name,
        ownerName: user.name,
        ownerEmail: user.email,
        companyId: company.id,
        createdAt: company.created_at,
      }).catch((err) => {
        logger.error('Unexpected error dispatching new company request notifications', err);
      });

      return {
        statusCode: 202,
        body: {
          status: 'PENDING',
          message: 'Your email is verified and your request to create a company is now awaiting admin approval.',
          company_name: company.name,
          email: user.email,
        },
      };
    }

    const token = jwt.sign(
      { id: user.id, email: user.email, role: user.role, company_id: user.company_id, name: user.name },
      process.env.JWT_SECRET,
      { expiresIn: '30d' }
    );

    return {
      statusCode: 201,
      body: {
        token,
        user: {
          id: user.id,
          email: user.email,
          name: user.name,
          role: user.role,
          company: {
            name: user.company.name,
            invite_code: user.company.invite_code,
            approval_status: user.company.approval_status,
          },
        },
      },
    };
  }

  if (role === 'ACCOUNTANT') {
    const company = await prisma.company.findUnique({
      where: { invite_code: inviteCode },
    });
    if (!company || company.approval_status !== 'APPROVED') {
      return { statusCode: 400, body: { error: 'Invalid or unapproved company invite code.' } };
    }

    const user = await prisma.$transaction(async (tx) => {
      const createdUser = await tx.user.create({
        data: {
          email,
          password: passwordHash,
          name,
          role: 'ACCOUNTANT',
          email_verified: true,
          company_id: company.id,
        },
        include: { company: true },
      });

      if (deletePendingId) {
        await tx.pendingRegistration.delete({ where: { id: deletePendingId } }).catch(() => {});
      }

      return createdUser;
    });

    const token = jwt.sign(
      { id: user.id, email: user.email, role: user.role, company_id: user.company_id, name: user.name },
      process.env.JWT_SECRET,
      { expiresIn: '30d' }
    );

    return {
      statusCode: 201,
      body: {
        token,
        user: {
          id: user.id,
          email: user.email,
          name: user.name,
          role: user.role,
          company: {
            name: user.company.name,
            invite_code: user.company.invite_code,
            approval_status: user.company.approval_status,
          },
        },
      },
    };
  }

  return { statusCode: 400, body: { error: 'Invalid role.' } };
}

// Public auth configuration (lets Register UI know which steps are active)
router.get('/config', (req, res) => {
  res.json({
    requireCompanyApproval: isCompanyApprovalRequired(),
    requireEmailVerification: isEmailVerificationRequired(),
  });
});

// Step 1 of OTP Registration: validate fields, send 6-digit OTP email, save PendingRegistration
router.post('/register/request-otp', async (req, res) => {
  try {
    const parsed = validateRegistrationInput(req.body);
    if (parsed.error) {
      return res.status(400).json({ error: parsed.error });
    }
    const { email, name, password, role, companyName, inviteCode } = parsed.value;

    const existingUser = await prisma.user.findFirst({
      where: { email: { equals: email, mode: 'insensitive' } },
      select: { id: true },
    });
    if (existingUser) {
      return res.status(400).json({ error: 'Email already registered.' });
    }

    if (role === 'ACCOUNTANT') {
      const company = await prisma.company.findUnique({ where: { invite_code: inviteCode } });
      if (!company || company.approval_status !== 'APPROVED') {
        return res.status(400).json({ error: 'Invalid or unapproved company invite code.' });
      }
    }

    const existingPending = await prisma.pendingRegistration.findUnique({
      where: { email },
      select: { last_sent_at: true },
    });
    if (existingPending) {
      const retryAfterSeconds = getRetryAfterSeconds(existingPending.last_sent_at);
      if (retryAfterSeconds > 0) {
        return res.status(429).json({
          error: `Please wait ${retryAfterSeconds} seconds before requesting another verification code.`,
          retryAfterSeconds,
        });
      }
    }

    const passwordHash = await bcrypt.hash(password, 10);
    const otp = generateOtp();
    const otpHash = hashOtp(email, otp);
    const now = new Date();
    const otpExpires = new Date(now.getTime() + OTP_TTL_MINUTES * 60 * 1000);

    const emailResult = await sendRegistrationOtp({
      email,
      name,
      otp,
      expiresInMinutes: OTP_TTL_MINUTES,
    });
    if (!emailResult.sent) {
      logger.error(`OTP email delivery failed for ${email}: ${emailResult.error || emailResult.reason}`);
      return res.status(503).json({
        error: 'Unable to send verification email right now. Please try again later or contact the administrator.',
      });
    }

    await prisma.pendingRegistration.upsert({
      where: { email },
      create: {
        email,
        name,
        password_hash: passwordHash,
        role,
        company_name: companyName,
        invite_code: inviteCode,
        otp_hash: otpHash,
        otp_expires: otpExpires,
        attempts: 0,
        last_sent_at: now,
      },
      update: {
        name,
        password_hash: passwordHash,
        role,
        company_name: companyName,
        invite_code: inviteCode,
        otp_hash: otpHash,
        otp_expires: otpExpires,
        attempts: 0,
        last_sent_at: now,
      },
    });

    // Opportunistic cleanup of expired pending registrations
    prisma.pendingRegistration
      .deleteMany({ where: { otp_expires: { lt: now } } })
      .catch(() => {});

    return res.json({
      status: 'OTP_SENT',
      email,
      expiresInMinutes: OTP_TTL_MINUTES,
      resendCooldownSeconds: OTP_RESEND_COOLDOWN_SECONDS,
      message: `A 6-digit verification code has been sent to ${email}.`,
    });
  } catch (error) {
    logger.error('Request OTP failed', error);
    return res.status(500).json({ error: 'Failed to send verification code.' });
  }
});

// Resend OTP for an active PendingRegistration
router.post('/register/resend-otp', async (req, res) => {
  try {
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    if (!email || !EMAIL_REGEX.test(email)) {
      return res.status(400).json({ error: 'Please provide a valid email address.' });
    }

    const pending = await prisma.pendingRegistration.findUnique({ where: { email } });
    if (!pending) {
      return res.status(404).json({
        error: 'No pending registration found for this email. Please submit the registration form again.',
      });
    }

    const retryAfterSeconds = getRetryAfterSeconds(pending.last_sent_at);
    if (retryAfterSeconds > 0) {
      return res.status(429).json({
        error: `Please wait ${retryAfterSeconds} seconds before requesting another verification code.`,
        retryAfterSeconds,
      });
    }

    const otp = generateOtp();
    const otpHash = hashOtp(email, otp);
    const now = new Date();
    const otpExpires = new Date(now.getTime() + OTP_TTL_MINUTES * 60 * 1000);

    const emailResult = await sendRegistrationOtp({
      email,
      name: pending.name,
      otp,
      expiresInMinutes: OTP_TTL_MINUTES,
    });
    if (!emailResult.sent) {
      logger.error(`OTP resend failed for ${email}: ${emailResult.error || emailResult.reason}`);
      return res.status(503).json({
        error: 'Unable to send verification email right now. Please try again later.',
      });
    }

    await prisma.pendingRegistration.update({
      where: { id: pending.id },
      data: {
        otp_hash: otpHash,
        otp_expires: otpExpires,
        attempts: 0,
        last_sent_at: now,
      },
    });

    return res.json({
      status: 'OTP_SENT',
      email,
      expiresInMinutes: OTP_TTL_MINUTES,
      resendCooldownSeconds: OTP_RESEND_COOLDOWN_SECONDS,
      message: `A new 6-digit verification code has been sent to ${email}.`,
    });
  } catch (error) {
    logger.error('Resend OTP failed', error);
    return res.status(500).json({ error: 'Failed to resend verification code.' });
  }
});

// Step 2 of OTP Registration: verify OTP and finalize User + Company creation
router.post('/register/verify-otp', async (req, res) => {
  try {
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const otp = typeof req.body?.otp === 'string' ? req.body.otp.trim() : '';

    if (!email || !EMAIL_REGEX.test(email)) {
      return res.status(400).json({ error: 'Please provide a valid email address.' });
    }
    if (!OTP_REGEX.test(otp)) {
      return res.status(400).json({ error: 'Please enter the 6-digit verification code.' });
    }

    const pending = await prisma.pendingRegistration.findUnique({ where: { email } });
    if (!pending) {
      return res.status(400).json({
        error: 'Verification session not found or expired. Please register again.',
      });
    }

    if (pending.otp_expires < new Date()) {
      return res.status(400).json({
        code: 'OTP_EXPIRED',
        error: 'Verification code has expired. Please request a new code.',
      });
    }

    if (pending.attempts >= OTP_MAX_ATTEMPTS) {
      return res.status(429).json({
        code: 'OTP_MAX_ATTEMPTS',
        error: 'Too many invalid attempts. Please request a new verification code.',
      });
    }

    const isValid = verifyOtpHash(email, otp, pending.otp_hash);
    if (!isValid) {
      const updatedAttempts = pending.attempts + 1;
      await prisma.pendingRegistration.update({
        where: { id: pending.id },
        data: { attempts: updatedAttempts },
      });
      const attemptsRemaining = Math.max(0, OTP_MAX_ATTEMPTS - updatedAttempts);
      return res.status(400).json({
        code: 'OTP_INVALID',
        error:
          attemptsRemaining > 0
            ? `Invalid verification code. ${attemptsRemaining} attempt${attemptsRemaining === 1 ? '' : 's'} remaining.`
            : 'Too many invalid attempts. Please request a new verification code.',
        attemptsRemaining,
      });
    }

    const result = await completeRegistration({
      email: pending.email,
      name: pending.name,
      passwordHash: pending.password_hash,
      role: pending.role,
      companyName: pending.company_name,
      inviteCode: pending.invite_code,
      deletePendingId: pending.id,
    });

    return res.status(result.statusCode).json(result.body);
  } catch (error) {
    logger.error('Verify OTP failed', error);
    return res.status(500).json({ error: 'Verification failed.' });
  }
});

// Direct Register (only allowed when REQUIRE_EMAIL_VERIFICATION=false, e.g. offline desktop mode)
router.post('/register', async (req, res) => {
  try {
    if (isEmailVerificationRequired()) {
      return res.status(400).json({
        code: 'EMAIL_VERIFICATION_REQUIRED',
        error: 'Email verification is required. Please request and verify an OTP first.',
      });
    }

    const parsed = validateRegistrationInput(req.body);
    if (parsed.error) {
      return res.status(400).json({ error: parsed.error });
    }
    const { email, name, password, role, companyName, inviteCode } = parsed.value;
    const passwordHash = await bcrypt.hash(password, 10);

    const result = await completeRegistration({
      email,
      name,
      passwordHash,
      role,
      companyName,
      inviteCode,
    });

    return res.status(result.statusCode).json(result.body);
  } catch (error) {
    console.error('Registration error:', error);
    res.status(500).json({ error: 'Registration failed.' });
  }
});

// Step 1 of Forgot Password: send a 6-digit reset OTP if the email exists
router.post('/forgot-password', async (req, res) => {
  try {
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    if (!email || !EMAIL_REGEX.test(email)) {
      return res.status(400).json({ error: 'Please provide a valid email address.' });
    }

    const genericResponse = {
      status: 'OTP_SENT',
      expiresInMinutes: OTP_TTL_MINUTES,
      resendCooldownSeconds: OTP_RESEND_COOLDOWN_SECONDS,
      message: 'If an account exists with this email, a 6-digit password reset code has been sent.',
    };

    const user = await prisma.user.findFirst({
      where: { email: { equals: email, mode: 'insensitive' } },
      select: { id: true, email: true, name: true },
    });

    // Return the same 200 response for non-existent emails to prevent email enumeration
    if (!user) {
      return res.json(genericResponse);
    }

    const existingOtp = await prisma.passwordResetOtp.findUnique({
      where: { email },
      select: { last_sent_at: true },
    });
    if (existingOtp) {
      const retryAfterSeconds = getRetryAfterSeconds(existingOtp.last_sent_at);
      if (retryAfterSeconds > 0) {
        return res.status(429).json({
          error: `Please wait ${retryAfterSeconds} seconds before requesting another reset code.`,
          retryAfterSeconds,
        });
      }
    }

    const otp = generateOtp();
    const otpHash = hashOtp(email, otp, 'reset');
    const now = new Date();
    const otpExpires = new Date(now.getTime() + OTP_TTL_MINUTES * 60 * 1000);

    const emailResult = await sendPasswordResetOtp({
      email: user.email,
      name: user.name,
      otp,
      expiresInMinutes: OTP_TTL_MINUTES,
    });
    if (!emailResult.sent) {
      logger.error(`Password reset email failed for ${user.email}: ${emailResult.error || emailResult.reason}`);
      return res.status(503).json({
        error: 'Unable to send password reset email right now. Please try again later.',
      });
    }

    await prisma.passwordResetOtp.upsert({
      where: { email },
      create: {
        email,
        otp_hash: otpHash,
        otp_expires: otpExpires,
        attempts: 0,
        last_sent_at: now,
      },
      update: {
        otp_hash: otpHash,
        otp_expires: otpExpires,
        attempts: 0,
        last_sent_at: now,
      },
    });

    // Opportunistic cleanup of expired reset OTPs
    prisma.passwordResetOtp
      .deleteMany({ where: { otp_expires: { lt: now } } })
      .catch(() => {});

    return res.json(genericResponse);
  } catch (error) {
    logger.error('Forgot password request failed', error);
    return res.status(500).json({ error: 'Failed to process password reset request.' });
  }
});

// Step 2 of Forgot Password: verify OTP and update password
router.post('/reset-password', async (req, res) => {
  try {
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const otp = typeof req.body?.otp === 'string' ? req.body.otp.trim() : '';
    const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';

    if (!email || !EMAIL_REGEX.test(email)) {
      return res.status(400).json({ error: 'Please provide a valid email address.' });
    }
    if (!OTP_REGEX.test(otp)) {
      return res.status(400).json({ error: 'Please enter the 6-digit verification code.' });
    }
    if (newPassword.length < 8) {
      return res.status(400).json({ error: 'New password must be at least 8 characters long.' });
    }

    const record = await prisma.passwordResetOtp.findUnique({ where: { email } });
    if (!record) {
      return res.status(400).json({
        error: 'Invalid or expired reset code. Please request a new code.',
      });
    }

    if (record.otp_expires < new Date()) {
      return res.status(400).json({
        code: 'OTP_EXPIRED',
        error: 'Reset code has expired. Please request a new code.',
      });
    }

    if (record.attempts >= OTP_MAX_ATTEMPTS) {
      return res.status(429).json({
        code: 'OTP_MAX_ATTEMPTS',
        error: 'Too many invalid attempts. Please request a new reset code.',
      });
    }

    const isValid = verifyOtpHash(email, otp, record.otp_hash, 'reset');
    if (!isValid) {
      const updatedAttempts = record.attempts + 1;
      await prisma.passwordResetOtp.update({
        where: { id: record.id },
        data: { attempts: updatedAttempts },
      });
      const attemptsRemaining = Math.max(0, OTP_MAX_ATTEMPTS - updatedAttempts);
      return res.status(400).json({
        code: 'OTP_INVALID',
        error:
          attemptsRemaining > 0
            ? `Invalid reset code. ${attemptsRemaining} attempt${attemptsRemaining === 1 ? '' : 's'} remaining.`
            : 'Too many invalid attempts. Please request a new reset code.',
        attemptsRemaining,
      });
    }

    const user = await prisma.user.findFirst({
      where: { email: { equals: email, mode: 'insensitive' } },
      select: { id: true, email: true, name: true },
    });
    if (!user) {
      await prisma.passwordResetOtp.delete({ where: { id: record.id } }).catch(() => {});
      return res.status(400).json({ error: 'Invalid or expired reset code.' });
    }

    const hashedPassword = await bcrypt.hash(newPassword, 10);

    await prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: user.id },
        data: {
          password: hashedPassword,
          password_changed_at: new Date(),
        },
      });
      await tx.passwordResetOtp.delete({ where: { id: record.id } });
    });

    logger.info(`Password reset completed for user ${user.email}`);

    sendPasswordChangedNotice({ email: user.email, name: user.name }).catch((err) => {
      logger.error('Failed to send password changed notification', err);
    });

    return res.json({
      message: 'Your password has been reset. You can now sign in with your new password.',
    });
  } catch (error) {
    logger.error('Reset password failed', error);
    return res.status(500).json({ error: 'Failed to reset password.' });
  }
});

// Login
router.post('/login', async (req, res) => {
  const { email, password } = req.body;
  try {
    const trimmedEmail = typeof email === 'string' ? email.trim() : '';
    if (!trimmedEmail || !password) {
      return res.status(400).json({ error: 'Please provide email and password.' });
    }

    const user = await prisma.user.findFirst({
      where: { email: { equals: trimmedEmail, mode: 'insensitive' } },
      include: { company: true },
    });
    if (!user) {
      return res.status(401).json({ error: 'Invalid credentials.' });
    }

    const isMatch = await bcrypt.compare(password, user.password);
    if (!isMatch) {
      return res.status(401).json({ error: 'Invalid credentials.' });
    }

    if (user.role === 'SUPER_ADMIN') {
      const token = jwt.sign(
        { id: user.id, email: user.email, role: user.role, company_id: null, name: user.name },
        process.env.JWT_SECRET,
        { expiresIn: '30d' }
      );

      return res.json({
        token,
        user: {
          id: user.id,
          email: user.email,
          name: user.name,
          role: user.role,
          company: null,
        },
      });
    }

    if (!user.company) {
      return res.status(403).json({ error: 'No company is associated with this account.' });
    }

    if (user.company.approval_status === 'PENDING') {
      return res.status(403).json({
        code: 'COMPANY_PENDING',
        status: 'PENDING',
        company_name: user.company.name,
        error: 'Your request to create a company is still pending admin approval.',
      });
    }

    if (user.company.approval_status === 'REJECTED') {
      return res.status(403).json({
        code: 'COMPANY_REJECTED',
        status: 'REJECTED',
        company_name: user.company.name,
        reason: user.company.rejection_reason || null,
        error: 'Your request to create a company was rejected.',
      });
    }

    const token = jwt.sign(
      { id: user.id, email: user.email, role: user.role, company_id: user.company_id, name: user.name },
      process.env.JWT_SECRET,
      { expiresIn: '30d' }
    );

    res.json({
      token,
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        role: user.role,
        company: {
          name: user.company.name,
          invite_code: user.company.invite_code,
          approval_status: user.company.approval_status,
        },
      },
    });
  } catch (error) {
    console.error('Login error:', error);
    res.status(500).json({ error: 'Login failed.' });
  }
});

// Get profile
router.get('/me', authOnly, async (req, res) => {
  try {
    const user = await prisma.user.findUnique({
      where: { id: req.user.id },
      include: { company: true },
    });
    if (!user) {
      return res.status(404).json({ error: 'User not found.' });
    }
    res.json({
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
      company: user.company
        ? {
            name: user.company.name,
            invite_code: user.company.invite_code,
            approval_status: user.company.approval_status,
          }
        : null,
    });
  } catch (error) {
    console.error('Fetch profile error:', error);
    res.status(500).json({ error: 'Failed to fetch profile.' });
  }
});

module.exports = router;
