const express = require('express');
const prisma = require('../db');
const { auth } = require('../middleware/auth');
const { buildUtcDateRange, formatDateOnlyYmd, handleDateRangeError } = require('../utils/dateFilter');
const { parseValidatedDate, requireOwner, sameText } = require('../utils/recordGuards');
const { parseAmount, round2 } = require('../utils/amount');
const { computeDiff, formatRupees, recordAuditLog } = require('../services/auditService');
const { extractImportId, executeIdempotentBulkImport } = require('../services/accountImportService');
const { buildAccountExpenseSheetWorkbook } = require('../services/accountExportService');
const { buildPeriodLabel } = require('../utils/exportDates');
const { buildReportFilename } = require('../utils/exportFilename');
const { getEffectiveStatusAtDate } = require('../utils/employeeStatus');
const {
  DEFAULT_ACCOUNT_MODES,
  VALID_ENTRY_TYPES,
  VALID_ACCOUNT_STATUSES,
  parseSignedAmount,
  normalizeOptionalString,
  computeAccountPassbook,
  collectDistinctValues,
  extractCreditDebitTotals,
  buildPassbookWhereClauses,
  buildStrictlyBeforeFilter,
  buildPassbookPageRows,
  buildModeFilteredRows
} = require('../services/employeeAccountService');

const ENTRY_AUDIT_FIELDS = [
  { key: 'date', label: 'Date' },
  { key: 'entry_type', label: 'Type' },
  { key: 'mode', label: 'Mode' },
  { key: 'description', label: 'Description' },
  { key: 'project', label: 'Project' },
  { key: 'amount', label: 'Amount' },
  { key: 'remarks', label: 'Remarks' }
];

const router = express.Router();
router.use(auth);

function parseEntryDateOrError(rawDate, { label = 'Entry date', allowEmpty = true } = {}) {
  return parseValidatedDate(rawDate, {
    label,
    allowEmpty,
    allowFuture: false,
    asUtcMidnight: true
  });
}

async function fetchDistinctAccountModes(companyId, accountId) {
  const modeRows = await prisma.employeeAccountEntry.findMany({
    where: {
      company_id: companyId,
      account_id: accountId,
      is_active: true,
      mode: { not: null }
    },
    select: { mode: true },
    distinct: ['mode']
  });

  return collectDistinctValues(modeRows, 'mode', []);
}

async function fetchDistinctCompanyProjects(companyId) {
  const projectRows = await prisma.employeeAccountEntry.findMany({
    where: {
      company_id: companyId,
      is_active: true,
      project: { not: null }
    },
    select: { project: true },
    distinct: ['project']
  });

  return collectDistinctValues(projectRows, 'project', []);
}

async function fetchDistinctCompanyModes(companyId) {
  const modeRows = await prisma.employeeAccountEntry.findMany({
    where: {
      company_id: companyId,
      is_active: true,
      mode: { not: null }
    },
    select: { mode: true },
    distinct: ['mode']
  });

  return collectDistinctValues(modeRows, 'mode', DEFAULT_ACCOUNT_MODES);
}

async function fetchDistinctProjectsAndModes(companyId) {
  const [projects, modes] = await Promise.all([
    fetchDistinctCompanyProjects(companyId),
    fetchDistinctCompanyModes(companyId)
  ]);

  return { projects, modes };
}

function resolveEmployeeCurrentStatus(employee) {
  if (!employee) return 'ACTIVE';
  if (Array.isArray(employee.status_history) && employee.status_history.length > 0) {
    return getEffectiveStatusAtDate(employee.status_history);
  }
  return String(employee.status || 'ACTIVE').toUpperCase();
}

async function fetchActiveCompanyEmployees(companyId) {
  const rows = await prisma.employee.findMany({
    where: { company_id: companyId, is_active: true },
    select: {
      id: true,
      name: true,
      phone: true,
      role: true,
      status: true,
      status_history: {
        orderBy: [{ effectiveDate: 'desc' }, { created_at: 'desc' }],
        select: { status: true, effectiveDate: true, created_at: true }
      }
    },
    orderBy: { name: 'asc' }
  });

  return rows.map(({ status_history, ...emp }) => ({
    ...emp,
    status: resolveEmployeeCurrentStatus({ ...emp, status_history })
  }));
}

async function fetchCompanyMeta(companyId, { includeEmployees = true } = {}) {
  const [employees, distinctMeta] = await Promise.all([
    includeEmployees ? fetchActiveCompanyEmployees(companyId) : Promise.resolve(undefined),
    fetchDistinctProjectsAndModes(companyId)
  ]);

  return {
    ...(includeEmployees ? { employees } : {}),
    projects: distinctMeta.projects,
    modes: distinctMeta.modes
  };
}

