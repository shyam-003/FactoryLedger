const {
  escapeHtml,
  sendRegistrationOtp,
  sendPasswordResetOtp,
  sendPasswordChangedNotice,
  notifyAdminNewCompanyRequest,
  notifyApplicantApproved,
  notifyApplicantRejected,
} = require('./notificationService');

describe('notificationService', () => {
  const envKeys = [
    'BREVO_API_KEY',
    'RESEND_API_KEY',
    'EMAIL_FROM',
    'SMTP_HOST',
    'SMTP_PORT',
    'SMTP_USER',
    'SMTP_PASS',
    'ADMIN_EMAIL',
    'ADMIN_NOTIFY_EMAIL',
    'TELEGRAM_BOT_TOKEN',
    'TELEGRAM_CHAT_ID',
    'FRONTEND_URL',
  ];
  const savedEnv = {};

  beforeEach(() => {
    for (const key of envKeys) {
      savedEnv[key] = process.env[key];
      delete process.env[key];
    }
    process.env.FRONTEND_URL = 'https://ledger.example.com';
  });

  afterEach(() => {
    for (const key of envKeys) {
      if (savedEnv[key] === undefined) delete process.env[key];
      else process.env[key] = savedEnv[key];
    }
  });

  test('escapeHtml escapes HTML special characters', () => {
    expect(escapeHtml('<script>"A & B"</script>')).toBe('&lt;script&gt;&quot;A &amp; B&quot;&lt;/script&gt;');
  });

  test('skips cleanly when neither email nor Telegram is configured', async () => {
    const result = await notifyAdminNewCompanyRequest({
      companyName: 'Acme Corp',
      ownerName: 'Jane Doe',
      ownerEmail: 'jane@acme.com',
      companyId: 'comp-1',
    });

    expect(result.email.skipped).toBe(true);
    expect(result.telegram.skipped).toBe(true);
  });

  test('sends both Resend email and Telegram alert for new company request', async () => {
    process.env.RESEND_API_KEY = 're_test_key';
    process.env.ADMIN_NOTIFY_EMAIL = 'creator@example.com';
    process.env.TELEGRAM_BOT_TOKEN = 'bot-token';
    process.env.TELEGRAM_CHAT_ID = '12345';

    const mockFetch = jest.fn().mockResolvedValue({
      ok: true,
      text: async () => '{}',
    });

    const result = await notifyAdminNewCompanyRequest(
      {
        companyName: 'Apex <Steel> & Co',
        ownerName: 'Raj',
        ownerEmail: 'raj@apex.com',
        companyId: 'comp-2',
      },
      { fetch: mockFetch }
    );

    expect(result.email).toEqual({ sent: true, provider: 'resend' });
    expect(result.telegram).toEqual({ sent: true, provider: 'telegram' });
    expect(mockFetch).toHaveBeenCalledTimes(2);

    const resendCall = mockFetch.mock.calls.find(([url]) => url.includes('resend.com'));
    const telegramCall = mockFetch.mock.calls.find(([url]) => url.includes('api.telegram.org'));
    expect(resendCall).toBeDefined();
    expect(telegramCall).toBeDefined();

    const telegramPayload = JSON.parse(telegramCall[1].body);
    expect(telegramPayload.chat_id).toBe('12345');
    expect(telegramPayload.text).toContain('Apex &lt;Steel&gt; &amp; Co');
    expect(telegramPayload.text).toContain('https://ledger.example.com/admin/requests');
  });

  test('sends applicant approved & rejected emails via SMTP when configured', async () => {
    process.env.SMTP_HOST = 'smtp.example.com';
    process.env.SMTP_PORT = '587';
    process.env.SMTP_USER = 'noreply@example.com';
    process.env.SMTP_PASS = 'secret';

    const sendMail = jest.fn().mockResolvedValue({ messageId: 'msg-1' });
    const mockNodemailer = { createTransport: jest.fn(() => ({ sendMail })) };

    const approvedRes = await notifyApplicantApproved(
      {
        companyName: 'Apex Ltd',
        ownerName: 'Raj',
        ownerEmail: 'raj@apex.com',
        inviteCode: 'COMP-ABC123',
      },
      { nodemailer: mockNodemailer }
    );
    expect(approvedRes.email).toEqual({ sent: true, provider: 'smtp' });
    expect(sendMail).toHaveBeenCalledWith(
      expect.objectContaining({
        to: 'raj@apex.com',
        text: expect.stringContaining('COMP-ABC123'),
      })
    );

    const rejectedRes = await notifyApplicantRejected(
      {
        companyName: 'Apex Ltd',
        ownerName: 'Raj',
        ownerEmail: 'raj@apex.com',
        reason: 'Duplicate registration',
      },
      { nodemailer: mockNodemailer }
    );
    expect(rejectedRes.email).toEqual({ sent: true, provider: 'smtp' });
    expect(sendMail).toHaveBeenLastCalledWith(
      expect.objectContaining({
        to: 'raj@apex.com',
        text: expect.stringContaining('Duplicate registration'),
      })
    );
  });

  test('sendRegistrationOtp sends 6-digit OTP email via configured provider', async () => {
    process.env.SMTP_HOST = 'smtp.example.com';
    process.env.SMTP_PORT = '587';
    process.env.SMTP_USER = 'noreply@example.com';
    process.env.SMTP_PASS = 'secret';

    const sendMail = jest.fn().mockResolvedValue({ messageId: 'otp-1' });
    const mockNodemailer = { createTransport: jest.fn(() => ({ sendMail })) };

    const res = await sendRegistrationOtp(
      { email: 'amar@gmail.com', name: 'Amar', otp: '654321', expiresInMinutes: 10 },
      { nodemailer: mockNodemailer }
    );

    expect(res).toEqual({ sent: true, provider: 'smtp' });
    expect(sendMail).toHaveBeenCalledWith(
      expect.objectContaining({
        to: 'amar@gmail.com',
        subject: expect.stringContaining('654321'),
        html: expect.stringContaining('654321'),
      })
    );
  });

  test('sendRegistrationOtp sends via Brevo HTTPS API when BREVO_API_KEY is set', async () => {
    process.env.BREVO_API_KEY = 'xkeysib-test-key';
    process.env.EMAIL_FROM = 'FactoryLedger <owner@gmail.com>';

    const mockFetch = jest.fn().mockResolvedValue({
      ok: true,
      text: async () => '{"messageId":"<123>"}',
    });

    const res = await sendRegistrationOtp(
      { email: 'masc2417@gmail.com', name: 'Test User', otp: '112233', expiresInMinutes: 10 },
      { fetch: mockFetch }
    );

    expect(res).toEqual({ sent: true, provider: 'brevo' });
    expect(mockFetch).toHaveBeenCalledWith(
      'https://api.brevo.com/v3/smtp/email',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({ 'api-key': 'xkeysib-test-key' }),
      })
    );
    const body = JSON.parse(mockFetch.mock.calls[0][1].body);
    expect(body.sender).toEqual({ name: 'FactoryLedger', email: 'owner@gmail.com' });
    expect(body.to).toEqual([{ email: 'masc2417@gmail.com' }]);
    expect(body.htmlContent).toContain('112233');
  });

  test('sendPasswordResetOtp and sendPasswordChangedNotice send via Brevo', async () => {
    process.env.BREVO_API_KEY = 'xkeysib-test-key';
    process.env.EMAIL_FROM = 'FactoryLedger <owner@gmail.com>';

    const mockFetch = jest.fn().mockResolvedValue({
      ok: true,
      text: async () => '{"messageId":"<456>"}',
    });

    const resetRes = await sendPasswordResetOtp(
      { email: 'user@example.com', name: 'Amar', otp: '998877', expiresInMinutes: 10 },
      { fetch: mockFetch }
    );
    expect(resetRes).toEqual({ sent: true, provider: 'brevo' });

    const resetBody = JSON.parse(mockFetch.mock.calls[0][1].body);
    expect(resetBody.subject).toContain('998877');
    expect(resetBody.htmlContent).toContain('998877');

    const noticeRes = await sendPasswordChangedNotice(
      { email: 'user@example.com', name: 'Amar' },
      { fetch: mockFetch }
    );
    expect(noticeRes).toEqual({ sent: true, provider: 'brevo' });
  });
});
