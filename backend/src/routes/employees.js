const express = require('express');
const prisma = require('../db');
const { auth, isOwner } = require('../middleware/auth');
const { generateEmployeeStatement } = require('../services/statementService');
const { buildReportFilename } = require('../utils/exportFilename');
const { buildDateRange, handleDateRangeError } = require('../utils/dateFilter');
const { buildPeriodLabel } = require('../utils/exportDates');
const { parseAmount, round2 } = require('../utils/amount');
const {
  toUtcDateOnly,
  getTodayUtcDateOnly,
  getEffectiveStatusAtDate,
  validateStatusTimeline,
  getBlockedAttendanceRanges,
  buildBlockedAttendanceWhere
} = require('../utils/employeeStatus');
const {
  VALID_SALARY_TYPES,
  getEffectiveSalaryAtDate,
  validateSalaryTimeline
} = require('../utils/employeeSalary');
const {
  calculateEmployeePayrollSummary,
  extractPayrollSettings
} = require('../services/payrollService');
const { computeDiff, formatRupees, recordAuditLog } = require('../services/auditService');

const EMPLOYEE_AUDIT_FIELDS = [
  { key: 'name', label: 'Name' },
  { key: 'phone', label: 'Phone' },
  { key: 'role', label: 'Role' },
  { key: 'joining_date', label: 'Joining Date' },
  { key: 'notes', label: 'Notes' }
];

const router = express.Router();

// Restrict entire router to OWNER
router.use(auth);
router.use(isOwner);

// Helper function to calculate fuzzy string equality (case-insensitive, trimmed)
const sameText = (a, b) => (a || '').trim().toLowerCase() === (b || '').trim().toLowerCase();
const sameOptionalText = (a, b) => {
  if (!a && !b) return true;
  return sameText(a, b);
};

const fetchCompanyPayrollSettings = async (db, companyId) => {
  const company = await db.company.findUnique({
    where: { id: companyId },
    select: {
      payroll_monthly_day_basis: true,
      payroll_paid_leaves_per_month: true,
      payroll_shift_hours: true,
      payroll_ot_rate_type: true,
      payroll_ot_rate_value: true
    }
  });
  return extractPayrollSettings(company);
};

// Helper function to enrich employee details
const enrichEmployee = (emp, targetDate, payrollSettings = undefined) => {
  const effectiveStatus = getEffectiveStatusAtDate(emp.status_history, targetDate);
  const effectiveSalary = getEffectiveSalaryAtDate(emp.salary_history, emp, targetDate);
  const payroll = calculateEmployeePayrollSummary(emp, payrollSettings);

  return {
    ...emp,
    status: effectiveStatus,
    salary_type: effectiveSalary.salary_type,
    base_salary: effectiveSalary.base_salary,
    total_earned: payroll.total_earned,
    total_paid: payroll.total_paid,
    pending_salary: payroll.pending_salary,
    advance_salary: payroll.advance_salary,
    monthly_payroll: payroll.monthly_payroll,
    ...(payrollSettings ? { payroll_settings: payrollSettings } : {})
  };
};

const fetchFullEmployee = (db, companyId, employeeId) =>
  db.employee.findFirst({
    where: { id: employeeId, company_id: companyId, is_active: true },
    include: {
      attendances: { orderBy: { date: 'desc' } },
      salary_payments: { orderBy: { payment_date: 'desc' } },
      status_history: { orderBy: [{ effectiveDate: 'desc' }, { created_at: 'desc' }] },
      salary_history: { orderBy: [{ effective_date: 'desc' }, { created_at: 'desc' }] },
      employee_accounts: {
        where: { is_active: true },
        select: { id: true, name: true, status: true }
      }
    }
  });

