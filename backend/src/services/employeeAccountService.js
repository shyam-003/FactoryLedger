const { round2, hasAtMostTwoDecimals } = require('../utils/amount');

const DEFAULT_ACCOUNT_MODES = ['Rec.', 'Bill', 'Fare', 'Exp', 'Payment', 'Salary', 'Advance'];
const VALID_ENTRY_TYPES = new Set(['CREDIT', 'DEBIT']);
const VALID_ACCOUNT_STATUSES = new Set(['ACTIVE', 'ON_LEAVE', 'TERMINATED', 'CLOSED']);

function parseSignedAmount(rawValue, { fieldName = 'Opening balance', defaultValue = 0 } = {}) {
  if (rawValue === undefined || rawValue === null || (typeof rawValue === 'string' && rawValue.trim() === '')) {
    return { value: round2(defaultValue) };
  }

  const num = typeof rawValue === 'number' ? rawValue : Number(String(rawValue).trim());
  if (!Number.isFinite(num)) {
    return { error: `${fieldName} must be a valid number` };
  }

  if (!hasAtMostTwoDecimals(rawValue)) {
    return { error: `${fieldName} can have at most 2 decimal places` };
  }

  return { value: round2(num) };
}

function normalizeOptionalString(value) {
  if (value === undefined || value === null) return null;
  const trimmed = String(value).trim();
  return trimmed === '' ? null : trimmed;
}

function compareEntriesChronological(a, b) {
  const dateDiff = new Date(a.date).getTime() - new Date(b.date).getTime();
  if (dateDiff !== 0) return dateDiff;

  const createdDiff = new Date(a.created_at || 0).getTime() - new Date(b.created_at || 0).getTime();
  if (createdDiff !== 0) return createdDiff;

  return String(a.id || '').localeCompare(String(b.id || ''));
}

function matchesEntryFilters(entry, filters = {}) {
  const { mode, search } = filters;

  if (mode && mode !== 'ALL') {
    const entryMode = (entry.mode || '').trim();
    if (mode === '__UNSPECIFIED__') {
      if (entryMode !== '') return false;
    } else if (entryMode.toLowerCase() !== String(mode).trim().toLowerCase()) {
      return false;
    }
  }

  if (search && String(search).trim()) {
    const q = String(search).trim().toLowerCase();
    const haystack = [
      entry.description,
      entry.project,
      entry.mode,
      entry.remarks,
      entry.account_name
    ]
      .filter(Boolean)
      .join(' ')
      .toLowerCase();
    if (!haystack.includes(q)) return false;
  }

  return true;
}

/**
 * Computes passbook rows with deterministic running balance:
 *   Balance = Opening Balance + Cumulative Credit (received) - Cumulative Debit (spent)
 * When startDate is provided, all entries prior to startDate roll into the period opening balance.
 */
function computeAccountPassbook({
  openingBalance = 0,
  entries = [],
  startDate = null,
  endDate = null,
  filters = {}
}) {
  const accountOpeningBalance = round2(openingBalance || 0);
  const sorted = [...entries].sort(compareEntriesChronological);

  const startMs = startDate ? new Date(startDate).getTime() : null;
  const endMs = endDate ? new Date(endDate).getTime() : null;

  let periodOpeningBalance = accountOpeningBalance;
  const inPeriodEntries = [];

  for (const entry of sorted) {
    const entryMs = new Date(entry.date).getTime();
    const amount = round2(entry.amount || 0);
    const isCredit = String(entry.entry_type).toUpperCase() === 'CREDIT';

    if (startMs !== null && entryMs < startMs) {
      periodOpeningBalance = round2(periodOpeningBalance + (isCredit ? amount : -amount));
      continue;
    }
    if (endMs !== null && entryMs > endMs) {
      continue;
    }
    inPeriodEntries.push(entry);
  }

  let runningBalance = periodOpeningBalance;
  let periodTotalCredit = 0;
  let periodTotalDebit = 0;

  const passbookRows = inPeriodEntries.map((entry, index) => {
    const amount = round2(entry.amount || 0);
    const isCredit = String(entry.entry_type).toUpperCase() === 'CREDIT';
    const credit = isCredit ? amount : null;
    const debit = isCredit ? null : amount;

    if (isCredit) {
      periodTotalCredit = round2(periodTotalCredit + amount);
      runningBalance = round2(runningBalance + amount);
    } else {
      periodTotalDebit = round2(periodTotalDebit + amount);
      runningBalance = round2(runningBalance - amount);
    }

    return {
      ...entry,
      sr_no: index + 1,
      credit,
      debit,
      balance: runningBalance
    };
  });

  const hasSubFilter = Boolean(
    (filters.mode && filters.mode !== 'ALL') ||
    (filters.search && String(filters.search).trim())
  );

  const filteredRows = hasSubFilter
    ? passbookRows.filter((row) => matchesEntryFilters(row, filters))
    : passbookRows;

  let filteredCredit = 0;
  let filteredDebit = 0;
  for (const row of filteredRows) {
    if (row.credit) filteredCredit = round2(filteredCredit + row.credit);
    if (row.debit) filteredDebit = round2(filteredDebit + row.debit);
  }

  const periodClosingBalance = runningBalance;

  return {
    entries: filteredRows,
    hasSubFilter,
    summary: {
      accountOpeningBalance,
      openingBalance: periodOpeningBalance,
      totalCredit: hasSubFilter ? filteredCredit : periodTotalCredit,
      totalDebit: hasSubFilter ? filteredDebit : periodTotalDebit,
      netChange: hasSubFilter
        ? round2(filteredCredit - filteredDebit)
        : round2(periodTotalCredit - periodTotalDebit),
      closingBalance: periodClosingBalance,
      periodTotalCredit,
      periodTotalDebit,
      periodCount: passbookRows.length,
      count: filteredRows.length
    }
  };
}

