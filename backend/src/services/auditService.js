const prisma = require('../db');
const logger = require('../utils/logger');
const { round2 } = require('../utils/amount');

function formatRupees(value) {
  const num = Number(value || 0);
  if (!Number.isFinite(num)) return '₹0';
  const hasDecimals = Math.abs(num - Math.round(num)) > 0.001;
  return `₹${num.toLocaleString('en-IN', {
    minimumFractionDigits: hasDecimals ? 2 : 0,
    maximumFractionDigits: 2,
  })}`;
}

function normalizeDiffValue(value) {
  if (value === undefined || value === null) return null;
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value.toISOString().slice(0, 10);
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    return trimmed === '' ? null : trimmed;
  }
  if (typeof value === 'number') {
    return Number.isFinite(value) ? round2(value) : null;
  }
  return value;
}

/**
 * Computes a clean field-level before/after diff for UPDATE audit events.
 * `fields` can be strings or `{ key, label }` objects.
 * Returns null if no tracked fields changed.
 */
function computeDiff(before = {}, after = {}, fields = []) {
  const diff = {};
  for (const spec of fields) {
    const key = typeof spec === 'string' ? spec : spec.key;
    const label = typeof spec === 'string' ? key : (spec.label || key);
    const fromVal = normalizeDiffValue(before?.[key]);
    const toVal = normalizeDiffValue(after?.[key]);

    if (fromVal !== toVal) {
      diff[key] = { label, from: fromVal, to: toVal };
    }
  }
  return Object.keys(diff).length > 0 ? diff : null;
}

function getRequestIp(req) {
  if (!req) return null;
  const forwarded = req.headers?.['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim()) {
    return forwarded.split(',')[0].trim();
  }
  return req.ip || req.socket?.remoteAddress || null;
}

/**
 * Safely writes an immutable AuditLog entry. Never throws so business
 * transactions are never disrupted by logging failures.
 */
async function recordAuditLog(
  { req, companyId, user, action, entityType, entityId = null, summary, changes = null },
  deps = {}
) {
  try {
    const db = deps.prisma || prisma;
    const actor = user || req?.user;
    const targetCompanyId = companyId || actor?.company_id;

    if (!targetCompanyId || !action || !entityType || !summary) {
      return null;
    }

    return await db.auditLog.create({
      data: {
        company_id: targetCompanyId,
        user_id: actor?.id || null,
        user_name: actor?.name || actor?.email || 'System',
        user_email: actor?.email || null,
        user_role: actor?.role || 'SYSTEM',
        action: String(action).toUpperCase(),
        entity_type: String(entityType).toUpperCase(),
        entity_id: entityId ? String(entityId) : null,
        summary: String(summary).slice(0, 500),
        changes: changes && Object.keys(changes).length > 0 ? changes : undefined,
        ip_address: getRequestIp(req),
      },
    });
  } catch (err) {
    logger.error(`Failed to record audit log (${action} ${entityType})`, err);
    return null;
  }
}

module.exports = {
  formatRupees,
  normalizeDiffValue,
  computeDiff,
  getRequestIp,
  recordAuditLog,
};