// Get all employees
router.get('/', async (req, res) => {
  const { date } = req.query;
  try {
    const [employees, payrollSettings] = await Promise.all([
      prisma.employee.findMany({
        where: { company_id: req.user.company_id, is_active: true },
        include: {
          salary_payments: true,
          attendances: true,
          status_history: { orderBy: [{ effectiveDate: 'desc' }, { created_at: 'desc' }] },
          salary_history: { orderBy: [{ effective_date: 'desc' }, { created_at: 'desc' }] }
        }
      }),
      fetchCompanyPayrollSettings(prisma, req.user.company_id)
    ]);

    const enriched = employees.map(emp => {
      const full = enrichEmployee(emp, date, payrollSettings);
      // Omit raw multi-year arrays from list response to keep payload fast and compact
      const { attendances, salary_payments, monthly_payroll, ...summary } = full;
      return summary;
    });
    res.json(enriched);
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Failed to fetch employees' });
  }
});

// Export employee report as Excel file
router.get('/:id/export', async (req, res) => {
  const { id } = req.params;
  const { period = 'all', start, end, tz } = req.query;
  try {
    const { startDate, endDate } = period === 'custom'
      ? buildDateRange('custom', start, end)
      : buildDateRange(period);

    const emp = await prisma.employee.findFirst({
      where: { id, company_id: req.user.company_id, is_active: true },
      include: { 
        attendances: { orderBy: { date: 'asc' } }, 
        salary_payments: { orderBy: { payment_date: 'asc' } },
        status_history: { orderBy: [{ effectiveDate: 'desc' }, { created_at: 'desc' }] },
        salary_history: { orderBy: [{ effective_date: 'desc' }, { created_at: 'desc' }] }
      }
    });
    if (!emp) return res.status(404).json({ error: 'Employee not found' });

    const company = await prisma.company.findUnique({
      where: { id: req.user.company_id }
    });

    const payrollSettings = extractPayrollSettings(company);
    const enriched = enrichEmployee(emp, null, payrollSettings);
    const periodLabel = buildPeriodLabel(period, startDate, endDate);

    const workbook = generateEmployeeStatement({
      company,
      employee: enriched,
      startDate,
      endDate,
      periodLabel,
      timezone: tz,
      columns: req.query.columns,
      headerFields: req.query.header_fields
    });

    const fallbackDates = [
      ...(enriched.monthly_payroll || []).map((m) => `${m.monthKey}-01`),
      ...(emp.salary_payments || []).map((p) => p.payment_date),
    ];
    const filename = buildReportFilename({
      reportName: 'Employee-Payroll',
      partyName: emp.name,
      startDate,
      endDate,
      fallbackDates,
    });

    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    await workbook.xlsx.write(res);
    res.end();
  } catch (error) {
    if (!res.headersSent && handleDateRangeError(res, error)) return;
    console.error('Failed to export employee report', error);
    if (!res.headersSent) {
      res.status(500).json({ error: 'Failed to export employee report' });
    }
  }
});

// Get employee by ID
router.get('/:id', async (req, res) => {
  const { id } = req.params;
  const { date } = req.query;
  try {
    const [emp, payrollSettings] = await Promise.all([
      fetchFullEmployee(prisma, req.user.company_id, id),
      fetchCompanyPayrollSettings(prisma, req.user.company_id)
    ]);
    if (!emp) return res.status(404).json({ error: 'Employee not found' });

    res.json(enrichEmployee(emp, date, payrollSettings));
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Failed to fetch employee' });
  }
});

