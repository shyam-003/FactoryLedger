import React, { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { Card, CardHeader, CardContent, CardTitle } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { Input, Label } from '../../components/ui/Input';
import { Modal } from '../../components/ui/Modal';
import { Plus, Edit2, FileSpreadsheet, Lock, UserCheck, History, AlertTriangle, Pencil, Trash2 } from 'lucide-react';
import api from '../../lib/api';
import { format } from 'date-fns';
import toast from 'react-hot-toast';
import ExportStatementDialog from '../../components/ExportStatementDialog';

const renderStatusBadge = (status) => {
  const s = (status || 'ACTIVE').toUpperCase();
  if (s === 'ACTIVE') {
    return (
      <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-emerald-100 text-emerald-800 border border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800">
        <span className="w-2 h-2 rounded-full bg-emerald-500"></span> Active
      </span>
    );
  }
  if (s === 'ON_LEAVE') {
    return (
      <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-amber-100 text-amber-800 border border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800">
        <span className="w-2 h-2 rounded-full bg-amber-500"></span> On Leave
      </span>
    );
  }
  if (s === 'TERMINATED') {
    return (
      <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-red-100 text-red-800 border border-red-200 dark:bg-red-950/50 dark:text-red-300 dark:border-red-800">
        <span className="w-2 h-2 rounded-full bg-red-500"></span> Terminated
      </span>
    );
  }
  return <span className="text-xs text-muted-foreground">{status}</span>;
};

export default function EmployeeDetail() {
  const { id } = useParams();
  const [employee, setEmployee] = useState(null);
  const [loading, setLoading] = useState(true);
  const [isSalaryOpen, setIsSalaryOpen] = useState(false);
  const [isEditOpen, setIsEditOpen] = useState(false);
  const [isExportOpen, setIsExportOpen] = useState(false);
  const [isStatusOpen, setIsStatusOpen] = useState(false);
  const [isConfirmingTermination, setIsConfirmingTermination] = useState(false);
  const [attendanceMonth, setAttendanceMonth] = useState(format(new Date(), 'yyyy-MM'));
  const [isSubmittingStatus, setIsSubmittingStatus] = useState(false);

  const [editForm, setEditForm] = useState({
    phone: '',
    role: '',
    joining_date: '',
    notes: ''
  });

  const [salaryForm, setSalaryForm] = useState({
    month: new Date().toISOString().slice(0, 7),
    amount_paid: '',
    payment_method: 'CASH',
    payment_date: new Date().toISOString().split('T')[0],
    notes: ''
  });

  const [statusForm, setStatusForm] = useState({
    status: 'ACTIVE',
    effectiveDate: new Date().toISOString().split('T')[0],
    reason: ''
  });

  const [isEditSalaryOpen, setIsEditSalaryOpen] = useState(false);
  const [editingSalary, setEditingSalary] = useState(null);
  const [editSalaryForm, setEditSalaryForm] = useState({
    month: '',
    amount_paid: '',
    payment_method: 'CASH',
    payment_date: '',
    notes: ''
  });

  const getEffectiveStatusAtDate = (statusHistory, targetDateObj) => {
    if (!statusHistory || statusHistory.length === 0) return 'ACTIVE';
    const endOfTargetDate = new Date(targetDateObj);
    endOfTargetDate.setHours(23, 59, 59, 999);

    const validHistory = statusHistory.filter(h => new Date(h.effectiveDate) <= endOfTargetDate);
    if (validHistory.length === 0) return 'ACTIVE';

    validHistory.sort((a, b) => {
      const dDiff = new Date(b.effectiveDate) - new Date(a.effectiveDate);
      if (dDiff !== 0) return dDiff;
      return new Date(b.created_at || b.effectiveDate) - new Date(a.created_at || a.effectiveDate);
    });

    return validHistory[0].status;
  };

  const openEditSalary = (sal) => {
    setEditingSalary(sal);
    setEditSalaryForm({
      month: sal.month || new Date().toISOString().slice(0, 7),
      amount_paid: sal.amount_paid ? sal.amount_paid.toString() : '',
      payment_method: sal.payment_method || 'CASH',
      payment_date: sal.payment_date ? new Date(sal.payment_date).toISOString().split('T')[0] : '',
      notes: sal.notes || ''
    });
    setIsEditSalaryOpen(true);
  };

  const handleEditSalary = async (e) => {
    e.preventDefault();
    if (!editingSalary) return;
    try {
      await api.put(`/salaries/${editingSalary.id}`, editSalaryForm);
      toast.success('Salary payment updated successfully');
      setIsEditSalaryOpen(false);
      fetchEmployee();
    } catch (e) {
      console.error('Failed to edit salary payment', e);
      toast.error(e.response?.data?.error || 'Failed to update salary payment');
    }
  };

  const handleDeleteSalary = async (salId) => {
    if (!window.confirm('Are you sure you want to delete this salary payment?')) return;
    try {
      await api.delete(`/salaries/${salId}`);
      toast.success('Salary payment deleted successfully');
      fetchEmployee();
    } catch (e) {
      console.error('Failed to delete salary payment', e);
      toast.error(e.response?.data?.error || 'Failed to delete salary payment');
    }
  };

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
      setStatusForm(prev => ({
        ...prev,
        status: res.data.status || 'ACTIVE'
      }));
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
      toast.success('Employee details updated');
      setIsEditOpen(false);
      fetchEmployee();
    } catch (e) {
      console.error(e);
      toast.error(e.response?.data?.error || 'Failed to update employee');
    }
  };

  const handleAddSalary = async e => {
    e.preventDefault();
    try {
      await api.post('/salaries', { ...salaryForm, employee_id: id });
      toast.success('Salary payment recorded');
      setIsSalaryOpen(false);
      setSalaryForm({
        month: new Date().toISOString().slice(0, 7),
        amount_paid: '',
        payment_method: 'CASH',
        payment_date: new Date().toISOString().split('T')[0],
        notes: ''
      });
      fetchEmployee();
    } catch (e) { 
      console.error(e); 
      toast.error(e.response?.data?.error || 'Failed to add salary payment');
    }
  };

  const handleStatusSubmit = async (e) => {
    if (e) e.preventDefault();
    
    if (statusForm.status === 'TERMINATED' && !isConfirmingTermination) {
      setIsConfirmingTermination(true);
      return;
    }

    setIsSubmittingStatus(true);
    try {
      await api.post(`/employees/${id}/status`, statusForm);
      toast.success('Employee status updated successfully');
      setIsStatusOpen(false);
      setIsConfirmingTermination(false);
      setStatusForm({
        status: 'ACTIVE',
        effectiveDate: new Date().toISOString().split('T')[0],
        reason: ''
      });
      fetchEmployee();
    } catch (e) {
      console.error(e);
      toast.error(e.response?.data?.error || 'Failed to update status');
    } finally {
      setIsSubmittingStatus(false);
    }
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
          <div className="flex items-center gap-3">
            <h1 className="text-3xl font-bold">{employee.name}</h1>
            {renderStatusBadge(employee.status)}
          </div>
          <p className="text-sm text-muted-foreground mt-1">{employee.role || 'Employee'} • {employee.phone || 'No phone'}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => setIsExportOpen(true)}>
            <FileSpreadsheet size={16} className="mr-1.5" />Export Report
          </Button>
          <Button 
            className="bg-amber-600 hover:bg-amber-700 text-white font-medium shadow-sm transition-colors border-amber-700" 
            onClick={() => {
              setStatusForm({
                status: employee.status || 'ACTIVE',
                effectiveDate: new Date().toISOString().split('T')[0],
                reason: ''
              });
              setIsConfirmingTermination(false);
              setIsStatusOpen(true);
            }}
          >
            <UserCheck size={16} className="mr-1.5" />Update Employee Status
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
        <Card><CardHeader className="pb-1"><CardTitle className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Status</CardTitle></CardHeader><CardContent className="py-2">{renderStatusBadge(employee.status)}</CardContent></Card>
        <Card><CardHeader className="pb-1"><CardTitle className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Joining Date</CardTitle></CardHeader><CardContent className="font-semibold text-base">{employee.joining_date ? format(new Date(employee.joining_date), 'dd MMM yyyy') : 'N/A'}</CardContent></Card>
        <Card><CardHeader className="pb-1"><CardTitle className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Base Salary</CardTitle></CardHeader><CardContent className="font-semibold text-base">₹{employee.base_salary?.toLocaleString('en-IN')} ({employee.salary_type})</CardContent></Card>
        <Card><CardHeader className="pb-1"><CardTitle className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Total Paid</CardTitle></CardHeader><CardContent className="text-emerald-600 font-semibold text-base">₹{employee.total_paid?.toLocaleString('en-IN')||0}</CardContent></Card>
        <Card><CardHeader className="pb-1"><CardTitle className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Pending Salary</CardTitle></CardHeader><CardContent className="text-orange-600 font-bold text-lg">₹{employee.pending_salary?.toLocaleString('en-IN')||0}</CardContent></Card>
      </div>

      {/* Status History Timeline Section */}
      <Card>
        <CardHeader className="flex flex-row items-center justify-between border-b pb-3">
          <div className="flex items-center gap-2">
            <History size={18} className="text-muted-foreground" />
            <CardTitle>Status History Timeline</CardTitle>
          </div>
          <span className="text-xs text-muted-foreground font-medium">{employee.status_history?.length || 0} event(s)</span>
        </CardHeader>
        <CardContent className="pt-4">
          {!employee.status_history || employee.status_history.length === 0 ? (
            <div className="text-center py-6 text-muted-foreground text-sm">No status history recorded yet.</div>
          ) : (
            <div className="relative border-l-2 border-muted ml-4 pl-6 space-y-6">
              {employee.status_history.map((hist, idx) => (
                <div key={hist.id || idx} className="relative group">
                  {/* Bullet Dot */}
                  <div className="absolute -left-[31px] top-1 w-3.5 h-3.5 rounded-full border-2 border-background shadow-sm" 
                    style={{
                      backgroundColor: hist.status === 'ACTIVE' ? '#10b981' : hist.status === 'ON_LEAVE' ? '#f59e0b' : '#ef4444'
                    }}
                  />
                  <div className="bg-muted/30 border rounded-lg p-3.5 space-y-1.5 hover:bg-muted/50 transition-colors">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5">
                        {renderStatusBadge(hist.status)}
                        <span className="font-medium text-sm text-foreground">
                          Effective from {format(new Date(hist.effectiveDate), 'dd MMM yyyy')}
                        </span>
                      </div>
                      <span className="text-xs text-muted-foreground">
                        Logged on {format(new Date(hist.created_at || Date.now()), 'dd MMM yyyy, hh:mm a')}
                      </span>
                    </div>
                    {hist.reason && (
                      <p className="text-sm text-muted-foreground pt-0.5">
                        <strong className="text-foreground font-medium">Reason/Notes:</strong> {hist.reason}
                      </p>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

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
                  <th className="px-4 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {employee.salary_payments && employee.salary_payments.length > 0 ? employee.salary_payments.map(p => (
                  <tr key={p.id} className="hover:bg-muted/50 transition-colors">
                    <td className="px-4 py-3 font-medium">{p.month}</td>
                    <td className="px-4 py-3 text-right font-medium text-emerald-600">₹{p.amount_paid?.toLocaleString('en-IN')}</td>
                    <td className="px-4 py-3">{p.payment_method}</td>
                    <td className="px-4 py-3">{format(new Date(p.payment_date), 'dd MMM yyyy')}</td>
                    <td className="px-4 py-3 text-muted-foreground">{p.notes || '—'}</td>
                    <td className="px-4 py-3 text-right">
                      <div className="flex justify-end gap-1">
                        <Button variant="ghost" size="icon" onClick={() => openEditSalary(p)} title="Edit Salary Payment">
                          <Pencil size={16} />
                        </Button>
                        <Button variant="ghost" size="icon" className="text-red-500 hover:text-red-700 hover:bg-red-50" onClick={() => handleDeleteSalary(p.id)} title="Delete Salary Payment">
                          <Trash2 size={16} />
                        </Button>
                      </div>
                    </td>
                  </tr>
                )) : (
                  <tr><td colSpan="6" className="px-4 py-4 text-center text-muted-foreground">No salary payments recorded</td></tr>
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
                  const statusOnDay = getEffectiveStatusAtDate(employee.status_history, day);
                  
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
                  } else if (statusOnDay === 'TERMINATED') {
                    statusNode = (
                      <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium bg-red-100 text-red-700 border border-red-200">
                        Terminated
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

      {/* Update Employee Status Modal */}
      <Modal isOpen={isStatusOpen} onClose={() => { setIsStatusOpen(false); setIsConfirmingTermination(false); }} title="Update Employee Status">
        <form onSubmit={handleStatusSubmit} className="space-y-4 pt-2">
          <div className="space-y-2">
            <Label>Employee Name</Label>
            <Input value={employee.name} readOnly disabled className="bg-muted/50 font-medium text-slate-700" />
          </div>

          <div className="space-y-2">
            <Label>Current Status</Label>
            <div>{renderStatusBadge(employee.status)}</div>
          </div>

          <div className="space-y-2">
            <Label htmlFor="effectiveDate">Effective Date <span className="text-red-500">*</span></Label>
            <Input 
              id="effectiveDate" 
              type="date" 
              required 
              value={statusForm.effectiveDate} 
              onChange={e => setStatusForm({...statusForm, effectiveDate: e.target.value})} 
            />
            <p className="text-xs text-muted-foreground">Date from which this new status becomes effective.</p>
          </div>

          <div className="space-y-2">
            <Label htmlFor="newStatus">New Status <span className="text-red-500">*</span></Label>
            <select 
              id="newStatus" 
              className="w-full border border-input rounded-md px-3 py-2 text-sm bg-background focus:outline-none focus:ring-1 focus:ring-primary cursor-pointer"
              value={statusForm.status} 
              onChange={e => {
                setStatusForm({...statusForm, status: e.target.value});
                if (e.target.value !== 'TERMINATED') setIsConfirmingTermination(false);
              }}
            >
              <option value="ACTIVE">Active (🟢 Working)</option>
              <option value="ON_LEAVE">On Leave (🟡 Long Leave / Vacation)</option>
              <option value="TERMINATED">Terminated (🔴 Left Company)</option>
            </select>
          </div>

          <div className="space-y-2">
            <Label htmlFor="statusReason">Reason / Notes (Optional)</Label>
            <Input 
              id="statusReason" 
              placeholder="e.g. Medical leave, Resigned, Annual vacation" 
              value={statusForm.reason} 
              onChange={e => setStatusForm({...statusForm, reason: e.target.value})} 
            />
          </div>

          {isConfirmingTermination && (
            <div className="p-3 bg-red-50 border border-red-200 text-red-800 rounded-lg text-sm flex items-start gap-2.5 animate-fade-in">
              <AlertTriangle size={18} className="text-red-600 shrink-0 mt-0.5" />
              <div>
                <strong className="font-semibold block">Confirm Employee Termination</strong>
                Setting status to <strong>Terminated</strong> will disable daily attendance logging for this employee starting from {statusForm.effectiveDate}. Click "Confirm & Save" below to proceed.
              </div>
            </div>
          )}

          <div className="flex justify-end space-x-2 pt-2 border-t">
            <Button type="button" variant="outline" onClick={() => { setIsStatusOpen(false); setIsConfirmingTermination(false); }}>
              Cancel
            </Button>
            <Button 
              type="submit" 
              disabled={isSubmittingStatus}
              className={statusForm.status === 'TERMINATED' ? 'bg-red-600 hover:bg-red-700 text-white' : 'bg-amber-600 hover:bg-amber-700 text-white'}
            >
              {isSubmittingStatus ? 'Saving...' : isConfirmingTermination ? 'Confirm & Save Termination' : 'Save Status Update'}
            </Button>
          </div>
        </form>
      </Modal>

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

      {/* Edit Salary Modal */}
      <Modal isOpen={isEditSalaryOpen} onClose={() => setIsEditSalaryOpen(false)} title="Edit Salary Payment">
        <form onSubmit={handleEditSalary} className="space-y-4 pt-2">
          <div className="space-y-2"><Label htmlFor="edit_sal_month">Month (YYYY-MM)</Label><Input id="edit_sal_month" placeholder="2024-05" required value={editSalaryForm.month} onChange={e=>setEditSalaryForm({...editSalaryForm, month:e.target.value})} /></div>
          <div className="space-y-2"><Label htmlFor="edit_sal_amount">Amount Paid (₹)</Label><Input id="edit_sal_amount" type="number" min="0" required value={editSalaryForm.amount_paid} onChange={e=>setEditSalaryForm({...editSalaryForm, amount_paid:e.target.value})} /></div>
          <div className="space-y-2">
            <Label htmlFor="edit_sal_method">Method</Label>
            <select id="edit_sal_method" className="w-full border border-input rounded-md px-3 py-2 text-sm bg-background focus:outline-none focus:ring-1 focus:ring-primary cursor-pointer" value={editSalaryForm.payment_method} onChange={e=>setEditSalaryForm({...editSalaryForm, payment_method:e.target.value})}>
              <option value="CASH">Cash</option>
              <option value="BANK">Bank Transfer</option>
              <option value="UPI">UPI</option>
            </select>
          </div>
          <div className="space-y-2"><Label htmlFor="edit_sal_date">Payment Date</Label><Input id="edit_sal_date" type="date" required value={editSalaryForm.payment_date} onChange={e=>setEditSalaryForm({...editSalaryForm, payment_date:e.target.value})} /></div>
          <div className="space-y-2"><Label htmlFor="edit_sal_notes">Notes</Label><Input id="edit_sal_notes" placeholder="Optional payment remarks" value={editSalaryForm.notes} onChange={e=>setEditSalaryForm({...editSalaryForm, notes:e.target.value})} /></div>
          <div className="flex justify-end space-x-2 pt-2"><Button type="button" variant="outline" onClick={() => setIsEditSalaryOpen(false)}>Cancel</Button><Button type="submit">Save Changes</Button></div>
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