// GET /api/accounts/meta — lightweight dropdown metadata (available to OWNER & STAFF)
router.get('/meta', async (req, res) => {
  try {
    const only = String(req.query.only || '').trim().toLowerCase();
    if (only === 'employees') {
      const employees = await fetchActiveCompanyEmployees(req.user.company_id);
      return res.json({ employees });
    }
    if (only === 'projects') {
      const projects = await fetchDistinctCompanyProjects(req.user.company_id);
      return res.json({ projects });
    }
    if (only === 'modes') {
      const modes = await fetchDistinctCompanyModes(req.user.company_id);
      return res.json({ modes });
    }
    if (only === 'entry-options') {
      const { projects, modes } = await fetchDistinctProjectsAndModes(req.user.company_id);
      return res.json({ projects, modes });
    }
    const meta = await fetchCompanyMeta(req.user.company_id);
    res.json(meta);
  } catch (error) {
    console.error('Failed to fetch accounts meta', error);
    res.status(500).json({ error: 'Failed to fetch accounts metadata' });
  }
});

// GET /api/accounts — list all employee accounts with balances
router.get('/', async (req, res) => {
  try {
    const { status } = req.query;
    const where = {
      company_id: req.user.company_id,
      is_active: true
    };
    if (status && VALID_ACCOUNT_STATUSES.has(String(status).toUpperCase())) {
      where.status = String(status).toUpperCase();
    }

    const [accounts, entryTotals] = await Promise.all([
      prisma.employeeAccount.findMany({
        where,
        include: {
          employee: {
            select: { id: true, name: true, role: true, status: true, phone: true }
          }
        },
        orderBy: [{ status: 'asc' }, { name: 'asc' }]
      }),
      prisma.employeeAccountEntry.groupBy({
        by: ['account_id', 'entry_type'],
        where: {
          company_id: req.user.company_id,
          is_active: true,
          account: { is_active: true }
        },
        _sum: { amount: true },
        _count: { _all: true },
        _max: { date: true }
      })
    ]);

    const statsByAccount = new Map();
    for (const row of entryTotals) {
      let stats = statsByAccount.get(row.account_id);
      if (!stats) {
        stats = { total_credit: 0, total_debit: 0, entry_count: 0, last_entry_date: null };
        statsByAccount.set(row.account_id, stats);
      }
      const amt = round2(row._sum.amount || 0);
      if (String(row.entry_type).toUpperCase() === 'CREDIT') {
        stats.total_credit = round2(stats.total_credit + amt);
      } else {
        stats.total_debit = round2(stats.total_debit + amt);
      }
      stats.entry_count += row._count._all || 0;
      const maxDate = row._max.date;
      if (maxDate && (!stats.last_entry_date || new Date(maxDate) > new Date(stats.last_entry_date))) {
        stats.last_entry_date = maxDate;
      }
    }

    let totalOpening = 0;
    let totalCredit = 0;
    let totalDebit = 0;
    let activeCount = 0;
    let closedCount = 0;

    const enriched = accounts.map((acc) => {
      const stats = statsByAccount.get(acc.id) || {
        total_credit: 0,
        total_debit: 0,
        entry_count: 0,
        last_entry_date: null
      };
      const opening = round2(acc.opening_balance || 0);
      const current_balance = round2(opening + stats.total_credit - stats.total_debit);

      totalOpening = round2(totalOpening + opening);
      totalCredit = round2(totalCredit + stats.total_credit);
      totalDebit = round2(totalDebit + stats.total_debit);
      if ((acc.status || 'ACTIVE') === 'ACTIVE') activeCount += 1;
      else closedCount += 1;

      return {
        ...acc,
        opening_balance: opening,
        total_credit: stats.total_credit,
        total_debit: stats.total_debit,
        current_balance,
        entry_count: stats.entry_count,
        last_entry_date: stats.last_entry_date
      };
    });

    res.json({
      accounts: enriched,
      summary: {
        totalAccounts: enriched.length,
        activeAccounts: activeCount,
        closedAccounts: closedCount,
        totalOpening,
        totalCredit,
        totalDebit,
        netBalance: round2(totalOpening + totalCredit - totalDebit)
      }
    });
  } catch (error) {
    console.error('Failed to fetch accounts', error);
    res.status(500).json({ error: 'Failed to fetch accounts' });
  }
});

