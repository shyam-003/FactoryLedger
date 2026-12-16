const logger = require('../utils/logger');
const { getPrimaryFrontendUrl } = require('../utils/approvalConfig');
const { formatExcelDateTime } = require('../utils/exportDates');

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function parseSenderAddress(from) {
  const raw = String(from || '').trim();
  const match = raw.match(/^(.*)<([^>]+)>$/);
  if (match) {
    const name = match[1].trim().replace(/^["']|["']$/g, '') || 'FactoryLedger';
    const email = match[2].trim();
    return { name, email };
  }
  return { name: 'FactoryLedger', email: raw };
}

async function sendEmail({ to, subject, html, text }, deps = {}) {
  if (!to) {
    return { sent: false, skipped: true, reason: 'No recipient email configured' };
  }

  const fetchImpl = deps.fetch || global.fetch;
  const from =
    process.env.EMAIL_FROM ||
    process.env.SMTP_USER ||
    process.env.ADMIN_EMAIL ||
    'FactoryLedger <onboarding@resend.dev>';

  // 1. Prefer Brevo HTTP API if BREVO_API_KEY is configured (works on Render free tier over HTTPS 443, no custom domain needed)
  if (process.env.BREVO_API_KEY) {
    try {
      const sender = parseSenderAddress(from);
      const response = await fetchImpl('https://api.brevo.com/v3/smtp/email', {
        method: 'POST',
        headers: {
          'api-key': process.env.BREVO_API_KEY,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          sender,
          to: [{ email: to }],
          subject,
          htmlContent: html,
          textContent: text,
        }),
      });

      if (!response.ok) {
        const body = await response.text().catch(() => '');
        throw new Error(`Brevo API error (${response.status}): ${body}`);
      }
      logger.info(`Email sent via Brevo to ${to}: ${subject}`);
      return { sent: true, provider: 'brevo' };
    } catch (err) {
      logger.error(`Failed to send email via Brevo to ${to}`, err);
      return { sent: false, provider: 'brevo', error: err.message };
    }
  }

  // 2. Resend HTTP API if RESEND_API_KEY is configured (HTTPS 443)
  if (process.env.RESEND_API_KEY) {
    try {
      const response = await fetchImpl('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ from, to: [to], subject, html, text }),
      });

      if (!response.ok) {
        const body = await response.text().catch(() => '');
        throw new Error(`Resend API error (${response.status}): ${body}`);
      }
      logger.info(`Email sent via Resend to ${to}: ${subject}`);
      return { sent: true, provider: 'resend' };
    } catch (err) {
      logger.error(`Failed to send email via Resend to ${to}`, err);
      return { sent: false, provider: 'resend', error: err.message };
    }
  }

  // 3. Fallback to SMTP via nodemailer if SMTP credentials are configured
  if (process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS) {
    try {
      const nodemailer = deps.nodemailer || require('nodemailer');
      const port = Number(process.env.SMTP_PORT) || 587;
      const secure = process.env.SMTP_SECURE === 'true' || port === 465;

      const transporter = nodemailer.createTransport({
        host: process.env.SMTP_HOST,
        port,
        secure,
        connectionTimeout: 10000,
        greetingTimeout: 10000,
        socketTimeout: 15000,
        auth: {
          user: process.env.SMTP_USER,
          pass: process.env.SMTP_PASS,
        },
      });

      await transporter.sendMail({ from, to, subject, text, html });
      logger.info(`Email sent via SMTP to ${to}: ${subject}`);
      return { sent: true, provider: 'smtp' };
    } catch (err) {
      logger.error(`Failed to send email via SMTP to ${to}`, err);
      return { sent: false, provider: 'smtp', error: err.message };
    }
  }

  logger.info(`Email notification skipped (no BREVO_API_KEY, RESEND_API_KEY, or SMTP config) for ${to}: ${subject}`);
  return { sent: false, skipped: true, reason: 'Email provider not configured' };
}