function collectDistinctValues(entries = [], field, defaults = []) {
  const seen = new Set();
  const result = [];
  for (const val of defaults) {
    const trimmed = String(val || '').trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      result.push(trimmed);
    }
  }
  for (const entry of entries) {
    const trimmed = String(entry?.[field] || '').trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      result.push(trimmed);
    }
  }
  result.sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }));
  return result;
}

function extractCreditDebitTotals(groupedRows = []) {
  let credit = 0;
  let debit = 0;
  let count = 0;

  for (const row of groupedRows) {
    const amt = round2(row?._sum?.amount || 0);
    const rowCount = Number(row?._count?._all || 0);
    count += rowCount;
    if (String(row?.entry_type || '').toUpperCase() === 'CREDIT') {
      credit = round2(credit + amt);
    } else {
      debit = round2(debit + amt);
    }
  }

  return { credit, debit, count };
}

function buildPassbookWhereClauses({
  companyId,
  accountId,
  startDate = null,
  endDate = null,
  filters = {}
}) {
  const baseWhere = {
    company_id: companyId,
    account_id: accountId,
    is_active: true
  };

  const periodWhere = { ...baseWhere };
  if (startDate || endDate) {
    periodWhere.date = {};
    if (startDate) periodWhere.date.gte = startDate;
    if (endDate) periodWhere.date.lte = endDate;
  }

  const subFilterConditions = [];
  const { mode, search } = filters;

  if (mode && mode !== 'ALL') {
    if (mode === '__UNSPECIFIED__') {
      subFilterConditions.push({ OR: [{ mode: null }, { mode: '' }] });
    } else {
      subFilterConditions.push({
        mode: { equals: String(mode).trim(), mode: 'insensitive' }
      });
    }
  }

  if (search && String(search).trim()) {
    const q = String(search).trim();
    subFilterConditions.push({
      OR: [
        { description: { contains: q, mode: 'insensitive' } },
        { project: { contains: q, mode: 'insensitive' } },
        { mode: { contains: q, mode: 'insensitive' } },
        { remarks: { contains: q, mode: 'insensitive' } }
      ]
    });
  }

  const hasSubFilter = subFilterConditions.length > 0;
  const filteredWhere = hasSubFilter
    ? { ...periodWhere, AND: subFilterConditions }
    : periodWhere;

  return {
    baseWhere,
    periodWhere,
    subFilterConditions,
    hasSubFilter,
    filteredWhere
  };
}

function buildStrictlyBeforeFilter(firstRow) {
  return {
    OR: [
      { date: { lt: firstRow.date } },
      { date: firstRow.date, created_at: { lt: firstRow.created_at } },
      { date: firstRow.date, created_at: firstRow.created_at, id: { lt: firstRow.id } }
    ]
  };
}

/**
 * Computes running balances and Sr. No for a single paginated slice of passbook rows.
 * `rows` must already be ordered by `sort` ('asc' or 'desc').
 * `pageOpeningBalance` is the running balance immediately before the earliest chronological row on this page.
 */
function buildPassbookPageRows({
  rows = [],
  pageOpeningBalance = 0,
  sort = 'asc',
  skip = 0,
  totalCount = rows.length
}) {
  if (!rows.length) return [];

  const isDesc = String(sort).toLowerCase() === 'desc';
  const chronological = isDesc ? [...rows].reverse() : rows;

  // Starting 1-based chronological Sr. No of chronological[0]
  const startSrNo = isDesc
    ? Math.max(1, totalCount - skip - chronological.length + 1)
    : skip + 1;

  let runningBalance = round2(pageOpeningBalance || 0);

  const computedChronological = chronological.map((entry, idx) => {
    const amount = round2(entry.amount || 0);
    const isCredit = String(entry.entry_type).toUpperCase() === 'CREDIT';
    const credit = isCredit ? amount : null;
    const debit = isCredit ? null : amount;

    runningBalance = isCredit
      ? round2(runningBalance + amount)
      : round2(runningBalance - amount);

    return {
      ...entry,
      sr_no: startSrNo + idx,
      credit,
      debit,
      balance: runningBalance
    };
  });

  return isDesc ? computedChronological.reverse() : computedChronological;
}

/**
 * Formats rows for mode-filtered views without calculating running balances or totals.
 */
function buildModeFilteredRows({ rows = [], skip = 0 }) {
  if (!rows.length) return [];
  return rows.map((entry, idx) => {
    const amount = round2(entry.amount || 0);
    const isCredit = String(entry.entry_type).toUpperCase() === 'CREDIT';
    return {
      ...entry,
      sr_no: skip + idx + 1,
      credit: isCredit ? amount : null,
      debit: isCredit ? null : amount,
      balance: null
    };
  });
}

module.exports = {
  DEFAULT_ACCOUNT_MODES,
  VALID_ENTRY_TYPES,
  VALID_ACCOUNT_STATUSES,
  parseSignedAmount,
  normalizeOptionalString,
  compareEntriesChronological,
  matchesEntryFilters,
  computeAccountPassbook,
  collectDistinctValues,
  extractCreditDebitTotals,
  buildPassbookWhereClauses,
  buildStrictlyBeforeFilter,
  buildPassbookPageRows,
  buildModeFilteredRows
};
