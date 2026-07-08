const { format } = require('date-fns');

function sanitizeForFilename(value) {
  return (value || '').replace(/[^a-zA-Z0-9-_ ]/g, '').trim().replace(/\s+/g, '-');
}

/**
 * Builds a consistent export filename: CompanyName-Label-yyyy-MM-dd.xlsx
 * Label is the customer/vendor/employee name for a party statement, or a
 * report name (e.g. "Sales-Report") for a report export.
 */
function buildExportFilename(companyName, label) {
  const safeCompany = sanitizeForFilename(companyName) || 'Company';
  const safeLabel = sanitizeForFilename(label) || 'Statement';
  const dateStr = format(new Date(), 'yyyy-MM-dd');
  return `${safeCompany}-${safeLabel}-${dateStr}.xlsx`;
}

module.exports = { buildExportFilename, sanitizeForFilename };