async function sendTelegramMessage(htmlText, deps = {}) {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  const chatId = process.env.TELEGRAM_CHAT_ID;

  if (!token || !chatId) {
    logger.info('Telegram notification skipped (TELEGRAM_BOT_TOKEN or TELEGRAM_CHAT_ID not set)');
    return { sent: false, skipped: true, reason: 'Telegram not configured' };
  }

  const fetchImpl = deps.fetch || global.fetch;
  try {
    const response = await fetchImpl(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: chatId,
        text: htmlText,
        parse_mode: 'HTML',
        disable_web_page_preview: true,
      }),
    });

    if (!response.ok) {
      const body = await response.text().catch(() => '');
      throw new Error(`Telegram API error (${response.status}): ${body}`);
    }

    logger.info(`Telegram notification sent to chat ${chatId}`);
    return { sent: true, provider: 'telegram' };
  } catch (err) {
    logger.error('Failed to send Telegram notification', err);
    return { sent: false, provider: 'telegram', error: err.message };
  }
}

async function notifyAdminNewCompanyRequest({ companyName, ownerName, ownerEmail, companyId, createdAt }, deps = {}) {
  const frontendUrl = getPrimaryFrontendUrl();
  const reviewUrl = `${frontendUrl}/admin/requests`;
  const adminEmail = process.env.ADMIN_NOTIFY_EMAIL || process.env.ADMIN_EMAIL;
  const timestamp = formatExcelDateTime(createdAt || new Date(), 'Asia/Kolkata');

  const subject = `[FactoryLedger] New Company Approval Request: ${companyName}`;
  const text = [
    `A new user is requesting permission to create a company on FactoryLedger.`,
    ``,
    `Company: ${companyName}`,
    `Applicant: ${ownerName} (${ownerEmail})`,
    `Request ID: ${companyId}`,
    `Submitted: ${timestamp}`,
    ``,
    `Review and approve/decline here: ${reviewUrl}`,
  ].join('\n');

  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 560px; margin: 0 auto; color: #1f2937;">
      <h2 style="margin-bottom: 8px;">New Company Creation Request</h2>
      <p style="color: #4b5563;">Someone wants to create a company on <strong>FactoryLedger</strong> and needs your approval:</p>
      <table style="width: 100%; border-collapse: collapse; margin: 16px 0; background: #faf8f5; border: 1px solid #e5e7eb; border-radius: 8px;">
        <tr><td style="padding: 10px 14px; font-weight: 600; width: 130px;">Company</td><td style="padding: 10px 14px;">${escapeHtml(companyName)}</td></tr>
        <tr><td style="padding: 10px 14px; font-weight: 600;">Owner Name</td><td style="padding: 10px 14px;">${escapeHtml(ownerName)}</td></tr>
        <tr><td style="padding: 10px 14px; font-weight: 600;">Owner Email</td><td style="padding: 10px 14px;">${escapeHtml(ownerEmail)}</td></tr>
        <tr><td style="padding: 10px 14px; font-weight: 600;">Submitted</td><td style="padding: 10px 14px;">${escapeHtml(timestamp)}</td></tr>
      </table>
      <p>
        <a href="${escapeHtml(reviewUrl)}" style="display: inline-block; padding: 10px 18px; background: #111827; color: #ffffff; text-decoration: none; border-radius: 8px; font-weight: 600;">
          Review Request in Admin Panel
        </a>
      </p>
    </div>
  `;

  const telegramText = [
    `<b>FactoryLedger — New Company Request</b>`,
    ``,
    `<b>Company:</b> ${escapeHtml(companyName)}`,
    `<b>Owner:</b> ${escapeHtml(ownerName)}`,
    `<b>Email:</b> ${escapeHtml(ownerEmail)}`,
    `<b>Submitted:</b> ${escapeHtml(timestamp)}`,
    ``,
    `<a href="${escapeHtml(reviewUrl)}">Review &amp; Approve / Decline</a>`,
  ].join('\n');

  const [email, telegram] = await Promise.all([
    sendEmail({ to: adminEmail, subject, html, text }, deps),
    sendTelegramMessage(telegramText, deps),
  ]);

  return { email, telegram };
}

async function notifyApplicantApproved({ companyName, ownerName, ownerEmail, inviteCode }, deps = {}) {
  const frontendUrl = getPrimaryFrontendUrl();
  const loginUrl = `${frontendUrl}/login`;

  const subject = `[FactoryLedger] Your company "${companyName}" has been approved`;
  const text = [
    `Hi ${ownerName},`,
    ``,
    `Great news! Your request to create "${companyName}" on FactoryLedger has been approved.`,
    inviteCode ? `Your company invite code (for adding accountants): ${inviteCode}` : '',
    ``,
    `Sign in to access your dashboard: ${loginUrl}`,
  ]
    .filter(Boolean)
    .join('\n');

  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 560px; margin: 0 auto; color: #1f2937;">
      <h2 style="color: #059669; margin-bottom: 8px;">Company Approved!</h2>
      <p>Hi ${escapeHtml(ownerName)},</p>
      <p>Your request to create <strong>${escapeHtml(companyName)}</strong> on FactoryLedger has been approved. You can now sign in and start managing your factory ledger.</p>
      ${
        inviteCode
          ? `<p style="background: #f5f2ee; padding: 12px 16px; border-radius: 8px; font-family: monospace; font-size: 16px;"><strong>Invite Code:</strong> ${escapeHtml(inviteCode)}</p>`
          : ''
      }
      <p>
        <a href="${escapeHtml(loginUrl)}" style="display: inline-block; padding: 10px 18px; background: #059669; color: #ffffff; text-decoration: none; border-radius: 8px; font-weight: 600;">
          Sign In to Dashboard
        </a>
      </p>
    </div>
  `;

  const email = await sendEmail({ to: ownerEmail, subject, html, text }, deps);
  return { email };
}

