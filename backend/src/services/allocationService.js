const prisma = require('../db');
const { createIncomeEntry, createOutgoingEntry } = require('./ledgerService');

/**
 * Payment allocation service.
 *
 * Payments are recorded at the customer level and settled against invoices
 * through PaymentAllocation rows — one payment can cover many invoices and
 * one invoice can be covered by many payments. Sale.received_amount,
 * pending_amount and status are DERIVED values: they are only ever written
 * by recalculateSaleTotals() from the sum of allocations, never set by hand.
 *
 * Designed so advances, overpayments, credit notes, refunds and reversals
 * can be added later: each would be a new allocation (or negative
 * allocation) source feeding the same recalculation.
 */

// Small tolerance for floating point comparisons on money values
const EPSILON = 0.01;

class AllocationError extends Error {
  constructor(message, statusCode = 400) {
    super(message);
    this.statusCode = statusCode;
  }
}

const round2 = (n) => Math.round(n * 100) / 100;

/**
 * Pure FIFO planner: given pending invoices (oldest first) and an amount,
 * returns { allocations: [{ sale_id, allocated_amount }], unallocated }.
 */
function planFifoAllocation(pendingSales, amount) {
  const allocations = [];
  let remaining = round2(amount);

  for (const sale of pendingSales) {
    if (remaining <= EPSILON) break;
    const pending = round2(sale.pending_amount);
    if (pending <= EPSILON) continue;

    const allocated = Math.min(pending, remaining);
    allocations.push({ sale_id: sale.id, allocated_amount: round2(allocated) });
    remaining = round2(remaining - allocated);
  }

  return { allocations, unallocated: remaining };
}

/**
 * Recomputes a sale's received/pending/status from the sum of its
 * allocations. The single writer of these derived fields.
 */
async function recalculateSaleTotals(tx, saleId) {
  const [sale, agg] = await Promise.all([
    tx.sale.findUnique({ where: { id: saleId }, select: { total_amount: true } }),
    tx.paymentAllocation.aggregate({
      where: { sale_id: saleId },
      _sum: { allocated_amount: true }
    })
  ]);
  if (!sale) throw new AllocationError('Sale not found during recalculation', 500);

  const received = round2(agg._sum.allocated_amount || 0);
  const pending = round2(sale.total_amount - received);

  let status = 'PENDING';
  if (pending <= EPSILON) status = 'PAID';
  else if (received > EPSILON) status = 'PARTIAL';

  return tx.sale.update({
    where: { id: saleId },
    data: {
      received_amount: received,
      pending_amount: Math.max(0, pending),
      status
    }
  });
}

/**
 * Active, not-fully-paid invoices for a client, oldest first (FIFO order).
 */
function getPendingSales(db, { company_id, client_id }) {
  return db.sale.findMany({
    where: {
      company_id,
      client_id,
      is_active: true,
      pending_amount: { gt: EPSILON }
    },
    orderBy: [{ date: 'asc' }, { created_at: 'asc' }],
    select: {
      id: true,
      work_description: true,
      date: true,
      total_amount: true,
      received_amount: true,
      pending_amount: true,
      status: true
    }
  });
}

/**
 * Validates a manual allocation plan against the client's pending invoices.
 * Returns the normalized allocation list.
 */
