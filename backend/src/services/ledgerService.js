const { PrismaClient } = require('@prisma/client');
const { toDayKey } = require('../utils/invoiceSort');
const { formatDateOnlyYmd, toUtcDateRangeFromIst } = require('../utils/dateFilter');
const { paginateArray } = require('../utils/pagination');

/**
 * Creates an INCOME ledger entry within a Prisma transaction.
 * @param {object} tx - Prisma transaction object
 * @param {object} data - Data for the ledger entry
 * @param {string} data.company_id
 * @param {number} data.amount
 * @param {string} data.reference_type - e.g., 'Sale', 'Manual'
 * @param {string} [data.reference_id]
 * @param {string} data.description
 * @param {string} [data.category]
 * @param {Date} [data.transaction_date]
 */
async function createIncomeEntry(tx, data) {
  return await tx.ledgerEntry.create({
    data: {
      company_id: data.company_id,
      transaction_type: 'INCOME',
      category: data.category || 'Revenue',
      amount: data.amount,
      reference_type: data.reference_type,
      reference_id: data.reference_id,
      description: data.description,
      transaction_date: data.transaction_date || new Date(),
    }
  });
}

/**
 * Creates an OUTGOING ledger entry within a Prisma transaction.
 * @param {object} tx - Prisma transaction object
 * @param {object} data - Data for the ledger entry
 * @param {string} data.company_id
 * @param {number} data.amount
 * @param {string} data.reference_type - e.g., 'Purchase', 'Expense', 'Salary'
 * @param {string} [data.reference_id]
 * @param {string} data.description
 * @param {string} [data.category]
 * @param {Date} [data.transaction_date]
 */
async function createOutgoingEntry(tx, data) {
  return await tx.ledgerEntry.create({
    data: {
      company_id: data.company_id,
      transaction_type: 'OUTGOING',
      category: data.category || 'Expense',
      amount: data.amount,
      reference_type: data.reference_type,
      reference_id: data.reference_id,
      description: data.description,
      transaction_date: data.transaction_date || new Date(),
    }
  });
}

const round2 = (n) => Math.round((n || 0) * 100) / 100;

function shortRef(prefix, id) {
  return `${prefix}-${String(id).slice(0, 8).toUpperCase()}`;
}

/**
 * Fetches all business events (Sales, Customer Receipts, Purchases,
 * Vendor Payouts, Direct Expenses, Salary Payouts, and Standalone Ledger Entries)
 * within an optional date range, computes the opening balance and chronological running balance,
 * and returns unified daybook entries with summary statistics.
 */
