const express = require('express');
const prisma = require('../db');
const { auth, isOwner } = require('../middleware/auth');
const { isValidCalendarDate, formatDateOnlyYmd } = require('../utils/dateFilter');
const { getEffectiveStatusAtDate, getTodayUtcDateOnly } = require('../utils/employeeStatus');
const { planBulkRangeAttendance } = require('../utils/attendanceBulkRange');
const { recordAuditLog } = require('../services/auditService');
const {
  serializeAttendance,
  upsertAttendanceRow,
  upsertAttendanceBatch,
  insertAttendanceSkipExisting,
  deleteAttendanceTargets
} = require('../services/attendanceWriteService');

const router = express.Router();

// Restrict entire router to OWNER
router.use(auth);
router.use(isOwner);

const VALID_STATUSES = new Set(['PRESENT', 'ABSENT', 'HALF_DAY', 'OVERTIME']);
const VALID_BULK_STATUSES = new Set(['PRESENT', 'ABSENT', 'HALF_DAY', 'OVERTIME', 'CLEAR']);

function getUtcDayBounds(dateInput) {
  const str = String(dateInput || '').trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(str);
  if (match) {
    const [, y, m, d] = match.map(Number);
    if (!isValidCalendarDate(y, m, d)) return null;
    return {
      start: new Date(Date.UTC(y, m - 1, d, 0, 0, 0, 0)),
      end: new Date(Date.UTC(y, m - 1, d, 23, 59, 59, 999))
    };
  }
  const isoMatch = /^(\d{4})-(\d{2})-(\d{2})T/.exec(str);
  if (isoMatch) {
    const [, y, m, d] = isoMatch.map(Number);
    if (!isValidCalendarDate(y, m, d)) return null;
  }
  const parsed = new Date(dateInput);
  if (Number.isNaN(parsed.getTime())) return null;
  const start = new Date(Date.UTC(parsed.getUTCFullYear(), parsed.getUTCMonth(), parsed.getUTCDate(), 0, 0, 0, 0));
  const end = new Date(Date.UTC(parsed.getUTCFullYear(), parsed.getUTCMonth(), parsed.getUTCDate(), 23, 59, 59, 999));
  return { start, end };
}

function getUtcMonthBounds(monthStr) {
  const match = /^(\d{4})-(\d{2})$/.exec(String(monthStr || '').trim());
  if (!match) return null;
  const [, y, m] = match.map(Number);
  if (m < 1 || m > 12) return null;
  return {
    start: new Date(Date.UTC(y, m - 1, 1, 0, 0, 0, 0)),
    end: new Date(Date.UTC(y, m, 0, 23, 59, 59, 999))
  };
}

function parseOvertimeForUpsert(status, hasExplicitOvertime, rawHours, existingOvertimeHours = 0) {
  if (status === 'CLEAR') {
    return { value: 0, hasExplicitOvertime: false };
  }
  if (status === 'OVERTIME') {
    if (!hasExplicitOvertime) {
      if (Number(existingOvertimeHours) > 0) {
        return { value: Math.round(Number(existingOvertimeHours) * 100) / 100, hasExplicitOvertime: false };
      }
      return { error: 'Overtime hours are required when status is Overtime.' };
    }
    const num = Number(rawHours);
    if (rawHours === null || String(rawHours).trim() === '' || !Number.isFinite(num)) {
      return { error: 'Overtime hours are required when status is Overtime.' };
    }
    if (num <= 0 || num > 24) {
      return { error: 'Overtime hours must be greater than 0 and at most 24.' };
    }
    return { value: Math.round(num * 100) / 100, hasExplicitOvertime: true };
  }

  if (!hasExplicitOvertime) {
    return { value: 0, hasExplicitOvertime: false };
  }
  if (rawHours === null || String(rawHours).trim() === '') {
    return { value: 0, hasExplicitOvertime: true };
  }
  const num = Number(rawHours);
  if (!Number.isFinite(num) || num < 0 || num > 24) {
    return { error: 'Overtime hours must be between 0 and 24.' };
  }
  return { value: Math.round(num * 100) / 100, hasExplicitOvertime: true };
}