// POST /api/accounts — create employee account (linked to an employee; name & status read from employee record)
router.post('/', async (req, res) => {
  const { employee_id, phone, opening_balance = 0, notes } = req.body;
  try {
    const linkedEmployeeId = normalizeOptionalString(employee_id);
    if (!linkedEmployeeId) {
      return res.status(400).json({ error: 'Please select an employee' });
    }

    const openingResult = parseSignedAmount(opening_balance, { fieldName: 'Opening balance', defaultValue: 0 });
    if (openingResult.error) {
      return res.status(400).json({ error: openingResult.error });
    }

    const emp = await prisma.employee.findFirst({
      where: { id: linkedEmployeeId, company_id: req.user.company_id, is_active: true },
      select: {
        id: true,
        name: true,
        phone: true,
        status: true,
        status_history: {
          orderBy: [{ effectiveDate: 'desc' }, { created_at: 'desc' }],
          select: { status: true, effectiveDate: true, created_at: true }
        }
      }
    });
    if (!emp) {
      return res.status(404).json({ error: 'Selected employee not found in your company' });
    }

    const accountName = (emp.name || '').trim();
    if (!accountName) {
      return res.status(400).json({ error: 'Selected employee does not have a valid name' });
    }
    const derivedStatus = resolveEmployeeCurrentStatus(emp);

    const existingAccounts = await prisma.employeeAccount.findMany({
      where: { company_id: req.user.company_id, is_active: true },
      select: { id: true, name: true, employee_id: true }
    });

    if (existingAccounts.some((a) => a.employee_id === linkedEmployeeId)) {
      return res.status(409).json({ error: 'An account already exists for this employee' });
    }
    if (existingAccounts.some((a) => sameText(a.name, accountName))) {
      return res.status(409).json({ error: `An account named "${accountName}" already exists` });
    }

    const created = await prisma.employeeAccount.create({
      data: {
        company_id: req.user.company_id,
        employee_id: emp.id,
        name: accountName,
        phone: normalizeOptionalString(phone) ?? normalizeOptionalString(emp.phone),
        status: derivedStatus,
        opening_balance: openingResult.value,
        notes: normalizeOptionalString(notes)
      },
      include: {
        employee: {
          select: { id: true, name: true, role: true, status: true, phone: true }
        }
      }
    });

    await recordAuditLog({
      req,
      action: 'CREATE',
      entityType: 'ACCOUNT',
      entityId: created.id,
      summary: `Created employee account "${created.name}" (${created.status})${created.opening_balance ? ` (opening balance ${formatRupees(created.opening_balance)})` : ''}`
    });

    res.status(201).json({
      ...created,
      total_credit: 0,
      total_debit: 0,
      current_balance: created.opening_balance,
      entry_count: 0,
      last_entry_date: null
    });
  } catch (error) {
    console.error('Failed to create account', error);
    res.status(500).json({ error: 'Failed to create account' });
  }
});

// GET /api/accounts/:id/modes — distinct payment modes for this account's passbook filter
router.get('/:id/modes', async (req, res) => {
  const { id } = req.params;
  try {
    const [account, accountModes] = await Promise.all([
      prisma.employeeAccount.findFirst({
        where: { id, company_id: req.user.company_id, is_active: true },
        select: { id: true }
      }),
      fetchDistinctAccountModes(req.user.company_id, id)
    ]);

    if (!account) {
      return res.status(404).json({ error: 'Account not found' });
    }

    res.json({ accountModes });
  } catch (error) {
    console.error('Failed to fetch account modes', error);
    res.status(500).json({ error: 'Failed to fetch account modes' });
  }
});

