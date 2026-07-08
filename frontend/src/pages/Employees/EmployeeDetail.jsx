import React, { useEffect, useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import { Card, CardHeader, CardContent, CardTitle } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { Input, Label } from '../../components/ui/Input';
import { Modal } from '../../components/ui/Modal';
import { Plus, Edit2, Calendar, FileText, CheckCircle2, Lock, FileSpreadsheet } from 'lucide-react';
import api from '../../lib/api';
import { format } from 'date-fns';
import toast from 'react-hot-toast';
import ExportStatementDialog from '../../components/ExportStatementDialog';

export default function EmployeeDetail() {
  const { id } = useParams();
  const [employee, setEmployee] = useState(null);
  const [loading, setLoading] = useState(true);
  const [isSalaryOpen, setIsSalaryOpen] = useState(false);
  const [isEditOpen, setIsEditOpen] = useState(false);
  const [isExportOpen, setIsExportOpen] = useState(false);
  const [attendanceMonth, setAttendanceMonth] = useState(format(new Date(), 'yyyy-MM'));
  
  const [editForm, setEditForm] = useState({
    phone: '',
    role: '',
    joining_date: '',
    notes: ''
  });

  const [salaryForm, setSalaryForm] = useState({
    month: new Date().toISOString().slice(0,7),
    amount_paid: '',
    payment_method: 'CASH',
    payment_date: new Date().toISOString().split('T')[0],
    notes: ''
  });

  const fetchEmployee = async () => {
    try {
      const res = await api.get(`/employees/${id}`);
      setEmployee(res.data);
      setEditForm({
        phone: res.data.phone || '',
        role: res.data.role || '',
        joining_date: res.data.joining_date ? res.data.joining_date.split('T')[0] : '',
        notes: res.data.notes || ''
      });
    } catch (e) {
      console.error('fetch employee', e);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { fetchEmployee(); }, [id]);

  const handleEditSubmit = async e => {
    e.preventDefault();
    try {
      await api.put(`/employees/${id}`, editForm);
      setIsEditOpen(false);
      fetchEmployee();
    } catch (e) {
      console.error(e);
    }
  };

  const handleAddSalary = async e => {
    e.preventDefault();
    try {
      await api.post('/salaries', { ...salaryForm, employee_id: id });
      setIsSalaryOpen(false);
      setSalaryForm({
        month: new Date().toISOString().slice(0,7),
        amount_paid: '',
        payment_method: 'CASH',
        payment_date: new Date().toISOString().split('T')[0],
        notes: ''
      });
      fetchEmployee();
    } catch (e) { console.error(e); }
  };

  const monthOptions = Array.from({ length: 12 }).map((_, i) => {
    const d = new Date();
    d.setMonth(d.getMonth() - i);
    return format(d, 'yyyy-MM');
  });

  const getDaysInMonth = (monthStr) => {
    const [year, month] = monthStr.split('-').map(Number);
    const date = new Date(year, month - 1, 1);
    const days = [];
    while (date.getMonth() === month - 1) {
      days.push(new Date(date));
      date.setDate(date.getDate() + 1);
    }
    return days;
  };

  if (loading) return <div className="text-center py-8 text-muted-foreground font-medium">Loading employee details…</div>;
  if (!employee) return <div className="text-center py-8 text-red-600 font-medium">Employee not found</div>;

  const daysInMonth = getDaysInMonth(attendanceMonth).reverse();
  const joinedDate = employee.joining_date ? new Date(employee.joining_date) : null;
  const today = new Date();
  today.setHours(23, 59, 59, 999);

  return (
    <div className="space-y-6 animate-fade-in">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold">{employee.name}</h1>
          <p className="text-sm text-muted-foreground">{employee.role || 'Employee'} • {employee.phone || 'No phone'}</p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" onClick={() => {
            if (!employee) {
              toast.error('No data available to export.');
              return;
            }
            setIsExportOpen(true);
          }}>
            <FileSpreadsheet size={16} className="mr-1.5" />Export Report
          </Button>
          <Button variant="outline" onClick={() => setIsEditOpen(true)}>
            <Edit2 size={16} className="mr-1.5" />Edit Details
          </Button>
          <Button onClick={() => setIsSalaryOpen(true)}>
            <Plus size={16} className="mr-1.5" />Add Salary
          </Button>
        </div>
      </div>

      {/* Summary cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
        <Card><CardHeader className="pb-1"><CardTitle className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Joining Date</CardTitle></CardHeader><CardContent className="font-semibold text-base">{employee.joining_date ? format(new Date(employee.joining_date), 'dd MMM yyyy') : 'N/A'}</CardContent></Card>
        <Card><CardHeader className="pb-1"><CardTitle className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Base Salary</CardTitle></CardHeader><CardContent className="font-semibold text-base">₹{employee.base_salary?.toLocaleString('en-IN')} ({employee.salary_type})</CardContent></Card>
        <Card><CardHeader className="pb-1"><CardTitle className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Total Earned</CardTitle></CardHeader><CardContent className="font-semibold text-base">₹{employee.total_earned?.toLocaleString('en-IN')||0}</CardContent></Card>
        <Card><CardHeader className="pb-1"><CardTitle className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Total Paid</CardTitle></CardHeader><CardContent className="text-emerald-600 font-semibold text-base">₹{employee.total_paid?.toLocaleString('en-IN')||0}</CardContent></Card>
        <Card><CardHeader className="pb-1"><CardTitle className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Pending Salary</CardTitle></CardHeader><CardContent className="text-orange-600 font-bold text-lg">₹{employee.pending_salary?.toLocaleString('en-IN')||0}</CardContent></Card>
      </div>

      {/* Salary Payments History */}
      <Card>
        <CardHeader className="flex flex-row items-center justify-between"><CardTitle>Salary Payments</CardTitle></CardHeader>
        <CardContent>
          <div className="overflow-x-auto rounded-md border">
            <table className="w-full text-sm text-left">
              <thead className="bg-muted/50 text-xs uppercase border-b">
                <tr>
                  <th className="px-4 py-3">Month</th>
                  <th className="px-4 py-3 text-right">Amount Paid</th>
                  <th className="px-4 py-3">Method</th>
                  <th className="px-4 py-3">Date</th>
                  <th className="px-4 py-3">Notes</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {employee.salary_payments && employee.salary_payments.length > 0 ? employee.salary_payments.map(p => (
                  <tr key={p.id} className="hover:bg-muted/50 transition-colors">
                    <td className="px-4 py-3 font-medium">{p.month}</td>
                    <td className="px-4 py-3 text-right font-medium text-emerald-600">₹{p.amount_paid?.toLocaleString('en-IN')}</td>
                    <td className="px-4 py-3">{p.payment_method}</td>
                    <td className="px-4 py-3">{format(new Date(p.payment_date), 'dd MMM yyyy')}</td>
                    <td className="px-4 py-3 text-muted-foreground">{p.notes}</td>
                  </tr>
                )) : (
                  <tr><td colSpan="5" className="px-4 py-4 text-center text-muted-foreground">No salary payments recorded</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>

      {/* Attendance History */}
      <Card>
        <CardHeader className="flex flex-row items-center justify-between border-b pb-3">
          <CardTitle>Attendance History</CardTitle>
          <select 
            className="border rounded-md p-1.5 text-sm bg-background cursor-pointer focus:outline-none focus:ring-1 focus:ring-primary" 
            value={attendanceMonth} 
            onChange={(e) => setAttendanceMonth(e.target.value)} 
          >
            {monthOptions.map(m => (
              <option key={m} value={m}>{format(new Date(m + '-01'), 'MMMM yyyy')}</option>
            ))}
          </select>
        </CardHeader>
        <CardContent className="pt-4">
          <div className="overflow-x-auto rounded-md border">
            <table className="w-full text-sm text-left">
              <thead className="bg-muted/50 text-xs uppercase border-b">
                <tr>
                  <th className="px-4 py-3">Date</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Overtime hrs</th>
                  <th className="px-4 py-3">Notes</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {daysInMonth.map(day => {
                  const dStr = format(day, 'yyyy-MM-dd');
                  
                  // Validation checks
                  const isBeforeJoining = joinedDate && day < new Date(joinedDate.getFullYear(), joinedDate.getMonth(), joinedDate.getDate());
                  const isFuture = day > today;
                  
                  // Match database record
                  const record = employee.attendances?.find(a => 
                    format(new Date(a.date), 'yyyy-MM-dd') === dStr
                  );

                  let statusNode;
                  let otNode = '—';
                  let notesNode = '—';

                  if (isBeforeJoining) {
                    statusNode = (
                      <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium bg-slate-100 text-slate-400 border border-slate-200">
                        Before Joining
                      </span>
                    );
                  } else if (isFuture) {
                    statusNode = <span className="text-slate-400">—</span>;
                  } else if (record) {
                    otNode = record.overtime_hours > 0 ? `${record.overtime_hours} hrs` : '—';
                    notesNode = record.notes || '—';

                    if (record.status === 'PRESENT') {
                      statusNode = (
                        <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-100 text-emerald-800 border border-emerald-200">
                          Present
                        </span>
                      );
                    } else if (record.status === 'ABSENT') {
                      statusNode = (
                        <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-red-100 text-red-800 border border-red-200">
                          Absent
                        </span>
                      );
                    } else if (record.status === 'HALF_DAY') {
                      statusNode = (
                        <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-orange-100 text-orange-800 border border-orange-200">
                          Half Day
                        </span>
                      );
                    } else if (record.status === 'OVERTIME') {
                      statusNode = (
                        <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-blue-100 text-blue-800 border border-blue-200">
                          Leave
                        </span>
                      );
                    }
                  } else {
                    // Default PRESENT
                    statusNode = (
                      <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-emerald-50 text-emerald-800 border border-emerald-200/50 bg-opacity-10">
                        Present (Default)
                      </span>
                    );
                  }

                  return (
                    <tr key={dStr} className="hover:bg-muted/50 transition-colors">
                      <td className="px-4 py-3 font-medium">{format(day, 'dd MMM yyyy (EEE)')}</td>
                      <td className="px-4 py-3">{statusNode}</td>
                      <td className="px-4 py-3 text-right">{otNode}</td>
                      <td className="px-4 py-3 text-muted-foreground">{notesNode}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>

      {/* Edit Employee Modal */}
      <Modal isOpen={isEditOpen} onClose={() => setIsEditOpen(false)} title="Edit Employee Details">
        <form onSubmit={handleEditSubmit} className="space-y-4 pt-2">
          {/* Read Only Fields */}
          <div className="bg-muted/30 p-3 rounded-lg border space-y-3">
            <p className="text-xs font-semibold text-muted-foreground uppercase flex items-center gap-1">
              <Lock size={12} /> Locked Fields (Cannot be edited)
            </p>
            <div className="grid grid-cols-2 gap-3 text-sm">
              <div>
                <Label className="text-xs text-muted-foreground">Full Name</Label>
                <div className="font-semibold text-slate-700">{employee.name}</div>
              </div>
              <div>
                <Label className="text-xs text-muted-foreground">Base Salary</Label>
                <div className="font-semibold text-slate-700">₹{employee.base_salary?.toLocaleString('en-IN')} / {employee.salary_type}</div>
              </div>
            </div>
          </div>

          <div className="space-y-2">
            <Label htmlFor="phone">Phone</Label>
            <Input id="phone" value={editForm.phone} onChange={e => setEditForm({...editForm, phone: e.target.value})} />
          </div>

          <div className="space-y-2">
            <Label htmlFor="role">Role</Label>
            <Input id="role" value={editForm.role} onChange={e => setEditForm({...editForm, role: e.target.value})} />
          </div>

          <div className="space-y-2">
            <Label htmlFor="joining_date">Joining Date</Label>
            <Input id="joining_date" type="date" value={editForm.joining_date} onChange={e => setEditForm({...editForm, joining_date: e.target.value})} />
          </div>

          <div className="space-y-2">
            <Label htmlFor="notes">Notes</Label>
            <Input id="notes" value={editForm.notes} onChange={e => setEditForm({...editForm, notes: e.target.value})} />
          </div>

          <div className="flex justify-end space-x-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setIsEditOpen(false)}>Cancel</Button>
            <Button type="submit">Save Changes</Button>
          </div>
        </form>
      </Modal>

      {/* Salary Modal */}
      <Modal isOpen={isSalaryOpen} onClose={() => setIsSalaryOpen(false)} title="Add Salary Payment">
        <form onSubmit={handleAddSalary} className="space-y-4 pt-2">
          <div className="space-y-2"><Label htmlFor="month">Month (YYYY-MM)</Label><Input id="month" placeholder="2024-05" required value={salaryForm.month} onChange={e=>setSalaryForm({...salaryForm, month:e.target.value})} /></div>
          <div className="space-y-2"><Label htmlFor="amount_paid">Amount Paid (₹)</Label><Input id="amount_paid" type="number" min="0" required value={salaryForm.amount_paid} onChange={e=>setSalaryForm({...salaryForm, amount_paid:e.target.value})} /></div>
          <div className="space-y-2">
            <Label htmlFor="payment_method">Method</Label>
            <select id="payment_method" className="w-full border border-input rounded-md px-3 py-2 text-sm bg-background focus:outline-none focus:ring-1 focus:ring-primary cursor-pointer" value={salaryForm.payment_method} onChange={e=>setSalaryForm({...salaryForm, payment_method:e.target.value})}>
              <option value="CASH">Cash</option>
              <option value="BANK">Bank Transfer</option>
              <option value="UPI">UPI</option>
            </select>
          </div>
          <div className="space-y-2"><Label htmlFor="payment_date">Payment Date</Label><Input id="payment_date" type="date" required value={salaryForm.payment_date} onChange={e=>setSalaryForm({...salaryForm, payment_date:e.target.value})} /></div>
          <div className="space-y-2"><Label htmlFor="notes">Notes</Label><Input id="notes" placeholder="Optional payment remarks" value={salaryForm.notes} onChange={e=>setSalaryForm({...salaryForm, notes:e.target.value})} /></div>
          <div className="flex justify-end space-x-2 pt-2"><Button type="button" variant="outline" onClick={() => setIsSalaryOpen(false)}>Cancel</Button><Button type="submit">Save</Button></div>
        </form>
      </Modal>
      <ExportStatementDialog
        isOpen={isExportOpen}
        onClose={() => setIsExportOpen(false)}
        exportPath={`/employees/${id}/export`}
      />
    </div>
  );
}