function validateManualAllocations(pendingSales, requestedAllocations, paymentAmount) {
  if (!Array.isArray(requestedAllocations) || requestedAllocations.length === 0) {
    throw new AllocationError('Manual mode requires at least one allocation');
  }

  const pendingById = new Map(pendingSales.map(s => [s.id, s]));
  const seen = new Set();
  const normalized = [];
  let total = 0;

  for (const entry of requestedAllocations) {
    const allocated = round2(parseFloat(entry.allocated_amount));
    if (!entry.sale_id || seen.has(entry.sale_id)) {
      throw new AllocationError('Each allocation must reference a distinct invoice');
    }
    seen.add(entry.sale_id);

    if (!Number.isFinite(allocated) || allocated < 0) {
      throw new AllocationError('Allocated amounts must be zero or positive numbers');
    }
    if (allocated === 0) continue;

    const sale = pendingById.get(entry.sale_id);
    if (!sale) {
      throw new AllocationError('One of the invoices is not a pending invoice for this customer');
    }
    if (allocated > sale.pending_amount + EPSILON) {
      throw new AllocationError(
        `Allocation of ₹${allocated} exceeds pending amount ₹${sale.pending_amount} for invoice "${sale.work_description}"`
      );
    }

    normalized.push({ sale_id: entry.sale_id, allocated_amount: allocated });
    total = round2(total + allocated);
  }

  if (normalized.length === 0) {
    throw new AllocationError('Manual mode requires at least one non-zero allocation');
  }
  if (total > paymentAmount + EPSILON) {
    throw new AllocationError('Allocated total cannot exceed the payment amount');
  }
  if (Math.abs(total - paymentAmount) > EPSILON) {
    throw new AllocationError(
      `Payment must be fully allocated: payment is ₹${paymentAmount} but allocations total ₹${total}. ` +
      'Advance/unallocated payments are not supported yet.'
    );
  }

  return normalized;
}

/**
 * Records a customer payment and settles it against invoices, atomically.
 *
 * @param {object} params
 * @param {string} params.company_id
 * @param {string} params.client_id
 * @param {number} params.amount
 * @param {string} [params.payment_method]
 * @param {string|Date} [params.payment_date]
 * @param {string} [params.reference_number]
 * @param {string} [params.notes]
 * @param {'auto'|'manual'} [params.mode='auto']
 * @param {Array<{sale_id: string, allocated_amount: number}>} [params.allocations] - manual mode plan
 * @returns {{ payment, allocations, updatedSales }}
 */
async function receivePayment(params, existingTx = null) {
  const {
    company_id, client_id, payment_method, reference_number, notes,
    mode = 'auto'
  } = params;

  const amount = round2(parseFloat(params.amount));
  if (!Number.isFinite(amount) || amount <= 0) {
    throw new AllocationError('Payment amount must be greater than zero');
  }
  if (!client_id) {
    throw new AllocationError('client_id is required');
  }
  if (!['auto', 'manual'].includes(mode)) {
    throw new AllocationError('Allocation mode must be "auto" or "manual"');
  }

  const paymentDate = params.payment_date ? new Date(params.payment_date) : new Date();
  if (Number.isNaN(paymentDate.getTime())) {
    throw new AllocationError('Invalid payment date');
  }
  if (paymentDate > new Date()) {
    throw new AllocationError('Payment date cannot be in the future');
  }

  const run = async (tx) => {
    const client = await tx.client.findFirst({
      where: { id: client_id, company_id, is_active: true }
    });
    if (!client) throw new AllocationError('Client not found for this company', 404);

    // Read pending invoices inside the transaction so concurrent payments
    // against the same client validate against consistent balances.
    const pendingSales = await getPendingSales(tx, { company_id, client_id });

    let plan;
    if (mode === 'auto') {
      const { allocations, unallocated } = planFifoAllocation(pendingSales, amount);
      if (unallocated > EPSILON) {
        const outstanding = round2(pendingSales.reduce((s, sale) => s + sale.pending_amount, 0));
        throw new AllocationError(
          `Payment of ₹${amount} exceeds the customer's outstanding balance of ₹${outstanding}. ` +
          'Advance/unallocated payments are not supported yet.'
        );
      }
      if (allocations.length === 0) {
        throw new AllocationError('This customer has no pending invoices to allocate against');
      }
      plan = allocations;
    } else {
      plan = validateManualAllocations(pendingSales, params.allocations, amount);
    }

    const payment = await tx.payment.create({
      data: {
        client_id,
        company_id,
        amount,
        payment_method: payment_method || null,
        payment_date: paymentDate,
        reference_number: reference_number || null,
        notes: notes || null
      }
    });

    await tx.paymentAllocation.createMany({
      data: plan.map(a => ({
        payment_id: payment.id,
        sale_id: a.sale_id,
        allocated_amount: a.allocated_amount
      }))
    });

    const updatedSales = [];
    for (const a of plan) {
      updatedSales.push(await recalculateSaleTotals(tx, a.sale_id));
    }

    await createIncomeEntry(tx, {
      company_id,
      amount,
      reference_type: 'Payment',
      reference_id: payment.id,
      description: `Payment received from ${client.name}` +
        (reference_number ? ` (Ref: ${reference_number})` : ''),
      transaction_date: paymentDate
    });

    const allocations = await tx.paymentAllocation.findMany({
      where: { payment_id: payment.id },
      include: { sale: { select: { work_description: true, status: true, pending_amount: true } } }
    });

    return { payment, allocations, updatedSales };
  };

  return existingTx ? run(existingTx) : prisma.$transaction(run);
}