// Create new employee
router.post('/', async (req, res) => {
  const { name, phone, role, salary_type, base_salary, joining_date, notes } = req.body;
  try {
    const trimmedName = (name || '').trim();
    const trimmedRole = (role || '').trim();
    if (!trimmedName) return res.status(400).json({ error: 'Employee name is required' });

    const possibleMatches = await prisma.employee.findMany({
      where: { company_id: req.user.company_id, is_active: true }
    });
    const duplicate = possibleMatches.find(emp =>
      sameText(emp.name, trimmedName) && sameOptionalText(emp.role, trimmedRole)
    );
    if (duplicate) {
      return res.status(409).json({ error: 'Employee already exists with this name and role' });
    }

    const normalizedSalaryType = String(salary_type || 'MONTHLY').trim().toUpperCase();
    if (!VALID_SALARY_TYPES.includes(normalizedSalaryType)) {
      return res.status(400).json({ error: 'Invalid salary type. Must be MONTHLY or DAILY.' });
    }

    const salaryInput = base_salary === undefined || base_salary === null || base_salary === '' ? 0 : base_salary;
    const salaryResult = parseAmount(salaryInput, { allowZero: true, fieldName: 'Base salary' });
    if (salaryResult.error) {
      return res.status(400).json({ error: salaryResult.error });
    }
    const parsedSalary = salaryResult.value;
    let joinNorm = null;
    if (joining_date) {
      joinNorm = toUtcDateOnly(joining_date);
      if (!joinNorm) {
        return res.status(400).json({ error: 'Invalid joining date.' });
      }
      if (joinNorm.dayKey > getTodayUtcDateOnly().dayKey) {
        return res.status(400).json({ error: 'Joining date cannot be in the future.' });
      }
    }
    const initialEffectiveDate = joinNorm ? joinNorm.date : getTodayUtcDateOnly().date;

    const employee = await prisma.employee.create({
      data: { 
        company_id: req.user.company_id,
        name: trimmedName, phone, role: trimmedRole || null, salary_type: normalizedSalaryType, notes,
        base_salary: parsedSalary, 
        joining_date: joinNorm ? joinNorm.date : null,
        status: 'ACTIVE',
        status_history: {
          create: {
            status: 'ACTIVE',
            effectiveDate: initialEffectiveDate,
            reason: 'Joined Company'
          }
        },
        salary_history: {
          create: {
            salary_type: normalizedSalaryType,
            base_salary: parsedSalary,
            effective_date: initialEffectiveDate,
            reason: 'Initial Salary'
          }
        }
      },
      include: {
        status_history: true,
        salary_history: true
      }
    });
    await recordAuditLog({
      req,
      action: 'CREATE',
      entityType: 'EMPLOYEE',
      entityId: employee.id,
      summary: `Added employee "${employee.name}"${employee.role ? ` (${employee.role})` : ''} — ${formatRupees(employee.base_salary)}/${employee.salary_type}`,
    });
    res.json(employee);
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Failed to create employee' });
  }
});

// Add an employee status change event
router.post('/:id/status', async (req, res) => {
  const { id } = req.params;
  const { status, effectiveDate, reason, clear_conflicting_attendance } = req.body;
  try {
    const emp = await prisma.employee.findFirst({
      where: { id, company_id: req.user.company_id, is_active: true },
      include: { status_history: true }
    });
    if (!emp) return res.status(404).json({ error: 'Employee not found' });

    if (!effectiveDate) {
      return res.status(400).json({ error: 'Effective date is required' });
    }
    const effNorm = toUtcDateOnly(effectiveDate);
    if (!effNorm) {
      return res.status(400).json({ error: 'Invalid effective date' });
    }

    const candidateTimeline = [
      ...emp.status_history,
      { status, effectiveDate: effNorm.date, reason: reason ? reason.trim() : null }
    ];
    const validation = validateStatusTimeline(candidateTimeline, {
      joiningDate: emp.joining_date
    });
    if (!validation.valid) {
      return res.status(400).json({ error: validation.error });
    }

    const blockedRanges = getBlockedAttendanceRanges(validation.sortedEvents);
    const blockedWhere = buildBlockedAttendanceWhere(id, blockedRanges);
    const conflictingAttendance = blockedWhere
      ? await prisma.attendance.findMany({
          where: blockedWhere,
          orderBy: { date: 'asc' },
          select: { id: true, date: true }
        })
      : [];

    if (conflictingAttendance.length > 0 && !clear_conflicting_attendance) {
      const conflictDates = conflictingAttendance
        .map(a => toUtcDateOnly(a.date)?.dayKey)
        .filter(Boolean);
      return res.status(409).json({
        error: `${conflictingAttendance.length} attendance record(s) already exist during this ${status === 'TERMINATED' ? 'terminated' : 'leave'} period. Confirm to clear them or pick a different date.`,
        code: 'ATTENDANCE_CONFLICT',
        conflict_count: conflictingAttendance.length,
        conflict_dates: conflictDates
      });
    }

    const currentEffectiveStatus = getEffectiveStatusAtDate(
      validation.sortedEvents,
      getTodayUtcDateOnly().dayKey
    );

    const updatedEmp = await prisma.$transaction(async (tx) => {
      if (conflictingAttendance.length > 0 && clear_conflicting_attendance) {
        await tx.attendance.deleteMany({
          where: { id: { in: conflictingAttendance.map(a => a.id) } }
        });
      }

      await tx.employeeStatusHistory.create({
        data: {
          employee_id: id,
          status,
          effectiveDate: effNorm.date,
          reason: reason ? reason.trim() : null
        }
      });

      await tx.employee.update({
        where: { id },
        data: { status: currentEffectiveStatus }
      });

      return fetchFullEmployee(tx, req.user.company_id, id);
    });

    await recordAuditLog({
      req,
      action: 'UPDATE',
      entityType: 'EMPLOYEE',
      entityId: id,
      summary: `Recorded status "${status}" for employee "${emp.name}" effective ${effNorm.dayKey}`,
    });

    res.json(enrichEmployee(updatedEmp));
  } catch (error) {
    if (error.code === 'P2002') {
      return res.status(409).json({ error: 'A status event already exists on this date.' });
    }
    console.error(error);
    res.status(500).json({ error: 'Failed to update employee status' });
  }
});

