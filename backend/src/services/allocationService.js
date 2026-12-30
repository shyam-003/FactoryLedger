const prisma = require('../db');
const { createIncomeEntry, createOutgoingEntry } = require('./ledgerService');
const { AMOUNT_EPSILON, parseAmount, round2 } = require('../utils/amount');
const { parseValidatedDate } = require('../utils/recordGuards');

function resolvePaymentDateOrThrow(rawDate, label = 'Payment date') {
  if (rawDate === undefined || rawDate === null || (typeof rawDate === 'string' && rawDate.trim() === '')) {
    return new Date();
  }
  const result = parseValidatedDate(rawDate, { label, allowEmpty: false, allowFuture: false });
  if (result.error) {
    throw new AllocationError(result.error, 400);
  }
  return result.date;
}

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

// Small tolerance for floating point comparisons on 2-decimal money values
const EPSILON = AMOUNT_EPSILON;

class AllocationError extends Error {
  constructor(message, statusCode = 400) {
    super(message);
    this.statusCode = statusCode;
  }
}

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
      document_type: 'INVOICE',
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
  if (!Array.isArray(requestedAllocations)) {
    throw new AllocationError('Manual mode allocations must be an array');
  }

  const pendingById = new Map(pendingSales.map(s => [s.id, s]));
  const seen = new Set();
  const normalized = [];
  let total = 0;

  for (const entry of requestedAllocations) {
    if (!entry.sale_id || seen.has(entry.sale_id)) {
      throw new AllocationError('Each allocation must reference a distinct invoice');
    }
    seen.add(entry.sale_id);

    const parsedAllocation = parseAmount(entry.allocated_amount, {
      allowZero: true,
      fieldName: 'Allocated amount'
    });
    if (parsedAllocation.error) {
      throw new AllocationError(
        parsedAllocation.error.includes('decimal')
          ? parsedAllocation.error
          : 'Allocated amounts must be zero or positive numbers'
      );
    }
    const allocated = parsedAllocation.value;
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

  if (total > paymentAmount + EPSILON) {
    throw new AllocationError('Allocated total cannot exceed the payment amount');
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

  const amountResult = parseAmount(params.amount, { fieldName: 'Payment amount' });
  if (amountResult.error) {
    throw new AllocationError(amountResult.error);
  }
  const amount = amountResult.value;
  if (!client_id) {
    throw new AllocationError('client_id is required');
  }
  if (!['auto', 'manual'].includes(mode)) {
    throw new AllocationError('Allocation mode must be "auto" or "manual"');
  }

  const paymentDate = resolvePaymentDateOrThrow(params.payment_date, 'Payment date');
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
    let unallocated = 0;
    if (mode === 'auto') {
      const fifo = planFifoAllocation(pendingSales, amount);
      plan = fifo.allocations;
      unallocated = fifo.unallocated;
    } else {
      plan = validateManualAllocations(pendingSales, params.allocations || [], amount);
      const allocatedSum = round2(plan.reduce((sum, a) => sum + a.allocated_amount, 0));
      unallocated = Math.max(0, round2(amount - allocatedSum));
    }

    const payment = await tx.payment.create({
      data: {
        client_id,
        company_id,
        transaction_type: 'PAYMENT',
        amount,
        payment_method: payment_method || null,
        payment_date: paymentDate,
        reference_number: reference_number || null,
        notes: notes || null
      }
    });

    if (plan.length > 0) {
      await tx.paymentAllocation.createMany({
        data: plan.map(a => ({
          payment_id: payment.id,
          sale_id: a.sale_id,
          allocated_amount: a.allocated_amount
        }))
      });
    }

    const updatedSalesById = new Map();
    for (const a of plan) {
      const updated = await recalculateSaleTotals(tx, a.sale_id);
      updatedSalesById.set(updated.id, updated);
    }

    if (mode === 'manual' && unallocated > EPSILON) {
      await reallocateClientUnallocatedPayments(tx, { company_id, client_id });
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

    const finalAllocated = round2(allocations.reduce((sum, a) => sum + (a.allocated_amount || 0), 0));
    unallocated = Math.max(0, round2(amount - finalAllocated));

    if (mode === 'manual' && allocations.length > 0) {
      for (const a of allocations) {
        if (!updatedSalesById.has(a.sale_id)) {
          const saleRow = await tx.sale.findUnique({ where: { id: a.sale_id } });
          if (saleRow) updatedSalesById.set(saleRow.id, saleRow);
        }
      }
    }

    return { payment, allocations, unallocated, updatedSales: Array.from(updatedSalesById.values()) };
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
      document_type: 'INVOICE',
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
  if (!Array.isArray(requestedAllocations)) {
    throw new AllocationError('Allocations must be an array');
  }
  if (requestedAllocations.length === 0) {
    return [];
  }

  const pendingById = new Map(pendingPurchases.map(p => [p.id, p]));
  const seen = new Set();
  const normalized = [];
  let total = 0;

  for (const entry of requestedAllocations) {
    if (!entry.purchase_id || seen.has(entry.purchase_id)) {
      throw new AllocationError('Each allocation must reference a distinct purchase');
    }
    seen.add(entry.purchase_id);

    const parsedAllocation = parseAmount(entry.allocated_amount, {
      allowZero: true,
      fieldName: 'Allocated amount'
    });
    if (parsedAllocation.error) {
      throw new AllocationError(
        parsedAllocation.error.includes('decimal')
          ? parsedAllocation.error
          : 'Allocated amounts must be zero or positive numbers'
      );
    }
    const allocated = parsedAllocation.value;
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

  if (total > paymentAmount + EPSILON) {
    throw new AllocationError('Allocated total cannot exceed the payment amount');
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

  const amountResult = parseAmount(params.amount, { fieldName: 'Payment amount' });
  if (amountResult.error) {
    throw new AllocationError(amountResult.error);
  }
  const amount = amountResult.value;
  if (!vendor_id) {
    throw new AllocationError('vendor_id is required');
  }
  if (!['auto', 'manual'].includes(mode)) {
    throw new AllocationError('Allocation mode must be "auto" or "manual"');
  }

  const paymentDate = resolvePaymentDateOrThrow(params.payment_date, 'Payment date');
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
    let unallocated = 0;
    if (mode === 'auto') {
      const fifo = planVendorFifoAllocation(pendingPurchases, amount);
      plan = fifo.allocations;
      unallocated = fifo.unallocated;
    } else {
      plan = validateManualVendorAllocations(pendingPurchases, params.allocations, amount);
      const allocatedTotal = round2(plan.reduce((s, a) => s + a.allocated_amount, 0));
      unallocated = Math.max(0, round2(amount - allocatedTotal));
    }

    const payment = await tx.vendorPayment.create({
      data: {
        vendor_id,
        company_id,
        transaction_type: 'PAYMENT',
        amount,
        payment_method: payment_method || null,
        payment_date: paymentDate,
        reference_number: reference_number || null,
        notes: notes || null
      }
    });

    if (plan.length > 0) {
      await tx.vendorPaymentAllocation.createMany({
        data: plan.map(a => ({
          payment_id: payment.id,
          purchase_id: a.purchase_id,
          allocated_amount: a.allocated_amount
        }))
      });
    }

    const updatedPurchasesById = new Map();
    for (const a of plan) {
      const updated = await recalculatePurchaseTotals(tx, a.purchase_id);
      updatedPurchasesById.set(updated.id, updated);
    }

    if (mode === 'manual' && unallocated > EPSILON) {
      await reallocateVendorUnallocatedPayments(tx, { company_id, vendor_id });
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

    const finalAllocated = round2(allocations.reduce((sum, a) => sum + (a.allocated_amount || 0), 0));
    unallocated = Math.max(0, round2(amount - finalAllocated));

    if (mode === 'manual' && allocations.length > 0) {
      for (const a of allocations) {
        if (!updatedPurchasesById.has(a.purchase_id)) {
          const purRow = await tx.purchase.findUnique({ where: { id: a.purchase_id } });
          if (purRow) updatedPurchasesById.set(purRow.id, purRow);
        }
      }
    }

    return { payment, allocations, updatedPurchases: Array.from(updatedPurchasesById.values()), unallocated };
  };

  return existingTx ? run(existingTx) : prisma.$transaction(run);
}

/**
 * Records a refund paid back to a client (money going OUT to the customer).
 * Does not allocate to invoices; reduces the client's advance balance (or increases
 * pending balance if refunded beyond current advance).
 */
async function recordClientRefund(params, existingTx = null) {
  const {
    company_id, client_id, payment_method, reference_number, notes
  } = params;

  const amountResult = parseAmount(params.amount, { fieldName: 'Refund amount' });
  if (amountResult.error) {
    throw new AllocationError(amountResult.error);
  }
  const amount = amountResult.value;
  if (!client_id) {
    throw new AllocationError('client_id is required');
  }

  const paymentDate = resolvePaymentDateOrThrow(params.payment_date, 'Payment date');
  if (Number.isNaN(paymentDate.getTime())) {
    throw new AllocationError('Invalid refund date');
  }
  if (paymentDate > new Date()) {
    throw new AllocationError('Refund date cannot be in the future');
  }

  const run = async (tx) => {
    const client = await tx.client.findFirst({
      where: { id: client_id, company_id, is_active: true }
    });
    if (!client) throw new AllocationError('Client not found for this company', 404);

    const payment = await tx.payment.create({
      data: {
        client_id,
        company_id,
        transaction_type: 'REFUND',
        amount,
        payment_method: payment_method || null,
        payment_date: paymentDate,
        reference_number: reference_number || null,
        notes: notes || null
      }
    });

    await createOutgoingEntry(tx, {
      company_id,
      amount,
      category: 'Refund',
      reference_type: 'ClientRefund',
      reference_id: payment.id,
      description: `Refund paid to ${client.name}` +
        (reference_number ? ` (Ref: ${reference_number})` : ''),
      transaction_date: paymentDate
    });

    return { payment };
  };

  return existingTx ? run(existingTx) : prisma.$transaction(run);
}

/**
 * Records a refund received back from a vendor (money coming IN from the vendor).
 * Does not allocate to purchase bills; reduces the vendor's advance balance (or increases
 * pending payable if refunded beyond current advance).
 */
async function recordVendorRefund(params, existingTx = null) {
  const {
    company_id, vendor_id, payment_method, reference_number, notes
  } = params;

  const amountResult = parseAmount(params.amount, { fieldName: 'Refund amount' });
  if (amountResult.error) {
    throw new AllocationError(amountResult.error);
  }
  const amount = amountResult.value;
  if (!vendor_id) {
    throw new AllocationError('vendor_id is required');
  }

  const paymentDate = resolvePaymentDateOrThrow(params.payment_date, 'Payment date');
  if (Number.isNaN(paymentDate.getTime())) {
    throw new AllocationError('Invalid refund date');
  }
  if (paymentDate > new Date()) {
    throw new AllocationError('Refund date cannot be in the future');
  }

  const run = async (tx) => {
    const vendor = await tx.vendor.findFirst({
      where: { id: vendor_id, company_id, is_active: true }
    });
    if (!vendor) throw new AllocationError('Vendor not found for this company', 404);

    const payment = await tx.vendorPayment.create({
      data: {
        vendor_id,
        company_id,
        transaction_type: 'REFUND',
        amount,
        payment_method: payment_method || null,
        payment_date: paymentDate,
        reference_number: reference_number || null,
        notes: notes || null
      }
    });

    await createIncomeEntry(tx, {
      company_id,
      amount,
      category: 'Refund',
      reference_type: 'VendorRefund',
      reference_id: payment.id,
      description: `Refund received from ${vendor.name}` +
        (reference_number ? ` (Ref: ${reference_number})` : ''),
      transaction_date: paymentDate
    });

    return { payment };
  };

  return existingTx ? run(existingTx) : prisma.$transaction(run);
}

/**
 * Reallocates any unallocated (advance or freed-from-deleted-bill) customer payment
 * amounts FIFO against the client's active pending sales, while ensuring already-refunded
 * excess cash is never re-allocated onto new invoices.
 */
async function reallocateClientUnallocatedPayments(db, { company_id, client_id }) {
  const run = async (tx) => {
    const payments = await tx.payment.findMany({
      where: {
        client_id,
        OR: [{ company_id }, { client: { company_id } }]
      },
      orderBy: [{ payment_date: 'asc' }, { created_at: 'asc' }],
      include: {
        allocations: {
          include: { sale: { select: { is_active: true } } }
        }
      }
    });

    const totalRefunded = round2(
      payments
        .filter(p => p.transaction_type === 'REFUND')
        .reduce((sum, p) => sum + (p.amount || 0), 0)
    );
    let remainingRefundOffset = 0;
    if (totalRefunded > EPSILON) {
      const creditNotesTotal = tx.sale && typeof tx.sale.aggregate === 'function'
        ? await getClientCreditNotesTotal(tx, { company_id, client_id })
        : 0;
      remainingRefundOffset = Math.max(0, round2(totalRefunded - creditNotesTotal));
    }

    let totalReallocated = 0;

    for (const p of payments) {
      if (p.transaction_type === 'REFUND') continue;

      const inactiveAllocIds = (p.allocations || [])
        .filter(a => a.sale && a.sale.is_active === false)
        .map(a => a.id);
      if (inactiveAllocIds.length > 0) {
        await tx.paymentAllocation.deleteMany({ where: { id: { in: inactiveAllocIds } } });
      }

      const activeAllocations = (p.allocations || []).filter(a => !a.sale || a.sale.is_active !== false);
      if (activeAllocations.length === 0 && p.sale_id) continue;

      const allocatedSum = round2(activeAllocations.reduce((s, a) => s + (a.allocated_amount || 0), 0));
      const freeAmount = round2(p.amount - allocatedSum);
      if (freeAmount <= EPSILON) continue;

      const consumedByRefund = Math.min(freeAmount, remainingRefundOffset);
      remainingRefundOffset = round2(remainingRefundOffset - consumedByRefund);
      const allocatableAmount = round2(freeAmount - consumedByRefund);
      if (allocatableAmount <= EPSILON) continue;

      const pendingSales = await getPendingSales(tx, { company_id, client_id });
      if (pendingSales.length === 0) break;

      const { allocations } = planFifoAllocation(pendingSales, allocatableAmount);
      if (allocations.length === 0) continue;

      const existingBySaleId = new Map(activeAllocations.map(a => [a.sale_id, a]));
      for (const a of allocations) {
        const existingAlloc = existingBySaleId.get(a.sale_id);
        if (existingAlloc) {
          await tx.paymentAllocation.update({
            where: { id: existingAlloc.id },
            data: { allocated_amount: round2(existingAlloc.allocated_amount + a.allocated_amount) }
          });
        } else {
          await tx.paymentAllocation.create({
            data: {
              payment_id: p.id,
              sale_id: a.sale_id,
              allocated_amount: a.allocated_amount
            }
          });
        }
        await recalculateSaleTotals(tx, a.sale_id);
        totalReallocated = round2(totalReallocated + a.allocated_amount);
      }
    }

    return { totalReallocated };
  };

  return db && typeof db.$transaction === 'function' ? db.$transaction(run) : run(db);
}

/**
 * Reallocates any unallocated (freed-from-deleted-purchase) vendor payment
 * amounts FIFO against the vendor's active pending purchases, while ensuring
 * already-refunded excess cash is never re-allocated onto new bills.
 */
async function reallocateVendorUnallocatedPayments(db, { company_id, vendor_id }) {
  const run = async (tx) => {
    const payments = await tx.vendorPayment.findMany({
      where: {
        vendor_id,
        OR: [{ company_id }, { vendor: { company_id } }]
      },
      orderBy: [{ payment_date: 'asc' }, { created_at: 'asc' }],
      include: {
        allocations: {
          include: { purchase: { select: { is_active: true } } }
        }
      }
    });

    const totalRefunded = round2(
      payments
        .filter(p => p.transaction_type === 'REFUND')
        .reduce((sum, p) => sum + (p.amount || 0), 0)
    );
    let remainingRefundOffset = 0;
    if (totalRefunded > EPSILON) {
      const debitNotesTotal = tx.purchase && typeof tx.purchase.aggregate === 'function'
        ? await getVendorCreditNotesTotal(tx, { company_id, vendor_id })
        : 0;
      remainingRefundOffset = Math.max(0, round2(totalRefunded - debitNotesTotal));
    }

    let totalReallocated = 0;

    for (const p of payments) {
      if (p.transaction_type === 'REFUND') continue;

      const inactiveAllocIds = (p.allocations || [])
        .filter(a => a.purchase && a.purchase.is_active === false)
        .map(a => a.id);
      if (inactiveAllocIds.length > 0) {
        await tx.vendorPaymentAllocation.deleteMany({ where: { id: { in: inactiveAllocIds } } });
      }

      const activeAllocations = (p.allocations || []).filter(a => !a.purchase || a.purchase.is_active !== false);
      if (activeAllocations.length === 0 && p.purchase_id) continue;

      const allocatedSum = round2(activeAllocations.reduce((s, a) => s + (a.allocated_amount || 0), 0));
      const freeAmount = round2(p.amount - allocatedSum);
      if (freeAmount <= EPSILON) continue;

      const consumedByRefund = Math.min(freeAmount, remainingRefundOffset);
      remainingRefundOffset = round2(remainingRefundOffset - consumedByRefund);
      const allocatableAmount = round2(freeAmount - consumedByRefund);
      if (allocatableAmount <= EPSILON) continue;

      const pendingPurchases = await getPendingPurchases(tx, { company_id, vendor_id });
      if (pendingPurchases.length === 0) break;

      const { allocations } = planVendorFifoAllocation(pendingPurchases, allocatableAmount);
      if (allocations.length === 0) continue;

      const existingByPurchaseId = new Map(activeAllocations.map(a => [a.purchase_id, a]));
      for (const a of allocations) {
        const existingAlloc = existingByPurchaseId.get(a.purchase_id);
        if (existingAlloc) {
          await tx.vendorPaymentAllocation.update({
            where: { id: existingAlloc.id },
            data: { allocated_amount: round2(existingAlloc.allocated_amount + a.allocated_amount) }
          });
        } else {
          await tx.vendorPaymentAllocation.create({
            data: {
              payment_id: p.id,
              purchase_id: a.purchase_id,
              allocated_amount: a.allocated_amount
            }
          });
        }
        await recalculatePurchaseTotals(tx, a.purchase_id);
        totalReallocated = round2(totalReallocated + a.allocated_amount);
      }
    }

    return { totalReallocated };
  };

  return db && typeof db.$transaction === 'function' ? db.$transaction(run) : run(db);
}

async function getClientCreditNotesTotal(db, { company_id, client_id }) {
  const agg = await db.sale.aggregate({
    where: { company_id, client_id, is_active: true, document_type: 'CREDIT_NOTE' },
    _sum: { total_amount: true }
  });
  return round2(agg._sum.total_amount || 0);
}

async function getVendorCreditNotesTotal(db, { company_id, vendor_id }) {
  const agg = await db.purchase.aggregate({
    where: { company_id, vendor_id, is_active: true, document_type: { in: ['DEBIT_NOTE', 'CREDIT_NOTE'] } },
    _sum: { total_amount: true }
  });
  return round2(agg._sum.total_amount || 0);
}

/**
 * When a sale's total_amount is reduced below its already-allocated amount,
 * trims excess allocations from newest payments first (LIFO), recalculates
 * the sale totals, and reallocates the freed payment balance FIFO onto the
 * client's remaining pending bills (or leaves it as Advance Credit).
 */
async function trimSaleAllocationsToCap(tx, { company_id, client_id, sale_id, newTotal }) {
  const allocations = await tx.paymentAllocation.findMany({
    where: { sale_id },
    orderBy: [{ payment: { payment_date: 'desc' } }, { created_at: 'desc' }]
  });

  if (allocations.length === 0) {
    // Legacy direct-linked sale without PaymentAllocation rows
    const sale = await tx.sale.findUnique({ where: { id: sale_id } });
    if (sale && round2(sale.received_amount) > round2(newTotal) + EPSILON) {
      await tx.sale.update({
        where: { id: sale_id },
        data: {
          received_amount: round2(newTotal),
          pending_amount: 0,
          status: 'PAID'
        }
      });
    }
    return { freedAmount: 0, totalReallocated: 0 };
  }

  const currentAllocated = round2(allocations.reduce((s, a) => s + (a.allocated_amount || 0), 0));
  let excess = round2(currentAllocated - round2(newTotal));
  if (excess <= EPSILON) {
    return { freedAmount: 0, totalReallocated: 0 };
  }

  const freedAmount = excess;
  for (const alloc of allocations) {
    if (excess <= EPSILON) break;
    const reduceBy = Math.min(round2(alloc.allocated_amount), excess);
    const remaining = round2(alloc.allocated_amount - reduceBy);
    if (remaining <= EPSILON) {
      await tx.paymentAllocation.delete({ where: { id: alloc.id } });
    } else {
      await tx.paymentAllocation.update({
        where: { id: alloc.id },
        data: { allocated_amount: remaining }
      });
    }
    excess = round2(excess - reduceBy);
  }

  await recalculateSaleTotals(tx, sale_id);
  const { totalReallocated } = await reallocateClientUnallocatedPayments(tx, {
    company_id,
    client_id
  });

  return { freedAmount, totalReallocated };
}

/**
 * Symmetric helper for Purchases: trims excess vendor payment allocations when
 * a purchase bill's total_amount is reduced, then reallocates freed balance FIFO
 * onto the vendor's remaining pending bills.
 */
async function trimPurchaseAllocationsToCap(tx, { company_id, vendor_id, purchase_id, newTotal }) {
  const allocations = await tx.vendorPaymentAllocation.findMany({
    where: { purchase_id },
    orderBy: [{ payment: { payment_date: 'desc' } }, { created_at: 'desc' }]
  });

  if (allocations.length === 0) {
    const purchase = await tx.purchase.findUnique({ where: { id: purchase_id } });
    if (purchase && round2(purchase.paid_amount) > round2(newTotal) + EPSILON) {
      await tx.purchase.update({
        where: { id: purchase_id },
        data: {
          paid_amount: round2(newTotal),
          pending_amount: 0,
          status: 'PAID'
        }
      });
    }
    return { freedAmount: 0, totalReallocated: 0 };
  }

  const currentAllocated = round2(allocations.reduce((s, a) => s + (a.allocated_amount || 0), 0));
  let excess = round2(currentAllocated - round2(newTotal));
  if (excess <= EPSILON) {
    return { freedAmount: 0, totalReallocated: 0 };
  }

  const freedAmount = excess;
  for (const alloc of allocations) {
    if (excess <= EPSILON) break;
    const reduceBy = Math.min(round2(alloc.allocated_amount), excess);
    const remaining = round2(alloc.allocated_amount - reduceBy);
    if (remaining <= EPSILON) {
      await tx.vendorPaymentAllocation.delete({ where: { id: alloc.id } });
    } else {
      await tx.vendorPaymentAllocation.update({
        where: { id: alloc.id },
        data: { allocated_amount: remaining }
      });
    }
    excess = round2(excess - reduceBy);
  }

  await recalculatePurchaseTotals(tx, purchase_id);
  const { totalReallocated } = await reallocateVendorUnallocatedPayments(tx, {
    company_id,
    vendor_id
  });

  return { freedAmount, totalReallocated };
}

async function getClientAccountBalances(db, { company_id, client_id }) {
  const [pendingSales, creditNotesTotal, payments] = await Promise.all([
    getPendingSales(db, { company_id, client_id }),
    getClientCreditNotesTotal(db, { company_id, client_id }),
    db.payment.findMany({
      where: {
        client_id,
        OR: [{ company_id }, { client: { company_id } }]
      },
      select: {
        transaction_type: true,
        amount: true,
        sale_id: true,
        allocations: {
          where: { sale: { is_active: true } },
          select: { allocated_amount: true }
        }
      }
    })
  ]);

  const invoicePending = round2(pendingSales.reduce((s, sale) => s + (sale.pending_amount || 0), 0));
  let unallocatedPayments = 0;
  let totalRefunded = 0;

  for (const p of payments) {
    if (p.transaction_type === 'REFUND') {
      totalRefunded = round2(totalRefunded + (p.amount || 0));
    } else if (p.allocations && p.allocations.length > 0) {
      const allocated = round2(p.allocations.reduce((s, a) => s + (a.allocated_amount || 0), 0));
      const excess = round2(p.amount - allocated);
      if (excess > EPSILON) unallocatedPayments = round2(unallocatedPayments + excess);
    } else if (!p.sale_id) {
      unallocatedPayments = round2(unallocatedPayments + (p.amount || 0));
    }
  }

  const netBalance = round2(invoicePending - creditNotesTotal - unallocatedPayments + totalRefunded);
  return {
    pendingSales,
    invoicePending,
    creditNotesTotal,
    unallocatedPayments,
    totalRefunded,
    outstanding: Math.max(0, netBalance),
    advanceBalance: Math.max(0, round2(-netBalance))
  };
}

async function getVendorAccountBalances(db, { company_id, vendor_id }) {
  const [pendingPurchases, debitNotesTotal, payments] = await Promise.all([
    getPendingPurchases(db, { company_id, vendor_id }),
    getVendorCreditNotesTotal(db, { company_id, vendor_id }),
    db.vendorPayment.findMany({
      where: {
        vendor_id,
        OR: [{ company_id }, { vendor: { company_id } }]
      },
      select: {
        transaction_type: true,
        amount: true,
        purchase_id: true,
        allocations: {
          where: { purchase: { is_active: true } },
          select: { allocated_amount: true }
        }
      }
    })
  ]);

  const invoicePending = round2(pendingPurchases.reduce((s, p) => s + (p.pending_amount || 0), 0));
  let unallocatedPayments = 0;
  let totalRefunded = 0;

  for (const p of payments) {
    if (p.transaction_type === 'REFUND') {
      totalRefunded = round2(totalRefunded + (p.amount || 0));
    } else if (p.allocations && p.allocations.length > 0) {
      const allocated = round2(p.allocations.reduce((s, a) => s + (a.allocated_amount || 0), 0));
      const excess = round2(p.amount - allocated);
      if (excess > EPSILON) unallocatedPayments = round2(unallocatedPayments + excess);
    } else if (!p.purchase_id) {
      unallocatedPayments = round2(unallocatedPayments + (p.amount || 0));
    }
  }

  const netBalance = round2(invoicePending - debitNotesTotal - unallocatedPayments + totalRefunded);
  return {
    pendingPurchases,
    invoicePending,
    debitNotesTotal,
    unallocatedPayments,
    totalRefunded,
    outstanding: Math.max(0, netBalance),
    advanceBalance: Math.max(0, round2(-netBalance))
  };
}

/**
 * Read-only dry-run planner matching reallocateClientUnallocatedPayments() exactly.
 * Performs zero database writes and returns every change that would be made.
 */
async function previewClientReallocation(db, { company_id, client_id }) {
  const [payments, pendingSalesRaw] = await Promise.all([
    db.payment.findMany({
      where: {
        client_id,
        OR: [{ company_id }, { client: { company_id } }]
      },
      orderBy: [{ payment_date: 'asc' }, { created_at: 'asc' }],
      include: {
        allocations: {
          include: { sale: { select: { is_active: true } } }
        }
      }
    }),
    db.sale.findMany({
      where: {
        company_id,
        client_id,
        is_active: true,
        document_type: 'INVOICE',
        pending_amount: { gt: EPSILON }
      },
      orderBy: [{ date: 'asc' }, { created_at: 'asc' }],
      select: {
        id: true,
        invoice_number: true,
        work_description: true,
        date: true,
        total_amount: true,
        received_amount: true,
        pending_amount: true,
        status: true
      }
    })
  ]);

  const totalRefunded = round2(
    payments
      .filter((p) => p.transaction_type === 'REFUND')
      .reduce((sum, p) => sum + (p.amount || 0), 0)
  );
  let remainingRefundOffset = 0;
  if (totalRefunded > EPSILON) {
    const creditNotesTotal =
      db.sale && typeof db.sale.aggregate === 'function'
        ? await getClientCreditNotesTotal(db, { company_id, client_id })
        : 0;
    remainingRefundOffset = Math.max(0, round2(totalRefunded - creditNotesTotal));
  }

  const pendingQueue = pendingSalesRaw.map((s) => ({ ...s }));
  const inactiveAllocationsToDelete = [];
  const plannedAllocations = [];
  let totalReallocated = 0;

  for (const p of payments) {
    if (p.transaction_type === 'REFUND') continue;

    for (const a of p.allocations || []) {
      if (a.sale && a.sale.is_active === false) {
        inactiveAllocationsToDelete.push({ allocation_id: a.id, payment_id: p.id, sale_id: a.sale_id });
      }
    }

    const activeAllocations = (p.allocations || []).filter((a) => !a.sale || a.sale.is_active !== false);
    if (activeAllocations.length === 0 && p.sale_id) continue;

    const allocatedSum = round2(activeAllocations.reduce((s, a) => s + (a.allocated_amount || 0), 0));
    const freeAmount = round2(p.amount - allocatedSum);
    if (freeAmount <= EPSILON) continue;

    const consumedByRefund = Math.min(freeAmount, remainingRefundOffset);
    remainingRefundOffset = round2(remainingRefundOffset - consumedByRefund);
    const allocatableAmount = round2(freeAmount - consumedByRefund);
    if (allocatableAmount <= EPSILON) continue;

    const openSales = pendingQueue.filter((s) => s.pending_amount > EPSILON);
    if (openSales.length === 0) break;

    const { allocations } = planFifoAllocation(openSales, allocatableAmount);
    if (allocations.length === 0) continue;

    const existingBySaleId = new Map(activeAllocations.map((a) => [a.sale_id, a]));
    const saleById = new Map(pendingQueue.map((s) => [s.id, s]));

    for (const a of allocations) {
      const targetSale = saleById.get(a.sale_id);
      const beforePending = round2(targetSale.pending_amount);
      const afterReceived = round2(targetSale.received_amount + a.allocated_amount);
      const afterPending = Math.max(0, round2(targetSale.total_amount - afterReceived));
      const afterStatus = afterPending <= EPSILON ? 'PAID' : (afterReceived > EPSILON ? 'PARTIAL' : 'PENDING');

      targetSale.received_amount = afterReceived;
      targetSale.pending_amount = afterPending;
      targetSale.status = afterStatus;

      plannedAllocations.push({
        payment_id: p.id,
        sale_id: a.sale_id,
        invoice_number: targetSale.invoice_number || null,
        allocated_amount: a.allocated_amount,
        action: existingBySaleId.has(a.sale_id) ? 'UPDATE' : 'CREATE',
        before_pending: beforePending,
        after_pending: afterPending,
        after_status: afterStatus
      });
      totalReallocated = round2(totalReallocated + a.allocated_amount);
    }
  }

  return {
    totalReallocated,
    inactiveAllocationsToDelete,
    allocations: plannedAllocations,
    hasChanges: totalReallocated > EPSILON || inactiveAllocationsToDelete.length > 0
  };
}

/**
 * Read-only dry-run planner matching reallocateVendorUnallocatedPayments() exactly.
 * Performs zero database writes and returns every change that would be made.
 */
async function previewVendorReallocation(db, { company_id, vendor_id }) {
  const [payments, pendingPurchasesRaw] = await Promise.all([
    db.vendorPayment.findMany({
      where: {
        vendor_id,
        OR: [{ company_id }, { vendor: { company_id } }]
      },
      orderBy: [{ payment_date: 'asc' }, { created_at: 'asc' }],
      include: {
        allocations: {
          include: { purchase: { select: { is_active: true } } }
        }
      }
    }),
    db.purchase.findMany({
      where: {
        company_id,
        vendor_id,
        is_active: true,
        document_type: 'INVOICE',
        pending_amount: { gt: EPSILON }
      },
      orderBy: [{ date: 'asc' }, { created_at: 'asc' }],
      select: {
        id: true,
        invoice_number: true,
        description: true,
        date: true,
        total_amount: true,
        paid_amount: true,
        pending_amount: true,
        status: true
      }
    })
  ]);

  const totalRefunded = round2(
    payments
      .filter((p) => p.transaction_type === 'REFUND')
      .reduce((sum, p) => sum + (p.amount || 0), 0)
  );
  let remainingRefundOffset = 0;
  if (totalRefunded > EPSILON) {
    const debitNotesTotal =
      db.purchase && typeof db.purchase.aggregate === 'function'
        ? await getVendorCreditNotesTotal(db, { company_id, vendor_id })
        : 0;
    remainingRefundOffset = Math.max(0, round2(totalRefunded - debitNotesTotal));
  }

  const pendingQueue = pendingPurchasesRaw.map((p) => ({ ...p }));
  const inactiveAllocationsToDelete = [];
  const plannedAllocations = [];
  let totalReallocated = 0;

  for (const p of payments) {
    if (p.transaction_type === 'REFUND') continue;

    for (const a of p.allocations || []) {
      if (a.purchase && a.purchase.is_active === false) {
        inactiveAllocationsToDelete.push({ allocation_id: a.id, payment_id: p.id, purchase_id: a.purchase_id });
      }
    }

    const activeAllocations = (p.allocations || []).filter((a) => !a.purchase || a.purchase.is_active !== false);
    if (activeAllocations.length === 0 && p.purchase_id) continue;

    const allocatedSum = round2(activeAllocations.reduce((s, a) => s + (a.allocated_amount || 0), 0));
    const freeAmount = round2(p.amount - allocatedSum);
    if (freeAmount <= EPSILON) continue;

    const consumedByRefund = Math.min(freeAmount, remainingRefundOffset);
    remainingRefundOffset = round2(remainingRefundOffset - consumedByRefund);
    const allocatableAmount = round2(freeAmount - consumedByRefund);
    if (allocatableAmount <= EPSILON) continue;

    const openPurchases = pendingQueue.filter((pur) => pur.pending_amount > EPSILON);
    if (openPurchases.length === 0) break;

    const { allocations } = planVendorFifoAllocation(openPurchases, allocatableAmount);
    if (allocations.length === 0) continue;

    const existingByPurchaseId = new Map(activeAllocations.map((a) => [a.purchase_id, a]));
    const purchaseById = new Map(pendingQueue.map((pur) => [pur.id, pur]));

    for (const a of allocations) {
      const targetPurchase = purchaseById.get(a.purchase_id);
      const beforePending = round2(targetPurchase.pending_amount);
      const afterPaid = round2(targetPurchase.paid_amount + a.allocated_amount);
      const afterPending = Math.max(0, round2(targetPurchase.total_amount - afterPaid));
      const afterStatus = afterPending <= EPSILON ? 'PAID' : (afterPaid > EPSILON ? 'PARTIAL' : 'PENDING');

      targetPurchase.paid_amount = afterPaid;
      targetPurchase.pending_amount = afterPending;
      targetPurchase.status = afterStatus;

      plannedAllocations.push({
        payment_id: p.id,
        purchase_id: a.purchase_id,
        invoice_number: targetPurchase.invoice_number || null,
        allocated_amount: a.allocated_amount,
        action: existingByPurchaseId.has(a.purchase_id) ? 'UPDATE' : 'CREATE',
        before_pending: beforePending,
        after_pending: afterPending,
        after_status: afterStatus
      });
      totalReallocated = round2(totalReallocated + a.allocated_amount);
    }
  }

  return {
    totalReallocated,
    inactiveAllocationsToDelete,
    allocations: plannedAllocations,
    hasChanges: totalReallocated > EPSILON || inactiveAllocationsToDelete.length > 0
  };
}

module.exports = {
  AllocationError,
  planFifoAllocation,
  validateManualAllocations,
  recalculateSaleTotals,
  getPendingSales,
  getClientCreditNotesTotal,
  getClientAccountBalances,
  receivePayment,
  recordClientRefund,
  reallocateClientUnallocatedPayments,
  previewClientReallocation,
  trimSaleAllocationsToCap,

  planVendorFifoAllocation,
  recalculatePurchaseTotals,
  getPendingPurchases,
  getVendorCreditNotesTotal,
  getVendorAccountBalances,
  validateManualVendorAllocations,
  recordVendorPayment,
  recordVendorRefund,
  reallocateVendorUnallocatedPayments,
  previewVendorReallocation,
  trimPurchaseAllocationsToCap
};