/**
 * Pure FIFO planner for purchases: given pending purchases (oldest first) and an amount,
 * returns { allocations: [{ purchase_id, allocated_amount }], unallocated }.
 */
function planVendorFifoAllocation(pendingPurchases, amount) {
  const allocations = [];
  let remaining = round2(amount);

  for (const purchase of pendingPurchases) {
    if (remaining <= EPSILON) break;
    const pending = round2(purchase.pending_amount);
    if (pending <= EPSILON) continue;

    const allocated = Math.min(pending, remaining);
    allocations.push({ purchase_id: purchase.id, allocated_amount: round2(allocated) });
    remaining = round2(remaining - allocated);
  }

  return { allocations, unallocated: remaining };
}

/**
 * Recomputes a purchase's paid/pending/status from the sum of its
 * allocations. The single writer of these derived fields.
 */
async function recalculatePurchaseTotals(tx, purchaseId) {
  const [purchase, agg] = await Promise.all([
    tx.purchase.findUnique({ where: { id: purchaseId }, select: { total_amount: true } }),
    tx.vendorPaymentAllocation.aggregate({
      where: { purchase_id: purchaseId },
      _sum: { allocated_amount: true }
    })
  ]);
  if (!purchase) throw new AllocationError('Purchase not found during recalculation', 500);

  const paid = round2(agg._sum.allocated_amount || 0);
  const pending = round2(purchase.total_amount - paid);

  let status = 'PENDING';
  if (pending <= EPSILON) status = 'PAID';
  else if (paid > EPSILON) status = 'PARTIAL';

  return tx.purchase.update({
    where: { id: purchaseId },
    data: {
      paid_amount: paid,
      pending_amount: Math.max(0, pending),
      status
    }
  });
}

/**
 * Active, not-fully-paid purchases for a vendor, oldest first (FIFO order).
 */
function getPendingPurchases(db, { company_id, vendor_id }) {
  return db.purchase.findMany({
    where: {
      company_id,
      vendor_id,
      is_active: true,
      pending_amount: { gt: EPSILON }
    },
    orderBy: [{ date: 'asc' }, { created_at: 'asc' }],
    select: {
      id: true,
      description: true,
      date: true,
      total_amount: true,
      paid_amount: true,
      pending_amount: true,
      status: true
    }
  });
}

/**
 * Validates a manual allocation plan against the vendor's pending purchases.
 * Returns the normalized allocation list.
 */
function validateManualVendorAllocations(pendingPurchases, requestedAllocations, paymentAmount) {
  if (!Array.isArray(requestedAllocations) || requestedAllocations.length === 0) {
    throw new AllocationError('Manual mode requires at least one allocation');
  }

  const pendingById = new Map(pendingPurchases.map(p => [p.id, p]));
  const seen = new Set();
  const normalized = [];
  let total = 0;

  for (const entry of requestedAllocations) {
    const allocated = round2(parseFloat(entry.allocated_amount));
    if (!entry.purchase_id || seen.has(entry.purchase_id)) {
      throw new AllocationError('Each allocation must reference a distinct purchase');
    }
    seen.add(entry.purchase_id);

    if (!Number.isFinite(allocated) || allocated < 0) {
      throw new AllocationError('Allocated amounts must be zero or positive numbers');
    }
    if (allocated === 0) continue;

    const purchase = pendingById.get(entry.purchase_id);
    if (!purchase) {
      throw new AllocationError('One of the purchases is not a pending purchase for this vendor');
    }
    if (allocated > purchase.pending_amount + EPSILON) {
      throw new AllocationError(
        `Allocation of ₹${allocated} exceeds pending amount ₹${purchase.pending_amount} for purchase "${purchase.description}"`
      );
    }

    normalized.push({ purchase_id: entry.purchase_id, allocated_amount: allocated });
    total = round2(total + allocated);
  }

  if (normalized.length === 0) {
    throw new AllocationError('Manual mode requires at least one non-zero allocation');
  }
  if (total > paymentAmount + EPSILON) {
    throw new AllocationError('Allocated total cannot exceed the payment amount');
  }
  if (Math.abs(total - paymentAmount) > EPSILON) {
    throw new AllocationError(
      `Payment must be fully allocated: payment is ₹${paymentAmount} but allocations total ₹${total}. ` +
      'Advance/unallocated payments are not supported yet.'
    );
  }

  return normalized;
}