async function notifyApplicantRejected({ companyName, ownerName, ownerEmail, reason }, deps = {}) {
  const subject = `[FactoryLedger] Update on your company request for "${companyName}"`;
  const trimmedReason = typeof reason === 'string' ? reason.trim() : '';

  const text = [
    `Hi ${ownerName},`,
    ``,
    `Your request to create "${companyName}" on FactoryLedger was rejected by the administrator.`,
    trimmedReason ? `Reason: ${trimmedReason}` : '',
    ``,
    `If you believe this was a mistake, please contact the app administrator.`,
  ]
    .filter(Boolean)
    .join('\n');

  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 560px; margin: 0 auto; color: #1f2937;">
      <h2 style="color: #dc2626; margin-bottom: 8px;">Company Request Rejected</h2>
      <p>Hi ${escapeHtml(ownerName)},</p>
      <p>Your request to create <strong>${escapeHtml(companyName)}</strong> on FactoryLedger was rejected by the administrator.</p>
      ${
        trimmedReason
          ? `<div style="background: #fef2f2; border: 1px solid #fecaca; padding: 12px 16px; border-radius: 8px; margin: 16px 0;"><strong>Reason:</strong> ${escapeHtml(trimmedReason)}</div>`
          : ''
      }
      <p style="color: #6b7280; font-size: 13px;">If you believe this was a mistake, please contact the app administrator.</p>
    </div>
  `;

  const email = await sendEmail({ to: ownerEmail, subject, html, text }, deps);
  return { email };
}

async function sendRegistrationOtp({ email, name, otp, expiresInMinutes = 10 }, deps = {}) {
  const subject = `[FactoryLedger] Your email verification code: ${otp}`;
  const text = [
    `Hi ${name},`,
    ``,
    `Your FactoryLedger email verification code is: ${otp}`,
    ``,
    `This code expires in ${expiresInMinutes} minutes. Do not share it with anyone.`,
    `If you did not try to register on FactoryLedger, you can safely ignore this email.`,
  ].join('\n');

  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 560px; margin: 0 auto; color: #1f2937;">
      <h2 style="margin-bottom: 8px;">Verify Your Email Address</h2>
      <p>Hi ${escapeHtml(name)},</p>
      <p style="color: #4b5563;">Use the 6-digit verification code below to confirm your email address for <strong>FactoryLedger</strong>:</p>
      <div style="margin: 20px 0; padding: 18px 24px; background: #faf8f5; border: 1px solid #e5e7eb; border-radius: 12px; text-align: center;">
        <span style="font-family: 'SFMono-Regular', Consolas, Menlo, monospace; font-size: 32px; font-weight: 800; letter-spacing: 8px; color: #111827;">
          ${escapeHtml(otp)}
        </span>
      </div>
      <p style="color: #4b5563; font-size: 13px;">This code expires in <strong>${escapeHtml(expiresInMinutes)} minutes</strong>. Do not share it with anyone.</p>
      <p style="color: #6b7280; font-size: 12px;">If you did not request this code, you can safely ignore this email.</p>
    </div>
  `;

  return sendEmail({ to: email, subject, html, text }, deps);
}