async function getUnifiedDaybookEntries(prisma, { company_id, startDate, endDate }) {
  const dateFilter = (field) => {
    if (startDate && endDate) return { [field]: { gte: startDate, lte: endDate } };
    if (startDate) return { [field]: { gte: startDate } };
    if (endDate) return { [field]: { lte: endDate } };
    return {};
  };
  const expenseDateRange = toUtcDateRangeFromIst(startDate, endDate);
  const expenseDateFilter = () => {
    if (expenseDateRange.startDate && expenseDateRange.endDate) {
      return { date: { gte: expenseDateRange.startDate, lte: expenseDateRange.endDate } };
    }
    if (expenseDateRange.startDate) return { date: { gte: expenseDateRange.startDate } };
    if (expenseDateRange.endDate) return { date: { lte: expenseDateRange.endDate } };
    return {};
  };

  // 1. Calculate Opening Balance before startDate if startDate is specified
  let openingBalance = 0;
  if (startDate) {
    const [
      priorCustPayments,
      priorCustRefunds,
      priorVendorPayments,
      priorVendorRefunds,
      priorExpenses,
      priorSalaries,
      priorManualIncome,
      priorManualOutgoing
    ] = await Promise.all([
      prisma.payment.aggregate({
        where: {
          OR: [{ company_id }, { client: { company_id } }],
          client: { is: { is_active: true } },
          transaction_type: 'PAYMENT',
          payment_date: { lt: startDate }
        },
        _sum: { amount: true }
      }),
      prisma.payment.aggregate({
        where: {
          OR: [{ company_id }, { client: { company_id } }],
          client: { is: { is_active: true } },
          transaction_type: 'REFUND',
          payment_date: { lt: startDate }
        },
        _sum: { amount: true }
      }),
      prisma.vendorPayment.aggregate({
        where: {
          OR: [{ company_id }, { vendor: { company_id } }],
          vendor: { is: { is_active: true } },
          transaction_type: 'PAYMENT',
          payment_date: { lt: startDate }
        },
        _sum: { amount: true }
      }),
      prisma.vendorPayment.aggregate({
        where: {
          OR: [{ company_id }, { vendor: { company_id } }],
          vendor: { is: { is_active: true } },
          transaction_type: 'REFUND',
          payment_date: { lt: startDate }
        },
        _sum: { amount: true }
      }),
      prisma.expense.aggregate({
        where: {
          company_id,
          is_active: true,
          date: { lt: expenseDateRange.startDate }
        },
        _sum: { amount: true }
      }),
      prisma.salaryPayment.aggregate({
        where: {
          company_id,
          employee: { is: { is_active: true } },
          payment_date: { lt: startDate }
        },
        _sum: { amount_paid: true }
      }),
      prisma.ledgerEntry.aggregate({
        where: {
          company_id,
          is_active: true,
          transaction_type: 'INCOME',
          reference_type: { notIn: ['Payment', 'CustomerPayment', 'ClientRefund', 'VendorPayment', 'VendorRefund', 'Expense', 'Salary', 'Sale', 'Purchase'] },
          transaction_date: { lt: startDate }
        },
        _sum: { amount: true }
      }),
      prisma.ledgerEntry.aggregate({
        where: {
          company_id,
          is_active: true,
          transaction_type: 'OUTGOING',
          reference_type: { notIn: ['Payment', 'CustomerPayment', 'ClientRefund', 'VendorPayment', 'VendorRefund', 'Expense', 'Salary', 'Sale', 'Purchase'] },
          transaction_date: { lt: startDate }
        },
        _sum: { amount: true }
      })
    ]);

    const priorMoneyIn =
      (priorCustPayments._sum.amount || 0) +
      (priorVendorRefunds._sum.amount || 0) +
      (priorManualIncome._sum.amount || 0);
    const priorMoneyOut =
      (priorVendorPayments._sum.amount || 0) +
      (priorCustRefunds._sum.amount || 0) +
      (priorExpenses._sum.amount || 0) +
      (priorSalaries._sum.amount_paid || 0) +
      (priorManualOutgoing._sum.amount || 0);

    openingBalance = round2(priorMoneyIn - priorMoneyOut);
  }

  // 2. Fetch all transaction records in parallel
  const [
    sales,
    customerPayments,
    purchases,
    vendorPayments,
    expenses,
    salaries,
    manualEntries
  ] = await Promise.all([
    prisma.sale.findMany({
      where: {
        company_id,
        is_active: true,
        client: { is: { is_active: true } },
        ...dateFilter('date')
      },
      include: {
        client: { select: { id: true, name: true, company_name: true } }
      }
    }),
    prisma.payment.findMany({
      where: {
        OR: [{ company_id }, { client: { company_id } }],
        client: { is: { is_active: true } },
        ...dateFilter('payment_date')
      },
      include: {
        client: { select: { id: true, name: true } },
        allocations: {
          include: {
            sale: { select: { id: true, invoice_number: true, work_description: true } }
          }
        }
      }
    }),
    prisma.purchase.findMany({
      where: {
        company_id,
        is_active: true,
        vendor: { is: { is_active: true } },
        ...dateFilter('date')
      },
      include: {
        vendor: { select: { id: true, name: true, company_name: true } }
      }
    }),
    prisma.vendorPayment.findMany({
      where: {
        OR: [{ company_id }, { vendor: { company_id } }],
        vendor: { is: { is_active: true } },
        ...dateFilter('payment_date')
      },
      include: {
        vendor: { select: { id: true, name: true } },
        allocations: {
          include: {
            purchase: { select: { id: true, invoice_number: true, description: true } }
          }
        }
      }
    }),
    prisma.expense.findMany({
      where: {
        company_id,
        is_active: true,
        ...expenseDateFilter()
      }
    }),
    prisma.salaryPayment.findMany({
      where: {
        company_id,
        employee: { is: { is_active: true } },
        ...dateFilter('payment_date')
      },
      include: {
        employee: { select: { id: true, name: true, role: true } }
      }
    }),
    prisma.ledgerEntry.findMany({
      where: {
        company_id,
        is_active: true,
        reference_type: { notIn: ['Payment', 'CustomerPayment', 'ClientRefund', 'VendorPayment', 'VendorRefund', 'Expense', 'Salary', 'Sale', 'Purchase'] },
        ...dateFilter('transaction_date')
      }
    })
  ]);

  // 3. Map into unified items
  const unified = [];

  // Sales Invoices & Sales Credit Notes
  for (const sale of sales) {
    const isCN = sale.document_type === 'CREDIT_NOTE';
    const sign = isCN ? -1 : 1;
    unified.push({
      id: sale.id,
      date: sale.date,
      type: 'SALE',
      document_type: sale.document_type || 'INVOICE',
      type_label: isCN ? 'Sales Credit Note' : 'Sales Invoice',
      category: isCN ? 'Credit Note' : 'Sales',
      reference: sale.invoice_number || shortRef(isCN ? 'CN' : 'INV', sale.id),
      party: sale.client?.name || sale.client?.company_name || 'Customer',
      party_id: sale.client_id,
      description: sale.work_description || (isCN ? 'Sales credit note' : 'Sales invoice'),
      taxable_amount: round2(sign * (sale.taxable_amount || sale.total_amount)),
      cgst_amount: round2(sign * (sale.cgst_amount || 0)),
      sgst_amount: round2(sign * (sale.sgst_amount || 0)),
      igst_amount: round2(sign * (sale.igst_amount || 0)),
      transport_amount: round2(sign * (sale.transport_amount || 0)),
      round_off: round2(sign * (sale.round_off || 0)),
      doc_value: round2(sign * sale.total_amount),
      debit: null,
      credit: null,
      payment_method: '—',
      status: isCN ? 'CREDIT_NOTE' : (sale.status || 'PENDING'),
      notes: sale.notes || '',
      sort_tier: 1
    });
  }

  // Customer Payments Received & Client Refunds Paid
  for (const p of customerPayments) {
    if (p.transaction_type === 'REFUND') {
      unified.push({
        id: p.id,
        date: p.payment_date,
        type: 'CLIENT_REFUND',
        type_label: 'Client Refund',
        category: 'Customer Refund',
        reference: p.reference_number || shortRef('CRFD', p.id),
        party: p.client?.name || 'Customer',
        party_id: p.client_id,
        description: p.notes || 'Refund paid to client',
        taxable_amount: null,
        cgst_amount: null,
        sgst_amount: null,
        igst_amount: null,
        transport_amount: null,
        round_off: null,
        doc_value: null,
        debit: round2(p.amount),
        credit: null,
        payment_method: p.payment_method || '—',
        status: null,
        notes: p.notes || '',
        sort_tier: 2
      });
      continue;
    }

    const invRefs = (p.allocations || [])
      .map(a => a.sale?.invoice_number ? `#${a.sale.invoice_number}` : (a.sale?.work_description || shortRef('INV', a.sale_id)))
      .filter(Boolean)
      .join(', ');

    unified.push({
      id: p.id,
      date: p.payment_date,
      type: 'PAYMENT_IN',
      type_label: 'Payment Received',
      category: 'Customer Receipt',
      reference: p.reference_number || shortRef('RCPT', p.id),
      party: p.client?.name || 'Customer',
      party_id: p.client_id,
      description: p.notes || (invRefs ? `Payment against ${invRefs}` : 'Payment received'),
      taxable_amount: null,
      cgst_amount: null,
      sgst_amount: null,
      igst_amount: null,
      transport_amount: null,
      round_off: null,
      doc_value: null,
      debit: null,
      credit: round2(p.amount),
      payment_method: p.payment_method || '—',
      status: null,
      notes: p.notes || '',
      sort_tier: 2
    });
  }

  // Purchases & Purchase Credit Notes
  for (const pur of purchases) {
    const isNote = pur.document_type === 'DEBIT_NOTE' || pur.document_type === 'CREDIT_NOTE';
    const sign = isNote ? -1 : 1;
    unified.push({
      id: pur.id,
      date: pur.date,
      type: 'PURCHASE',
      document_type: isNote ? 'CREDIT_NOTE' : (pur.document_type || 'INVOICE'),
      type_label: isNote ? 'Purchase Credit Note' : 'Purchase Bill',
      category: isNote ? 'Credit Note' : (pur.category || 'Purchase'),
      reference: pur.invoice_number || shortRef(isNote ? 'CN' : 'PUR', pur.id),
      party: pur.vendor?.name || pur.vendor?.company_name || 'Vendor',
      party_id: pur.vendor_id,
      description: pur.description || pur.category || (isNote ? 'Purchase credit note' : 'Purchase bill'),
      taxable_amount: round2(sign * (pur.taxable_amount || pur.total_amount)),
      cgst_amount: round2(sign * (pur.cgst_amount || 0)),
      sgst_amount: round2(sign * (pur.sgst_amount || 0)),
      igst_amount: round2(sign * (pur.igst_amount || 0)),
      transport_amount: round2(sign * (pur.transport_amount || 0)),
      round_off: round2(sign * (pur.round_off || 0)),
      doc_value: round2(sign * pur.total_amount),
      debit: null,
      credit: null,
      payment_method: '—',
      status: isNote ? 'CREDIT_NOTE' : (pur.status || 'PENDING'),
      notes: pur.notes || '',
      sort_tier: 1
    });
  }

  // Vendor Payments Made & Vendor Refunds Received
  for (const vp of vendorPayments) {
    if (vp.transaction_type === 'REFUND') {
      unified.push({
        id: vp.id,
        date: vp.payment_date,
        type: 'VENDOR_REFUND',
        type_label: 'Vendor Refund',
        category: 'Vendor Refund',
        reference: vp.reference_number || shortRef('VRFD', vp.id),
        party: vp.vendor?.name || 'Vendor',
        party_id: vp.vendor_id,
        description: vp.notes || 'Refund received from vendor',
        taxable_amount: null,
        cgst_amount: null,
        sgst_amount: null,
        igst_amount: null,
        transport_amount: null,
        round_off: null,
        doc_value: null,
        debit: null,
        credit: round2(vp.amount),
        payment_method: vp.payment_method || '—',
        status: null,
        notes: vp.notes || '',
        sort_tier: 2
      });
      continue;
    }

    const purRefs = (vp.allocations || [])
      .map(a => a.purchase?.invoice_number ? `#${a.purchase.invoice_number}` : (a.purchase?.description || shortRef('PUR', a.purchase_id)))
      .filter(Boolean)
      .join(', ');

    unified.push({
      id: vp.id,
      date: vp.payment_date,
      type: 'PAYMENT_OUT',
      type_label: 'Vendor Payment',
      category: 'Vendor Payout',
      reference: vp.reference_number || shortRef('VPAY', vp.id),
      party: vp.vendor?.name || 'Vendor',
      party_id: vp.vendor_id,
      description: vp.notes || (purRefs ? `Payment against ${purRefs}` : 'Vendor payment made'),
      taxable_amount: null,
      cgst_amount: null,
      sgst_amount: null,
      igst_amount: null,
      transport_amount: null,
      round_off: null,
      doc_value: null,
      debit: round2(vp.amount),
      credit: null,
      payment_method: vp.payment_method || '—',
      status: null,
      notes: vp.notes || '',
      sort_tier: 2
    });
  }

  // Direct Expenses
  for (const exp of expenses) {
    unified.push({
      id: exp.id,
      date: formatDateOnlyYmd(exp.date),
      type: 'EXPENSE',
      type_label: 'Direct Expense',
      category: exp.category || 'Expense',
      reference: shortRef('EXP', exp.id),
      party: exp.category || 'Operating Expense',
      party_id: null,
      description: exp.title || exp.category || 'Factory expense',
      taxable_amount: null,
      cgst_amount: null,
      sgst_amount: null,
      igst_amount: null,
      transport_amount: null,
      round_off: null,
      doc_value: null,
      debit: round2(exp.amount),
      credit: null,
      payment_method: exp.payment_method || '—',
      status: null,
      notes: exp.notes || '',
      sort_tier: 3
    });
  }

  // Salaries
  for (const sal of salaries) {
    unified.push({
      id: sal.id,
      date: sal.payment_date,
      type: 'SALARY',
      type_label: 'Salary Payout',
      category: 'Payroll',
      reference: shortRef('SAL', sal.id),
      party: sal.employee?.name || 'Employee',
      party_id: sal.employee_id,
      description: (sal.month ? `Salary for ${sal.month}` : 'Salary') + (sal.employee?.role ? ` (${sal.employee.role})` : ''),
      taxable_amount: null,
      cgst_amount: null,
      sgst_amount: null,
      igst_amount: null,
      transport_amount: null,
      round_off: null,
      doc_value: null,
      debit: round2(sal.amount_paid),
      credit: null,
      payment_method: sal.payment_method || 'Direct Bank',
      status: null,
      notes: sal.notes || '',
      sort_tier: 3
    });
  }

  // Standalone / Manual Ledger Entries
  for (const entry of manualEntries) {
    const isIncome = entry.transaction_type === 'INCOME';
    const amt = round2(entry.amount);
    unified.push({
      id: entry.id,
      date: entry.transaction_date,
      type: isIncome ? 'MANUAL_IN' : 'MANUAL_OUT',
      type_label: entry.category || (isIncome ? 'Income' : 'Outgoing'),
      category: entry.category || 'General Ledger',
      reference: entry.reference_id || shortRef('TX', entry.id),
      party: entry.category || 'General',
      party_id: null,
      description: entry.description || 'Manual entry',
      taxable_amount: null,
      cgst_amount: null,
      sgst_amount: null,
      igst_amount: null,
      transport_amount: null,
      round_off: null,
      doc_value: null,
      debit: !isIncome ? amt : null,
      credit: isIncome ? amt : null,
      payment_method: '—',
      status: null,
      notes: '',
      sort_tier: 4
    });
  }

    // 4. Sort chronologically (oldest first), with natural invoice/reference order ASC on the same day
  unified.sort((a, b) => {
    const dayDiff = toDayKey(a.date) - toDayKey(b.date);
    if (dayDiff !== 0) return dayDiff;
    if (a.sort_tier !== b.sort_tier) return a.sort_tier - b.sort_tier;
    return String(a.reference || '').localeCompare(String(b.reference || ''), undefined, {
      numeric: true,
      sensitivity: 'base'
    });
  });

  // 5. Compute Running Cash Balance & Summary Aggregates
  let runningBalance = round2(openingBalance);
  let totalSales = 0;
  let totalPurchases = 0;
  let moneyIn = 0;
  let moneyOut = 0;

  for (const row of unified) {
    if (row.type === 'SALE') {
      totalSales = round2(totalSales + row.doc_value);
    } else if (row.type === 'PURCHASE') {
      totalPurchases = round2(totalPurchases + row.doc_value);
    }

    if (row.credit) {
      moneyIn = round2(moneyIn + row.credit);
      runningBalance = round2(runningBalance + row.credit);
    }
    if (row.debit) {
      moneyOut = round2(moneyOut + row.debit);
      runningBalance = round2(runningBalance - row.debit);
    }

    row.balance = runningBalance;
    delete row.sort_tier;
  }

  const closingBalance = runningBalance;

  const summary = {
    totalSales,
    totalPurchases,
    moneyIn,
    moneyOut,
    netCashFlow: round2(moneyIn - moneyOut),
    openingBalance: round2(openingBalance),
    closingBalance: round2(closingBalance),
    count: unified.length
  };

  return { entries: unified, summary };
}

