const {
  OTP_RESEND_COOLDOWN_SECONDS,
  generateOtp,
  hashOtp,
  verifyOtpHash,
  getRetryAfterSeconds,
} = require('./otp');

describe('otp utils', () => {
  const origSecret = process.env.JWT_SECRET;

  beforeEach(() => {
    process.env.JWT_SECRET = 'test-otp-secret';
  });

  afterAll(() => {
    process.env.JWT_SECRET = origSecret;
  });

  test('generateOtp produces a 6-digit numeric string', () => {
    for (let i = 0; i < 20; i += 1) {
      const code = generateOtp();
      expect(code).toMatch(/^\d{6}$/);
    }
  });

  test('hashOtp and verifyOtpHash verify matching email + code and isolate purposes', () => {
    const regHash = hashOtp('Amar@Gmail.com', '482910', 'register');
    const resetHash = hashOtp('Amar@Gmail.com', '482910', 'reset');
    expect(regHash).not.toBe(resetHash);

    expect(verifyOtpHash('amar@gmail.com', '482910', regHash, 'register')).toBe(true);
    expect(verifyOtpHash('amar@gmail.com', '482910', regHash, 'reset')).toBe(false);
    expect(verifyOtpHash('amar@gmail.com', '482910', resetHash, 'reset')).toBe(true);
    expect(verifyOtpHash('amar@gmail.com', '482911', regHash, 'register')).toBe(false);
    expect(verifyOtpHash('other@gmail.com', '482910', regHash, 'register')).toBe(false);
    expect(verifyOtpHash('amar@gmail.com', '', regHash, 'register')).toBe(false);
  });

  test('getRetryAfterSeconds enforces resend cooldown', () => {
    const now = new Date('2026-12-16T10:00:30.000Z');
    const sent20sAgo = new Date('2026-12-16T10:00:10.000Z');
    const sent90sAgo = new Date('2026-12-16T09:59:00.000Z');

    expect(getRetryAfterSeconds(sent20sAgo, now)).toBe(OTP_RESEND_COOLDOWN_SECONDS - 20);
    expect(getRetryAfterSeconds(sent90sAgo, now)).toBe(0);
    expect(getRetryAfterSeconds(null, now)).toBe(0);
  });
});