async function sendPasswordResetOtp({ email, name, otp, expiresInMinutes = 10 }, deps = {}) {
  const subject = `[FactoryLedger] Password reset code: ${otp}`;
  const greetingName = name || 'there';
  const text = [
    `Hi ${greetingName},`,
    ``,
    `We received a request to reset your FactoryLedger password.`,
    `Your 6-digit password reset code is: ${otp}`,
    ``,
    `This code expires in ${expiresInMinutes} minutes. Do not share it with anyone.`,
    `If you did not request a password reset, you can safely ignore this email.`,
  ].join('\n');

  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 560px; margin: 0 auto; color: #1f2937;">
      <h2 style="margin-bottom: 8px;">Reset Your Password</h2>
      <p>Hi ${escapeHtml(greetingName)},</p>
      <p style="color: #4b5563;">Use the 6-digit code below to reset your <strong>FactoryLedger</strong> password:</p>
      <div style="margin: 20px 0; padding: 18px 24px; background: #faf8f5; border: 1px solid #e5e7eb; border-radius: 12px; text-align: center;">
        <span style="font-family: 'SFMono-Regular', Consolas, Menlo, monospace; font-size: 32px; font-weight: 800; letter-spacing: 8px; color: #111827;">
          ${escapeHtml(otp)}
        </span>
      </div>
      <p style="color: #4b5563; font-size: 13px;">This code expires in <strong>${escapeHtml(expiresInMinutes)} minutes</strong>. Do not share it with anyone.</p>
      <p style="color: #6b7280; font-size: 12px;">If you did not request a password reset, you can safely ignore this email and your password will remain unchanged.</p>
    </div>
  `;

  return sendEmail({ to: email, subject, html, text }, deps);
}

async function sendPasswordChangedNotice({ email, name }, deps = {}) {
  const frontendUrl = getPrimaryFrontendUrl();
  const loginUrl = `${frontendUrl}/login`;
  const greetingName = name || 'there';
  const subject = `[FactoryLedger] Your password was changed`;
  const text = [
    `Hi ${greetingName},`,
    ``,
    `This is a confirmation that your FactoryLedger password was just changed.`,
    `All previous login sessions have been signed out for your security.`,
    ``,
    `Sign in here: ${loginUrl}`,
    `If you did not make this change, please contact the app administrator immediately.`,
  ].join('\n');

  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 560px; margin: 0 auto; color: #1f2937;">
      <h2 style="margin-bottom: 8px;">Password Changed</h2>
      <p>Hi ${escapeHtml(greetingName)},</p>
      <p style="color: #4b5563;">Your <strong>FactoryLedger</strong> password was just updated. Previous login sessions have been signed out for your security.</p>
      <p>
        <a href="${escapeHtml(loginUrl)}" style="display: inline-block; padding: 10px 18px; background: #111827; color: #ffffff; text-decoration: none; border-radius: 8px; font-weight: 600;">
          Sign In
        </a>
      </p>
      <p style="color: #6b7280; font-size: 12px;">If you did not make this change, please contact the app administrator immediately.</p>
    </div>
  `;

  return sendEmail({ to: email, subject, html, text }, deps);
}

module.exports = {
  escapeHtml,
  sendEmail,
  sendTelegramMessage,
  sendRegistrationOtp,
  sendPasswordResetOtp,
  sendPasswordChangedNotice,
  notifyAdminNewCompanyRequest,
  notifyApplicantApproved,
  notifyApplicantRejected,
};
