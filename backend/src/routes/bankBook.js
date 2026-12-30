const express = require('express');
const prisma = require('../db');
const { auth, isOwner } = require('../middleware/auth');
const { buildDateRange, formatDateOnlyYmd, handleDateRangeError } = require('../utils/dateFilter');
const { AMOUNT_EPSILON, hasAtMostTwoDecimals, parseAmount, round2 } = require('../utils/amount');
const { parseValidatedDate, requireNotFutureDate, startOfDay } = require('../utils/recordGuards');
const {
  AllocationError,
  getPendingPurchases,
  getPendingSales,
  planFifoAllocation,
  planVendorFifoAllocation,
  recalculatePurchaseTotals,
  recalculateSaleTotals,
  receivePayment,
  recordClientRefund,
  recordVendorPayment,
  recordVendorRefund,
  reallocateClientUnallocatedPayments,
  reallocateVendorUnallocatedPayments
} = require('../services/allocationService');
const { createOutgoingEntry } = require('../services/ledgerService');
const { getBankBookEntries, isBankPaymentMethod, paginateBankBookResult } = require('../services/bankBookService');
const { parseOptionalPagination } = require('../utils/pagination');
const { generateBankBookStatement } = require('../services/statementService');
const { buildReportFilename } = require('../utils/exportFilename');
const { formatRupees, recordAuditLog } = require('../services/auditService');
const { buildPeriodLabel } = require('../utils/exportDates');
const logger = require('../utils/logger');

const router = express.Router();
router.use(auth);
router.use(isOwner);

// Get Bank Book entries and summary. Supply page or pageSize to opt into pagination.
router.get('/', async (req, res) => {
  const { pagination, error } = parseOptionalPagination(req.query, { defaultPageSize: 50, maxPageSize: 200 });
  if (error) return res.status(400).json({ error });

  try {
    const { start, end, source, search } = req.query;
    const { startDate, endDate } = buildDateRange('custom', start, end);
    const data = await getBankBookEntries(prisma, {
      company_id: req.user.company_id,
      startDate,
      endDate
    });

    res.json(paginateBankBookResult(data, { source, search, pagination }));
  } catch (error) {
    if (handleDateRangeError(res, error)) return;
    logger.error('Failed to fetch bank book entries', error);
    res.status(500).json({ error: 'Failed to fetch bank book entries' });
  }
});

// Export Bank Book as Excel
router.get('/export', async (req, res) => {
  const { period = 'all', start, end, tz } = req.query;
  try {
    const { startDate, endDate } = period === 'custom'
      ? buildDateRange('custom', start, end)
      : buildDateRange(period);

    const { entries, summary } = await getBankBookEntries(prisma, {
      company_id: req.user.company_id,
      startDate,
      endDate
    });

    const company = await prisma.company.findUnique({
      where: { id: req.user.company_id }
    });

    const periodLabel = buildPeriodLabel(period, startDate, endDate);
    const workbook = generateBankBookStatement({
      company,
      entries,
      summary,
      periodLabel,
      timezone: tz,
      columns: req.query.columns,
      headerFields: req.query.header_fields
    });

    const filename = buildReportFilename({
      reportName: 'Bank-Book',
      startDate,
      endDate,
      fallbackDates: entries.map((e) => e.date),
    });
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    await workbook.xlsx.write(res);
    res.end();
  } catch (error) {
    if (!res.headersSent && handleDateRangeError(res, error)) return;
    logger.error('Failed to export bank book', error);
    if (!res.headersSent) {
      res.status(500).json({ error: 'Failed to export bank book' });
    }
  }
});

// Update Opening Bank Balance
router.put('/opening-balance', async (req, res) => {
  const { opening_bank_balance } = req.body;
  try {
    if (opening_bank_balance === undefined || opening_bank_balance === null || String(opening_bank_balance).trim() === '') {
      return res.status(400).json({ error: 'Opening bank balance is required' });
    }
    const num = typeof opening_bank_balance === 'number'
      ? opening_bank_balance
      : Number(String(opening_bank_balance).trim());
    if (!Number.isFinite(num)) {
      return res.status(400).json({ error: 'Opening bank balance must be a valid number' });
    }
    if (!hasAtMostTwoDecimals(opening_bank_balance)) {
      return res.status(400).json({ error: 'Opening bank balance can have at most 2 decimal places' });
    }
    const rounded = round2(num);
    const beforeCompany = await prisma.company.findUnique({
      where: { id: req.user.company_id },
      select: { opening_bank_balance: true }
    });
    const updated = await prisma.company.update({
      where: { id: req.user.company_id },
      data: { opening_bank_balance: rounded },
      select: { opening_bank_balance: true }
    });
    await recordAuditLog({
      req,
      action: 'UPDATE',
      entityType: 'BANK_BOOK',
      entityId: req.user.company_id,
      summary: `Updated Bank Book opening balance to ${formatRupees(rounded)}`,
      changes:
        beforeCompany && beforeCompany.opening_bank_balance !== rounded
          ? {
              opening_bank_balance: {
                label: 'Opening Bank Balance',
                from: beforeCompany.opening_bank_balance,
                to: rounded,
              },
            }
          : null,
    });
    res.json(updated);
  } catch (error) {
    logger.error('Failed to update opening bank balance', error);
    res.status(500).json({ error: 'Failed to update opening bank balance' });
  }
});

