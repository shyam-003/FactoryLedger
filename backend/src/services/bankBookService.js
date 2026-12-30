const { round2 } = require('../utils/amount');
const { formatDateOnlyYmd, toUtcDateRangeFromIst } = require('../utils/dateFilter');
const { toDayKey } = require('../utils/invoiceSort');
const { paginateArray } = require('../utils/pagination');

function isBankPaymentMethod(method, { defaultToBank = false } = {}) {
  if (!method || String(method).trim() === '') return defaultToBank;
  return String(method).trim().toLowerCase() !== 'cash';
}

function shortRef(prefix, id) {
  return `${prefix}-${String(id).slice(0, 8).toUpperCase()}`;
}

/**
 * Builds the Bank Book view by combining:
 * - Non-cash Customer Payments (Money In)
 * - Non-cash Vendor Payments (Money Out)
 * - Non-cash Salary Payments (Money Out)
 * - Non-cash Expenses / Bank Charges (Money Out)
 * - Direct Bank / Contra Transactions (Money In or Money Out)
 *
 * Computes opening balance (company opening_bank_balance + prior bank activity)
 * and chronological running bank balance.
 */
async function getBankBookEntries(prisma, { company_id, startDate, endDate }) {
  const dateFilter = (field) => {
    if (startDate && endDate) return { [field]: { gte: startDate, lte: endDate } };
    if (startDate) return { [field]: { gte: startDate } };
    if (endDate) return { [field]: { lte: endDate } };
    return {};
  };
  const expenseRange = toUtcDateRangeFromIst(startDate, endDate);
  const expenseDateFilter = () => {
    if (expenseRange.startDate && expenseRange.endDate) {
      return { date: { gte: expenseRange.startDate, lte: expenseRange.endDate } };
    }
    if (expenseRange.startDate) return { date: { gte: expenseRange.startDate } };
    if (expenseRange.endDate) return { date: { lte: expenseRange.endDate } };
    return {};
  };

  const company = await prisma.company.findUnique({
    where: { id: company_id },
    select: { opening_bank_balance: true }
  });
  const companyOpeningBalance = round2(company?.opening_bank_balance || 0);

  let openingBalance = companyOpeningBalance;
  if (startDate) {
    const [priorCust, priorVend, priorExp, priorSal, priorBank] = await Promise.all([
      prisma.payment.groupBy({
        by: ['payment_method', 'transaction_type'],
        where: {
          OR: [{ company_id }, { client: { company_id } }],
          client: { is: { is_active: true } },
          payment_date: { lt: startDate }
        },
        _sum: { amount: true }
      }),
      prisma.vendorPayment.groupBy({
        by: ['payment_method', 'transaction_type'],
        where: {
          OR: [{ company_id }, { vendor: { company_id } }],
          vendor: { is: { is_active: true } },
          payment_date: { lt: startDate }
        },
        _sum: { amount: true }
      }),
      prisma.expense.groupBy({
        by: ['payment_method'],
        where: { company_id, is_active: true, date: { lt: expenseRange.startDate } },
        _sum: { amount: true }
      }),
      prisma.salaryPayment.groupBy({
        by: ['payment_method'],
        where: {
          company_id,
          employee: { is: { is_active: true } },
          payment_date: { lt: startDate }
        },
        _sum: { amount_paid: true }
      }),
      prisma.bankTransaction.groupBy({
        by: ['transaction_type'],
        where: { company_id, is_active: true, transaction_date: { lt: startDate } },
        _sum: { amount: true }
      })
    ]);

    let priorIn = 0;
    let priorOut = 0;
    for (const p of priorCust) {
      if (isBankPaymentMethod(p.payment_method)) {
        const amt = round2(p._sum?.amount || 0);
        if (p.transaction_type === 'REFUND') priorOut = round2(priorOut + amt);
        else priorIn = round2(priorIn + amt);
      }
    }
    for (const vp of priorVend) {
      if (isBankPaymentMethod(vp.payment_method)) {
        const amt = round2(vp._sum?.amount || 0);
        if (vp.transaction_type === 'REFUND') priorIn = round2(priorIn + amt);
        else priorOut = round2(priorOut + amt);
      }
    }
    for (const exp of priorExp) {
      if (isBankPaymentMethod(exp.payment_method)) {
        priorOut = round2(priorOut + round2(exp._sum?.amount || 0));
      }
    }
    for (const sal of priorSal) {
      if (isBankPaymentMethod(sal.payment_method, { defaultToBank: true })) {
        priorOut = round2(priorOut + round2(sal._sum?.amount_paid || 0));
      }
    }
    for (const tx of priorBank) {
      const amt = round2(tx._sum?.amount || 0);
      if (tx.transaction_type === 'CREDIT') priorIn = round2(priorIn + amt);
      else priorOut = round2(priorOut + amt);
    }

    openingBalance = round2(companyOpeningBalance + priorIn - priorOut);
  }

  const [customerPayments, vendorPayments, expenses, salaries, bankTransactions] = await Promise.all([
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
      where: { company_id, is_active: true, ...expenseDateFilter() }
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
    prisma.bankTransaction.findMany({
      where: { company_id, is_active: true, ...dateFilter('transaction_date') }
    })
  ]);

  const rows = [];

  for (const p of customerPayments) {
    if (!isBankPaymentMethod(p.payment_method)) continue;
    if (p.transaction_type === 'REFUND') {
      rows.push({
        id: p.id,
        source: 'CLIENT_REFUND',
        date: p.payment_date,
        created_at: p.created_at,
        type_label: 'Client Refund',
        category: 'Client Refund',
        party: p.client?.name || 'Client',
        party_id: p.client_id,
        reference: p.reference_number || shortRef('CRFD', p.id),
        description: p.notes || 'Refund paid to client',
        payment_method: p.payment_method || 'BANK',
        debit: round2(p.amount),
        credit: null,
        notes: p.notes || ''
      });
      continue;
    }
    const refs = (p.allocations || [])
      .map(a => a.sale?.invoice_number ? `#${a.sale.invoice_number}` : (a.sale?.work_description || shortRef('INV', a.sale_id)))
      .filter(Boolean)
      .join(', ');
    rows.push({
      id: p.id,
      source: 'CLIENT_PAYMENT',
      date: p.payment_date,
      created_at: p.created_at,
      type_label: 'Client Receipt',
      category: 'Client Receipt',
      party: p.client?.name || 'Client',
      party_id: p.client_id,
      reference: p.reference_number || shortRef('RCPT', p.id),
      description: p.notes || (refs ? `Payment against ${refs}` : 'Payment received'),
      payment_method: p.payment_method || 'BANK',
      debit: null,
      credit: round2(p.amount),
      notes: p.notes || ''
    });
  }

  for (const vp of vendorPayments) {
    if (!isBankPaymentMethod(vp.payment_method)) continue;
    if (vp.transaction_type === 'REFUND') {
      rows.push({
        id: vp.id,
        source: 'VENDOR_REFUND',
        date: vp.payment_date,
        created_at: vp.created_at,
        type_label: 'Vendor Refund',
        category: 'Vendor Refund',
        party: vp.vendor?.name || 'Vendor',
        party_id: vp.vendor_id,
        reference: vp.reference_number || shortRef('VRFD', vp.id),
        description: vp.notes || 'Refund received from vendor',
        payment_method: vp.payment_method || 'BANK',
        debit: null,
        credit: round2(vp.amount),
        notes: vp.notes || ''
      });
      continue;
    }
    const refs = (vp.allocations || [])
      .map(a => a.purchase?.invoice_number ? `#${a.purchase.invoice_number}` : (a.purchase?.description || shortRef('PUR', a.purchase_id)))
      .filter(Boolean)
      .join(', ');
    rows.push({
      id: vp.id,
      source: 'VENDOR_PAYMENT',
      date: vp.payment_date,
      created_at: vp.created_at,
      type_label: 'Vendor Payment',
      category: 'Vendor Payment',
      party: vp.vendor?.name || 'Vendor',
      party_id: vp.vendor_id,
      reference: vp.reference_number || shortRef('VPAY', vp.id),
      description: vp.notes || (refs ? `Payment against ${refs}` : 'Vendor payment'),
      payment_method: vp.payment_method || 'BANK',
      debit: round2(vp.amount),
      credit: null,
      notes: vp.notes || ''
    });
  }

  for (const exp of expenses) {
    if (!isBankPaymentMethod(exp.payment_method)) continue;
    rows.push({
      id: exp.id,
      source: 'EXPENSE',
      date: formatDateOnlyYmd(exp.date),
      created_at: exp.created_at,
      type_label: exp.category === 'Bank Charges' ? 'Bank Charges' : 'Expense',
      category: exp.category || 'Expense',
      party: exp.category || 'Expense',
      party_id: null,
      reference: shortRef('EXP', exp.id),
      description: (exp.title && exp.title !== exp.category) ? exp.title : (exp.notes || exp.title || exp.category || 'Expense'),
      payment_method: exp.payment_method || 'BANK',
      debit: round2(exp.amount),
      credit: null,
      notes: exp.notes || ''
    });
  }

  for (const sal of salaries) {
    if (!isBankPaymentMethod(sal.payment_method, { defaultToBank: true })) continue;
    rows.push({
      id: sal.id,
      source: 'SALARY',
      date: sal.payment_date,
      created_at: sal.created_at,
      type_label: 'Salary',
      category: 'Salary',
      party: sal.employee?.name || 'Employee',
      party_id: sal.employee_id,
      month: sal.month || '',
      reference: shortRef('SAL', sal.id),
      description: (sal.month ? `Salary for ${sal.month}` : 'Salary') + (sal.employee?.role ? ` (${sal.employee.role})` : ''),
      payment_method: sal.payment_method || 'BANK',
      debit: round2(sal.amount_paid),
      credit: null,
      notes: sal.notes || ''
    });
  }

  for (const tx of bankTransactions) {
    const isCredit = tx.transaction_type === 'CREDIT';
    rows.push({
      id: tx.id,
      source: 'BANK_TX',
      date: tx.transaction_date,
      created_at: tx.created_at,
      type_label: tx.category || (isCredit ? 'Bank Credit' : 'Bank Debit'),
      category: tx.category || 'Other',
      party: tx.category || 'Bank',
      party_id: null,
      reference: tx.reference_number || shortRef('BNK', tx.id),
      description: tx.description || tx.category || 'Bank entry',
      payment_method: tx.payment_method || 'BANK',
      debit: isCredit ? null : round2(tx.amount),
      credit: isCredit ? round2(tx.amount) : null,
      notes: tx.notes || ''
    });
  }

  rows.sort((a, b) => {
    const dayA = toDayKey(a.date);
    const dayB = toDayKey(b.date);
    if (dayA !== dayB) return dayA < dayB ? -1 : 1;
    return new Date(a.created_at || 0) - new Date(b.created_at || 0);
  });

  let balance = openingBalance;
  let totalIn = 0;
  let totalOut = 0;

  for (const row of rows) {
    if (row.credit) {
      totalIn = round2(totalIn + row.credit);
      balance = round2(balance + row.credit);
    }
    if (row.debit) {
      totalOut = round2(totalOut + row.debit);
      balance = round2(balance - row.debit);
    }
    row.balance = balance;
    delete row.created_at;
  }

  return {
    entries: rows,
    summary: {
      companyOpeningBalance,
      openingBalance,
      totalIn,
      totalOut,
      netChange: round2(totalIn - totalOut),
      closingBalance: balance,
      count: rows.length
    }
  };
}