// Edit an existing employee status history event
router.put('/:id/status/:eventId', async (req, res) => {
  const { id, eventId } = req.params;
  const { status, effectiveDate, reason, clear_conflicting_attendance } = req.body;
  try {
    const emp = await prisma.employee.findFirst({
      where: { id, company_id: req.user.company_id, is_active: true },
      include: { status_history: true }
    });
    if (!emp) return res.status(404).json({ error: 'Employee not found' });

    const existingEvent = emp.status_history.find(h => h.id === eventId);
    if (!existingEvent) {
      return res.status(404).json({ error: 'Status history event not found' });
    }

    const nextStatus = status || existingEvent.status;
    const effNorm = effectiveDate ? toUtcDateOnly(effectiveDate) : toUtcDateOnly(existingEvent.effectiveDate);
    if (!effNorm) {
      return res.status(400).json({ error: 'Invalid effective date' });
    }
    const nextReason = reason !== undefined ? (String(reason).trim() || null) : existingEvent.reason;

    const candidateTimeline = emp.status_history.map(h =>
      h.id === eventId
        ? { ...h, status: nextStatus, effectiveDate: effNorm.date, reason: nextReason }
        : h
    );
    const validation = validateStatusTimeline(candidateTimeline, {
      joiningDate: emp.joining_date
    });
    if (!validation.valid) {
      return res.status(400).json({ error: validation.error });
    }

    const blockedRanges = getBlockedAttendanceRanges(validation.sortedEvents);
    const blockedWhere = buildBlockedAttendanceWhere(id, blockedRanges);
    const conflictingAttendance = blockedWhere
      ? await prisma.attendance.findMany({
          where: blockedWhere,
          orderBy: { date: 'asc' },
          select: { id: true, date: true }
        })
      : [];

    if (conflictingAttendance.length > 0 && !clear_conflicting_attendance) {
      const conflictDates = conflictingAttendance
        .map(a => toUtcDateOnly(a.date)?.dayKey)
        .filter(Boolean);
      return res.status(409).json({
        error: `${conflictingAttendance.length} attendance record(s) conflict with this updated status timeline. Confirm to clear them or adjust the date.`,
        code: 'ATTENDANCE_CONFLICT',
        conflict_count: conflictingAttendance.length,
        conflict_dates: conflictDates
      });
    }

    const currentEffectiveStatus = getEffectiveStatusAtDate(
      validation.sortedEvents,
      getTodayUtcDateOnly().dayKey
    );

    const updatedEmp = await prisma.$transaction(async (tx) => {
      if (conflictingAttendance.length > 0 && clear_conflicting_attendance) {
        await tx.attendance.deleteMany({
          where: { id: { in: conflictingAttendance.map(a => a.id) } }
        });
      }

      await tx.employeeStatusHistory.update({
        where: { id: eventId },
        data: {
          status: nextStatus,
          effectiveDate: effNorm.date,
          reason: nextReason
        }
      });

      await tx.employee.update({
        where: { id },
        data: { status: currentEffectiveStatus }
      });

      return fetchFullEmployee(tx, req.user.company_id, id);
    });

    res.json(enrichEmployee(updatedEmp));
  } catch (error) {
    if (error.code === 'P2002') {
      return res.status(409).json({ error: 'A status event already exists on this date.' });
    }
    console.error(error);
    res.status(500).json({ error: 'Failed to edit status history event' });
  }
});

