const {
  isCompanyApprovalRequired,
  isEmailVerificationRequired,
  getPrimaryFrontendUrl,
} = require('./approvalConfig');

describe('approvalConfig', () => {
  const origApproval = process.env.REQUIRE_COMPANY_APPROVAL;
  const origEmailVerify = process.env.REQUIRE_EMAIL_VERIFICATION;
  const origFrontend = process.env.FRONTEND_URL;

  afterEach(() => {
    if (origApproval === undefined) delete process.env.REQUIRE_COMPANY_APPROVAL;
    else process.env.REQUIRE_COMPANY_APPROVAL = origApproval;

    if (origEmailVerify === undefined) delete process.env.REQUIRE_EMAIL_VERIFICATION;
    else process.env.REQUIRE_EMAIL_VERIFICATION = origEmailVerify;

    if (origFrontend === undefined) delete process.env.FRONTEND_URL;
    else process.env.FRONTEND_URL = origFrontend;
  });

  test('defaults to true when REQUIRE_COMPANY_APPROVAL is unset', () => {
    delete process.env.REQUIRE_COMPANY_APPROVAL;
    expect(isCompanyApprovalRequired()).toBe(true);
  });

  test('defaults to true when REQUIRE_EMAIL_VERIFICATION is unset and respects false', () => {
    delete process.env.REQUIRE_EMAIL_VERIFICATION;
    expect(isEmailVerificationRequired()).toBe(true);

    process.env.REQUIRE_EMAIL_VERIFICATION = 'false';
    expect(isEmailVerificationRequired()).toBe(false);
  });

  test.each(['false', 'FALSE', '0', 'no', 'off'])('returns false for %s', (val) => {
    process.env.REQUIRE_COMPANY_APPROVAL = val;
    expect(isCompanyApprovalRequired()).toBe(false);
  });

  test.each(['true', 'TRUE', '1', 'yes'])('returns true for %s', (val) => {
    process.env.REQUIRE_COMPANY_APPROVAL = val;
    expect(isCompanyApprovalRequired()).toBe(true);
  });

  test('extracts first URL and trims trailing slashes', () => {
    process.env.FRONTEND_URL = 'https://app.example.com/, https://staging.example.com';
    expect(getPrimaryFrontendUrl()).toBe('https://app.example.com');
  });
});