/**
 * Records a vendor payment and settles it against purchases, atomically.
 */
async function recordVendorPayment(params, existingTx = null) {
  const {
    company_id, vendor_id, payment_method, reference_number, notes,
    mode = 'auto'
  } = params;

  const amount = round2(parseFloat(params.amount));
  if (!Number.isFinite(amount) || amount <= 0) {
    throw new AllocationError('Payment amount must be greater than zero');
  }
  if (!vendor_id) {
    throw new AllocationError('vendor_id is required');
  }
  if (!['auto', 'manual'].includes(mode)) {
    throw new AllocationError('Allocation mode must be "auto" or "manual"');
  }

  const paymentDate = params.payment_date ? new Date(params.payment_date) : new Date();
  if (Number.isNaN(paymentDate.getTime())) {
    throw new AllocationError('Invalid payment date');
  }
  if (paymentDate > new Date()) {
    throw new AllocationError('Payment date cannot be in the future');
  }

  const run = async (tx) => {
    const vendor = await tx.vendor.findFirst({
      where: { id: vendor_id, company_id, is_active: true }
    });
    if (!vendor) throw new AllocationError('Vendor not found for this company', 404);

    const pendingPurchases = await getPendingPurchases(tx, { company_id, vendor_id });

    let plan;
    if (mode === 'auto') {
      const { allocations, unallocated } = planVendorFifoAllocation(pendingPurchases, amount);
      if (unallocated > EPSILON) {
        const outstanding = round2(pendingPurchases.reduce((s, p) => s + p.pending_amount, 0));
        throw new AllocationError(
          `Payment of ₹${amount} exceeds the vendor's outstanding balance of ₹${outstanding}. ` +
          'Advance/unallocated payments are not supported yet.'
        );
      }
      if (allocations.length === 0) {
        throw new AllocationError('This vendor has no pending purchases to allocate against');
      }
      plan = allocations;
    } else {
      plan = validateManualVendorAllocations(pendingPurchases, params.allocations, amount);
    }

    const payment = await tx.vendorPayment.create({
      data: {
        vendor_id,
        company_id,
        amount,
        payment_method: payment_method || null,
        payment_date: paymentDate,
        reference_number: reference_number || null,
        notes: notes || null
      }
    });

    await tx.vendorPaymentAllocation.createMany({
      data: plan.map(a => ({
        payment_id: payment.id,
        purchase_id: a.purchase_id,
        allocated_amount: a.allocated_amount
      }))
    });

    const updatedPurchases = [];
    for (const a of plan) {
      updatedPurchases.push(await recalculatePurchaseTotals(tx, a.purchase_id));
    }

    await createOutgoingEntry(tx, {
      company_id,
      amount,
      reference_type: 'VendorPayment',
      reference_id: payment.id,
      description: `Payment to ${vendor.name}` +
        (reference_number ? ` (Ref: ${reference_number})` : ''),
      transaction_date: paymentDate
    });

    const allocations = await tx.vendorPaymentAllocation.findMany({
      where: { payment_id: payment.id },
      include: { purchase: { select: { description: true, status: true, pending_amount: true } } }
    });

    return { payment, allocations, updatedPurchases };
  };

  return existingTx ? run(existingTx) : prisma.$transaction(run);
}

module.exports = {
  AllocationError,
  planFifoAllocation,
  validateManualAllocations,
  recalculateSaleTotals,
  getPendingSales,
  receivePayment,

  planVendorFifoAllocation,
  recalculatePurchaseTotals,
  getPendingPurchases,
  validateManualVendorAllocations,
  recordVendorPayment
};