// Audit middleware for Bank Book entry create/update across all source types
router.use('/entries', (req, res, next) => {
  if (req.method !== 'POST' && req.method !== 'PUT') return next();
  const originalJson = res.json.bind(res);
  res.json = (body) => {
    if (res.statusCode >= 200 && res.statusCode < 300) {
      const action = req.method === 'POST' ? 'CREATE' : 'UPDATE';
      const source = body?.source || req.params?.source || req.body?.entry_type || 'BANK_BOOK';
      const entityId =
        body?.payment?.id || body?.expense?.id || body?.transaction?.id || req.params?.id || null;
      const amt = req.body?.amount ?? body?.payment?.amount ?? body?.expense?.amount ?? body?.transaction?.amount;
      const desc = req.body?.description || req.body?.title || body?.transaction?.description || '';
      const amtPart = amt !== undefined && amt !== null ? ` (${formatRupees(amt)})` : '';
      const descPart = desc ? ` — ${String(desc).trim().slice(0, 80)}` : '';
      recordAuditLog({
        req,
        action,
        entityType: 'BANK_BOOK',
        entityId,
        summary: `${action === 'CREATE' ? 'Added' : 'Updated'} Bank Book ${String(source).replace(/_/g, ' ')} entry${amtPart}${descPart}`,
      }).catch(() => {});
    }
    return originalJson(body);
  };
  next();
});

// Create a Bank Book entry — automatically routes to Client Payment, Vendor Payment,
// Salary Payment, Expense (e.g. Bank Charges), or BankTransaction (Contra/Other).
router.post('/entries', async (req, res) => {
  const {
    entry_type,
    transaction_type,
    amount,
    payment_method,
    date,
    reference_number,
    notes,
    client_id,
    vendor_id,
    employee_id,
    month,
    category,
    title,
    description,
    mode,
    allocations
  } = req.body;

  const bankMethod = isBankPaymentMethod(payment_method) ? String(payment_method).trim() : 'Bank Transfer';

  try {
    if (!requireNotFutureDate(res, date, 'Transaction date')) return;

    if (entry_type === 'CLIENT_PAYMENT') {
      const result = await receivePayment({
        company_id: req.user.company_id,
        client_id,
        amount,
        payment_method: bankMethod,
        payment_date: date,
        reference_number,
        notes,
        mode: mode || 'auto',
        allocations
      });
      return res.status(201).json({ source: 'CLIENT_PAYMENT', ...result });
    }

    if (entry_type === 'CLIENT_REFUND') {
      const result = await recordClientRefund({
        company_id: req.user.company_id,
        client_id,
        amount,
        payment_method: bankMethod,
        payment_date: date,
        reference_number,
        notes
      });
      return res.status(201).json({ source: 'CLIENT_REFUND', ...result });
    }

    if (entry_type === 'VENDOR_PAYMENT') {
      const result = await recordVendorPayment({
        company_id: req.user.company_id,
        vendor_id,
        amount,
        payment_method: bankMethod,
        payment_date: date,
        reference_number,
        notes,
        mode: mode || 'auto',
        allocations
      });
      return res.status(201).json({ source: 'VENDOR_PAYMENT', ...result });
    }

    if (entry_type === 'VENDOR_REFUND') {
      const result = await recordVendorRefund({
        company_id: req.user.company_id,
        vendor_id,
        amount,
        payment_method: bankMethod,
        payment_date: date,
        reference_number,
        notes
      });
      return res.status(201).json({ source: 'VENDOR_REFUND', ...result });
    }

    if (entry_type === 'SALARY') {
      const amountResult = parseAmount(amount, { fieldName: 'Salary amount' });
      if (amountResult.error) return res.status(400).json({ error: amountResult.error });
      if (!employee_id) return res.status(400).json({ error: 'Employee is required' });
      const trimmedMonth = (month || '').trim();

      const employee = await prisma.employee.findFirst({
        where: { id: employee_id, company_id: req.user.company_id, is_active: true }
      });
      if (!employee) return res.status(404).json({ error: 'Employee not found' });

      const salaryNotes = [reference_number ? `Ref: ${reference_number.trim()}` : null, notes?.trim() || null]
        .filter(Boolean)
        .join(' — ') || null;

      const result = await prisma.$transaction(async (tx) => {
        const payment = await tx.salaryPayment.create({
          data: {
            company_id: req.user.company_id,
            employee_id,
            month: trimmedMonth,
            amount_paid: amountResult.value,
            payment_method: bankMethod,
            payment_date: date ? new Date(date) : new Date(),
            notes: salaryNotes
          }
        });
        await createOutgoingEntry(tx, {
          company_id: req.user.company_id,
          amount: amountResult.value,
          reference_type: 'Salary',
          reference_id: payment.id,
          description: trimmedMonth
            ? `Salary paid to ${employee.name} for ${trimmedMonth}`
            : `Salary paid to ${employee.name}`,
          transaction_date: date ? new Date(date) : new Date()
        });
        return payment;
      });
      return res.status(201).json({ source: 'SALARY', payment: result });
    }

    if (entry_type === 'EXPENSE') {
      const amountResult = parseAmount(amount, { fieldName: 'Expense amount' });
      if (amountResult.error) return res.status(400).json({ error: amountResult.error });
      const trimmedCategory = (category || '').trim();
      if (!trimmedCategory) return res.status(400).json({ error: 'Expense category is required' });
      const trimmedTitle = (title || description || trimmedCategory).trim();
      const dateResult = parseValidatedDate(date, {
        label: 'Expense date',
        allowEmpty: true,
        allowFuture: false,
        asUtcMidnight: true
      });
      if (dateResult.error) return res.status(400).json({ error: dateResult.error });
      const ledgerDate = startOfDay(dateResult.ymd);

      const expNotes = [reference_number ? `Ref: ${reference_number.trim()}` : null, notes?.trim() || null]
        .filter(Boolean)
        .join(' — ') || null;

      const result = await prisma.$transaction(async (tx) => {
        const newExpense = await tx.expense.create({
          data: {
            company_id: req.user.company_id,
            category: trimmedCategory,
            title: trimmedTitle,
            amount: amountResult.value,
            payment_method: bankMethod,
            date: dateResult.date,
            notes: expNotes
          }
        });
        await createOutgoingEntry(tx, {
          company_id: req.user.company_id,
          amount: amountResult.value,
          reference_type: 'Expense',
          reference_id: newExpense.id,
          description: trimmedTitle === trimmedCategory
            ? `Expense: ${trimmedCategory}`
            : `Expense: ${trimmedTitle} (${trimmedCategory})`,
          transaction_date: ledgerDate
        });
        return newExpense;
      });
      return res.status(201).json({ source: 'EXPENSE', expense: { ...result, date: formatDateOnlyYmd(result.date) } });
    }

    if (entry_type === 'PERSONAL_EXPENSE') {
      const amountResult = parseAmount(amount, { fieldName: 'Amount' });
      if (amountResult.error) return res.status(400).json({ error: amountResult.error });
      const trimmedDesc = (description || notes || 'Personal Expense').trim();

      const bankTx = await prisma.bankTransaction.create({
        data: {
          company_id: req.user.company_id,
          transaction_type: 'DEBIT',
          category: 'Personal Expense',
          amount: amountResult.value,
          payment_method: bankMethod,
          reference_number: reference_number ? String(reference_number).trim() || null : null,
          description: trimmedDesc,
          transaction_date: date ? new Date(date) : new Date(),
          notes: notes ? String(notes).trim() || null : null
        }
      });
      return res.status(201).json({ source: 'BANK_TX', transaction: bankTx });
    }

    if (entry_type === 'BANK_OTHER') {
      const amountResult = parseAmount(amount, { fieldName: 'Amount' });
      if (amountResult.error) return res.status(400).json({ error: amountResult.error });
      if (!['CREDIT', 'DEBIT'].includes(transaction_type)) {
        return res.status(400).json({ error: 'Transaction type must be CREDIT or DEBIT' });
      }
      const trimmedCategory = (category || 'Other').trim();
      const trimmedDesc = (description || notes || trimmedCategory).trim();

      const bankTx = await prisma.bankTransaction.create({
        data: {
          company_id: req.user.company_id,
          transaction_type,
          category: trimmedCategory,
          amount: amountResult.value,
          payment_method: bankMethod,
          reference_number: reference_number ? String(reference_number).trim() || null : null,
          description: trimmedDesc,
          transaction_date: date ? new Date(date) : new Date(),
          notes: notes ? String(notes).trim() || null : null
        }
      });
      return res.status(201).json({ source: 'BANK_TX', transaction: bankTx });
    }

    return res.status(400).json({ error: 'Invalid entry_type' });
  } catch (error) {
    if (error instanceof AllocationError) {
      return res.status(error.statusCode).json({ error: error.message });
    }
    logger.error('Failed to create bank book entry', error);
    res.status(500).json({ error: 'Failed to save bank book entry' });
  }
});

