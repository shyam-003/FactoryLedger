const { Prisma } = require('@prisma/client');
const { round2 } = require('../utils/amount');

function assembleClientSummaries(clients = [], saleGroups = [], paymentRows = []) {
  const salesByClient = new Map();
  for (const row of saleGroups) {
    let agg = salesByClient.get(row.client_id);
    if (!agg) {
      agg = {
        total_work_value: 0,
        sales_received: 0,
        invoice_pending: 0,
        credit_notes_total: 0
      };
      salesByClient.set(row.client_id, agg);
    }

    const totalAmount = round2(row._sum?.total_amount || 0);
    const receivedAmount = round2(row._sum?.received_amount || 0);
    const pendingAmount = round2(row._sum?.pending_amount || 0);

    if (row.document_type === 'CREDIT_NOTE') {
      agg.total_work_value = round2(agg.total_work_value - totalAmount);
      agg.credit_notes_total = round2(agg.credit_notes_total + totalAmount);
    } else {
      agg.total_work_value = round2(agg.total_work_value + totalAmount);
      agg.sales_received = round2(agg.sales_received + receivedAmount);
      agg.invoice_pending = round2(agg.invoice_pending + pendingAmount);
    }
  }

  const paymentsByClient = new Map();
  for (const row of paymentRows) {
    paymentsByClient.set(row.client_id, {
      total_refunded: round2(Number(row.total_refunded || 0)),
      unallocated_payments: round2(Number(row.unallocated_payments || 0))
    });
  }

  return clients.map((client) => {
    const saleAgg = salesByClient.get(client.id) || {
      total_work_value: 0,
      sales_received: 0,
      invoice_pending: 0,
      credit_notes_total: 0
    };
    const payAgg = paymentsByClient.get(client.id) || {
      total_refunded: 0,
      unallocated_payments: 0
    };

    const total_work_value = saleAgg.total_work_value;
    const total_refunded = payAgg.total_refunded;
    const unallocated_payments = payAgg.unallocated_payments;
    const total_received = round2(saleAgg.sales_received + unallocated_payments - total_refunded);
    const net_balance = round2(
      saleAgg.invoice_pending - saleAgg.credit_notes_total - unallocated_payments + total_refunded
    );
    const total_pending = Math.max(0, net_balance);
    const advance_balance = Math.max(0, round2(-net_balance));
    const allocatable_unallocated = Math.max(
      0,
      round2(unallocated_payments - Math.max(0, round2(total_refunded - saleAgg.credit_notes_total)))
    );

    return {
      ...client,
      total_work_value,
      total_received,
      total_refunded,
      total_pending,
      advance_balance,
      _hasUnallocatedWithPending: saleAgg.invoice_pending > 0.001 && allocatable_unallocated > 0.001
    };
  });
}

function assembleVendorSummaries(vendors = [], purchaseGroups = [], paymentRows = []) {
  const purchasesByVendor = new Map();
  for (const row of purchaseGroups) {
    let agg = purchasesByVendor.get(row.vendor_id);
    if (!agg) {
      agg = {
        total_purchased_amount: 0,
        purchases_paid: 0,
        invoice_pending: 0,
        debit_notes_total: 0
      };
      purchasesByVendor.set(row.vendor_id, agg);
    }

    const totalAmount = round2(row._sum?.total_amount || 0);
    const paidAmount = round2(row._sum?.paid_amount || 0);
    const pendingAmount = round2(row._sum?.pending_amount || 0);
    const isNote = row.document_type === 'DEBIT_NOTE' || row.document_type === 'CREDIT_NOTE';

    if (isNote) {
      agg.total_purchased_amount = round2(agg.total_purchased_amount - totalAmount);
      agg.debit_notes_total = round2(agg.debit_notes_total + totalAmount);
    } else {
      agg.total_purchased_amount = round2(agg.total_purchased_amount + totalAmount);
      agg.purchases_paid = round2(agg.purchases_paid + paidAmount);
      agg.invoice_pending = round2(agg.invoice_pending + pendingAmount);
    }
  }

  const paymentsByVendor = new Map();
  for (const row of paymentRows) {
    paymentsByVendor.set(row.vendor_id, {
      total_refunded: round2(Number(row.total_refunded || 0)),
      unallocated_payments: round2(Number(row.unallocated_payments || 0))
    });
  }

  return vendors.map((vendor) => {
    const purchaseAgg = purchasesByVendor.get(vendor.id) || {
      total_purchased_amount: 0,
      purchases_paid: 0,
      invoice_pending: 0,
      debit_notes_total: 0
    };
    const payAgg = paymentsByVendor.get(vendor.id) || {
      total_refunded: 0,
      unallocated_payments: 0
    };

    const total_purchased_amount = purchaseAgg.total_purchased_amount;
    const total_refunded = payAgg.total_refunded;
    const unallocated_payments = payAgg.unallocated_payments;
    const total_paid_amount = round2(purchaseAgg.purchases_paid + unallocated_payments - total_refunded);
    const net_balance = round2(
      purchaseAgg.invoice_pending - purchaseAgg.debit_notes_total - unallocated_payments + total_refunded
    );
    const total_pending = Math.max(0, net_balance);
    const advance_balance = Math.max(0, round2(-net_balance));
    const allocatable_unallocated = Math.max(
      0,
      round2(unallocated_payments - Math.max(0, round2(total_refunded - purchaseAgg.debit_notes_total)))
    );

    return {
      ...vendor,
      total_purchased_amount,
      total_paid_amount,
      total_refunded,
      total_pending,
      advance_balance,
      _hasUnallocatedWithPending: purchaseAgg.invoice_pending > 0.001 && allocatable_unallocated > 0.001
    };
  });
}

