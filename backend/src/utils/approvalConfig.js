function parseBooleanFlag(raw, defaultValue = true) {
  if (raw === undefined || raw === null || String(raw).trim() === '') {
    return defaultValue;
  }
  const normalized = String(raw).trim().toLowerCase();
  return !['false', '0', 'no', 'off'].includes(normalized);
}

/**
 * Controls whether new company registrations require SUPER_ADMIN approval.
 * Defaults to true for web deployments unless explicitly disabled via
 * REQUIRE_COMPANY_APPROVAL=false (e.g. for offline Electron desktop builds).
 */
function isCompanyApprovalRequired() {
  return parseBooleanFlag(process.env.REQUIRE_COMPANY_APPROVAL, true);
}

/**
 * Controls whether new registrations must verify their email address via a
 * 6-digit OTP before creating a User / Company request.
 * Defaults to true unless explicitly disabled via REQUIRE_EMAIL_VERIFICATION=false.
 */
function isEmailVerificationRequired() {
  return parseBooleanFlag(process.env.REQUIRE_EMAIL_VERIFICATION, true);
}

function getPrimaryFrontendUrl() {
  const raw = process.env.FRONTEND_URL || 'http://localhost:5173';
  return raw.split(',')[0].trim().replace(/\/+$/, '');
}

module.exports = {
  isCompanyApprovalRequired,
  isEmailVerificationRequired,
  getPrimaryFrontendUrl,
};