// GET /api/accounts/:id/export — styled Expense Sheet Excel export (Accounts profile only)
router.get('/:id/export', async (req, res) => {
  const { id } = req.params;
  const {
    start = 'all',
    end,
    mode,
    search,
    sort = 'asc',
    columns = '',
    tz
  } = req.query;

  try {
    const sortDir = String(sort).toLowerCase() === 'desc' ? 'desc' : 'asc';
    const isModeFiltered = Boolean(
      mode && String(mode).trim() !== '' && String(mode).trim().toUpperCase() !== 'ALL'
    );

    const { startDate, endDate } = buildUtcDateRange('custom', start, end);
    const {
      baseWhere,
      periodWhere,
      hasSubFilter,
      filteredWhere
    } = buildPassbookWhereClauses({
      companyId: req.user.company_id,
      accountId: id,
      startDate,
      endDate,
      filters: { mode, search }
    });

    const selectedColumns = String(columns || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    const companyPromise = prisma.company.findUnique({
      where: { id: req.user.company_id },
      select: { name: true }
    });

    let account;
    let entries = [];
    let summary = null;

    if (isModeFiltered) {
      const [foundAccount, rows] = await Promise.all([
        prisma.employeeAccount.findFirst({
          where: { id, company_id: req.user.company_id, is_active: true },
          select: { id: true, name: true, opening_balance: true }
        }),
        prisma.employeeAccountEntry.findMany({
          where: filteredWhere,
          orderBy: [{ date: sortDir }, { created_at: sortDir }, { id: sortDir }]
        })
      ]);
      account = foundAccount;
      if (!account) {
        return res.status(404).json({ error: 'Account not found' });
      }
      entries = buildModeFilteredRows({ rows, skip: 0 });
    } else {
      const [foundAccount, beforePeriodGroups, periodGroups, filteredGroups, allRows] = await Promise.all([
        prisma.employeeAccount.findFirst({
          where: { id, company_id: req.user.company_id, is_active: true },
          select: { id: true, name: true, opening_balance: true }
        }),
        startDate
          ? prisma.employeeAccountEntry.groupBy({
              by: ['entry_type'],
              where: { ...baseWhere, date: { lt: startDate } },
              _sum: { amount: true }
            })
          : Promise.resolve([]),
        prisma.employeeAccountEntry.groupBy({
          by: ['entry_type'],
          where: periodWhere,
          _sum: { amount: true },
          _count: { _all: true }
        }),
        hasSubFilter
          ? prisma.employeeAccountEntry.groupBy({
              by: ['entry_type'],
              where: filteredWhere,
              _sum: { amount: true },
              _count: { _all: true }
            })
          : Promise.resolve(null),
        prisma.employeeAccountEntry.findMany({
          where: filteredWhere,
          orderBy: [{ date: sortDir }, { created_at: sortDir }, { id: sortDir }]
        })
      ]);

      account = foundAccount;
      if (!account) {
        return res.status(404).json({ error: 'Account not found' });
      }

      const accountOpeningBalance = round2(account.opening_balance || 0);
      const beforeTotals = extractCreditDebitTotals(beforePeriodGroups);
      const periodOpeningBalance = round2(accountOpeningBalance + beforeTotals.credit - beforeTotals.debit);
      const periodTotals = extractCreditDebitTotals(periodGroups);
      const periodClosingBalance = round2(periodOpeningBalance + periodTotals.credit - periodTotals.debit);
      const filteredTotals = hasSubFilter
        ? extractCreditDebitTotals(filteredGroups || [])
        : periodTotals;

      const pageOpeningBalance = hasSubFilter ? accountOpeningBalance : periodOpeningBalance;
      entries = buildPassbookPageRows({
        rows: allRows,
        pageOpeningBalance,
        sort: sortDir,
        skip: 0,
        totalCount: filteredTotals.count
      });

      summary = {
        accountOpeningBalance,
        openingBalance: periodOpeningBalance,
        totalCredit: hasSubFilter ? filteredTotals.credit : periodTotals.credit,
        totalDebit: hasSubFilter ? filteredTotals.debit : periodTotals.debit,
        netChange: hasSubFilter
          ? round2(filteredTotals.credit - filteredTotals.debit)
          : round2(periodTotals.credit - periodTotals.debit),
        closingBalance: periodClosingBalance,
        count: filteredTotals.count
      };
    }

    if (entries.length === 0) {
      return res.status(400).json({ error: 'No entries available to export.' });
    }

    const company = await companyPromise;
    const basePeriodLabel = buildPeriodLabel(
      String(start || 'all'),
      startDate ? formatDateOnlyYmd(startDate) : null,
      endDate ? formatDateOnlyYmd(endDate) : null,
      tz
    );
    const modeDisplay = isModeFiltered
      ? (String(mode).trim() === '__UNSPECIFIED__' ? 'Unspecified' : String(mode).trim())
      : null;
    const periodLabel = modeDisplay ? `${basePeriodLabel} · Mode: ${modeDisplay}` : basePeriodLabel;

    const workbook = await buildAccountExpenseSheetWorkbook({
      companyName: company?.name || 'FactoryLedger',
      accountName: account.name,
      periodLabel,
      entries,
      summary,
      selectedColumns: selectedColumns.length > 0 ? selectedColumns : null,
      omitBalancesAndTotals: isModeFiltered,
      hasSubFilter,
      isFilteredPeriod: Boolean(startDate || endDate)
    });

    const filename = buildReportFilename({
      reportName: 'Expense-Sheet',
      partyName: account.name,
      startDate: startDate ? formatDateOnlyYmd(startDate) : null,
      endDate: endDate ? formatDateOnlyYmd(endDate) : null,
      fallbackDates: entries.map((e) => formatDateOnlyYmd(e.date)),
      extension: 'xlsx'
    });

    const buffer = await workbook.xlsx.writeBuffer();
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(Buffer.from(buffer));
  } catch (error) {
    if (handleDateRangeError(res, error)) return;
    console.error('Failed to export account expense sheet', error);
    res.status(500).json({ error: 'Failed to export Excel' });
  }
});

// GET /api/accounts/:id — paginated account passbook with DB-computed balances & aggregates
router.get('/:id', async (req, res) => {
  const { id } = req.params;
  const {
    start = 'all',
    end,
    mode,
    search,
    sort = 'asc',
    page = '1',
    pageSize = '50',
    all = 'false'
  } = req.query;

  try {
    const sortDir = String(sort).toLowerCase() === 'desc' ? 'desc' : 'asc';
    const fetchAll = String(all).toLowerCase() === 'true';
    const parsedPage = Math.max(1, parseInt(page, 10) || 1);
    const parsedPageSize = Math.min(200, Math.max(1, parseInt(pageSize, 10) || 50));

    const isModeFiltered = Boolean(
      mode && String(mode).trim() !== '' && String(mode).trim().toUpperCase() !== 'ALL'
    );

    const { startDate, endDate } = buildUtcDateRange('custom', start, end);
    const {
      baseWhere,
      periodWhere,
      subFilterConditions,
      hasSubFilter,
      filteredWhere
    } = buildPassbookWhereClauses({
      companyId: req.user.company_id,
      accountId: id,
      startDate,
      endDate,
      filters: { mode, search }
    });

    // Mode-filtered fast path: apply filter in PostgreSQL, skip balance/total/count calculations,
    // and fetch one extra row (pageSize + 1) to know whether a Next page exists.
    if (isModeFiltered) {
      let effectivePage = fetchAll ? 1 : parsedPage;
      let skip = fetchAll ? 0 : (effectivePage - 1) * parsedPageSize;
      const [account, initialRows] = await Promise.all([
        prisma.employeeAccount.findFirst({
          where: { id, company_id: req.user.company_id, is_active: true },
          include: {
            employee: {
              select: { id: true, name: true, role: true, status: true, phone: true }
            }
          }
        }),
        prisma.employeeAccountEntry.findMany({
          where: filteredWhere,
          orderBy: [{ date: sortDir }, { created_at: sortDir }, { id: sortDir }],
          ...(fetchAll ? {} : { skip, take: parsedPageSize + 1 })
        })
      ]);

      if (!account) {
        return res.status(404).json({ error: 'Account not found' });
      }

      let fetchedRows = initialRows;

      // If the requested page > 1 became empty (e.g., after deleting or editing the last entry on it),
      // step back to the previous page automatically (or page 1 if still empty).
      if (!fetchAll && effectivePage > 1 && fetchedRows.length === 0) {
        effectivePage -= 1;
        skip = (effectivePage - 1) * parsedPageSize;
        fetchedRows = await prisma.employeeAccountEntry.findMany({
          where: filteredWhere,
          orderBy: [{ date: sortDir }, { created_at: sortDir }, { id: sortDir }],
          skip,
          take: parsedPageSize + 1
        });

        if (effectivePage > 1 && fetchedRows.length === 0) {
          effectivePage = 1;
          skip = 0;
          fetchedRows = await prisma.employeeAccountEntry.findMany({
            where: filteredWhere,
            orderBy: [{ date: sortDir }, { created_at: sortDir }, { id: sortDir }],
            skip: 0,
            take: parsedPageSize + 1
          });
        }
      }

      const hasNextPage = !fetchAll && fetchedRows.length > parsedPageSize;
      const pageRows = hasNextPage ? fetchedRows.slice(0, parsedPageSize) : fetchedRows;
      const entries = buildModeFilteredRows({ rows: pageRows, skip });

      return res.json({
        account,
        entries,
        hasSubFilter: true,
        isModeFiltered: true,
        summary: null,
        pagination: {
          page: effectivePage,
          pageSize: fetchAll ? Math.max(entries.length, 1) : parsedPageSize,
          totalCount: null,
          totalPages: null,
          hasPrevPage: !fetchAll && effectivePage > 1,
          hasNextPage,
          pageOpeningBalance: null
        }
      });
    }

    const [
      account,
      beforePeriodGroups,
      periodGroups,
      filteredGroups
    ] = await Promise.all([
      prisma.employeeAccount.findFirst({
        where: { id, company_id: req.user.company_id, is_active: true },
        include: {
          employee: {
            select: { id: true, name: true, role: true, status: true, phone: true }
          }
        }
      }),
      startDate
        ? prisma.employeeAccountEntry.groupBy({
            by: ['entry_type'],
            where: { ...baseWhere, date: { lt: startDate } },
            _sum: { amount: true }
          })
        : Promise.resolve([]),
      prisma.employeeAccountEntry.groupBy({
        by: ['entry_type'],
        where: periodWhere,
        _sum: { amount: true },
        _count: { _all: true }
      }),
      hasSubFilter
        ? prisma.employeeAccountEntry.groupBy({
            by: ['entry_type'],
            where: filteredWhere,
            _sum: { amount: true },
            _count: { _all: true }
          })
        : Promise.resolve(null)
    ]);

    if (!account) {
      return res.status(404).json({ error: 'Account not found' });
    }

    const accountOpeningBalance = round2(account.opening_balance || 0);
    const beforeTotals = extractCreditDebitTotals(beforePeriodGroups);
    const periodOpeningBalance = round2(accountOpeningBalance + beforeTotals.credit - beforeTotals.debit);

    const periodTotals = extractCreditDebitTotals(periodGroups);
    const periodClosingBalance = round2(periodOpeningBalance + periodTotals.credit - periodTotals.debit);

    const filteredTotals = hasSubFilter
      ? extractCreditDebitTotals(filteredGroups || [])
      : periodTotals;

    const totalCount = filteredTotals.count;
    const totalPages = fetchAll ? 1 : Math.max(1, Math.ceil(totalCount / parsedPageSize));
    const effectivePage = fetchAll ? 1 : Math.min(parsedPage, totalPages);
    const effectivePageSize = fetchAll ? Math.max(totalCount, 1) : parsedPageSize;
    const skip = fetchAll ? 0 : (effectivePage - 1) * effectivePageSize;

    const pageRows = totalCount > 0
      ? await prisma.employeeAccountEntry.findMany({
          where: filteredWhere,
          orderBy: [{ date: sortDir }, { created_at: sortDir }, { id: sortDir }],
          ...(fetchAll ? {} : { skip, take: effectivePageSize })
        })
      : [];

    let pageOpeningBalance = periodOpeningBalance;
    if (pageRows.length > 0) {
      const firstChronologicalRow = sortDir === 'desc' ? pageRows[pageRows.length - 1] : pageRows[0];
      const isAtVeryStartOfPassbook = !startDate && !hasSubFilter && (fetchAll || (sortDir === 'asc' && effectivePage === 1));
      const isAtStartOfUnfilteredPeriod = Boolean(startDate) && !hasSubFilter && (fetchAll || (sortDir === 'asc' && effectivePage === 1));

      if (isAtVeryStartOfPassbook) {
        pageOpeningBalance = accountOpeningBalance;
      } else if (isAtStartOfUnfilteredPeriod) {
        pageOpeningBalance = periodOpeningBalance;
      } else {
        const priorFilter = buildStrictlyBeforeFilter(firstChronologicalRow);
        const priorWhere = hasSubFilter
          ? { ...baseWhere, AND: [...subFilterConditions, priorFilter] }
          : { ...baseWhere, AND: [priorFilter] };

        const priorGroups = await prisma.employeeAccountEntry.groupBy({
          by: ['entry_type'],
          where: priorWhere,
          _sum: { amount: true }
        });
        const priorTotals = extractCreditDebitTotals(priorGroups);
        pageOpeningBalance = round2(accountOpeningBalance + priorTotals.credit - priorTotals.debit);
      }
    }

    const entries = buildPassbookPageRows({
      rows: pageRows,
      pageOpeningBalance,
      sort: sortDir,
      skip,
      totalCount
    });

    res.json({
      account,
      entries,
      hasSubFilter,
      isModeFiltered: false,
      summary: {
        accountOpeningBalance,
        openingBalance: periodOpeningBalance,
        totalCredit: hasSubFilter ? filteredTotals.credit : periodTotals.credit,
        totalDebit: hasSubFilter ? filteredTotals.debit : periodTotals.debit,
        netChange: hasSubFilter
          ? round2(filteredTotals.credit - filteredTotals.debit)
          : round2(periodTotals.credit - periodTotals.debit),
        closingBalance: periodClosingBalance,
        periodTotalCredit: periodTotals.credit,
        periodTotalDebit: periodTotals.debit,
        periodCount: periodTotals.count,
        count: totalCount
      },
      pagination: {
        page: effectivePage,
        pageSize: effectivePageSize,
        totalCount,
        totalPages,
        hasPrevPage: !fetchAll && effectivePage > 1,
        hasNextPage: !fetchAll && effectivePage < totalPages,
        pageOpeningBalance
      }
    });
  } catch (error) {
    if (handleDateRangeError(res, error)) return;
    console.error('Failed to fetch account details', error);
    res.status(500).json({ error: 'Failed to fetch account details' });
  }
});

// DELETE /api/accounts/:id — soft delete account & its entries (OWNER only)
router.delete('/:id', async (req, res) => {
  if (!requireOwner(req, res)) return;
  const { id } = req.params;
  try {
    const existing = await prisma.employeeAccount.findFirst({
      where: { id, company_id: req.user.company_id, is_active: true }
    });
    if (!existing) {
      return res.status(404).json({ error: 'Account not found' });
    }

    await prisma.$transaction(async (tx) => {
      await tx.employeeAccount.update({
        where: { id },
        data: { is_active: false }
      });
      await tx.employeeAccountEntry.updateMany({
        where: { company_id: req.user.company_id, account_id: id, is_active: true },
        data: { is_active: false }
      });
    });

    await recordAuditLog({
      req,
      action: 'DELETE',
      entityType: 'ACCOUNT',
      entityId: id,
      summary: `Deleted employee account "${existing.name}"`
    });

    res.json({ message: 'Account removed' });
  } catch (error) {
    console.error('Failed to delete account', error);
    res.status(500).json({ error: 'Failed to delete account' });
  }
});

// POST /api/accounts/:id/entries/bulk — bulk import entries from Excel/CSV (isolated from company ledger)
router.post('/:id/entries/bulk', async (req, res) => {
  const { id } = req.params;
  const { entries } = req.body;
  try {
    const importIdResult = extractImportId(req);
    if (importIdResult.error) {
      return res.status(400).json({ error: importIdResult.error });
    }
    const importId = importIdResult.importId;

    const account = await prisma.employeeAccount.findFirst({
      where: { id, company_id: req.user.company_id, is_active: true }
    });
    if (!account) {
      return res.status(404).json({ error: 'Account not found' });
    }

    if (!Array.isArray(entries) || entries.length === 0) {
      return res.status(400).json({ error: 'At least one entry is required to import' });
    }
    if (entries.length > 5000) {
      return res.status(400).json({ error: 'Maximum 5,000 entries can be imported at once. Please split larger sheets.' });
    }

    const baseCreatedAtMs = Date.now();
    const prepared = [];
    const errors = [];
    let totalCredit = 0;
    let totalDebit = 0;

    for (let i = 0; i < entries.length; i++) {
      const row = entries[i] || {};
      const rowLabel = row.source_row ? `Row ${row.source_row}` : `Item #${i + 1}`;

      const normalizedType = String(row.entry_type || '').toUpperCase();
      if (!VALID_ENTRY_TYPES.has(normalizedType)) {
        errors.push(`${rowLabel}: Entry type must be CREDIT or DEBIT`);
        continue;
      }

      const dateResult = parseEntryDateOrError(row.date, { label: 'Date', allowEmpty: false });
      if (dateResult.error) {
        errors.push(`${rowLabel}: ${dateResult.error}`);
        continue;
      }
      const entryDate = dateResult.date;

      const amountResult = parseAmount(row.amount, { fieldName: 'Amount' });
      if (amountResult.error) {
        errors.push(`${rowLabel}: ${amountResult.error}`);
        continue;
      }

      const trimmedDescription = (row.description || '').trim();
      if (!trimmedDescription) {
        errors.push(`${rowLabel}: Description is required`);
        continue;
      }

      if (normalizedType === 'CREDIT') {
        totalCredit = round2(totalCredit + amountResult.value);
      } else {
        totalDebit = round2(totalDebit + amountResult.value);
      }

      prepared.push({
        company_id: req.user.company_id,
        account_id: id,
        date: entryDate,
        entry_type: normalizedType,
        mode: normalizeOptionalString(row.mode),
        description: trimmedDescription,
        project: normalizeOptionalString(row.project),
        amount: amountResult.value,
        remarks: normalizeOptionalString(row.remarks),
        // Preserve exact spreadsheet order for entries sharing the same date
        created_at: new Date(baseCreatedAtMs + i)
      });
    }

    if (errors.length > 0) {
      return res.status(400).json({
        error: `Import failed: ${errors.slice(0, 5).join('; ')}${errors.length > 5 ? ` (+${errors.length - 5} more)` : ''}`,
        errors: errors.slice(0, 25)
      });
    }

    const outcome = await executeIdempotentBulkImport(prisma, {
      companyId: req.user.company_id,
      accountId: id,
      importId,
      prepared,
      totalCredit,
      totalDebit
    });

    if (!outcome.duplicate) {
      await recordAuditLog({
        req,
        action: 'CREATE',
        entityType: 'ACCOUNT',
        entityId: id,
        summary: `Imported ${outcome.importedCount} entries into account "${account.name}" (Credit ${formatRupees(outcome.totalCredit)}, Debit ${formatRupees(outcome.totalDebit)})`
      });
    }

    res.status(201).json({
      importedCount: outcome.importedCount,
      totalCredit: outcome.totalCredit,
      totalDebit: outcome.totalDebit
    });
  } catch (error) {
    console.error('Failed to bulk import account entries', error);
    res.status(500).json({ error: 'Failed to import entries' });
  }
});

// POST /api/accounts/:id/entries — add Credit/Debit entry to account (isolated from company ledger)
router.post('/:id/entries', async (req, res) => {
  const { id } = req.params;
  const { date, entry_type, mode, description, project, amount, remarks } = req.body;
  try {
    const account = await prisma.employeeAccount.findFirst({
      where: { id, company_id: req.user.company_id, is_active: true }
    });
    if (!account) {
      return res.status(404).json({ error: 'Account not found' });
    }

    const normalizedType = String(entry_type || '').toUpperCase();
    if (!VALID_ENTRY_TYPES.has(normalizedType)) {
      return res.status(400).json({ error: 'Entry type must be CREDIT or DEBIT' });
    }

    const dateResult = parseEntryDateOrError(date, { label: 'Entry date', allowEmpty: true });
    if (dateResult.error) {
      return res.status(400).json({ error: dateResult.error });
    }
    const entryDate = dateResult.date;

    const amountResult = parseAmount(amount, { fieldName: 'Amount' });
    if (amountResult.error) {
      return res.status(400).json({ error: amountResult.error });
    }

    const trimmedDescription = (description || '').trim();
    if (!trimmedDescription) {
      return res.status(400).json({ error: 'Description is required' });
    }

    const created = await prisma.employeeAccountEntry.create({
      data: {
        company_id: req.user.company_id,
        account_id: id,
        date: entryDate,
        entry_type: normalizedType,
        mode: normalizeOptionalString(mode),
        description: trimmedDescription,
        project: normalizeOptionalString(project),
        amount: amountResult.value,
        remarks: normalizeOptionalString(remarks)
      }
    });

    await recordAuditLog({
      req,
      action: 'CREATE',
      entityType: 'ACCOUNT',
      entityId: created.id,
      summary: `Added ${normalizedType === 'CREDIT' ? 'Credit' : 'Debit'} of ${formatRupees(created.amount)} to account "${account.name}" — ${created.description}${created.project ? ` (${created.project})` : ''}`
    });

    res.status(201).json(created);
  } catch (error) {
    console.error('Failed to add account entry', error);
    res.status(500).json({ error: 'Failed to add entry' });
  }
});

// PUT /api/accounts/:id/entries/:entryId — edit entry
router.put('/:id/entries/:entryId', async (req, res) => {
  const { id, entryId } = req.params;
  const { date, entry_type, mode, description, project, amount, remarks } = req.body;
  try {
    const existing = await prisma.employeeAccountEntry.findFirst({
      where: {
        id: entryId,
        account_id: id,
        company_id: req.user.company_id,
        is_active: true
      },
      include: {
        account: { select: { name: true, is_active: true } }
      }
    });
    if (!existing || !existing.account?.is_active) {
      return res.status(404).json({ error: 'Account entry not found' });
    }

    const normalizedType = entry_type !== undefined
      ? String(entry_type || '').toUpperCase()
      : existing.entry_type;
    if (!VALID_ENTRY_TYPES.has(normalizedType)) {
      return res.status(400).json({ error: 'Entry type must be CREDIT or DEBIT' });
    }

    let nextDate = existing.date;
    if (date !== undefined && date !== null && date !== '') {
      const dateResult = parseEntryDateOrError(date, { label: 'Entry date', allowEmpty: false });
      if (dateResult.error) {
        return res.status(400).json({ error: dateResult.error });
      }
      nextDate = dateResult.date;
    }

    let nextAmount = existing.amount;
    if (amount !== undefined && amount !== null && amount !== '') {
      const amountResult = parseAmount(amount, { fieldName: 'Amount' });
      if (amountResult.error) {
        return res.status(400).json({ error: amountResult.error });
      }
      nextAmount = amountResult.value;
    }

    const trimmedDescription = description !== undefined ? (description || '').trim() : existing.description;
    if (!trimmedDescription) {
      return res.status(400).json({ error: 'Description is required' });
    }

    const updated = await prisma.employeeAccountEntry.update({
      where: { id: entryId },
      data: {
        date: nextDate,
        entry_type: normalizedType,
        mode: mode !== undefined ? normalizeOptionalString(mode) : existing.mode,
        description: trimmedDescription,
        project: project !== undefined ? normalizeOptionalString(project) : existing.project,
        amount: nextAmount,
        remarks: remarks !== undefined ? normalizeOptionalString(remarks) : existing.remarks
      }
    });

    const diff = computeDiff(existing, updated, ENTRY_AUDIT_FIELDS);
    await recordAuditLog({
      req,
      action: 'UPDATE',
      entityType: 'ACCOUNT',
      entityId: entryId,
      summary: `Updated entry in account "${existing.account.name}" — ${updated.description} (${formatRupees(updated.amount)})`,
      changes: diff
    });

    res.json(updated);
  } catch (error) {
    console.error('Failed to update account entry', error);
    res.status(500).json({ error: 'Failed to update entry' });
  }
});

// DELETE /api/accounts/:id/entries/:entryId — soft delete entry (OWNER only)
router.delete('/:id/entries/:entryId', async (req, res) => {
  if (!requireOwner(req, res)) return;
  const { id, entryId } = req.params;
  try {
    const existing = await prisma.employeeAccountEntry.findFirst({
      where: {
        id: entryId,
        account_id: id,
        company_id: req.user.company_id,
        is_active: true
      },
      include: {
        account: { select: { name: true } }
      }
    });
    if (!existing) {
      return res.status(404).json({ error: 'Account entry not found' });
    }

    await prisma.employeeAccountEntry.update({
      where: { id: entryId },
      data: { is_active: false }
    });

    await recordAuditLog({
      req,
      action: 'DELETE',
      entityType: 'ACCOUNT',
      entityId: entryId,
      summary: `Deleted ${existing.entry_type === 'CREDIT' ? 'Credit' : 'Debit'} of ${formatRupees(existing.amount)} from account "${existing.account?.name || 'Unknown'}" — ${existing.description}`
    });

    res.json({ message: 'Entry removed' });
  } catch (error) {
    console.error('Failed to delete account entry', error);
    res.status(500).json({ error: 'Failed to delete entry' });
  }
});

module.exports = router;
