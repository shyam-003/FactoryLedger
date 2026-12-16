const crypto = require('crypto');

const OTP_LENGTH = 6;
const OTP_TTL_MINUTES = 10;
const OTP_RESEND_COOLDOWN_SECONDS = 60;
const OTP_MAX_ATTEMPTS = 5;

function generateOtp() {
  return String(crypto.randomInt(100000, 1000000));
}

function hashOtp(email, otp, purpose = 'register') {
  const secret = process.env.JWT_SECRET;
  if (!secret) {
    throw new Error('JWT_SECRET is required to hash OTPs');
  }
  const normalizedPurpose = String(purpose || 'register').trim().toLowerCase();
  const normalizedEmail = String(email).trim().toLowerCase();
  const normalizedOtp = String(otp).trim();
  return crypto
    .createHmac('sha256', secret)
    .update(`${normalizedPurpose}:${normalizedEmail}:${normalizedOtp}`)
    .digest('hex');
}

function verifyOtpHash(email, otp, expectedHash, purpose = 'register') {
  if (!otp || !expectedHash) return false;
  const candidate = hashOtp(email, otp, purpose);
  const bufA = Buffer.from(candidate, 'hex');
  const bufB = Buffer.from(String(expectedHash), 'hex');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function getRetryAfterSeconds(lastSentAt, now = new Date()) {
  if (!lastSentAt) return 0;
  const elapsedSeconds = (now.getTime() - new Date(lastSentAt).getTime()) / 1000;
  const remaining = Math.ceil(OTP_RESEND_COOLDOWN_SECONDS - elapsedSeconds);
  return remaining > 0 ? remaining : 0;
}

module.exports = {
  OTP_LENGTH,
  OTP_TTL_MINUTES,
  OTP_RESEND_COOLDOWN_SECONDS,
  OTP_MAX_ATTEMPTS,
  generateOtp,
  hashOtp,
  verifyOtpHash,
  getRetryAfterSeconds,
};