const sourceForEntryType = (entry_type) => {
  if (entry_type === 'CLIENT_PAYMENT') return 'CLIENT_PAYMENT';
  if (entry_type === 'CLIENT_REFUND') return 'CLIENT_REFUND';
  if (entry_type === 'VENDOR_PAYMENT') return 'VENDOR_PAYMENT';
  if (entry_type === 'VENDOR_REFUND') return 'VENDOR_REFUND';
  if (entry_type === 'EXPENSE') return 'EXPENSE';
  if (entry_type === 'SALARY') return 'SALARY';
  if (entry_type === 'BANK_OTHER' || entry_type === 'PERSONAL_EXPENSE') return 'BANK_TX';
  return null;
};

async function deleteBankBookEntryInTx(tx, company_id, source, id) {
  if (source === 'BANK_TX') {
    const txRow = await tx.bankTransaction.findFirst({
      where: { id, company_id, is_active: true }
    });
    if (!txRow) throw new AllocationError('Bank entry not found', 404);
    await tx.bankTransaction.update({ where: { id }, data: { is_active: false } });
    return 'Bank entry deleted';
  }

  if (source === 'EXPENSE') {
    const exp = await tx.expense.findFirst({
      where: { id, company_id, is_active: true }
    });
    if (!exp) throw new AllocationError('Expense not found', 404);
    await tx.expense.update({ where: { id }, data: { is_active: false } });
    await tx.ledgerEntry.updateMany({
      where: { company_id, reference_type: 'Expense', reference_id: id },
      data: { is_active: false }
    });
    return 'Expense deleted';
  }

  if (source === 'SALARY') {
    const sal = await tx.salaryPayment.findFirst({
      where: { id, company_id }
    });
    if (!sal) throw new AllocationError('Salary payment not found', 404);
    await tx.salaryPayment.delete({ where: { id } });
    await tx.ledgerEntry.deleteMany({
      where: { company_id, reference_type: 'Salary', reference_id: id }
    });
    return 'Salary payment deleted';
  }

  if (source === 'CLIENT_PAYMENT') {
    const payment = await tx.payment.findFirst({
      where: {
        id,
        OR: [{ company_id }, { client: { company_id } }]
      },
      include: { allocations: true }
    });
    if (!payment) throw new AllocationError('Payment not found', 404);
    const affectedSaleIds = new Set(payment.allocations.map(a => a.sale_id));
    if (payment.allocations.length > 0) {
      await tx.paymentAllocation.deleteMany({ where: { payment_id: id } });
      for (const saleId of affectedSaleIds) {
        await recalculateSaleTotals(tx, saleId);
      }
    } else if (payment.sale_id) {
      const sale = await tx.sale.findUnique({ where: { id: payment.sale_id } });
      if (sale) {
        const newReceived = Math.max(0, round2(sale.received_amount - payment.amount));
        const newPending = Math.max(0, round2(sale.total_amount - newReceived));
        let newStatus = 'PENDING';
        if (newPending <= AMOUNT_EPSILON) newStatus = 'PAID';
        else if (newReceived > AMOUNT_EPSILON) newStatus = 'PARTIAL';
        await tx.sale.update({
          where: { id: sale.id },
          data: { received_amount: newReceived, pending_amount: newPending, status: newStatus }
        });
      }
    }
    await tx.payment.delete({ where: { id } });
    await tx.ledgerEntry.deleteMany({
      where: { company_id, reference_type: { in: ['CustomerPayment', 'Payment'] }, reference_id: id }
    });
    return 'Client payment deleted and balances reverted';
  }

  if (source === 'VENDOR_PAYMENT') {
    const payment = await tx.vendorPayment.findFirst({
      where: {
        id,
        OR: [{ company_id }, { vendor: { company_id } }]
      },
      include: { allocations: true }
    });
    if (!payment) throw new AllocationError('Vendor payment not found', 404);
    const affectedPurchaseIds = new Set(payment.allocations.map(a => a.purchase_id));
    if (payment.allocations.length > 0) {
      await tx.vendorPaymentAllocation.deleteMany({ where: { payment_id: id } });
      for (const purchaseId of affectedPurchaseIds) {
        await recalculatePurchaseTotals(tx, purchaseId);
      }
    } else if (payment.purchase_id) {
      const purchase = await tx.purchase.findUnique({ where: { id: payment.purchase_id } });
      if (purchase) {
        const newPaid = Math.max(0, round2(purchase.paid_amount - payment.amount));
        const newPending = Math.max(0, round2(purchase.total_amount - newPaid));
        let newStatus = 'PENDING';
        if (newPending <= AMOUNT_EPSILON) newStatus = 'PAID';
        else if (newPaid > AMOUNT_EPSILON) newStatus = 'PARTIAL';
        await tx.purchase.update({
          where: { id: purchase.id },
          data: { paid_amount: newPaid, pending_amount: newPending, status: newStatus }
        });
      }
    }
    await tx.vendorPayment.delete({ where: { id } });
    await tx.ledgerEntry.deleteMany({
      where: { company_id, reference_type: 'VendorPayment', reference_id: id }
    });
    return 'Vendor payment deleted and balances reverted';
  }

  if (source === 'CLIENT_REFUND') {
    const payment = await tx.payment.findFirst({
      where: {
        id,
        transaction_type: 'REFUND',
        OR: [{ company_id }, { client: { company_id } }]
      }
    });
    if (!payment) throw new AllocationError('Client refund not found', 404);
    await tx.payment.delete({ where: { id } });
    await tx.ledgerEntry.deleteMany({
      where: { company_id, reference_type: { in: ['ClientRefund', 'Payment', 'CustomerPayment'] }, reference_id: id }
    });
    if (payment.client_id) {
      await reallocateClientUnallocatedPayments(tx, {
        company_id,
        client_id: payment.client_id
      });
    }
    return 'Client refund deleted';
  }

  if (source === 'VENDOR_REFUND') {
    const payment = await tx.vendorPayment.findFirst({
      where: {
        id,
        transaction_type: 'REFUND',
        OR: [{ company_id }, { vendor: { company_id } }]
      }
    });
    if (!payment) throw new AllocationError('Vendor refund not found', 404);
    await tx.vendorPayment.delete({ where: { id } });
    await tx.ledgerEntry.deleteMany({
      where: { company_id, reference_type: { in: ['VendorRefund', 'VendorPayment'] }, reference_id: id }
    });
    if (payment.vendor_id) {
      await reallocateVendorUnallocatedPayments(tx, {
        company_id,
        vendor_id: payment.vendor_id
      });
    }
    return 'Vendor refund deleted';
  }

  throw new AllocationError('Invalid entry source', 400);
}