async function getClientPaymentTotalsSql(db, companyId) {
  return db.$queryRaw(Prisma.sql`
    SELECT
      per_payment.client_id,
      COALESCE(SUM(
        CASE
          WHEN per_payment.transaction_type = 'REFUND' THEN per_payment.amount
          ELSE 0
        END
      ), 0)::double precision AS total_refunded,
      COALESCE(SUM(
        CASE
          WHEN per_payment.transaction_type = 'REFUND' THEN 0
          WHEN per_payment.active_alloc_count > 0 THEN
            CASE
              WHEN (per_payment.amount - per_payment.active_allocated) > 0.001
                THEN (per_payment.amount - per_payment.active_allocated)
              ELSE 0
            END
          WHEN per_payment.sale_id IS NULL THEN per_payment.amount
          ELSE 0
        END
      ), 0)::double precision AS unallocated_payments
    FROM (
      SELECT
        p.id,
        p.client_id,
        p.transaction_type,
        COALESCE(p.amount, 0) AS amount,
        p.sale_id,
        COUNT(s.id) AS active_alloc_count,
        COALESCE(SUM(CASE WHEN s.id IS NOT NULL THEN pa.allocated_amount ELSE 0 END), 0) AS active_allocated
      FROM "Payment" p
      INNER JOIN "Client" c
        ON c.id = p.client_id
        AND c.company_id = ${companyId}
        AND c.is_active = true
      LEFT JOIN "PaymentAllocation" pa
        ON pa.payment_id = p.id
      LEFT JOIN "Sale" s
        ON s.id = pa.sale_id
        AND s.is_active = true
      WHERE p.company_id IS NULL OR p.company_id = ${companyId}
      GROUP BY p.id, p.client_id, p.transaction_type, p.amount, p.sale_id
    ) per_payment
    GROUP BY per_payment.client_id
  `);
}

async function getVendorPaymentTotalsSql(db, companyId) {
  return db.$queryRaw(Prisma.sql`
    SELECT
      per_payment.vendor_id,
      COALESCE(SUM(
        CASE
          WHEN per_payment.transaction_type = 'REFUND' THEN per_payment.amount
          ELSE 0
        END
      ), 0)::double precision AS total_refunded,
      COALESCE(SUM(
        CASE
          WHEN per_payment.transaction_type = 'REFUND' THEN 0
          WHEN per_payment.active_alloc_count > 0 THEN
            CASE
              WHEN (per_payment.amount - per_payment.active_allocated) > 0.001
                THEN (per_payment.amount - per_payment.active_allocated)
              ELSE 0
            END
          WHEN per_payment.purchase_id IS NULL THEN per_payment.amount
          ELSE 0
        END
      ), 0)::double precision AS unallocated_payments
    FROM (
      SELECT
        p.id,
        p.vendor_id,
        p.transaction_type,
        COALESCE(p.amount, 0) AS amount,
        p.purchase_id,
        COUNT(pur.id) AS active_alloc_count,
        COALESCE(SUM(CASE WHEN pur.id IS NOT NULL THEN pa.allocated_amount ELSE 0 END), 0) AS active_allocated
      FROM "VendorPayment" p
      INNER JOIN "Vendor" v
        ON v.id = p.vendor_id
        AND v.company_id = ${companyId}
        AND v.is_active = true
      LEFT JOIN "VendorPaymentAllocation" pa
        ON pa.payment_id = p.id
      LEFT JOIN "Purchase" pur
        ON pur.id = pa.purchase_id
        AND pur.is_active = true
      WHERE p.company_id IS NULL OR p.company_id = ${companyId}
      GROUP BY p.id, p.vendor_id, p.transaction_type, p.amount, p.purchase_id
    ) per_payment
    GROUP BY per_payment.vendor_id
  `);
}

async function getClientListWithSummaries(db, companyId) {
  const clients = await db.client.findMany({
    where: { company_id: companyId, is_active: true },
    orderBy: { created_at: 'desc' }
  });
  if (clients.length === 0) return [];

  const [saleGroups, paymentRows] = await Promise.all([
    db.sale.groupBy({
      by: ['client_id', 'document_type'],
      where: {
        company_id: companyId,
        is_active: true,
        client: { is: { company_id: companyId, is_active: true } }
      },
      _sum: {
        total_amount: true,
        received_amount: true,
        pending_amount: true
      }
    }),
    getClientPaymentTotalsSql(db, companyId)
  ]);

  return assembleClientSummaries(clients, saleGroups, paymentRows);
}

async function getVendorListWithSummaries(db, companyId) {
  const vendors = await db.vendor.findMany({
    where: { company_id: companyId, is_active: true },
    orderBy: { created_at: 'desc' }
  });
  if (vendors.length === 0) return [];

  const [purchaseGroups, paymentRows] = await Promise.all([
    db.purchase.groupBy({
      by: ['vendor_id', 'document_type'],
      where: {
        company_id: companyId,
        is_active: true,
        vendor: { is: { company_id: companyId, is_active: true } }
      },
      _sum: {
        total_amount: true,
        paid_amount: true,
        pending_amount: true
      }
    }),
    getVendorPaymentTotalsSql(db, companyId)
  ]);

  return assembleVendorSummaries(vendors, purchaseGroups, paymentRows);
}

module.exports = {
  assembleClientSummaries,
  assembleVendorSummaries,
  getClientPaymentTotalsSql,
  getVendorPaymentTotalsSql,
  getClientListWithSummaries,
  getVendorListWithSummaries
};
