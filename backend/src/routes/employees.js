const express = require('express');
const prisma = require('../db');
const { auth, isOwner } = require('../middleware/auth');
const { generateEmployeeStatement } = require('../services/statementService');
const { buildExportFilename } = require('../utils/exportFilename');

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

const getEffectiveStatusAtDate = (statusHistory, targetDateStrOrObj) => {
  if (!statusHistory || statusHistory.length === 0) return 'ACTIVE';
  const targetDate = targetDateStrOrObj ? new Date(targetDateStrOrObj) : new Date();
  const endOfTargetDate = new Date(targetDate);
  endOfTargetDate.setHours(23, 59, 59, 999);

  const validHistory = statusHistory.filter(h => new Date(h.effectiveDate) <= endOfTargetDate);
  if (validHistory.length === 0) return 'ACTIVE';

  validHistory.sort((a, b) => {
    const dDiff = new Date(b.effectiveDate) - new Date(a.effectiveDate);
    if (dDiff !== 0) return dDiff;
    return new Date(b.created_at) - new Date(a.created_at);
  });

  return validHistory[0].status;
};

// Helper function to calculate earned salary and enrich employee details
const enrichEmployee = (emp, targetDate) => {
  const total_paid = emp.salary_payments
    ? emp.salary_payments.reduce((acc, p) => acc + (p.amount_paid || 0), 0)
    : 0;

  let total_earned = 0;

  if (emp.joining_date) {
    const start = new Date(emp.joining_date);
    start.setHours(0, 0, 0, 0);
    const now = new Date();
    now.setHours(0, 0, 0, 0);

    if (emp.salary_type === 'MONTHLY') {
      let months = (now.getFullYear() - start.getFullYear()) * 12 + (now.getMonth() - start.getMonth());
      if (now.getDate() >= start.getDate()) {
        months += (now.getDate() - start.getDate()) / 30.0;
      } else {
        months -= 1;
        months += (30 - start.getDate() + now.getDate()) / 30.0;
      }
      total_earned = (Math.max(0, months)) * emp.base_salary;
      
      const absentDays = emp.attendances ? emp.attendances.filter(a => a.status === 'ABSENT').length : 0;
      const halfDays = emp.attendances ? emp.attendances.filter(a => a.status === 'HALF_DAY').length : 0;
      
      total_earned -= (emp.base_salary / 30.0) * (absentDays + 0.5 * halfDays);
    } else if (emp.salary_type === 'DAILY') {
      const attMap = {};
      if (emp.attendances) {
        emp.attendances.forEach(a => {
          const dStr = new Date(a.date).toISOString().split('T')[0];
          attMap[dStr] = a.status;
        });
      }

      let daysCount = 0;
      let tempDate = new Date(start);
      while (tempDate <= now) {
        const dStr = tempDate.toISOString().split('T')[0];
        const status = attMap[dStr] || 'PRESENT';
        
        if (status === 'PRESENT' || status === 'OVERTIME') {
          daysCount += 1.0;
        } else if (status === 'HALF_DAY') {
          daysCount += 0.5;
        }

        tempDate.setDate(tempDate.getDate() + 1);
      }
      total_earned = daysCount * emp.base_salary;
    }
  }

  const effectiveStatus = getEffectiveStatusAtDate(emp.status_history, targetDate);

  return {
    ...emp,
    status: effectiveStatus,
    total_earned: Math.round(total_earned),
    total_paid,
    pending_salary: Math.round(total_earned - total_paid)
  };
};

// Get all employees
router.get('/', async (req, res) => {
  const { date } = req.query;
  try {
    const employees = await prisma.employee.findMany({
      where: { company_id: req.user.company_id, is_active: true },
      include: {
        salary_payments: true,
        attendances: true,
        status_history: { orderBy: [{ effectiveDate: 'desc' }, { created_at: 'desc' }] }
      }
    });
    
    const enriched = employees.map(emp => enrichEmployee(emp, date));
    res.json(enriched);
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Failed to fetch employees' });
  }
});