async function createBankBookEntryInTx(tx, company_id, body) {
  const {
    entry_type,
    transaction_type,
    amount,
    payment_method,
    date,
    reference_number,
    notes,
    client_id,
    vendor_id,
    employee_id,
    month,
    category,
    title,
    description,
    mode,
    allocations
  } = body;

  const bankMethod = isBankPaymentMethod(payment_method) ? String(payment_method).trim() : 'Bank Transfer';
  const entryDate = date ? new Date(date) : new Date();

  if (entry_type === 'CLIENT_PAYMENT') {
    const result = await receivePayment({
      company_id,
      client_id,
      amount,
      payment_method: bankMethod,
      payment_date: entryDate,
      reference_number,
      notes,
      mode: mode || 'auto',
      allocations
    }, tx);
    return { source: 'CLIENT_PAYMENT', ...result };
  }

  if (entry_type === 'CLIENT_REFUND') {
    const result = await recordClientRefund({
      company_id,
      client_id,
      amount,
      payment_method: bankMethod,
      payment_date: entryDate,
      reference_number,
      notes
    }, tx);
    return { source: 'CLIENT_REFUND', ...result };
  }

  if (entry_type === 'VENDOR_PAYMENT') {
    const result = await recordVendorPayment({
      company_id,
      vendor_id,
      amount,
      payment_method: bankMethod,
      payment_date: entryDate,
      reference_number,
      notes,
      mode: mode || 'auto',
      allocations
    }, tx);
    return { source: 'VENDOR_PAYMENT', ...result };
  }

  if (entry_type === 'VENDOR_REFUND') {
    const result = await recordVendorRefund({
      company_id,
      vendor_id,
      amount,
      payment_method: bankMethod,
      payment_date: entryDate,
      reference_number,
      notes
    }, tx);
    return { source: 'VENDOR_REFUND', ...result };
  }

  if (entry_type === 'SALARY') {
    const amountResult = parseAmount(amount, { fieldName: 'Salary amount' });
    if (amountResult.error) throw new AllocationError(amountResult.error, 400);
    if (!employee_id) throw new AllocationError('Employee is required', 400);
    const trimmedMonth = (month || '').trim();
    const employee = await tx.employee.findFirst({
      where: { id: employee_id, company_id, is_active: true }
    });
    if (!employee) throw new AllocationError('Employee not found', 404);
    const salaryNotes = [reference_number ? `Ref: ${reference_number.trim()}` : null, notes?.trim() || null]
      .filter(Boolean)
      .join(' — ') || null;
    const payment = await tx.salaryPayment.create({
      data: {
        company_id,
        employee_id,
        month: trimmedMonth,
        amount_paid: amountResult.value,
        payment_method: bankMethod,
        payment_date: entryDate,
        notes: salaryNotes
      }
    });
    await createOutgoingEntry(tx, {
      company_id,
      amount: amountResult.value,
      reference_type: 'Salary',
      reference_id: payment.id,
      description: trimmedMonth
        ? `Salary paid to ${employee.name} for ${trimmedMonth}`
        : `Salary paid to ${employee.name}`,
      transaction_date: entryDate
    });
    return { source: 'SALARY', payment };
  }

  if (entry_type === 'EXPENSE') {
    const amountResult = parseAmount(amount, { fieldName: 'Expense amount' });
    if (amountResult.error) throw new AllocationError(amountResult.error, 400);
    const trimmedCategory = (category || '').trim();
    if (!trimmedCategory) throw new AllocationError('Expense category is required', 400);
    const trimmedTitle = (title || description || trimmedCategory).trim();
    const expDateResult = parseValidatedDate(date, {
      label: 'Expense date',
      allowEmpty: true,
      allowFuture: false,
      asUtcMidnight: true
    });
    if (expDateResult.error) throw new AllocationError(expDateResult.error, 400);
    const expLedgerDate = startOfDay(expDateResult.ymd);
    const expNotes = [reference_number ? `Ref: ${reference_number.trim()}` : null, notes?.trim() || null]
      .filter(Boolean)
      .join(' — ') || null;
    const newExpense = await tx.expense.create({
      data: {
        company_id,
        category: trimmedCategory,
        title: trimmedTitle,
        amount: amountResult.value,
        payment_method: bankMethod,
        date: expDateResult.date,
        notes: expNotes
      }
    });
    await createOutgoingEntry(tx, {
      company_id,
      amount: amountResult.value,
      reference_type: 'Expense',
      reference_id: newExpense.id,
      description: trimmedTitle === trimmedCategory
        ? `Expense: ${trimmedCategory}`
        : `Expense: ${trimmedTitle} (${trimmedCategory})`,
      transaction_date: expLedgerDate
    });
    return { source: 'EXPENSE', expense: { ...newExpense, date: formatDateOnlyYmd(newExpense.date) } };
  }

  if (entry_type === 'PERSONAL_EXPENSE' || entry_type === 'BANK_OTHER') {
    const amountResult = parseAmount(amount, { fieldName: 'Amount' });
    if (amountResult.error) throw new AllocationError(amountResult.error, 400);
    const txType = entry_type === 'PERSONAL_EXPENSE' ? 'DEBIT' : transaction_type;
    if (!['CREDIT', 'DEBIT'].includes(txType)) {
      throw new AllocationError('Transaction type must be CREDIT or DEBIT', 400);
    }
    const trimmedCategory = entry_type === 'PERSONAL_EXPENSE'
      ? 'Personal Expense'
      : (category || 'Other').trim();
    const trimmedDesc = (description || notes || trimmedCategory).trim();
    const bankTx = await tx.bankTransaction.create({
      data: {
        company_id,
        transaction_type: txType,
        category: trimmedCategory,
        amount: amountResult.value,
        payment_method: bankMethod,
        reference_number: reference_number ? String(reference_number).trim() || null : null,
        description: trimmedDesc,
        transaction_date: entryDate,
        notes: notes ? String(notes).trim() || null : null
      }
    });
    return { source: 'BANK_TX', transaction: bankTx };
  }

  throw new AllocationError('Invalid entry_type', 400);
}

