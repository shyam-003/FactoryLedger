const express = require('express');
const prisma = require('../db');
const { auth, isOwner } = require('../middleware/auth');
const { sameOptionalText, sameText } = require('../utils/recordGuards');
const { generateEmployeeStatement } = require('../services/statementService');
const { buildExportFilename } = require('../utils/exportFilename');

const router = express.Router();

// Restrict entire router to OWNER
router.use(auth);
router.use(isOwner);

const enrichEmployee = (emp) => {
  let total_paid = emp.salary_payments.reduce((sum, p) => sum + p.amount_paid, 0);
  let total_earned = 0;

  if (emp.joining_date) {
    const start = new Date(emp.joining_date);
    start.setHours(0, 0, 0, 0);
    const now = new Date();
    now.setHours(0, 0, 0, 0);

    if (emp.salary_type === 'MONTHLY') {
      // Calculate months elapsed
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
      // Create a map of existing attendance status by date string YYYY-MM-DD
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
        const status = attMap[dStr] || 'PRESENT'; // default to PRESENT
        
        if (status === 'PRESENT' || status === 'OVERTIME') {
          daysCount += 1.0;
        } else if (status === 'HALF_DAY') {
          daysCount += 0.5;
        } // ABSENT counts as 0

        tempDate.setDate(tempDate.getDate() + 1);
      }
      total_earned = daysCount * emp.base_salary;
    }
  }

  return {
    ...emp,
    total_earned: Math.round(total_earned),
    total_paid,
    pending_salary: Math.round(total_earned - total_paid)
  };
};

// Get all employees
router.get('/', async (req, res) => {
  try {
    const employees = await prisma.employee.findMany({
      where: { company_id: req.user.company_id, is_active: true },
      include: {
        salary_payments: true,
        attendances: true
      }
    });
    
    const enriched = employees.map(enrichEmployee);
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
        salary_payments: { orderBy: { payment_date: 'asc' } } 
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
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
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
  try {
    const emp = await prisma.employee.findFirst({
      where: { id, company_id: req.user.company_id, is_active: true },
      include: { 
        attendances: { orderBy: { date: 'desc' } }, 
        salary_payments: { orderBy: { payment_date: 'desc' } } 
      }
    });
    if (!emp) return res.status(404).json({ error: 'Employee not found' });
    
    res.json(enrichEmployee(emp));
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
        joining_date: parsedDate 
      }
    });
    res.json(employee);
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Failed to create employee' });
  }
});

// Update employee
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