function filterBankBookEntries(entries = [], { source = 'ALL', search = '' } = {}) {
  const normalizedSource = String(source || 'ALL').trim().toUpperCase();
  const trimmedSearch = typeof search === 'string' ? search.trim().toLowerCase() : '';
  if ((!normalizedSource || normalizedSource === 'ALL') && !trimmedSearch) {
    return entries;
  }

  return entries.filter((entry) => {
    if (normalizedSource && normalizedSource !== 'ALL') {
      if (normalizedSource === 'REFUNDS') {
        if (entry.source !== 'CLIENT_REFUND' && entry.source !== 'VENDOR_REFUND') return false;
      } else if (entry.source !== normalizedSource) {
        return false;
      }
    }
    if (trimmedSearch) {
      return (
        (entry.party || '').toLowerCase().includes(trimmedSearch) ||
        (entry.description || '').toLowerCase().includes(trimmedSearch) ||
        (entry.reference || '').toLowerCase().includes(trimmedSearch) ||
        (entry.type_label || '').toLowerCase().includes(trimmedSearch) ||
        (entry.payment_method || '').toLowerCase().includes(trimmedSearch)
      );
    }
    return true;
  });
}

function extractPersonalOutCategories(entries = []) {
  const seen = new Set();
  const categories = [];
  for (const entry of entries) {
    if (entry.source === 'BANK_TX' && entry.debit != null) {
      const cat = String(entry.category || '').trim();
      if (cat && !seen.has(cat.toLowerCase())) {
        seen.add(cat.toLowerCase());
        categories.push(cat);
      }
    }
  }
  return categories;
}

function paginateBankBookResult({ entries, summary }, { source = 'ALL', search = '', pagination = null } = {}) {
  // Running balances are computed chronologically (ASC); present newest-first (DESC) for the software UI
  const descEntries = [...entries].reverse();
  const filtered = filterBankBookEntries(descEntries, { source, search });

  if (!pagination) {
    return { entries: filtered, summary };
  }

  const personalOutCategories = extractPersonalOutCategories(descEntries);
  const { items, pagination: pageMeta } = paginateArray(filtered, pagination);

  return {
    entries: items,
    summary,
    personalOutCategories,
    pagination: pageMeta
  };
}

module.exports = {
  isBankPaymentMethod,
  getBankBookEntries,
  filterBankBookEntries,
  extractPersonalOutCategories,
  paginateBankBookResult
};