// Edit a Bank Book entry — updates in place when same source, or migrates atomically if type changed
router.put('/entries/:source/:id', async (req, res) => {
  const { source, id } = req.params;
  const {
    entry_type,
    transaction_type,
    amount,
    payment_method,
    date,
    notes,
    client_id,
    vendor_id,
    employee_id,
    month,
    category,
    title,
    description
  } = req.body;

  try {
    if (!requireNotFutureDate(res, date, 'Transaction date')) return;

    const targetSource = entry_type ? sourceForEntryType(entry_type) : source;
    if (!targetSource) return res.status(400).json({ error: 'Invalid entry_type' });

    const bankMethod = isBankPaymentMethod(payment_method) ? String(payment_method).trim() : 'Bank Transfer';
    const nextDate = date ? new Date(date) : null;
    if (nextDate && Number.isNaN(nextDate.getTime())) {
      return res.status(400).json({ error: 'Invalid transaction date' });
    }

    // If the user changed the entry type across tables (e.g. Other -> Expense or Expense -> Purchase),
    // revert the old record and create the new record atomically inside one transaction.
    if (targetSource !== source) {
      const migrated = await prisma.$transaction(async (tx) => {
        await deleteBankBookEntryInTx(tx, req.user.company_id, source, id);
        return createBankBookEntryInTx(tx, req.user.company_id, req.body);
      });
      return res.json(migrated);
    }

    if (source === 'BANK_TX') {
      const amountResult = parseAmount(amount, { fieldName: 'Amount' });
      if (amountResult.error) return res.status(400).json({ error: amountResult.error });
      const existing = await prisma.bankTransaction.findFirst({
        where: { id, company_id: req.user.company_id, is_active: true }
      });
      if (!existing) return res.status(404).json({ error: 'Bank entry not found' });

      const nextTxType = ['CREDIT', 'DEBIT'].includes(transaction_type)
        ? transaction_type
        : existing.transaction_type;
      const trimmedCategory = (category || existing.category || 'Other').trim();
      const trimmedNotes = notes !== undefined ? (String(notes).trim() || null) : existing.notes;
      const trimmedDesc = (description || trimmedNotes || trimmedCategory).trim();

      const updated = await prisma.bankTransaction.update({
        where: { id },
        data: {
          transaction_type: nextTxType,
          category: trimmedCategory,
          amount: amountResult.value,
          payment_method: bankMethod,
          description: trimmedDesc,
          transaction_date: nextDate || existing.transaction_date,
          notes: trimmedNotes
        }
      });
      return res.json({ source: 'BANK_TX', transaction: updated });
    }

    if (source === 'EXPENSE') {
      const amountResult = parseAmount(amount, { fieldName: 'Expense amount' });
      if (amountResult.error) return res.status(400).json({ error: amountResult.error });
      const existing = await prisma.expense.findFirst({
        where: { id, company_id: req.user.company_id, is_active: true }
      });
      if (!existing) return res.status(404).json({ error: 'Expense not found' });

      const trimmedCategory = (category || '').trim();
      if (!trimmedCategory) return res.status(400).json({ error: 'Expense category is required' });
      const trimmedTitle = title
        ? title.trim()
        : (existing.title && existing.title !== existing.category ? existing.title : trimmedCategory);
      const trimmedNotes = notes !== undefined ? (String(notes).trim() || null) : existing.notes;
      const existingYmd = formatDateOnlyYmd(existing.date);
      let nextExpDateResult = null;
      if (date !== undefined && date !== null && String(date).trim() !== '') {
        nextExpDateResult = parseValidatedDate(date, {
          label: 'Expense date',
          allowEmpty: false,
          allowFuture: false,
          asUtcMidnight: true
        });
        if (nextExpDateResult.error) return res.status(400).json({ error: nextExpDateResult.error });
      }
      const dateChanged = Boolean(nextExpDateResult && nextExpDateResult.ymd !== existingYmd);

      const updated = await prisma.$transaction(async (tx) => {
        const exp = await tx.expense.update({
          where: { id },
          data: {
            category: trimmedCategory,
            title: trimmedTitle,
            amount: amountResult.value,
            payment_method: bankMethod,
            ...(dateChanged ? { date: nextExpDateResult.date } : {}),
            notes: trimmedNotes
          }
        });
        await tx.ledgerEntry.updateMany({
          where: { company_id: req.user.company_id, reference_type: 'Expense', reference_id: id },
          data: {
            amount: amountResult.value,
            ...(dateChanged ? { transaction_date: startOfDay(nextExpDateResult.ymd) } : {}),
            description: trimmedTitle === trimmedCategory
              ? `Expense: ${trimmedCategory}`
              : `Expense: ${trimmedTitle} (${trimmedCategory})`
          }
        });
        return exp;
      });
      return res.json({ source: 'EXPENSE', expense: { ...updated, date: formatDateOnlyYmd(updated.date) } });
    }

    if (source === 'SALARY') {
      const amountResult = parseAmount(amount, { fieldName: 'Salary amount' });
      if (amountResult.error) return res.status(400).json({ error: amountResult.error });
      const existing = await prisma.salaryPayment.findFirst({
        where: { id, company_id: req.user.company_id }
      });
      if (!existing) return res.status(404).json({ error: 'Salary payment not found' });

      const nextEmployeeId = employee_id || existing.employee_id;
      const employee = await prisma.employee.findFirst({
        where: { id: nextEmployeeId, company_id: req.user.company_id, is_active: true }
      });
      if (!employee) return res.status(404).json({ error: 'Employee not found' });

      const trimmedMonth = month !== undefined ? String(month || '').trim() : (existing.month || '');
      const trimmedNotes = notes !== undefined ? (String(notes).trim() || null) : existing.notes;
      const effectiveDate = nextDate || existing.payment_date;

      const updated = await prisma.$transaction(async (tx) => {
        const sal = await tx.salaryPayment.update({
          where: { id },
          data: {
            employee_id: nextEmployeeId,
            month: trimmedMonth,
            amount_paid: amountResult.value,
            payment_method: bankMethod,
            payment_date: effectiveDate,
            notes: trimmedNotes
          }
        });
        await tx.ledgerEntry.updateMany({
          where: { company_id: req.user.company_id, reference_type: 'Salary', reference_id: id },
          data: {
            amount: amountResult.value,
            transaction_date: effectiveDate,
            description: trimmedMonth
              ? `Salary paid to ${employee.name} for ${trimmedMonth}`
              : `Salary paid to ${employee.name}`
          }
        });
        return sal;
      });
      return res.json({ source: 'SALARY', payment: updated });
    }

    if (source === 'CLIENT_PAYMENT') {
      const amountResult = parseAmount(amount, { fieldName: 'Payment amount' });
      if (amountResult.error) return res.status(400).json({ error: amountResult.error });
      const existing = await prisma.payment.findFirst({
        where: {
          id,
          OR: [{ company_id: req.user.company_id }, { client: { company_id: req.user.company_id } }]
        },
        include: { allocations: true }
      });
      if (!existing) return res.status(404).json({ error: 'Payment not found' });

      const nextClientId = client_id || existing.client_id;
      const client = await prisma.client.findFirst({
        where: { id: nextClientId, company_id: req.user.company_id, is_active: true }
      });
      if (!client) return res.status(404).json({ error: 'Client not found' });

      const effectiveDate = nextDate || existing.payment_date;
      const trimmedNotes = notes !== undefined ? (String(notes).trim() || null) : existing.notes;
      const needsReallocation =
        nextClientId !== existing.client_id ||
        Math.abs(round2(amountResult.value) - round2(existing.amount)) > AMOUNT_EPSILON;

      const updated = await prisma.$transaction(async (tx) => {
        if (needsReallocation) {
          const oldSaleIds = new Set(existing.allocations.map(a => a.sale_id));
          if (existing.allocations.length > 0) {
            await tx.paymentAllocation.deleteMany({ where: { payment_id: id } });
            for (const saleId of oldSaleIds) {
              await recalculateSaleTotals(tx, saleId);
            }
          } else if (existing.sale_id) {
            const oldSale = await tx.sale.findUnique({ where: { id: existing.sale_id } });
            if (oldSale) {
              const newReceived = Math.max(0, round2(oldSale.received_amount - existing.amount));
              const newPending = Math.max(0, round2(oldSale.total_amount - newReceived));
              let newStatus = 'PENDING';
              if (newPending <= AMOUNT_EPSILON) newStatus = 'PAID';
              else if (newReceived > AMOUNT_EPSILON) newStatus = 'PARTIAL';
              await tx.sale.update({
                where: { id: oldSale.id },
                data: { received_amount: newReceived, pending_amount: newPending, status: newStatus }
              });
            }
          }

          const pay = await tx.payment.update({
            where: { id },
            data: {
              client_id: nextClientId,
              sale_id: null,
              amount: amountResult.value,
              payment_method: bankMethod,
              payment_date: effectiveDate,
              notes: trimmedNotes
            }
          });

          const pendingSales = await getPendingSales(tx, {
            company_id: req.user.company_id,
            client_id: nextClientId
          });
          const { allocations } = planFifoAllocation(pendingSales, amountResult.value);
          if (allocations.length > 0) {
            await tx.paymentAllocation.createMany({
              data: allocations.map(a => ({
                payment_id: id,
                sale_id: a.sale_id,
                allocated_amount: a.allocated_amount
              }))
            });
            for (const a of allocations) {
              await recalculateSaleTotals(tx, a.sale_id);
            }
          }

          await tx.ledgerEntry.updateMany({
            where: {
              company_id: req.user.company_id,
              reference_type: { in: ['CustomerPayment', 'Payment'] },
              reference_id: id
            },
            data: {
              amount: amountResult.value,
              transaction_date: effectiveDate,
              description: `Payment received from ${client.name}`
            }
          });
          return pay;
        }

        const pay = await tx.payment.update({
          where: { id },
          data: {
            payment_method: bankMethod,
            payment_date: effectiveDate,
            notes: trimmedNotes
          }
        });
        await tx.ledgerEntry.updateMany({
          where: {
            company_id: req.user.company_id,
            reference_type: { in: ['CustomerPayment', 'Payment'] },
            reference_id: id
          },
          data: {
            transaction_date: effectiveDate
          }
        });
        return pay;
      });
      return res.json({ source: 'CLIENT_PAYMENT', payment: updated });
    }

    if (source === 'VENDOR_PAYMENT') {
      const amountResult = parseAmount(amount, { fieldName: 'Payment amount' });
      if (amountResult.error) return res.status(400).json({ error: amountResult.error });
      const existing = await prisma.vendorPayment.findFirst({
        where: {
          id,
          OR: [{ company_id: req.user.company_id }, { vendor: { company_id: req.user.company_id } }]
        },
        include: { allocations: true }
      });
      if (!existing) return res.status(404).json({ error: 'Vendor payment not found' });

      const nextVendorId = vendor_id || existing.vendor_id;
      const vendor = await prisma.vendor.findFirst({
        where: { id: nextVendorId, company_id: req.user.company_id, is_active: true }
      });
      if (!vendor) return res.status(404).json({ error: 'Vendor not found' });

      const effectiveDate = nextDate || existing.payment_date;
      const trimmedNotes = notes !== undefined ? (String(notes).trim() || null) : existing.notes;
      const needsReallocation =
        nextVendorId !== existing.vendor_id ||
        Math.abs(round2(amountResult.value) - round2(existing.amount)) > AMOUNT_EPSILON;

      const updated = await prisma.$transaction(async (tx) => {
        if (needsReallocation) {
          const oldPurchaseIds = new Set(existing.allocations.map(a => a.purchase_id));
          if (existing.allocations.length > 0) {
            await tx.vendorPaymentAllocation.deleteMany({ where: { payment_id: id } });
            for (const purchaseId of oldPurchaseIds) {
              await recalculatePurchaseTotals(tx, purchaseId);
            }
          } else if (existing.purchase_id) {
            const oldPurchase = await tx.purchase.findUnique({ where: { id: existing.purchase_id } });
            if (oldPurchase) {
              const newPaid = Math.max(0, round2(oldPurchase.paid_amount - existing.amount));
              const newPending = Math.max(0, round2(oldPurchase.total_amount - newPaid));
              let newStatus = 'PENDING';
              if (newPending <= AMOUNT_EPSILON) newStatus = 'PAID';
              else if (newPaid > AMOUNT_EPSILON) newStatus = 'PARTIAL';
              await tx.purchase.update({
                where: { id: oldPurchase.id },
                data: { paid_amount: newPaid, pending_amount: newPending, status: newStatus }
              });
            }
          }

          const pendingPurchases = await getPendingPurchases(tx, {
            company_id: req.user.company_id,
            vendor_id: nextVendorId
          });
          const { allocations } = planVendorFifoAllocation(pendingPurchases, amountResult.value);

          const pay = await tx.vendorPayment.update({
            where: { id },
            data: {
              vendor_id: nextVendorId,
              purchase_id: null,
              amount: amountResult.value,
              payment_method: bankMethod,
              payment_date: effectiveDate,
              notes: trimmedNotes
            }
          });

          if (allocations.length > 0) {
            await tx.vendorPaymentAllocation.createMany({
              data: allocations.map(a => ({
                payment_id: id,
                purchase_id: a.purchase_id,
                allocated_amount: a.allocated_amount
              }))
            });
            for (const a of allocations) {
              await recalculatePurchaseTotals(tx, a.purchase_id);
            }
          }

          await tx.ledgerEntry.updateMany({
            where: { company_id: req.user.company_id, reference_type: 'VendorPayment', reference_id: id },
            data: {
              amount: amountResult.value,
              transaction_date: effectiveDate,
              description: `Payment to ${vendor.name}`
            }
          });
          return pay;
        }

        const pay = await tx.vendorPayment.update({
          where: { id },
          data: {
            payment_method: bankMethod,
            payment_date: effectiveDate,
            notes: trimmedNotes
          }
        });
        await tx.ledgerEntry.updateMany({
          where: { company_id: req.user.company_id, reference_type: 'VendorPayment', reference_id: id },
          data: {
            transaction_date: effectiveDate
          }
        });
        return pay;
      });
      return res.json({ source: 'VENDOR_PAYMENT', payment: updated });
    }

    if (source === 'CLIENT_REFUND') {
      const amountResult = parseAmount(amount, { fieldName: 'Refund amount' });
      if (amountResult.error) return res.status(400).json({ error: amountResult.error });
      const existing = await prisma.payment.findFirst({
        where: {
          id,
          transaction_type: 'REFUND',
          OR: [{ company_id: req.user.company_id }, { client: { company_id: req.user.company_id } }]
        }
      });
      if (!existing) return res.status(404).json({ error: 'Client refund not found' });

      const nextClientId = client_id || existing.client_id;
      const client = await prisma.client.findFirst({
        where: { id: nextClientId, company_id: req.user.company_id, is_active: true }
      });
      if (!client) return res.status(404).json({ error: 'Client not found' });

      const effectiveDate = nextDate || existing.payment_date;
      const trimmedNotes = notes !== undefined ? (String(notes).trim() || null) : existing.notes;
      const updated = await prisma.$transaction(async (tx) => {
        const pay = await tx.payment.update({
          where: { id },
          data: {
            client_id: nextClientId,
            amount: amountResult.value,
            payment_method: bankMethod,
            payment_date: effectiveDate,
            notes: trimmedNotes
          }
        });
        await tx.ledgerEntry.updateMany({
          where: {
            company_id: req.user.company_id,
            reference_type: { in: ['ClientRefund', 'Payment', 'CustomerPayment'] },
            reference_id: id
          },
          data: {
            amount: amountResult.value,
            transaction_date: effectiveDate,
            description: `Refund paid to ${client.name}`
          }
        });
        if (existing.client_id && existing.client_id !== nextClientId) {
          await reallocateClientUnallocatedPayments(tx, {
            company_id: req.user.company_id,
            client_id: existing.client_id
          });
        }
        await reallocateClientUnallocatedPayments(tx, {
          company_id: req.user.company_id,
          client_id: nextClientId
        });
        return pay;
      });
      return res.json({ source: 'CLIENT_REFUND', payment: updated });
    }

    if (source === 'VENDOR_REFUND') {
      const amountResult = parseAmount(amount, { fieldName: 'Refund amount' });
      if (amountResult.error) return res.status(400).json({ error: amountResult.error });
      const existing = await prisma.vendorPayment.findFirst({
        where: {
          id,
          transaction_type: 'REFUND',
          OR: [{ company_id: req.user.company_id }, { vendor: { company_id: req.user.company_id } }]
        }
      });
      if (!existing) return res.status(404).json({ error: 'Vendor refund not found' });

      const nextVendorId = vendor_id || existing.vendor_id;
      const vendor = await prisma.vendor.findFirst({
        where: { id: nextVendorId, company_id: req.user.company_id, is_active: true }
      });
      if (!vendor) return res.status(404).json({ error: 'Vendor not found' });

      const effectiveDate = nextDate || existing.payment_date;
      const trimmedNotes = notes !== undefined ? (String(notes).trim() || null) : existing.notes;
      const updated = await prisma.$transaction(async (tx) => {
        const pay = await tx.vendorPayment.update({
          where: { id },
          data: {
            vendor_id: nextVendorId,
            amount: amountResult.value,
            payment_method: bankMethod,
            payment_date: effectiveDate,
            notes: trimmedNotes
          }
        });
        await tx.ledgerEntry.updateMany({
          where: {
            company_id: req.user.company_id,
            reference_type: { in: ['VendorRefund', 'VendorPayment'] },
            reference_id: id
          },
          data: {
            amount: amountResult.value,
            transaction_date: effectiveDate,
            description: `Refund received from ${vendor.name}`
          }
        });
        if (existing.vendor_id && existing.vendor_id !== nextVendorId) {
          await reallocateVendorUnallocatedPayments(tx, {
            company_id: req.user.company_id,
            vendor_id: existing.vendor_id
          });
        }
        await reallocateVendorUnallocatedPayments(tx, {
          company_id: req.user.company_id,
          vendor_id: nextVendorId
        });
        return pay;
      });
      return res.json({ source: 'VENDOR_REFUND', payment: updated });
    }

    return res.status(400).json({ error: 'Invalid entry source' });
  } catch (error) {
    if (error instanceof AllocationError) {
      return res.status(error.statusCode).json({ error: error.message });
    }
    logger.error('Failed to update bank book entry', error);
    res.status(500).json({ error: 'Failed to update bank book entry' });
  }
});

// Delete a Bank Book entry cleanly across its originating table
router.delete('/entries/:source/:id', async (req, res) => {
  const { source, id } = req.params;
  try {
    const message = await prisma.$transaction((tx) =>
      deleteBankBookEntryInTx(tx, req.user.company_id, source, id)
    );
    await recordAuditLog({
      req,
      action: 'DELETE',
      entityType: 'BANK_BOOK',
      entityId: id,
      summary: `Deleted Bank Book ${String(source || '').replace(/_/g, ' ')} entry (${message || id})`,
    });
    return res.json({ message });
  } catch (error) {
    if (error instanceof AllocationError) {
      return res.status(error.statusCode).json({ error: error.message });
    }
    logger.error('Failed to delete bank book entry', error);
    res.status(500).json({ error: 'Failed to delete bank book entry' });
  }
});

module.exports = router;
