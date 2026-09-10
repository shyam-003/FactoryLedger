const express = require('express');
const prisma = require('../db');
const { auth, isOwner } = require('../middleware/auth');

const router = express.Router();

// Restrict entire router to OWNER
router.use(auth);
router.use(isOwner);

// Get attendance records
router.get('/', async (req, res) => {
  const { month, date } = req.query; 
  try {
    let whereClause = { company_id: req.user.company_id, employee: { is: { is_active: true } } };
    if (date) {
      const targetDate = new Date(date);
      // specific day
      whereClause.date = {
        gte: new Date(targetDate.setHours(0, 0, 0, 0)),
        lte: new Date(targetDate.setHours(23, 59, 59, 999))
      };
    } else if (month) {
      const startDate = new Date(`${month}-01`);
      const endDate = new Date(startDate.getFullYear(), startDate.getMonth() + 1, 0);
      whereClause.date = {
        gte: startDate,
        lte: endDate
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
    const employee = await prisma.employee.findFirst({
      where: { id: employee_id, company_id: req.user.company_id, is_active: true }
    });
    if (!employee) {
      return res.status(404).json({ error: 'Employee not found in your company.' });
    }

    const attDate = new Date(date);
    const today = new Date();
    today.setHours(23, 59, 59, 999);
    if (attDate > today) {
      return res.status(400).json({ error: 'Cannot record attendance for a future date.' });
    }

    if (employee.joining_date && attDate < new Date(new Date(employee.joining_date).setHours(0,0,0,0))) {
      return res.status(400).json({ error: 'Cannot record attendance before joining date.' });
    }

    // Check if record exists on this day
    const existing = await prisma.attendance.findFirst({
      where: {
        employee_id,
        date: {
          gte: new Date(attDate.setHours(0, 0, 0, 0)),
          lte: new Date(attDate.setHours(23, 59, 59, 999))
        }
      }
    });

    let result;
    if (existing) {
      result = await prisma.attendance.update({
        where: { id: existing.id },
        data: {
          status,
          overtime_hours: parseFloat(overtime_hours || 0),
          notes
        }
      });
    } else {
      result = await prisma.attendance.create({
        data: {
          company_id: req.user.company_id,
          employee_id,
          date: new Date(date),
          status,
          overtime_hours: parseFloat(overtime_hours || 0),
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
    const targetDate = new Date(date);
    const today = new Date();
    today.setHours(23, 59, 59, 999);
    if (targetDate > today) {
      return res.status(400).json({ error: 'Cannot record attendance for a future date.' });
    }

    // Fetch joining dates for all employees in records and ensure they belong to this company
    const employeeIds = records.map(r => r.employee_id);
    const employees = await prisma.employee.findMany({
      where: { id: { in: employeeIds }, company_id: req.user.company_id, is_active: true },
      select: { id: true, joining_date: true }
    });

    const empMap = {};
    employees.forEach(emp => {
      empMap[emp.id] = emp.joining_date;
    });

    // Check if we have any invalid employee IDs
    for (const record of records) {
      if (empMap[record.employee_id] === undefined) {
        return res.status(400).json({ error: `Employee ${record.employee_id} not found in your company.` });
      }
      
      const joiningDate = empMap[record.employee_id];
      if (joiningDate && targetDate < new Date(new Date(joiningDate).setHours(0,0,0,0))) {
        return res.status(400).json({ error: `Cannot record attendance before employee joining date.` });
      }
    }

    const startOfTarget = new Date(date);
    startOfTarget.setHours(0, 0, 0, 0);
    const endOfTarget = new Date(date);
    endOfTarget.setHours(23, 59, 59, 999);

    // Process each record
    for (const record of records) {
      const existing = await prisma.attendance.findFirst({
        where: {
          employee_id: record.employee_id,
          date: {
            gte: startOfTarget,
            lte: endOfTarget
          }
        }
      });

      if (record.status === 'CLEAR') {
        if (existing) {
          await prisma.attendance.delete({ where: { id: existing.id } });
        }
      } else if (existing) {
        await prisma.attendance.update({
          where: { id: existing.id },
          data: {
            status: record.status,
            overtime_hours: parseFloat(record.overtime_hours || 0),
            notes: record.notes
          }
        });
      } else {
        await prisma.attendance.create({
          data: {
            company_id: req.user.company_id,
            employee_id: record.employee_id,
            date: new Date(date),
            status: record.status,
            overtime_hours: parseFloat(record.overtime_hours || 0),
            notes: record.notes
          }
        });
      }
    }
    res.status(200).json({ message: 'Attendance recorded successfully' });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Failed to record attendance in bulk' });
  }
});

module.exports = router;