// Lightweight combined endpoint for the Attendance page:
// Returns active employees (metadata + status_history only) and ONLY the requested month's attendance records.
router.get('/month-data', async (req, res) => {
  const { month } = req.query;
  try {
    const bounds = getUtcMonthBounds(month);
    if (!bounds) {
      return res.status(400).json({ error: 'Valid month parameter (YYYY-MM) is required.' });
    }

    const [employees, records] = await Promise.all([
      prisma.employee.findMany({
        where: { company_id: req.user.company_id, is_active: true },
        orderBy: { name: 'asc' },
        select: {
          id: true,
          name: true,
          role: true,
          joining_date: true,
          status_history: {
            orderBy: [{ effectiveDate: 'desc' }, { created_at: 'desc' }],
            select: {
              id: true,
              status: true,
              effectiveDate: true,
              created_at: true,
            },
          },
        },
      }),
      prisma.attendance.findMany({
        where: {
          company_id: req.user.company_id,
          employee: { is: { is_active: true } },
          date: {
            gte: bounds.start,
            lte: bounds.end,
          },
        },
        select: {
          id: true,
          employee_id: true,
          date: true,
          status: true,
          overtime_hours: true,
          notes: true,
        },
      }),
    ]);

    res.json({
      month: String(month).trim(),
      employees,
      records: records.map(serializeAttendance)
    });
  } catch (error) {
    console.error('Failed to fetch attendance month-data:', error);
    res.status(500).json({ error: 'Failed to fetch attendance data' });
  }
});

// Get attendance records
router.get('/', async (req, res) => {
  const { month, date } = req.query;
  try {
    const whereClause = { company_id: req.user.company_id, employee: { is: { is_active: true } } };
    if (date) {
      const bounds = getUtcDayBounds(date);
      if (!bounds) {
        return res.status(400).json({ error: 'Invalid date parameter.' });
      }
      whereClause.date = {
        gte: bounds.start,
        lte: bounds.end
      };
    } else if (month) {
      const bounds = getUtcMonthBounds(month);
      if (!bounds) {
        return res.status(400).json({ error: 'Invalid month parameter. Expected YYYY-MM.' });
      }
      whereClause.date = {
        gte: bounds.start,
        lte: bounds.end
      };
    }

    const records = await prisma.attendance.findMany({
      where: whereClause,
      orderBy: [{ date: 'desc' }, { created_at: 'desc' }],
      include: {
        employee: { select: { name: true, role: true } }
      }
    });
    res.json(records.map(serializeAttendance));
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Failed to fetch attendance' });
  }
});

// Record single attendance (atomic insert-or-update)
router.post('/', async (req, res) => {
  const { employee_id, date, status, overtime_hours, notes } = req.body || {};
  const hasExplicitOvertime =
    Object.prototype.hasOwnProperty.call(req.body || {}, 'overtime_hours') && overtime_hours !== undefined;
  const hasExplicitNotes =
    Object.prototype.hasOwnProperty.call(req.body || {}, 'notes') && notes !== undefined;

  try {
    if (!VALID_STATUSES.has(status)) {
      return res.status(400).json({ error: 'Invalid attendance status. Must be PRESENT, ABSENT, HALF_DAY, or OVERTIME.' });
    }

    const bounds = getUtcDayBounds(date);
    if (!bounds) {
      return res.status(400).json({ error: `Invalid attendance date "${date || ''}".` });
    }
    const dateYmd = formatDateOnlyYmd(bounds.start);
    const todayIst = getTodayUtcDateOnly();
    if (bounds.start > todayIst.date) {
      return res.status(400).json({ error: `Attendance date cannot be after today in India (${todayIst.dayKey}).` });
    }

    const employee = await prisma.employee.findFirst({
      where: { id: employee_id, company_id: req.user.company_id, is_active: true },
      include: { status_history: true }
    });
    if (!employee) {
      return res.status(404).json({ error: 'Employee not found in your company.' });
    }

    if (employee.joining_date) {
      const joinBounds = getUtcDayBounds(new Date(employee.joining_date).toISOString().split('T')[0]);
      if (joinBounds && bounds.start < joinBounds.start) {
        return res.status(400).json({ error: 'Cannot record attendance before joining date.' });
      }
    }

    const statusOnDate = getEffectiveStatusAtDate(employee.status_history, bounds.start);
    if (statusOnDate === 'TERMINATED') {
      return res.status(400).json({ error: 'Cannot record attendance: employee is Terminated on this date.' });
    }
    if (statusOnDate === 'ON_LEAVE') {
      return res.status(400).json({ error: 'Cannot record attendance: employee is On Leave on this date.' });
    }

    let existingOvertimeHours = 0;
    if (status === 'OVERTIME' && !hasExplicitOvertime) {
      const existing = await prisma.attendance.findUnique({
        where: {
          company_id_employee_id_date: {
            company_id: req.user.company_id,
            employee_id,
            date: bounds.start
          }
        },
        select: { overtime_hours: true }
      });
      existingOvertimeHours = existing?.overtime_hours || 0;
    }

    const otResult = parseOvertimeForUpsert(status, hasExplicitOvertime, overtime_hours, existingOvertimeHours);
    if (otResult.error) {
      return res.status(400).json({ error: otResult.error });
    }

    const result = await upsertAttendanceRow(prisma, {
      companyId: req.user.company_id,
      employeeId: employee_id,
      dateYmd,
      status,
      overtimeHours: otResult.value,
      hasExplicitOvertime: otResult.hasExplicitOvertime,
      notes,
      hasExplicitNotes
    });

    res.status(201).json(result);
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Failed to record attendance' });
  }
});