// Delete a mistaken employee status history event
router.delete('/:id/status/:eventId', async (req, res) => {
  const { id, eventId } = req.params;
  const clearConflicting = req.query.clear_conflicting_attendance === 'true' || Boolean(req.body?.clear_conflicting_attendance);
  try {
    const emp = await prisma.employee.findFirst({
      where: { id, company_id: req.user.company_id, is_active: true },
      include: { status_history: true }
    });
    if (!emp) return res.status(404).json({ error: 'Employee not found' });

    const existingEvent = emp.status_history.find(h => h.id === eventId);
    if (!existingEvent) {
      return res.status(404).json({ error: 'Status history event not found' });
    }

    const remainingTimeline = emp.status_history.filter(h => h.id !== eventId);
    const validation = validateStatusTimeline(remainingTimeline, {
      joiningDate: emp.joining_date
    });
    if (!validation.valid) {
      return res.status(400).json({ error: `Cannot delete this event: ${validation.error}` });
    }

    const blockedRanges = getBlockedAttendanceRanges(validation.sortedEvents);
    const blockedWhere = buildBlockedAttendanceWhere(id, blockedRanges);
    const conflictingAttendance = blockedWhere
      ? await prisma.attendance.findMany({
          where: blockedWhere,
          orderBy: { date: 'asc' },
          select: { id: true, date: true }
        })
      : [];

    if (conflictingAttendance.length > 0 && !clearConflicting) {
      const conflictDates = conflictingAttendance
        .map(a => toUtcDateOnly(a.date)?.dayKey)
        .filter(Boolean);
      return res.status(409).json({
        error: `Deleting this event would conflict with ${conflictingAttendance.length} existing attendance record(s). Confirm to clear them.`,
        code: 'ATTENDANCE_CONFLICT',
        conflict_count: conflictingAttendance.length,
        conflict_dates: conflictDates
      });
    }

    const currentEffectiveStatus = getEffectiveStatusAtDate(
      validation.sortedEvents,
      getTodayUtcDateOnly().dayKey
    );

    const updatedEmp = await prisma.$transaction(async (tx) => {
      if (conflictingAttendance.length > 0 && clearConflicting) {
        await tx.attendance.deleteMany({
          where: { id: { in: conflictingAttendance.map(a => a.id) } }
        });
      }

      await tx.employeeStatusHistory.delete({ where: { id: eventId } });

      await tx.employee.update({
        where: { id },
        data: { status: currentEffectiveStatus }
      });

      return fetchFullEmployee(tx, req.user.company_id, id);
    });

    res.json(enrichEmployee(updatedEmp));
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Failed to delete status history event' });
  }
});

