const toDayKey = (date) => {
  if (!date) return 0;
  const d = new Date(date);
  if (Number.isNaN(d.getTime())) return 0;
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
};

/**
 * Compares two invoice/sale/purchase records by calendar day first,
 * then by invoice_number/reference (natural numeric order, e.g. 289 < 290 < 1000),
 * then by created_at.
 *
 * @param {object} a
 * @param {object} b
 * @param {'asc'|'desc'} [direction='desc']
 */
function compareInvoicesByDateAndNumber(a, b, direction = 'desc') {
  const mult = direction === 'asc' ? 1 : -1;

  const dayDiff = toDayKey(a.date) - toDayKey(b.date);
  if (dayDiff !== 0) return dayDiff * mult;

  const aInv = String(a.invoice_number ?? a.reference ?? '').trim();
  const bInv = String(b.invoice_number ?? b.reference ?? '').trim();
  if (aInv && bInv) {
    const invDiff = aInv.localeCompare(bInv, undefined, { numeric: true, sensitivity: 'base' });
    if (invDiff !== 0) return invDiff * mult;
  } else if (aInv !== bInv) {
    const tDiff = new Date(a.created_at || a.date || 0) - new Date(b.created_at || b.date || 0);
    if (tDiff !== 0) return tDiff * mult;
    return aInv ? -1 : 1;
  }

  const createdDiff = new Date(a.created_at || 0) - new Date(b.created_at || 0);
  if (createdDiff !== 0) return createdDiff * mult;

  return String(a.id || '').localeCompare(String(b.id || '')) * mult;
}

function sortInvoices(list = [], direction = 'desc') {
  return [...list].sort((a, b) => compareInvoicesByDateAndNumber(a, b, direction));
}

module.exports = {
  toDayKey,
  compareInvoicesByDateAndNumber,
  sortInvoices
};
