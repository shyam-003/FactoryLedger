const express = require('express');
const prisma = require('../db');
const { auth, isOwner } = require('../middleware/auth');
const { getEffectiveStatusAtDate } = require('../utils/employeeStatus');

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
    return {
      start: new Date(Date.UTC(y, m - 1, d, 0, 0, 0, 0)),
      end: new Date(Date.UTC(y, m - 1, d, 23, 59, 59, 999))
    };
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

function parseOvertimeHours(status, rawHours) {
  if (status !== 'OVERTIME') {
    return { value: 0 };
  }
  const num = Number(rawHours);
  if (rawHours === undefined || rawHours === null || String(rawHours).trim() === '' || !Number.isFinite(num)) {
    return { error: 'Overtime hours are required when status is Overtime.' };
  }
  if (num <= 0 || num > 24) {
    return { error: 'Overtime hours must be greater than 0 and at most 24.' };
  }
  return { value: Math.round(num * 100) / 100 };
}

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
      orderBy: { date: 'desc' },
      include: {
        employee: { select: { name: true, role: true } }
      }
    });
    res.json(records);
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Failed to fetch attendance' });
  }
});

// Record attendance
router.post('/', async (req, res) => {
  const { employee_id, date, status, overtime_hours, notes } = req.body;
  try {
    if (!VALID_STATUSES.has(status)) {
      return res.status(400).json({ error: 'Invalid attendance status. Must be PRESENT, ABSENT, HALF_DAY, or OVERTIME.' });
    }
    const otResult = parseOvertimeHours(status, overtime_hours);
    if (otResult.error) {
      return res.status(400).json({ error: otResult.error });
    }

    const employee = await prisma.employee.findFirst({
      where: { id: employee_id, company_id: req.user.company_id, is_active: true },
      include: { status_history: true }
    });
    if (!employee) {
      return res.status(404).json({ error: 'Employee not found in your company.' });
    }

    const bounds = getUtcDayBounds(date);
    if (!bounds) {
      return res.status(400).json({ error: 'Invalid attendance date.' });
    }
    const today = new Date();
    today.setHours(23, 59, 59, 999);
    if (bounds.start > today) {
      return res.status(400).json({ error: 'Cannot record attendance for a future date.' });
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

    // Check if record exists on this day
    const existing = await prisma.attendance.findFirst({
      where: {
        employee_id,
        date: {
          gte: bounds.start,
          lte: bounds.end
        }
      }
    });

    let result;
    if (existing) {
      result = await prisma.attendance.update({
        where: { id: existing.id },
        data: {
          status,
          overtime_hours: otResult.value,
          notes
        }
      });
    } else {
      result = await prisma.attendance.create({
        data: {
          company_id: req.user.company_id,
          employee_id,
          date: bounds.start,
          status,
          overtime_hours: otResult.value,
          notes
        }
      });
    }

    res.status(201).json(result);
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Failed to record attendance' });
  }
});

// Bulk record attendance
router.post('/bulk', async (req, res) => {
  const { date, records } = req.body;
  // records: [{ employee_id, status, overtime_hours, notes }]
  try {
    if (!Array.isArray(records)) {
      return res.status(400).json({ error: 'Attendance records must be an array.' });
    }

    const bounds = getUtcDayBounds(date);
    if (!bounds) {
      return res.status(400).json({ error: 'Invalid attendance date.' });
    }
    const today = new Date();
    today.setHours(23, 59, 59, 999);
    if (bounds.start > today) {
      return res.status(400).json({ error: 'Cannot record attendance for a future date.' });
    }

    // Fetch joining dates & status history for all employees in records and ensure they belong to this company
    const employeeIds = records.map(r => r.employee_id);
    const employees = await prisma.employee.findMany({
      where: { id: { in: employeeIds }, company_id: req.user.company_id, is_active: true },
      select: { id: true, name: true, joining_date: true, status_history: true }
    });

    const empMap = {};
    employees.forEach(emp => {
      empMap[emp.id] = emp;
    });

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
      const otResult = parseOvertimeHours(record.status, record.overtime_hours);
      if (otResult.error) {
        return res.status(400).json({ error: `${emp.name}: ${otResult.error}` });
      }
      normalizedRecords.push({
        employee_id: record.employee_id,
        status: record.status,
        overtime_hours: otResult.value,
        notes: record.notes
      });
    }

    // Process all records atomically
    await prisma.$transaction(async (tx) => {
      for (const record of normalizedRecords) {
        const existing = await tx.attendance.findFirst({
          where: {
            employee_id: record.employee_id,
            date: {
              gte: bounds.start,
              lte: bounds.end
            }
          }
        });

        if (record.status === 'CLEAR') {
          if (existing) {
            await tx.attendance.delete({ where: { id: existing.id } });
          }
        } else if (existing) {
          await tx.attendance.update({
            where: { id: existing.id },
            data: {
              status: record.status,
              overtime_hours: record.overtime_hours,
              notes: record.notes
            }
          });
        } else {
          await tx.attendance.create({
            data: {
              company_id: req.user.company_id,
              employee_id: record.employee_id,
              date: bounds.start,
              status: record.status,
              overtime_hours: record.overtime_hours,
              notes: record.notes
            }
          });
        }
      }
    });

    res.status(200).json({ message: 'Attendance recorded successfully' });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Failed to record attendance in bulk' });
  }
});

module.exports = router;