// Add an employee salary revision
router.post('/:id/salary-history', async (req, res) => {
  const { id } = req.params;
  const { salary_type, base_salary, effective_date, reason } = req.body;
  try {
    const emp = await prisma.employee.findFirst({
      where: { id, company_id: req.user.company_id, is_active: true },
      include: { salary_history: true }
    });
    if (!emp) return res.status(404).json({ error: 'Employee not found' });

    if (!effective_date) {
      return res.status(400).json({ error: 'Effective date is required' });
    }
    const effNorm = toUtcDateOnly(effective_date);
    if (!effNorm) {
      return res.status(400).json({ error: 'Invalid effective date' });
    }

    const candidateTimeline = [
      ...emp.salary_history,
      {
        salary_type,
        base_salary,
        effective_date: effNorm.date,
        reason: reason ? String(reason).trim() : null
      }
    ];
    const validation = validateSalaryTimeline(candidateTimeline, {
      joiningDate: emp.joining_date
    });
    if (!validation.valid) {
      return res.status(400).json({ error: validation.error });
    }

    const normalizedNew = validation.sortedEvents.find(ev => ev.dayKey === effNorm.dayKey);
    const currentEffectiveSalary = getEffectiveSalaryAtDate(
      validation.sortedEvents,
      emp,
      getTodayUtcDateOnly().dayKey
    );

    const updatedEmp = await prisma.$transaction(async (tx) => {
      await tx.employeeSalaryHistory.create({
        data: {
          employee_id: id,
          salary_type: normalizedNew.salary_type,
          base_salary: normalizedNew.base_salary,
          effective_date: effNorm.date,
          reason: reason ? String(reason).trim() || null : null
        }
      });

      await tx.employee.update({
        where: { id },
        data: {
          salary_type: currentEffectiveSalary.salary_type,
          base_salary: currentEffectiveSalary.base_salary
        }
      });

      return fetchFullEmployee(tx, req.user.company_id, id);
    });

    await recordAuditLog({
      req,
      action: 'UPDATE',
      entityType: 'EMPLOYEE',
      entityId: id,
      summary: `Revised salary for employee "${emp.name}" to ${formatRupees(normalizedNew.base_salary)}/${normalizedNew.salary_type} effective ${effNorm.dayKey}`,
    });

    res.json(enrichEmployee(updatedEmp));
  } catch (error) {
    if (error.code === 'P2002') {
      return res.status(409).json({ error: 'A salary revision already exists on this date.' });
    }
    console.error(error);
    res.status(500).json({ error: 'Failed to add salary revision' });
  }
});

// Edit an existing employee salary revision (including the initial salary entry)
router.put('/:id/salary-history/:eventId', async (req, res) => {
  const { id, eventId } = req.params;
  const { salary_type, base_salary, effective_date, reason } = req.body;
  try {
    const emp = await prisma.employee.findFirst({
      where: { id, company_id: req.user.company_id, is_active: true },
      include: { salary_history: true }
    });
    if (!emp) return res.status(404).json({ error: 'Employee not found' });

    const existingEvent = emp.salary_history.find(h => h.id === eventId);
    if (!existingEvent) {
      return res.status(404).json({ error: 'Salary revision not found' });
    }

    const nextType = salary_type !== undefined ? salary_type : existingEvent.salary_type;
    const nextAmount = base_salary !== undefined ? base_salary : existingEvent.base_salary;
    const effNorm = effective_date ? toUtcDateOnly(effective_date) : toUtcDateOnly(existingEvent.effective_date);
    if (!effNorm) {
      return res.status(400).json({ error: 'Invalid effective date' });
    }
    const nextReason = reason !== undefined ? (String(reason).trim() || null) : existingEvent.reason;

    const candidateTimeline = emp.salary_history.map(h =>
      h.id === eventId
        ? { ...h, salary_type: nextType, base_salary: nextAmount, effective_date: effNorm.date, reason: nextReason }
        : h
    );
    const validation = validateSalaryTimeline(candidateTimeline, {
      joiningDate: emp.joining_date
    });
    if (!validation.valid) {
      return res.status(400).json({ error: validation.error });
    }

    const normalizedUpdated = validation.sortedEvents.find(ev => ev.id === eventId);
    const currentEffectiveSalary = getEffectiveSalaryAtDate(
      validation.sortedEvents,
      emp,
      getTodayUtcDateOnly().dayKey
    );

    const updatedEmp = await prisma.$transaction(async (tx) => {
      await tx.employeeSalaryHistory.update({
        where: { id: eventId },
        data: {
          salary_type: normalizedUpdated.salary_type,
          base_salary: normalizedUpdated.base_salary,
          effective_date: effNorm.date,
          reason: nextReason
        }
      });

      await tx.employee.update({
        where: { id },
        data: {
          salary_type: currentEffectiveSalary.salary_type,
          base_salary: currentEffectiveSalary.base_salary
        }
      });

      return fetchFullEmployee(tx, req.user.company_id, id);
    });

    res.json(enrichEmployee(updatedEmp));
  } catch (error) {
    if (error.code === 'P2002') {
      return res.status(409).json({ error: 'A salary revision already exists on this date.' });
    }
    console.error(error);
    res.status(500).json({ error: 'Failed to edit salary revision' });
  }
});