// Bulk record attendance for a single day (atomic insert-or-update for changed employees only)
router.post('/bulk', async (req, res) => {
  const { date, records } = req.body || {};
  // records: [{ employee_id, status, overtime_hours?, notes? }]
  try {
    if (!Array.isArray(records)) {
      return res.status(400).json({ error: 'Attendance records must be an array.' });
    }

    const bounds = getUtcDayBounds(date);
    if (!bounds) {
      return res.status(400).json({ error: `Invalid attendance date "${date || ''}".` });
    }
    const dateYmd = formatDateOnlyYmd(bounds.start);
    const todayIst = getTodayUtcDateOnly();
    if (bounds.start > todayIst.date) {
      return res.status(400).json({ error: `Attendance date cannot be after today in India (${todayIst.dayKey}).` });
    }

    if (records.length === 0) {
      return res.status(200).json({
        message: 'No attendance changes to save',
        updated: 0,
        cleared: 0,
        records: []
      });
    }

    // Fetch joining dates & status history for all employees in records and ensure they belong to this company
    const employeeIds = Array.from(new Set(records.map((r) => r.employee_id).filter(Boolean)));
    const [employees, existingForDay] = await Promise.all([
      prisma.employee.findMany({
        where: { id: { in: employeeIds }, company_id: req.user.company_id, is_active: true },
        select: { id: true, name: true, joining_date: true, status_history: true }
      }),
      prisma.attendance.findMany({
        where: {
          company_id: req.user.company_id,
          employee_id: { in: employeeIds },
          date: bounds.start
        },
        select: { employee_id: true, overtime_hours: true }
      })
    ]);

    const empMap = {};
    employees.forEach((emp) => {
      empMap[emp.id] = emp;
    });
    const existingOtByEmp = new Map(existingForDay.map((row) => [row.employee_id, row.overtime_hours || 0]));

    // Validate every record before writing
    const normalizedRecords = [];
    for (const record of records) {
      const emp = empMap[record.employee_id];
      if (!emp) {
        return res.status(400).json({ error: `Employee ${record.employee_id} not found in your company.` });
      }
      if (!VALID_BULK_STATUSES.has(record.status)) {
        return res.status(400).json({ error: `Invalid attendance status "${record.status}" for ${emp.name}.` });
      }
      if (emp.joining_date) {
        const joinBounds = getUtcDayBounds(new Date(emp.joining_date).toISOString().split('T')[0]);
        if (joinBounds && bounds.start < joinBounds.start) {
          return res.status(400).json({ error: `Cannot record attendance before ${emp.name}'s joining date.` });
        }
      }
      if (record.status !== 'CLEAR') {
        const statusOnDate = getEffectiveStatusAtDate(emp.status_history, bounds.start);
        if (statusOnDate === 'TERMINATED') {
          return res.status(400).json({ error: `Cannot record attendance for ${emp.name}: employee is Terminated on this date.` });
        }
        if (statusOnDate === 'ON_LEAVE') {
          return res.status(400).json({ error: `Cannot record attendance for ${emp.name}: employee is On Leave on this date.` });
        }
      }

      const hasExplicitOvertime =
        Object.prototype.hasOwnProperty.call(record, 'overtime_hours') && record.overtime_hours !== undefined;
      const hasExplicitNotes =
        Object.prototype.hasOwnProperty.call(record, 'notes') && record.notes !== undefined;

      const otResult = parseOvertimeForUpsert(
        record.status,
        hasExplicitOvertime,
        record.overtime_hours,
        existingOtByEmp.get(record.employee_id) || 0
      );
      if (otResult.error) {
        return res.status(400).json({ error: `${emp.name}: ${otResult.error}` });
      }

      normalizedRecords.push({
        employee_id: record.employee_id,
        status: record.status,
        overtime_hours: otResult.value,
        hasExplicitOvertime: otResult.hasExplicitOvertime,
        notes: record.notes,
        hasExplicitNotes
      });
    }

    // Deduplicate per employee_id within the same request (last entry wins)
    const latestByEmployee = new Map();
    for (const rec of normalizedRecords) {
      latestByEmployee.set(rec.employee_id, rec);
    }
    const finalRecords = Array.from(latestByEmployee.values());

    const toClearIds = finalRecords
      .filter((r) => r.status === 'CLEAR')
      .map((r) => r.employee_id);

    const toUpsert = finalRecords
      .filter((r) => r.status !== 'CLEAR')
      .map((r) => ({
        companyId: req.user.company_id,
        employeeId: r.employee_id,
        dateYmd,
        status: r.status,
        overtimeHours: r.overtime_hours,
        hasExplicitOvertime: r.hasExplicitOvertime,
        notes: r.notes,
        hasExplicitNotes: r.hasExplicitNotes
      }));

    // Process atomically: only touch the employees included in this request
    const savedRows = await prisma.$transaction(async (tx) => {
      if (toClearIds.length > 0) {
        await tx.attendance.deleteMany({
          where: {
            company_id: req.user.company_id,
            employee_id: { in: toClearIds },
            date: bounds.start
          }
        });
      }

      if (toUpsert.length > 0) {
        return await upsertAttendanceBatch(tx, toUpsert);
      }

      return [];
    });

    res.status(200).json({
      message: 'Attendance recorded successfully',
      updated: savedRows.length,
      cleared: toClearIds.length,
      records: savedRows
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Failed to record attendance in bulk' });
  }
});

// Bulk fill or clear attendance across a date range for one or more employees
router.post('/bulk-range', async (req, res) => {
  const {
    employee_id,
    employee_ids,
    start_date,
    end_date,
    status,
    skip_weekdays = [],
    overwrite_existing = false,
  } = req.body || {};

  try {
    const empWhere = { company_id: req.user.company_id, is_active: true };
    if (Array.isArray(employee_ids) && employee_ids.length > 0) {
      empWhere.id = { in: employee_ids };
    } else if (employee_id === 'ALL') {
      // Explicitly requested all active employees
    } else if (employee_id) {
      empWhere.id = employee_id;
    } else {
      return res.status(400).json({ error: 'Please select an employee or All Active Employees.' });
    }

    const employees = await prisma.employee.findMany({
      where: empWhere,
      select: {
        id: true,
        name: true,
        joining_date: true,
        status_history: true,
      },
    });

    if (employees.length === 0) {
      return res.status(404).json({ error: 'No matching active employees found.' });
    }

    const startBounds = getUtcDayBounds(start_date);
    const endBounds = getUtcDayBounds(end_date);
    if (!startBounds || !endBounds) {
      return res.status(400).json({ error: 'Valid start_date and end_date are required.' });
    }

    const existingRecords = await prisma.attendance.findMany({
      where: {
        company_id: req.user.company_id,
        employee_id: { in: employees.map((e) => e.id) },
        date: {
          gte: startBounds.start,
          lte: endBounds.end,
        },
      },
      select: {
        id: true,
        employee_id: true,
        date: true,
        status: true,
      },
    });

    const todayDayKey = getTodayUtcDateOnly().dayKey;
    const plan = planBulkRangeAttendance({
      employees,
      existingRecords,
      startDateStr: start_date,
      endDateStr: end_date,
      todayDateStr: todayDayKey,
      status,
      skipWeekdays: skip_weekdays,
      overwriteExisting: Boolean(overwrite_existing),
      companyId: req.user.company_id,
    });

    if (plan.error) {
      return res.status(400).json({ error: plan.error });
    }

    const normalizedStatus = String(status || '').trim().toUpperCase();
    await prisma.$transaction(async (tx) => {
      if (normalizedStatus === 'CLEAR') {
        if (plan.toClearTargets.length > 0) {
          await deleteAttendanceTargets(tx, req.user.company_id, plan.toClearTargets);
        }
        return;
      }

      if (plan.toCreate.length > 0) {
        const batchRows = plan.toCreate.map((r) => ({
          companyId: r.company_id,
          employeeId: r.employee_id,
          dateYmd: r.dayKey || formatDateOnlyYmd(r.date),
          status: r.status,
          overtimeHours: r.overtime_hours,
          hasExplicitOvertime: false,
          notes: null,
          hasExplicitNotes: false
        }));

        if (overwrite_existing) {
          await upsertAttendanceBatch(tx, batchRows);
        } else {
          await insertAttendanceSkipExisting(tx, batchRows);
        }
      }
    });

    const targetLabel =
      employees.length === 1 ? employees[0].name : `${employees.length} employees`;
    const actionLabel =
      String(status).toUpperCase() === 'CLEAR'
        ? `Cleared ${plan.stats.cleared} attendance record(s)`
        : `Bulk filled ${plan.stats.created + plan.stats.overwritten} day(s) as ${String(status).toUpperCase()}`;

    await recordAuditLog({
      req,
      action: 'UPDATE',
      entityType: 'ATTENDANCE',
      entityId: employees.length === 1 ? employees[0].id : null,
      summary: `${actionLabel} for ${targetLabel} (${plan.stats.effectiveStart} to ${plan.stats.effectiveEnd})`,
    });

    res.status(200).json({
      message: `${actionLabel} for ${targetLabel}`,
      stats: plan.stats,
    });
  } catch (error) {
    console.error('Bulk range attendance error:', error);
    res.status(500).json({ error: 'Failed to bulk fill attendance' });
  }
});

module.exports = router;