function matchesDaybookTypeFilter(entry, typeFilter = 'ALL') {
  const normalized = String(typeFilter || 'ALL').trim().toUpperCase();
  if (!normalized || normalized === 'ALL') return true;
  if (normalized === 'SALES') return entry.type === 'SALE';
  if (normalized === 'PURCHASES') return entry.type === 'PURCHASE';
  if (normalized === 'REFUNDS') {
    return entry.type === 'CLIENT_REFUND' || entry.type === 'VENDOR_REFUND';
  }
  if (normalized === 'RECEIPTS') {
    return (
      entry.type === 'PAYMENT_IN' ||
      entry.type === 'VENDOR_REFUND' ||
      entry.type === 'MANUAL_IN'
    );
  }
  if (normalized === 'PAYMENTS') {
    return (
      entry.type === 'PAYMENT_OUT' ||
      entry.type === 'CLIENT_REFUND' ||
      entry.type === 'EXPENSE' ||
      entry.type === 'SALARY' ||
      entry.type === 'MANUAL_OUT'
    );
  }
  return true;
}

function filterDaybookEntries(entries = [], { type = 'ALL', search = '' } = {}) {
  const normalizedType = String(type || 'ALL').trim().toUpperCase();
  const trimmedSearch = typeof search === 'string' ? search.trim().toLowerCase() : '';
  if ((!normalizedType || normalizedType === 'ALL') && !trimmedSearch) {
    return entries;
  }

  return entries.filter((entry) => {
    if (!matchesDaybookTypeFilter(entry, normalizedType)) return false;
    if (trimmedSearch) {
      return (
        (entry.party || '').toLowerCase().includes(trimmedSearch) ||
        (entry.reference || '').toLowerCase().includes(trimmedSearch) ||
        (entry.description || '').toLowerCase().includes(trimmedSearch) ||
        (entry.type_label || entry.type || '').toLowerCase().includes(trimmedSearch)
      );
    }
    return true;
  });
}

function paginateDaybookResult({ entries, summary }, { type = 'ALL', search = '', pagination = null } = {}) {
  const filtered = filterDaybookEntries(entries, { type, search });
  if (!pagination) {
    return { entries: filtered, summary };
  }

  const normalizedType = String(type || 'ALL').trim().toUpperCase();
  const trimmedSearch = typeof search === 'string' ? search.trim() : '';
  const isUnfiltered = (!normalizedType || normalizedType === 'ALL') && !trimmedSearch;

  const { items, skip, pagination: pageMeta } = paginateArray(filtered, pagination);
  const pageOpeningBalance = isUnfiltered
    ? (skip === 0 ? round2(summary?.openingBalance || 0) : round2(filtered[skip - 1]?.balance ?? summary?.openingBalance ?? 0))
    : null;

  return {
    entries: items,
    summary,
    pagination: {
      ...pageMeta,
      pageOpeningBalance
    }
  };
}

module.exports = {
  createIncomeEntry,
  createOutgoingEntry,
  getUnifiedDaybookEntries,
  matchesDaybookTypeFilter,
  filterDaybookEntries,
  paginateDaybookResult
};