// Delete a mistaken employee salary revision (initial entry cannot be deleted)
router.delete('/:id/salary-history/:eventId', async (req, res) => {
  const { id, eventId } = req.params;
  try {
    const emp = await prisma.employee.findFirst({
      where: { id, company_id: req.user.company_id, is_active: true },
      include: { salary_history: { orderBy: [{ effective_date: 'asc' }, { created_at: 'asc' }] } }
    });
    if (!emp) return res.status(404).json({ error: 'Employee not found' });

    const existingEvent = emp.salary_history.find(h => h.id === eventId);
    if (!existingEvent) {
      return res.status(404).json({ error: 'Salary revision not found' });
    }
    if (emp.salary_history[0]?.id === eventId) {
      return res.status(400).json({ error: 'The initial salary entry cannot be deleted. You can edit it instead.' });
    }

    const remainingTimeline = emp.salary_history.filter(h => h.id !== eventId);
    const validation = validateSalaryTimeline(remainingTimeline, {
      joiningDate: emp.joining_date
    });
    if (!validation.valid) {
      return res.status(400).json({ error: `Cannot delete this entry: ${validation.error}` });
    }

    const currentEffectiveSalary = getEffectiveSalaryAtDate(
      validation.sortedEvents,
      emp,
      getTodayUtcDateOnly().dayKey
    );

    const updatedEmp = await prisma.$transaction(async (tx) => {
      await tx.employeeSalaryHistory.delete({ where: { id: eventId } });

      await tx.employee.update({
        where: { id },
        data: {
          salary_type: currentEffectiveSalary.salary_type,
          base_salary: currentEffectiveSalary.base_salary
        }
      });

      return fetchFullEmployee(tx, req.user.company_id, id);
    });

    res.json(enrichEmployee(updatedEmp));
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Failed to delete salary revision' });
  }
});