// Export employee report as Excel file
router.get('/:id/export', async (req, res) => {
  const { id } = req.params;
  const { tz } = req.query;
  try {
    const emp = await prisma.employee.findFirst({
      where: { id, company_id: req.user.company_id, is_active: true },
      include: { 
        attendances: { orderBy: { date: 'asc' } }, 
        salary_payments: { orderBy: { payment_date: 'asc' } },
        status_history: { orderBy: [{ effectiveDate: 'desc' }, { created_at: 'desc' }] }
      }
    });
    if (!emp) return res.status(404).json({ error: 'Employee not found' });

    const company = await prisma.company.findUnique({
      where: { id: req.user.company_id }
    });

    const enriched = enrichEmployee(emp);

    const workbook = generateEmployeeStatement({
      company,
      employee: enriched,
      timezone: tz
    });

    const filename = buildExportFilename(company.name, emp.name);

    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', );
    await workbook.xlsx.write(res);
    res.end();
  } catch (error) {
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
    const emp = await prisma.employee.findFirst({
      where: { id, company_id: req.user.company_id, is_active: true },
      include: { 
        attendances: { orderBy: { date: 'desc' } }, 
        salary_payments: { orderBy: { payment_date: 'desc' } },
        status_history: { orderBy: [{ effectiveDate: 'desc' }, { created_at: 'desc' }] }
      }
    });
    if (!emp) return res.status(404).json({ error: 'Employee not found' });
    
    res.json(enrichEmployee(emp, date));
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

    const parsedSalary = parseFloat(base_salary) || 0;
    const parsedDate = joining_date ? new Date(joining_date) : null;
    const employee = await prisma.employee.create({
      data: { 
        company_id: req.user.company_id,
        name: trimmedName, phone, role: trimmedRole || null, salary_type, notes,
        base_salary: parsedSalary, 
        joining_date: parsedDate,
        status: 'ACTIVE',
        status_history: {
          create: {
            status: 'ACTIVE',
            effectiveDate: parsedDate || new Date(),
            reason: 'Joined Company'
          }
        }
      },
      include: {
        status_history: true
      }
    });
    res.json(employee);
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Failed to create employee' });
  }
});

// Update employee status
router.post('/:id/status', async (req, res) => {
  const { id } = req.params;
  const { status, effectiveDate, reason } = req.body;
  try {
    const emp = await prisma.employee.findFirst({
      where: { id, company_id: req.user.company_id, is_active: true },
      include: { status_history: true }
    });
    if (!emp) return res.status(404).json({ error: 'Employee not found' });

    const validStatuses = ['ACTIVE', 'ON_LEAVE', 'TERMINATED'];
    if (!status || !validStatuses.includes(status)) {
      return res.status(400).json({ error: 'Invalid status. Must be ACTIVE, ON_LEAVE, or TERMINATED' });
    }

    if (!effectiveDate) {
      return res.status(400).json({ error: 'Effective date is required' });
    }

    const effDateObj = new Date(effectiveDate);
    if (isNaN(effDateObj.getTime())) {
      return res.status(400).json({ error: 'Invalid effective date' });
    }

    // Check if effective date is before joining date
    if (emp.joining_date) {
      const joinDateOnly = new Date(emp.joining_date);
      joinDateOnly.setHours(0, 0, 0, 0);
      const effDateOnly = new Date(effDateObj);
      effDateOnly.setHours(0, 0, 0, 0);
      if (effDateOnly < joinDateOnly) {
        return res.status(400).json({ error: 'Effective date cannot be before joining date' });
      }
    }

    // Create status history record
    await prisma.employeeStatusHistory.create({
      data: {
        employee_id: id,
        status,
        effectiveDate: effDateObj,
        reason: reason ? reason.trim() : null
      }
    });

    // Re-fetch history to compute latest current status
    const updatedHistory = await prisma.employeeStatusHistory.findMany({
      where: { employee_id: id },
      orderBy: [{ effectiveDate: 'desc' }, { created_at: 'desc' }]
    });

    const currentEffectiveStatus = getEffectiveStatusAtDate(updatedHistory, new Date());
    await prisma.employee.update({
      where: { id },
      data: { status: currentEffectiveStatus }
    });

    // Fetch updated full employee record
    const updatedEmp = await prisma.employee.findFirst({
      where: { id, company_id: req.user.company_id, is_active: true },
      include: {
        attendances: { orderBy: { date: 'desc' } },
        salary_payments: { orderBy: { payment_date: 'desc' } },
        status_history: { orderBy: [{ effectiveDate: 'desc' }, { created_at: 'desc' }] }
      }
    });

    res.json(enrichEmployee(updatedEmp));
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Failed to update employee status' });
  }
});

// Update employee details
router.put('/:id', async (req, res) => {
  const { id } = req.params;
  const { name, phone, role, joining_date, notes } = req.body;
  try {
    // Verify employee belongs to company
    const check = await prisma.employee.findFirst({
      where: { id, company_id: req.user.company_id, is_active: true }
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

    const parsedDate = joining_date ? new Date(joining_date) : null;
    const employee = await prisma.employee.update({
      where: { id },
      data: { 
        name: trimmedName, phone, role: trimmedRole || null, notes,
        joining_date: parsedDate 
      }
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
    res.json({ message: 'Employee removed' });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Failed to remove employee' });
  }
});

module.exports = router;