// Update employee details
router.put('/:id', async (req, res) => {
  const { id } = req.params;
  const { name, phone, role, joining_date, notes } = req.body;
  try {
    // Verify employee belongs to company
    const check = await prisma.employee.findFirst({
      where: { id, company_id: req.user.company_id, is_active: true },
      include: {
        status_history: { orderBy: [{ effectiveDate: 'asc' }, { created_at: 'asc' }] },
        salary_history: { orderBy: [{ effective_date: 'asc' }, { created_at: 'asc' }] },
        attendances: { orderBy: { date: 'asc' }, take: 1 }
      }
    });
    if (!check) return res.status(404).json({ error: 'Employee not found' });

    const trimmedName = (name || check.name || '').trim();
    const trimmedRole = (role || '').trim();
    if (!trimmedName) return res.status(400).json({ error: 'Employee name is required' });

    const possibleMatches = await prisma.employee.findMany({
      where: { company_id: req.user.company_id, is_active: true, NOT: { id } }
    });
    const duplicate = possibleMatches.find(emp =>
      sameText(emp.name, trimmedName) && sameOptionalText(emp.role, trimmedRole)
    );
    if (duplicate) {
      return res.status(409).json({ error: 'Employee already exists with this name and role' });
    }

    let joinNorm = null;
    if (joining_date) {
      joinNorm = toUtcDateOnly(joining_date);
      if (!joinNorm) {
        return res.status(400).json({ error: 'Invalid joining date.' });
      }
      if (joinNorm.dayKey > getTodayUtcDateOnly().dayKey) {
        return res.status(400).json({ error: 'Joining date cannot be in the future.' });
      }

      const earliestAtt = check.attendances?.[0];
      if (earliestAtt) {
        const earliestAttKey = toUtcDateOnly(earliestAtt.date)?.dayKey;
        if (earliestAttKey && joinNorm.dayKey > earliestAttKey) {
          return res.status(400).json({
            error: `Cannot set joining date after existing attendance records (earliest: ${earliestAttKey}).`
          });
        }
      }

      // If there are subsequent status events after the initial joining event, joining date cannot move past them
      const subsequentEvents = (check.status_history || []).slice(1);
      for (const ev of subsequentEvents) {
        const evKey = toUtcDateOnly(ev.effectiveDate)?.dayKey;
        if (evKey && joinNorm.dayKey >= evKey) {
          return res.status(400).json({
            error: `Joining date must be before the status event on ${evKey}.`
          });
        }
      }

      // Same guard for subsequent salary revisions after the initial salary entry
      const subsequentSalaryEvents = (check.salary_history || []).slice(1);
      for (const ev of subsequentSalaryEvents) {
        const evKey = toUtcDateOnly(ev.effective_date)?.dayKey;
        if (evKey && joinNorm.dayKey >= evKey) {
          return res.status(400).json({
            error: `Joining date must be before the salary revision on ${evKey}.`
          });
        }
      }
    }

    const employee = await prisma.$transaction(async (tx) => {
      const updated = await tx.employee.update({
        where: { id },
        data: {
          name: trimmedName,
          phone,
          role: trimmedRole || null,
          notes,
          joining_date: joinNorm ? joinNorm.date : null
        }
      });

      // Keep the initial ACTIVE ("Joined Company") status event synced with joining_date
      const initialEvent = check.status_history?.[0];
      if (joinNorm && initialEvent && initialEvent.status === 'ACTIVE') {
        const currentInitialKey = toUtcDateOnly(initialEvent.effectiveDate)?.dayKey;
        if (currentInitialKey !== joinNorm.dayKey) {
          await tx.employeeStatusHistory.update({
            where: { id: initialEvent.id },
            data: { effectiveDate: joinNorm.date }
          });
        }
      }

      // Keep the initial salary history entry synced with joining_date
      const initialSalaryEvent = check.salary_history?.[0];
      if (joinNorm && initialSalaryEvent) {
        const currentInitialSalKey = toUtcDateOnly(initialSalaryEvent.effective_date)?.dayKey;
        if (currentInitialSalKey !== joinNorm.dayKey) {
          await tx.employeeSalaryHistory.update({
            where: { id: initialSalaryEvent.id },
            data: { effective_date: joinNorm.date }
          });
        }
      }

      return updated;
    });
    const empDiff = computeDiff(check, employee, EMPLOYEE_AUDIT_FIELDS);
    await recordAuditLog({
      req,
      action: 'UPDATE',
      entityType: 'EMPLOYEE',
      entityId: id,
      summary: `Updated employee "${employee.name}"`,
      changes: empDiff,
    });
    res.json(employee);
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Failed to update employee' });
  }
});

router.delete('/:id', async (req, res) => {
  const { id } = req.params;
  try {
    const employee = await prisma.employee.findFirst({
      where: { id, company_id: req.user.company_id, is_active: true }
    });
    if (!employee) return res.status(404).json({ error: 'Employee not found' });

    await prisma.$transaction(async (tx) => {
      const salaryPayments = await tx.salaryPayment.findMany({
        where: { employee_id: id, company_id: req.user.company_id },
        select: { id: true }
      });
      const salaryPaymentIds = salaryPayments.map(payment => payment.id);

      await tx.employee.update({
        where: { id },
        data: { is_active: false }
      });

      if (salaryPaymentIds.length) {
        await tx.ledgerEntry.updateMany({
          where: { company_id: req.user.company_id, reference_type: 'Salary', reference_id: { in: salaryPaymentIds } },
          data: { is_active: false }
        });
      }
    });
    await recordAuditLog({
      req,
      action: 'DELETE',
      entityType: 'EMPLOYEE',
      entityId: id,
      summary: `Removed employee "${employee.name}"`,
    });
    res.json({ message: 'Employee removed' });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Failed to remove employee' });
  }
});

module.exports = router;
