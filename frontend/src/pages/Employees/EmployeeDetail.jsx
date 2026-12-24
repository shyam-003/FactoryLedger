import { format } from 'date-fns';
import { AlertTriangle, ArrowLeft, Calendar, ChevronDown, ChevronRight, Edit2, Ellipsis, History, Lock, Pencil, Plus, Printer, Trash2, TrendingUp, UserCheck, Wallet } from 'lucide-react';
import React, { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useConfirm } from '../../components/ConfirmDialog';
import ExportStatementDialog from '../../components/ExportStatementDialog';
import { Button } from '../../components/ui/Button';
import { Card, CardContent, CardHeader, CardTitle } from '../../components/ui/Card';
import { Input, Label } from '../../components/ui/Input';
import { Modal } from '../../components/ui/Modal';
import api from '../../lib/api';
import { isValidDecimalInput } from '../../utils/amount';
import { getIndiaCurrentMonthIso, getIndiaTodayIso } from '../../utils/date';
import {
  buildTimelineDisplayEvents,
  dayKeyToLocalDate,
  getEffectiveStatusAtDate,
  getSuggestedNextStatus,
  toLocalDayKey,
  toUtcDayKey
} from '../../utils/employeeStatus';
import { buildSalaryTimelineDisplayEvents } from '../../utils/employeeSalary';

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
  const navigate = useNavigate();
  const confirm = useConfirm();
  const [employee, setEmployee] = useState(null);
  const [loading, setLoading] = useState(true);
  const [isSalaryOpen, setIsSalaryOpen] = useState(false);
  const [isEditOpen, setIsEditOpen] = useState(false);
  const [isRemoveOpen, setIsRemoveOpen] = useState(false);
  const [isRemoving, setIsRemoving] = useState(false);
  const [isExportOpen, setIsExportOpen] = useState(false);
  const [isStatusOpen, setIsStatusOpen] = useState(false);
  const [editingStatusEvent, setEditingStatusEvent] = useState(null);
  const [statusConflict, setStatusConflict] = useState(null);
  const [isConfirmingTermination, setIsConfirmingTermination] = useState(false);
  const [expandedMonth, setExpandedMonth] = useState(null);
  const [isStatusHistoryOpen, setIsStatusHistoryOpen] = useState(true);
  const [isSalaryHistoryOpen, setIsSalaryHistoryOpen] = useState(true);
  const [isSalaryPaymentsOpen, setIsSalaryPaymentsOpen] = useState(true);
  const [isSubmittingStatus, setIsSubmittingStatus] = useState(false);

  const [isSalaryRevisionOpen, setIsSalaryRevisionOpen] = useState(false);
  const [editingSalaryRevision, setEditingSalaryRevision] = useState(null);
  const [isSubmittingSalaryRevision, setIsSubmittingSalaryRevision] = useState(false);
  const [salaryRevisionForm, setSalaryRevisionForm] = useState({
    salary_type: 'MONTHLY',
    base_salary: '',
    effective_date: getIndiaTodayIso(),
    reason: ''
  });

  const [editForm, setEditForm] = useState({
    phone: '',
    role: '',
    joining_date: '',
    notes: ''
  });

  const [salaryForm, setSalaryForm] = useState({
    month: getIndiaCurrentMonthIso(),
    amount_paid: '',
    payment_method: 'CASH',
    payment_date: getIndiaTodayIso(),
    notes: ''
  });

  const [statusForm, setStatusForm] = useState({
    status: 'ACTIVE',
    effectiveDate: getIndiaTodayIso(),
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
    const confirmed = await confirm({
      title: 'Delete Salary Payment',
      message: 'Are you sure you want to delete this salary payment?',
      confirmLabel: 'Delete Salary'
    });
    if (!confirmed) return;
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

  const handleRemoveEmployee = async () => {
    if (!employee || isRemoving) return;
    setIsRemoving(true);
    try {
      await api.delete('/employees/' + employee.id);
      toast.success('Employee removed.');
      navigate('/employees', { replace: true });
    } catch (e) {
      toast.error(e.response?.data?.error || 'Failed to remove employee');
    } finally {
      setIsRemoving(false);
    }
  };

  const openPayForMonth = (summary) => {
    setSalaryForm({
      month: summary.monthKey,
      amount_paid: summary.pendingSalary > 0 ? String(summary.pendingSalary) : '',
      payment_method: 'CASH',
      payment_date: toLocalDayKey(new Date()),
      notes: ''
    });
    setIsSalaryOpen(true);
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

  const openAddStatusModal = () => {
    setEditingStatusEvent(null);
    setStatusConflict(null);
    setIsConfirmingTermination(false);
    setStatusForm({
      status: getSuggestedNextStatus(employee?.status),
      effectiveDate: toLocalDayKey(new Date()),
      reason: ''
    });
    setIsStatusOpen(true);
  };

  const openEditStatusModal = (hist) => {
    setEditingStatusEvent(hist);
    setStatusConflict(null);
    setIsConfirmingTermination(false);
    setStatusForm({
      status: hist.status,
      effectiveDate: hist.dayKey || toUtcDayKey(hist.effectiveDate) || toLocalDayKey(new Date()),
      reason: hist.reason || ''
    });
    setIsStatusOpen(true);
  };

  const handleStatusSubmit = async (e, clearConflicting = false) => {
    if (e) e.preventDefault();

    if (
      !editingStatusEvent &&
      statusForm.status === 'TERMINATED' &&
      !isConfirmingTermination &&
      !clearConflicting
    ) {
      setIsConfirmingTermination(true);
      return;
    }

    setIsSubmittingStatus(true);
    try {
      const payload = {
        ...statusForm,
        ...(clearConflicting ? { clear_conflicting_attendance: true } : {})
      };
      if (editingStatusEvent) {
        await api.put(`/employees/${id}/status/${editingStatusEvent.id}`, payload);
        toast.success('Status event updated successfully');
      } else {
        await api.post(`/employees/${id}/status`, payload);
        toast.success('Employee status updated successfully');
      }
      setIsStatusOpen(false);
      setEditingStatusEvent(null);
      setStatusConflict(null);
      setIsConfirmingTermination(false);
      fetchEmployee();
    } catch (err) {
      const data = err.response?.data;
      if (err.response?.status === 409 && data?.code === 'ATTENDANCE_CONFLICT') {
        setStatusConflict({
          message: data.error,
          count: data.conflict_count,
          dates: data.conflict_dates || []
        });
      } else {
        console.error(err);
        toast.error(data?.error || 'Failed to update status');
      }
    } finally {
      setIsSubmittingStatus(false);
    }
  };

  const openAddSalaryRevisionModal = () => {
    setEditingSalaryRevision(null);
    setSalaryRevisionForm({
      salary_type: employee?.salary_type || 'MONTHLY',
      base_salary: employee?.base_salary != null ? String(employee.base_salary) : '',
      effective_date: toLocalDayKey(new Date()),
      reason: ''
    });
    setIsSalaryRevisionOpen(true);
  };

  const openEditSalaryRevisionModal = (rev) => {
    setEditingSalaryRevision(rev);
    setSalaryRevisionForm({
      salary_type: rev.salary_type || 'MONTHLY',
      base_salary: rev.base_salary != null ? String(rev.base_salary) : '',
      effective_date: rev.dayKey || toUtcDayKey(rev.effective_date) || toLocalDayKey(new Date()),
      reason: rev.reason || ''
    });
    setIsSalaryRevisionOpen(true);
  };

  const handleSalaryRevisionSubmit = async (e) => {
    e.preventDefault();
    if (isSubmittingSalaryRevision) return;
    setIsSubmittingSalaryRevision(true);
    try {
      const payload = {
        salary_type: salaryRevisionForm.salary_type,
        base_salary: salaryRevisionForm.base_salary,
        effective_date: salaryRevisionForm.effective_date,
        reason: salaryRevisionForm.reason
      };
      if (editingSalaryRevision) {
        await api.put(`/employees/${id}/salary-history/${editingSalaryRevision.id}`, payload);
        toast.success('Salary entry updated successfully');
      } else {
        await api.post(`/employees/${id}/salary-history`, payload);
        toast.success('Salary revision saved successfully');
      }
      setIsSalaryRevisionOpen(false);
      setEditingSalaryRevision(null);
      fetchEmployee();
    } catch (err) {
      console.error(err);
      toast.error(err.response?.data?.error || 'Failed to save salary revision');
    } finally {
      setIsSubmittingSalaryRevision(false);
    }
  };

  const handleDeleteSalaryRevision = async (rev) => {
    const dateDisplay = rev.dayKey ? format(dayKeyToLocalDate(rev.dayKey), 'dd/MM/yyyy') : '';
    const confirmed = await confirm({
      title: 'Delete Salary Revision',
      message: `Are you sure you want to delete the ₹${Number(rev.base_salary || 0).toLocaleString('en-IN')} (${rev.salary_type}) revision from ${dateDisplay}?`,
      confirmLabel: 'Delete Revision'
    });
    if (!confirmed) return;

    try {
      await api.delete(`/employees/${id}/salary-history/${rev.id}`);
      toast.success('Salary revision deleted');
      fetchEmployee();
    } catch (err) {
      console.error(err);
      toast.error(err.response?.data?.error || 'Failed to delete salary revision');
    }
  };

  const handleDeleteStatusEvent = async (hist) => {
    const label = hist.actionLabel || hist.status;
    const dateDisplay = hist.dayKey ? format(dayKeyToLocalDate(hist.dayKey), 'dd/MM/yyyy') : '';
    const confirmed = await confirm({
      title: 'Delete Status Event',
      message: `Are you sure you want to delete "${label}" (${dateDisplay}) from this employee's timeline?`,
      confirmLabel: 'Delete Event'
    });
    if (!confirmed) return;

    try {
      await api.delete(`/employees/${id}/status/${hist.id}`);
      toast.success('Status event deleted');
      fetchEmployee();
    } catch (err) {
      const data = err.response?.data;
      if (err.response?.status === 409 && data?.code === 'ATTENDANCE_CONFLICT') {
        const confirmClear = await confirm({
          title: 'Conflicting Attendance Records',
          message: `${data.error} Do you want to clear those ${data.conflict_count} attendance record(s) and delete this event?`,
          confirmLabel: 'Clear Attendance & Delete'
        });
        if (!confirmClear) return;
        try {
          await api.delete(`/employees/${id}/status/${hist.id}?clear_conflicting_attendance=true`);
          toast.success('Status event deleted and conflicting attendance cleared');
          fetchEmployee();
        } catch (retryErr) {
          toast.error(retryErr.response?.data?.error || 'Failed to delete status event');
        }
      } else {
        console.error(err);
        toast.error(data?.error || 'Failed to delete status event');
      }
    }
  };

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

  const todayStr = toLocalDayKey(new Date());
  const joiningDateKey = employee?.joining_date ? toUtcDayKey(employee.joining_date) : null;
  const joinedDate = joiningDateKey ? dayKeyToLocalDate(joiningDateKey) : null;
  const today = new Date();
  today.setHours(23, 59, 59, 999);

  const timelineEvents = React.useMemo(
    () => buildTimelineDisplayEvents(employee?.status_history || []),
    [employee?.status_history]
  );

  const salaryHistoryEvents = React.useMemo(
    () => buildSalaryTimelineDisplayEvents(employee?.salary_history || []),
    [employee?.salary_history]
  );

  const monthlyPayroll = employee?.monthly_payroll || [];

  const payrollTotals = React.useMemo(() => {
    const totals = monthlyPayroll.reduce(
      (acc, curr) => ({
        present: acc.present + (curr.present || 0),
        absent: acc.absent + (curr.absent || 0),
        halfDay: acc.halfDay + (curr.halfDay || 0),
        overtimeHours: Math.round((acc.overtimeHours + (curr.overtimeHours || 0)) * 100) / 100,
        sanctionedLeaveDays: Math.round((acc.sanctionedLeaveDays + (curr.sanctionedLeaveDays || 0)) * 100) / 100,
        earnedSalary: Math.round((acc.earnedSalary + (curr.earnedSalary || 0)) * 100) / 100,
        paidSalary: Math.round((acc.paidSalary + (curr.paidSalary || 0)) * 100) / 100
      }),
      {
        present: 0,
        absent: 0,
        halfDay: 0,
        overtimeHours: 0,
        sanctionedLeaveDays: 0,
        earnedSalary: 0,
        paidSalary: 0
      }
    );
    const netBalance = Math.round((totals.earnedSalary - totals.paidSalary) * 100) / 100;
    return {
      ...totals,
      pendingSalary: Math.max(0, netBalance),
      advanceSalary: Math.max(0, Math.round(-netBalance * 100) / 100)
    };
  }, [monthlyPayroll]);

  if (loading) return <div className="text-center py-8 text-muted-foreground font-medium">Loading employee details…</div>;
  if (!employee) return <div className="text-center py-8 text-red-600 font-medium">Employee not found</div>;

  return (
    <div className="space-y-6 animate-fade-in">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <Link
            to="/employees"
            className="mb-2 -ml-2 inline-flex min-h-9 items-center gap-2 rounded-md px-2 text-sm font-medium text-primary hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30"
          >
            <ArrowLeft size={16} aria-hidden="true" />
            Back to Employees
          </Link>
          <div className="flex items-center gap-3">
            <h1 className="text-3xl font-bold">{employee.name}</h1>
            {renderStatusBadge(employee.status)}
          </div>
          <p className="text-sm text-muted-foreground mt-1">{employee.role || 'Employee'} • {employee.phone || 'No phone'}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {employee.employee_accounts?.[0] ? (
            <Button
              variant="outline"
              onClick={() => navigate(`/accounts/${employee.employee_accounts[0].id}`)}
            >
              <Wallet size={16} className="mr-1.5" /> Expense Account
            </Button>
          ) : (
            <Button
              variant="outline"
              onClick={() => navigate(`/accounts?createForEmployee=${employee.id}`)}
            >
              <Wallet size={16} className="mr-1.5" /> Create Account
            </Button>
          )}
          <Button variant="outline" onClick={() => setIsExportOpen(true)}>
            <Printer size={16} className="mr-1.5" /> Print / Export
          </Button>
          <Button onClick={() => setIsSalaryOpen(true)}>
            <Plus size={16} className="mr-1.5" />Add Salary
          </Button>
          <Button
            type="button"
            variant="outline"
            popoverTarget="employee-profile-actions"
            className="gap-2 [anchor-name:--employee-profile-actions] [&:has(+div:popover-open)]:border-primary/30 [&:has(+div:popover-open)]:bg-primary/10 [&:has(+div:popover-open)]:text-primary"
          >
            <Ellipsis size={18} aria-hidden="true" />
            More
          </Button>
          <div
            id="employee-profile-actions"
            popover="auto"
            className="w-48 max-w-[calc(100vw_-_2rem)] rounded-lg border border-border bg-card p-2 text-foreground shadow-lg shadow-foreground/10 supports-[position-area:bottom]:inset-auto supports-[position-area:bottom]:m-0 supports-[position-area:bottom]:mt-2 [position-anchor:--employee-profile-actions] [position-area:bottom_span-left] [position-try-fallbacks:flip-block]"
          >
            <div className="flex flex-col gap-1.5">
              <Button
                type="button"
                variant="outline"
                popoverTarget="employee-profile-actions"
                popoverTargetAction="hide"
                onClick={openAddStatusModal}
                className="justify-start gap-2.5 whitespace-nowrap rounded px-2.5 text-left focus-visible:ring-inset active:scale-100 bg-card"
              >
                <UserCheck size={16} aria-hidden="true" className="shrink-0 text-primary" />
                Update status
              </Button>
              <Button
                type="button"
                variant="outline"
                popoverTarget="employee-profile-actions"
                popoverTargetAction="hide"
                onClick={openAddSalaryRevisionModal}
                className="justify-start gap-2.5 whitespace-nowrap rounded px-2.5 text-left focus-visible:ring-inset active:scale-100 bg-card"
              >
                <TrendingUp size={16} aria-hidden="true" className="shrink-0 text-primary" />
                Update salary
              </Button>
              <Button
                type="button"
                variant="outline"
                popoverTarget="employee-profile-actions"
                popoverTargetAction="hide"
                onClick={() => setIsEditOpen(true)}
                className="justify-start gap-2.5 whitespace-nowrap rounded px-2.5 text-left focus-visible:ring-inset active:scale-100 bg-card"
              >
                <Edit2 size={16} aria-hidden="true" className="shrink-0 text-primary" />
                Edit details
              </Button>
              <Button
                type="button"
                variant="outline"
                popoverTarget="employee-profile-actions"
                popoverTargetAction="hide"
                onClick={() => setIsRemoveOpen(true)}
                className="justify-start gap-2.5 whitespace-nowrap rounded px-2.5 text-left focus-visible:ring-inset active:scale-100 mt-0.5 border-danger/20 bg-danger/5 text-danger hover:bg-danger/10 hover:text-danger"
              >
                <Trash2 size={16} aria-hidden="true" className="shrink-0" />
                Remove employee
              </Button>
            </div>
          </div>
        </div>
      </div>

      {/* Summary cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <Card>
          <CardHeader className="pb-1">
            <CardTitle className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Base Salary</CardTitle>
          </CardHeader>
          <CardContent className="space-y-0.5">
            <div className="font-semibold text-base">
              ₹{(employee.base_salary || 0).toLocaleString('en-IN')} ({employee.salary_type === 'DAILY' ? 'Daily' : 'Monthly'})
            </div>
            {employee.salary_type === 'DAILY' && Number(employee.base_salary || 0) > 0 && (
              <div className="text-xs font-medium text-muted-foreground">
                Monthly eq. <span className="text-foreground font-semibold">₹{Math.round(Number(employee.base_salary) * 30).toLocaleString('en-IN')}</span>
              </div>
            )}
            <div className="text-xs text-muted-foreground">
              Joined {employee.joining_date ? format(new Date(employee.joining_date), 'dd/MM/yyyy') : 'N/A'}
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-1">
            <CardTitle className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Total Earned</CardTitle>
          </CardHeader>
          <CardContent className="space-y-0.5">
            <div className="text-primary font-semibold text-base">
              ₹{(employee.total_earned || 0).toLocaleString('en-IN')}
            </div>
            {employee.payroll_settings && (
              <div className="text-xs text-muted-foreground">
                {employee.payroll_settings.monthly_day_basis === 'FIXED_26'
                  ? 'Fixed 26 days'
                  : employee.payroll_settings.monthly_day_basis === 'FIXED_30'
                    ? 'Fixed 30 days'
                    : 'Actual month days'}
                {employee.payroll_settings.paid_leaves_per_month > 0
                  ? ` · ${employee.payroll_settings.paid_leaves_per_month} paid leave/mo`
                  : ''}
              </div>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-1">
            <CardTitle className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Total Paid</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-emerald-600 font-semibold text-base">
              ₹{(employee.total_paid || 0).toLocaleString('en-IN')}
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-1">
            <CardTitle className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
              {employee.advance_salary > 0 ? 'Advance Paid' : 'Pending Salary'}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-0.5">
            {employee.pending_salary > 0 ? (
              <div className="text-amber-600 font-semibold text-base">
                ₹{employee.pending_salary.toLocaleString('en-IN')}
              </div>
            ) : employee.advance_salary > 0 ? (
              <div className="text-blue-600 font-semibold text-base">
                ₹{employee.advance_salary.toLocaleString('en-IN')}
              </div>
            ) : (
              <div className="text-emerald-600 font-semibold text-base">₹0</div>
            )}
            <div className="text-xs text-muted-foreground">
              {employee.pending_salary > 0
                ? 'Due to employee'
                : employee.advance_salary > 0
                  ? 'Paid in advance'
                  : 'All settled'}
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Status History Timeline Section */}
      <Card>
        <CardHeader
          className="flex flex-row items-center justify-between border-b pb-3 cursor-pointer select-none hover:bg-muted/30 transition-colors"
          onClick={() => setIsStatusHistoryOpen(prev => !prev)}
        >
          <div className="flex items-center gap-2">
            <span className="p-0.5 rounded text-muted-foreground">
              {isStatusHistoryOpen ? <ChevronDown size={18} className="text-primary font-bold" /> : <ChevronRight size={18} />}
            </span>
            <History size={18} className="text-muted-foreground" />
            <CardTitle>Status History Timeline</CardTitle>
          </div>
          <span className="text-xs text-muted-foreground font-medium">{timelineEvents.length} event(s)</span>
        </CardHeader>
        {isStatusHistoryOpen && (
          <CardContent className="pt-4 animate-fade-in">
            {timelineEvents.length === 0 ? (
              <div className="text-center py-6 text-muted-foreground text-sm">No status history recorded yet.</div>
            ) : (
              <div className="relative border-l-2 border-muted ml-4 pl-6 space-y-6">
                {timelineEvents.map((hist, idx) => (
                  <div key={hist.id || idx} className="relative group">
                    {/* Bullet Dot */}
                    <div className="absolute -left-[31px] top-1 w-3.5 h-3.5 rounded-full border-2 border-background shadow-sm"
                      style={{
                        backgroundColor: hist.status === 'ACTIVE' ? '#10b981' : hist.status === 'ON_LEAVE' ? '#f59e0b' : '#ef4444'
                      }}
                    />
                    <div className="bg-muted/30 border rounded-lg p-3.5 space-y-1.5 hover:bg-muted/50 transition-colors">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          {renderStatusBadge(hist.status)}
                          <span className="font-semibold text-sm text-foreground">
                            {hist.actionLabel}
                          </span>
                          <span className="text-sm text-muted-foreground">
                            · {format(dayKeyToLocalDate(hist.dayKey), 'dd/MM/yyyy')}
                          </span>
                          {hist.durationDays > 0 && hist.endDayKey && (
                            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium bg-background border border-border text-muted-foreground">
                              until {format(dayKeyToLocalDate(hist.endDayKey), 'dd/MM/yyyy')} ({hist.durationDays} {hist.durationDays === 1 ? 'day' : 'days'})
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-1">
                          <span className="text-xs text-muted-foreground mr-1">
                            Logged {format(new Date(hist.created_at || Date.now()), 'dd/MM/yyyy')}
                          </span>
                          {hist.id && (
                            <>
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                className="h-7 w-7 text-muted-foreground hover:text-foreground"
                                onClick={() => openEditStatusModal(hist)}
                                title="Edit status event"
                              >
                                <Pencil size={14} />
                              </Button>
                              {!hist.isInitial && (
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="icon"
                                  className="h-7 w-7 text-red-500 hover:text-red-700 hover:bg-red-50"
                                  onClick={() => handleDeleteStatusEvent(hist)}
                                  title="Delete status event"
                                >
                                  <Trash2 size={14} />
                                </Button>
                              )}
                            </>
                          )}
                        </div>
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
        )}
      </Card>

      {/* Salary History Timeline Section */}
      <Card>
        <CardHeader
          className="flex flex-row items-center justify-between border-b pb-3 cursor-pointer select-none hover:bg-muted/30 transition-colors"
          onClick={() => setIsSalaryHistoryOpen(prev => !prev)}
        >
          <div className="flex items-center gap-2">
            <span className="p-0.5 rounded text-muted-foreground">
              {isSalaryHistoryOpen ? <ChevronDown size={18} className="text-primary font-bold" /> : <ChevronRight size={18} />}
            </span>
            <TrendingUp size={18} className="text-muted-foreground" />
            <CardTitle>Salary History</CardTitle>
          </div>
          <div className="flex items-center gap-3">
            <span className="text-xs text-muted-foreground font-medium">{salaryHistoryEvents.length} revision(s)</span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-7 text-xs"
              onClick={(e) => {
                e.stopPropagation();
                openAddSalaryRevisionModal();
              }}
            >
              <Plus size={13} className="mr-1" /> Revise Salary
            </Button>
          </div>
        </CardHeader>
        {isSalaryHistoryOpen && (
          <CardContent className="pt-4 animate-fade-in">
            {salaryHistoryEvents.length === 0 ? (
              <div className="text-center py-6 text-muted-foreground text-sm">No salary history recorded yet.</div>
            ) : (
              <div className="relative border-l-2 border-muted ml-4 pl-6 space-y-4">
                {salaryHistoryEvents.map((rev, idx) => (
                  <div key={rev.id || idx} className="relative group">
                    <div
                      className="absolute -left-[31px] top-1.5 w-3.5 h-3.5 rounded-full border-2 border-background shadow-sm"
                      style={{
                        backgroundColor: rev.isInitial
                          ? '#64748b'
                          : rev.deltaAmount !== null && rev.deltaAmount < 0
                            ? '#ef4444'
                            : '#10b981'
                      }}
                    />
                    <div className="bg-muted/30 border rounded-lg p-3.5 space-y-1.5 hover:bg-muted/50 transition-colors">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-bold text-base text-foreground">
                            ₹{rev.base_salary.toLocaleString('en-IN')}
                          </span>
                          {rev.salary_type === 'DAILY' && Number(rev.base_salary || 0) > 0 ? (
                            <span className="inline-flex items-center overflow-hidden rounded-md border border-border bg-background text-[11px] font-medium shadow-2xs">
                              <span className="px-2 py-0.5 bg-muted/70 text-muted-foreground font-semibold">Daily</span>
                              <span className="px-2 py-0.5 text-foreground font-semibold tabular-nums border-l border-border">
                                ₹{Math.round(Number(rev.base_salary) * 30).toLocaleString('en-IN')}/mo
                              </span>
                            </span>
                          ) : (
                            <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-semibold bg-muted/70 text-muted-foreground border border-border">
                              {rev.salary_type === 'DAILY' ? 'Daily' : 'Monthly'}
                            </span>
                          )}
                          {rev.isInitial ? (
                            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium bg-background border border-border text-muted-foreground">
                              Initial Salary
                            </span>
                          ) : rev.typeChanged ? (
                            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-blue-50 text-blue-700 border border-blue-200">
                              Switched from {rev.prevSalaryType === 'DAILY' ? 'Daily' : 'Monthly'}
                            </span>
                          ) : rev.deltaAmount !== null && rev.deltaAmount !== 0 ? (
                            <span
                              className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold border ${
                                rev.deltaAmount > 0
                                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                  : 'bg-red-50 text-red-700 border-red-200'
                              }`}
                            >
                              {rev.deltaAmount > 0 ? '+' : '-'}₹{Math.abs(rev.deltaAmount).toLocaleString('en-IN')}
                              {rev.deltaPercent !== null ? ` (${rev.deltaAmount > 0 ? '+' : ''}${rev.deltaPercent}%)` : ''}
                            </span>
                          ) : null}
                          <span className="text-sm text-muted-foreground">
                            · Effective {format(dayKeyToLocalDate(rev.dayKey), 'dd/MM/yyyy')}
                          </span>
                        </div>
                        <div className="flex items-center gap-1">
                          {rev.id && (
                            <>
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                className="h-7 w-7 text-muted-foreground hover:text-foreground"
                                onClick={() => openEditSalaryRevisionModal(rev)}
                                title={rev.isInitial ? 'Edit initial salary' : 'Edit salary revision'}
                              >
                                <Pencil size={14} />
                              </Button>
                              {!rev.isInitial && (
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="icon"
                                  className="h-7 w-7 text-red-500 hover:text-red-700 hover:bg-red-50"
                                  onClick={() => handleDeleteSalaryRevision(rev)}
                                  title="Delete salary revision"
                                >
                                  <Trash2 size={14} />
                                </Button>
                              )}
                            </>
                          )}
                        </div>
                      </div>
                      {rev.reason && (
                        <p className="text-sm text-muted-foreground pt-0.5">
                          <strong className="text-foreground font-medium">Reason/Notes:</strong> {rev.reason}
                        </p>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        )}
      </Card>

      {/* Salary Payments History */}
      <Card>
        <CardHeader
          className="flex flex-row items-center justify-between border-b pb-3 cursor-pointer select-none hover:bg-muted/30 transition-colors"
          onClick={() => setIsSalaryPaymentsOpen(prev => !prev)}
        >
          <div className="flex items-center gap-2">
            <span className="p-0.5 rounded text-muted-foreground">
              {isSalaryPaymentsOpen ? <ChevronDown size={18} className="text-primary font-bold" /> : <ChevronRight size={18} />}
            </span>
            <CardTitle>Salary Payments</CardTitle>
          </div>
          <span className="text-xs text-muted-foreground font-medium">{employee.salary_payments?.length || 0} payment(s)</span>
        </CardHeader>
        {isSalaryPaymentsOpen && (
          <CardContent className="pt-4 animate-fade-in">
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
                      <td className="px-4 py-3">{format(new Date(p.payment_date), 'dd/MM/yyyy')}</td>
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
        )}
      </Card>

      {/* Monthly Attendance & Salary Summary */}
      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 border-b pb-3">
          <div className="flex items-center gap-2">
            <Calendar size={18} className="text-muted-foreground" />
            <CardTitle>Monthly Attendance &amp; Salary Summary</CardTitle>
          </div>
          <span className="text-xs text-muted-foreground font-medium">{monthlyPayroll.length} month(s)</span>
        </CardHeader>
        <CardContent className="pt-4">
          <div className="overflow-x-auto rounded-md border">
            <table className="w-full text-sm text-left">
              <thead className="bg-muted/50 text-xs uppercase border-b">
                <tr>
                  <th className="px-4 py-3">Month</th>
                  <th className="px-3 py-3 text-center">Present</th>
                  <th className="px-3 py-3 text-center">Absent</th>
                  <th className="px-3 py-3 text-center">Half</th>
                  <th className="px-3 py-3 text-right">OT (hrs)</th>
                  <th className="px-3 py-3 text-center">Paid Leave</th>
                  <th className="px-3 py-3 text-right">Earned (₹)</th>
                  <th className="px-3 py-3 text-right">Paid (₹)</th>
                  <th className="px-3 py-3 text-right">Balance (₹)</th>
                  <th className="px-3 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {monthlyPayroll.length > 0 ? (
                  monthlyPayroll.map(summary => {
                    const isExpanded = expandedMonth === summary.monthKey;
                    const days = isExpanded ? getDaysInMonth(summary.monthKey).reverse() : [];

                    return (
                      <React.Fragment key={summary.monthKey}>
                        <tr
                          onClick={() => setExpandedMonth(prev => prev === summary.monthKey ? null : summary.monthKey)}
                          className="hover:bg-muted/50 transition-colors cursor-pointer select-none group"
                        >
                          <td className="px-4 py-3 font-semibold text-foreground whitespace-nowrap">
                            <div className="flex items-center gap-2">
                              <span className="p-1 rounded text-muted-foreground group-hover:text-foreground group-hover:bg-muted transition-colors">
                                {isExpanded ? <ChevronDown size={16} className="text-primary font-bold" /> : <ChevronRight size={16} />}
                              </span>
                              <span>{summary.monthLabel}</span>
                            </div>
                          </td>
                          <td className="px-3 py-3 text-center font-semibold text-emerald-600">
                            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium bg-emerald-50 text-emerald-700 border border-emerald-200">
                              {summary.present}
                            </span>
                          </td>
                          <td className="px-3 py-3 text-center font-semibold text-red-600">
                            {summary.absent > 0 ? (
                              <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium bg-red-50 text-red-700 border border-red-200">
                                {summary.absent}
                              </span>
                            ) : (
                              <span className="text-muted-foreground">0</span>
                            )}
                          </td>
                          <td className="px-3 py-3 text-center font-semibold text-amber-600">
                            {summary.halfDay > 0 ? (
                              <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium bg-amber-50 text-amber-700 border border-amber-200">
                                {summary.halfDay}
                              </span>
                            ) : (
                              <span className="text-muted-foreground">0</span>
                            )}
                          </td>
                          <td className="px-3 py-3 text-right text-muted-foreground font-medium whitespace-nowrap">
                            {summary.overtimeHours > 0 ? `${summary.overtimeHours} hrs` : '—'}
                          </td>
                          <td className="px-3 py-3 text-center text-muted-foreground font-medium">
                            {summary.sanctionedLeaveDays > 0 ? (
                              <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium bg-blue-50 text-blue-700 border border-blue-200">
                                {summary.sanctionedLeaveDays}
                              </span>
                            ) : (
                              <span>—</span>
                            )}
                          </td>
                          <td className="px-3 py-3 text-right whitespace-nowrap">
                            <div className="font-semibold text-foreground">
                              ₹{(summary.earnedSalary || 0).toLocaleString('en-IN')}
                            </div>
                            {summary.overtimeEarned > 0 && (
                              <div className="text-[11px] text-muted-foreground">
                                Base ₹{(summary.baseEarned || 0).toLocaleString('en-IN')} + OT ₹{summary.overtimeEarned.toLocaleString('en-IN')}
                              </div>
                            )}
                          </td>
                          <td className="px-3 py-3 text-right font-medium text-emerald-600 whitespace-nowrap">
                            {summary.paidSalary > 0 ? `₹${summary.paidSalary.toLocaleString('en-IN')}` : '—'}
                          </td>
                          <td className="px-3 py-3 text-right whitespace-nowrap">
                            {summary.pendingSalary > 0 ? (
                              <span className="font-semibold text-amber-600">
                                Due ₹{summary.pendingSalary.toLocaleString('en-IN')}
                              </span>
                            ) : summary.advanceSalary > 0 ? (
                              <span className="font-semibold text-blue-600">
                                Adv ₹{summary.advanceSalary.toLocaleString('en-IN')}
                              </span>
                            ) : (
                              <span className="text-xs text-muted-foreground">Settled</span>
                            )}
                          </td>
                          <td className="px-3 py-3 text-right whitespace-nowrap">
                            {summary.pendingSalary > 0 ? (
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                className="h-7 px-2.5 text-xs"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  openPayForMonth(summary);
                                }}
                              >
                                Pay
                              </Button>
                            ) : (
                              <span className="text-xs text-muted-foreground">—</span>
                            )}
                          </td>
                        </tr>
                        {isExpanded && (
                          <tr className="bg-muted/20 border-b">
                            <td colSpan="10" className="p-0">
                              <div className="p-4 bg-muted/10 border-y border-border">
                                <div className="text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-2 flex items-center justify-between">
                                  <span>Daily Attendance — {summary.monthLabel}</span>
                                  <span className="text-[11px] font-normal lowercase">{days.length} days recorded</span>
                                </div>
                                <div className="overflow-x-auto rounded-md border border-border bg-card shadow-sm max-h-80 overflow-y-auto">
                                  <table className="w-full text-xs text-left">
                                    <thead className="bg-muted/60 text-muted-foreground uppercase border-b sticky top-0 bg-card z-10">
                                      <tr>
                                        <th className="px-3.5 py-2.5 font-semibold">Date</th>
                                        <th className="px-3.5 py-2.5 font-semibold">Status</th>
                                        <th className="px-3.5 py-2.5 font-semibold text-right">Overtime hrs</th>
                                        <th className="px-3.5 py-2.5 font-semibold">Notes</th>
                                      </tr>
                                    </thead>
                                    <tbody className="divide-y divide-border">
                                      {days.map(day => {
                                        const dStr = format(day, 'yyyy-MM-dd');
                                        const isBeforeJoining = joiningDateKey && dStr < joiningDateKey;
                                        const isFuture = dStr > todayStr;
                                        const statusOnDay = getEffectiveStatusAtDate(employee.status_history, dStr);
                                        const record = employee.attendances?.find(a => toUtcDayKey(a.date) === dStr);

                                        let statusNode;
                                        let otNode = '—';
                                        let notesNode = '—';

                                        if (isBeforeJoining) {
                                          statusNode = (
                                            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium bg-slate-100 text-slate-400 border border-slate-200">
                                              Before Joining
                                            </span>
                                          );
                                        } else if (statusOnDay === 'TERMINATED') {
                                          statusNode = (
                                            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium bg-red-100 text-red-700 border border-red-200">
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
                                              <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-100 text-emerald-800 border border-emerald-200">
                                                Present
                                              </span>
                                            );
                                          } else if (record.status === 'ABSENT') {
                                            statusNode = (
                                              <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-red-100 text-red-800 border border-red-200">
                                                Absent
                                              </span>
                                            );
                                          } else if (record.status === 'HALF_DAY') {
                                            statusNode = (
                                              <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-orange-100 text-orange-800 border border-orange-200">
                                                Half Day
                                              </span>
                                            );
                                          } else if (record.status === 'OVERTIME') {
                                            statusNode = (
                                              <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-blue-100 text-blue-800 border border-blue-200">
                                                Overtime
                                              </span>
                                            );
                                          }
                                        } else {
                                          if (statusOnDay === 'ON_LEAVE') {
                                            statusNode = (
                                              <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-100 text-amber-800 border border-amber-200">
                                                On Leave
                                              </span>
                                            );
                                          } else {
                                            statusNode = (
                                              <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium bg-slate-100 text-slate-500 border border-slate-200">
                                                Unmarked (—)
                                              </span>
                                            );
                                          }
                                        }

                                        return (
                                          <tr key={dStr} className="hover:bg-muted/40 transition-colors">
                                            <td className="px-3.5 py-2 font-medium">{format(day, 'dd/MM/yyyy (EEE)')}</td>
                                            <td className="px-3.5 py-2">{statusNode}</td>
                                            <td className="px-3.5 py-2 text-right">{otNode}</td>
                                            <td className="px-3.5 py-2 text-muted-foreground">{notesNode}</td>
                                          </tr>
                                        );
                                      })}
                                    </tbody>
                                  </table>
                                </div>
                              </div>
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    );
                  })
                ) : (
                  <tr>
                    <td colSpan="10" className="px-4 py-4 text-center text-muted-foreground">No attendance or payroll data available</td>
                  </tr>
                )}
              </tbody>
              {monthlyPayroll.length > 0 && (
                <tfoot className="bg-muted/70 border-t-2 border-border font-semibold text-foreground">
                  <tr>
                    <td className="px-4 py-3 uppercase tracking-wider text-xs font-bold">Total</td>
                    <td className="px-3 py-3 text-center font-bold text-emerald-600">
                      <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-bold bg-emerald-100 text-emerald-800 border border-emerald-300">
                        {payrollTotals.present}
                      </span>
                    </td>
                    <td className="px-3 py-3 text-center font-bold text-red-600">
                      {payrollTotals.absent > 0 ? (
                        <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-bold bg-red-100 text-red-800 border border-red-300">
                          {payrollTotals.absent}
                        </span>
                      ) : (
                        <span>0</span>
                      )}
                    </td>
                    <td className="px-3 py-3 text-center font-bold text-amber-600">
                      {payrollTotals.halfDay > 0 ? (
                        <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-bold bg-amber-100 text-amber-800 border border-amber-300">
                          {payrollTotals.halfDay}
                        </span>
                      ) : (
                        <span>0</span>
                      )}
                    </td>
                    <td className="px-3 py-3 text-right font-bold text-foreground whitespace-nowrap">
                      {payrollTotals.overtimeHours > 0 ? `${payrollTotals.overtimeHours} hrs` : '—'}
                    </td>
                    <td className="px-3 py-3 text-center font-bold text-blue-700">
                      {payrollTotals.sanctionedLeaveDays > 0 ? payrollTotals.sanctionedLeaveDays : '—'}
                    </td>
                    <td className="px-3 py-3 text-right font-bold text-foreground whitespace-nowrap">
                      ₹{payrollTotals.earnedSalary.toLocaleString('en-IN')}
                    </td>
                    <td className="px-3 py-3 text-right font-bold text-emerald-600 whitespace-nowrap">
                      ₹{payrollTotals.paidSalary.toLocaleString('en-IN')}
                    </td>
                    <td className="px-3 py-3 text-right font-bold whitespace-nowrap">
                      {payrollTotals.pendingSalary > 0 ? (
                        <span className="text-amber-600">Due ₹{payrollTotals.pendingSalary.toLocaleString('en-IN')}</span>
                      ) : payrollTotals.advanceSalary > 0 ? (
                        <span className="text-blue-600">Adv ₹{payrollTotals.advanceSalary.toLocaleString('en-IN')}</span>
                      ) : (
                        <span className="text-muted-foreground">Settled</span>
                      )}
                    </td>
                    <td className="px-3 py-3"></td>
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        </CardContent>
      </Card>

      <Modal
        isOpen={isRemoveOpen}
        onClose={() => { if (!isRemoving) setIsRemoveOpen(false); }}
        title="Remove Employee"
      >
        <div className="space-y-4 pt-2">
          <p className="text-sm text-muted-foreground">
            Remove <strong className="text-foreground">{employee.name}</strong> from the Employees list?
            Their records will be kept.
          </p>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" disabled={isRemoving} onClick={() => setIsRemoveOpen(false)}>
              Cancel
            </Button>
            <Button type="button" variant="destructive" disabled={isRemoving} onClick={handleRemoveEmployee}>
              {isRemoving ? 'Removing…' : 'Remove employee'}
            </Button>
          </div>
        </div>
      </Modal>

      {/* Update / Edit Employee Status Modal */}
      <Modal
        isOpen={isStatusOpen}
        onClose={() => {
          setIsStatusOpen(false);
          setEditingStatusEvent(null);
          setStatusConflict(null);
          setIsConfirmingTermination(false);
        }}
        title={editingStatusEvent ? 'Edit Status Event' : 'Update Employee Status'}
      >
        <form onSubmit={(e) => handleStatusSubmit(e, false)} className="space-y-4 pt-2">
          <div className="space-y-2">
            <Label>Employee Name</Label>
            <Input value={employee.name} readOnly disabled className="bg-muted/50 font-medium text-slate-700" />
          </div>

          {!editingStatusEvent && (
            <div className="space-y-2">
              <Label>Current Status</Label>
              <div>{renderStatusBadge(employee.status)}</div>
            </div>
          )}

          <div className="space-y-2">
            <Label htmlFor="effectiveDate">Effective Date <span className="text-red-500">*</span></Label>
            <Input
              id="effectiveDate"
              type="date"
              required
              min={joiningDateKey || undefined}
              max={todayStr}
              value={statusForm.effectiveDate}
              onChange={e => {
                setStatusForm({ ...statusForm, effectiveDate: e.target.value });
                setStatusConflict(null);
              }}
            />
            <p className="text-xs text-muted-foreground">
              Date from which this status becomes effective (cannot be before joining date or in the future).
            </p>
          </div>

          <div className="space-y-2">
            <Label htmlFor="newStatus">{editingStatusEvent ? 'Status' : 'New Status'} <span className="text-red-500">*</span></Label>
            <select
              id="newStatus"
              disabled={Boolean(editingStatusEvent?.isInitial)}
              className="w-full border border-input rounded-md px-3 py-2 text-sm bg-background focus:outline-none focus:ring-1 focus:ring-primary cursor-pointer disabled:opacity-60"
              value={statusForm.status}
              onChange={e => {
                setStatusForm({ ...statusForm, status: e.target.value });
                setStatusConflict(null);
                if (e.target.value !== 'TERMINATED') setIsConfirmingTermination(false);
              }}
            >
              <option
                value="ACTIVE"
                disabled={!editingStatusEvent && statusForm.effectiveDate === todayStr && employee.status === 'ACTIVE'}
              >
                Active (🟢 Working{!editingStatusEvent && employee.status === 'TERMINATED' ? ' / Rejoined' : ''})
              </option>
              <option
                value="ON_LEAVE"
                disabled={
                  (!editingStatusEvent && statusForm.effectiveDate === todayStr && (employee.status === 'ON_LEAVE' || employee.status === 'TERMINATED'))
                }
              >
                On Leave (🟡 Long Leave / Vacation)
              </option>
              <option
                value="TERMINATED"
                disabled={!editingStatusEvent && statusForm.effectiveDate === todayStr && employee.status === 'TERMINATED'}
              >
                Terminated (🔴 Left Company)
              </option>
            </select>
            {editingStatusEvent?.isInitial && (
              <p className="text-xs text-muted-foreground">
                The initial joining event must remain Active (you can still edit its date or reason).
              </p>
            )}
          </div>

          <div className="space-y-2">
            <Label htmlFor="statusReason">Reason / Notes (Optional)</Label>
            <Input
              id="statusReason"
              placeholder="e.g. Medical leave, Resigned, Annual vacation"
              value={statusForm.reason}
              onChange={e => setStatusForm({ ...statusForm, reason: e.target.value })}
            />
          </div>

          {isConfirmingTermination && !statusConflict && (
            <div className="p-3 bg-red-50 border border-red-200 text-red-800 rounded-lg text-sm flex items-start gap-2.5 animate-fade-in">
              <AlertTriangle size={18} className="text-red-600 shrink-0 mt-0.5" />
              <div>
                <strong className="font-semibold block">Confirm Employee Termination</strong>
                Setting status to <strong>Terminated</strong> will disable daily attendance logging for this employee starting from {statusForm.effectiveDate}. Click "Confirm &amp; Save" below to proceed.
              </div>
            </div>
          )}

          {statusConflict && (
            <div className="p-3 bg-amber-50 border border-amber-300 text-amber-900 rounded-lg text-sm space-y-1.5 animate-fade-in">
              <div className="flex items-start gap-2">
                <AlertTriangle size={18} className="text-amber-600 shrink-0 mt-0.5" />
                <div>
                  <strong className="font-semibold block">Conflicting Attendance Records ({statusConflict.count})</strong>
                  <p className="text-xs mt-0.5">{statusConflict.message}</p>
                  {statusConflict.dates.length > 0 && (
                    <p className="text-xs mt-1 text-amber-800 font-mono">
                      Dates: {statusConflict.dates.slice(0, 6).join(', ')}
                      {statusConflict.dates.length > 6 ? ` +${statusConflict.dates.length - 6} more` : ''}
                    </p>
                  )}
                </div>
              </div>
            </div>
          )}

          <div className="flex justify-end space-x-2 pt-2 border-t">
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setIsStatusOpen(false);
                setEditingStatusEvent(null);
                setStatusConflict(null);
                setIsConfirmingTermination(false);
              }}
            >
              Cancel
            </Button>
            {statusConflict ? (
              <Button
                type="button"
                disabled={isSubmittingStatus}
                onClick={() => handleStatusSubmit(null, true)}
                className="bg-red-600 hover:bg-red-700 text-white"
              >
                {isSubmittingStatus ? 'Saving...' : 'Clear Conflicting Attendance & Save'}
              </Button>
            ) : (
              <Button
                type="submit"
                disabled={isSubmittingStatus}
                className={statusForm.status === 'TERMINATED' ? 'bg-red-600 hover:bg-red-700 text-white' : 'bg-amber-600 hover:bg-amber-700 text-white'}
              >
                {isSubmittingStatus
                  ? 'Saving...'
                  : editingStatusEvent
                    ? 'Save Changes'
                    : isConfirmingTermination
                      ? 'Confirm & Save Termination'
                      : 'Save Status Update'}
              </Button>
            )}
          </div>
        </form>
      </Modal>

      {/* Add / Edit Salary Revision Modal */}
      <Modal
        isOpen={isSalaryRevisionOpen}
        onClose={() => {
          if (!isSubmittingSalaryRevision) {
            setIsSalaryRevisionOpen(false);
            setEditingSalaryRevision(null);
          }
        }}
        title={editingSalaryRevision ? (editingSalaryRevision.isInitial ? 'Edit Initial Salary' : 'Edit Salary Revision') : 'Update Employee Salary'}
      >
        <form onSubmit={handleSalaryRevisionSubmit} className="space-y-4 pt-2">
          <div className="space-y-2">
            <Label>Employee Name</Label>
            <Input value={employee.name} readOnly disabled className="bg-muted/50 font-medium text-slate-700" />
          </div>

          {!editingSalaryRevision && (
            <div className="rounded-md bg-muted/40 border px-3 py-2 text-xs text-muted-foreground flex items-center justify-between">
              <span>Current Salary</span>
              <span className="font-semibold text-foreground">
                ₹{employee.base_salary?.toLocaleString('en-IN') || 0} ({employee.salary_type === 'DAILY' ? 'Daily' : 'Monthly'})
              </span>
            </div>
          )}

          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor="sal_rev_type">Salary Type <span className="text-red-500">*</span></Label>
              <select
                id="sal_rev_type"
                className="w-full border border-input rounded-md px-3 py-2 text-sm bg-background focus:outline-none focus:ring-1 focus:ring-primary cursor-pointer"
                value={salaryRevisionForm.salary_type}
                onChange={e => setSalaryRevisionForm({ ...salaryRevisionForm, salary_type: e.target.value })}
              >
                <option value="MONTHLY">Monthly</option>
                <option value="DAILY">Daily</option>
              </select>
            </div>

            <div className="space-y-2">
              <Label htmlFor="sal_rev_amount">Base Salary (₹) <span className="text-red-500">*</span></Label>
              <Input
                id="sal_rev_amount"
                type="number"
                step="0.01"
                min="0"
                required
                placeholder="e.g. 15000"
                value={salaryRevisionForm.base_salary}
                onChange={e => isValidDecimalInput(e.target.value) && setSalaryRevisionForm({ ...salaryRevisionForm, base_salary: e.target.value })}
              />
            </div>
          </div>

          <div className="space-y-2">
            <Label htmlFor="sal_rev_date">Effective Date <span className="text-red-500">*</span></Label>
            <Input
              id="sal_rev_date"
              type="date"
              required
              min={joiningDateKey || undefined}
              max={todayStr}
              value={salaryRevisionForm.effective_date}
              onChange={e => setSalaryRevisionForm({ ...salaryRevisionForm, effective_date: e.target.value })}
            />
            <p className="text-xs text-muted-foreground">
              Date from which this salary applies (past months before this date keep their earlier salary).
            </p>
          </div>

          <div className="space-y-2">
            <Label htmlFor="sal_rev_reason">Reason / Notes (Optional)</Label>
            <Input
              id="sal_rev_reason"
              placeholder="e.g. Annual increment, Promoted to operator"
              value={salaryRevisionForm.reason}
              onChange={e => setSalaryRevisionForm({ ...salaryRevisionForm, reason: e.target.value })}
            />
          </div>

          <div className="flex justify-end space-x-2 pt-2 border-t">
            <Button
              type="button"
              variant="outline"
              disabled={isSubmittingSalaryRevision}
              onClick={() => {
                setIsSalaryRevisionOpen(false);
                setEditingSalaryRevision(null);
              }}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={isSubmittingSalaryRevision}>
              {isSubmittingSalaryRevision ? 'Saving...' : editingSalaryRevision ? 'Save Changes' : 'Save Salary Revision'}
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
            <Input id="phone" value={editForm.phone} onChange={e => setEditForm({ ...editForm, phone: e.target.value })} />
          </div>

          <div className="space-y-2">
            <Label htmlFor="role">Role</Label>
            <Input id="role" value={editForm.role} onChange={e => setEditForm({ ...editForm, role: e.target.value })} />
          </div>

          <div className="space-y-2">
            <Label htmlFor="joining_date">Joining Date</Label>
            <Input id="joining_date" type="date" max={todayStr} value={editForm.joining_date} onChange={e => setEditForm({ ...editForm, joining_date: e.target.value })} />
          </div>

          <div className="space-y-2">
            <Label htmlFor="notes">Notes</Label>
            <Input id="notes" value={editForm.notes} onChange={e => setEditForm({ ...editForm, notes: e.target.value })} />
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
          <div className="space-y-2"><Label htmlFor="month">Month (YYYY-MM)</Label><Input id="month" placeholder="Optional (e.g. 2026-04)" value={salaryForm.month} onChange={e => setSalaryForm({ ...salaryForm, month: e.target.value })} /></div>
          <div className="space-y-2"><Label htmlFor="amount_paid">Amount Paid (₹)</Label><Input id="amount_paid" type="number" step="0.01" min="0.01" required value={salaryForm.amount_paid} onChange={e => isValidDecimalInput(e.target.value) && setSalaryForm({ ...salaryForm, amount_paid: e.target.value })} /></div>
          <div className="space-y-2">
            <Label htmlFor="payment_method">Method</Label>
            <select id="payment_method" className="w-full border border-input rounded-md px-3 py-2 text-sm bg-background focus:outline-none focus:ring-1 focus:ring-primary cursor-pointer" value={salaryForm.payment_method} onChange={e => setSalaryForm({ ...salaryForm, payment_method: e.target.value })}>
              <option value="CASH">Cash</option>
              <option value="BANK">Bank Transfer</option>
              <option value="UPI">UPI</option>
            </select>
          </div>
          <div className="space-y-2"><Label htmlFor="payment_date">Payment Date</Label><Input id="payment_date" type="date" max={todayStr} required value={salaryForm.payment_date} onChange={e => setSalaryForm({ ...salaryForm, payment_date: e.target.value })} /></div>
          <div className="space-y-2"><Label htmlFor="notes">Notes</Label><Input id="notes" placeholder="Optional payment remarks" value={salaryForm.notes} onChange={e => setSalaryForm({ ...salaryForm, notes: e.target.value })} /></div>
          <div className="flex justify-end space-x-2 pt-2"><Button type="button" variant="outline" onClick={() => setIsSalaryOpen(false)}>Cancel</Button><Button type="submit">Save</Button></div>
        </form>
      </Modal>

      {/* Edit Salary Modal */}
      <Modal isOpen={isEditSalaryOpen} onClose={() => setIsEditSalaryOpen(false)} title="Edit Salary Payment">
        <form onSubmit={handleEditSalary} className="space-y-4 pt-2">
          <div className="space-y-2"><Label htmlFor="edit_sal_month">Month (YYYY-MM)</Label><Input id="edit_sal_month" placeholder="Optional (e.g. 2026-04)" value={editSalaryForm.month} onChange={e => setEditSalaryForm({ ...editSalaryForm, month: e.target.value })} /></div>
          <div className="space-y-2"><Label htmlFor="edit_sal_amount">Amount Paid (₹)</Label><Input id="edit_sal_amount" type="number" step="0.01" min="0.01" required value={editSalaryForm.amount_paid} onChange={e => isValidDecimalInput(e.target.value) && setEditSalaryForm({ ...editSalaryForm, amount_paid: e.target.value })} /></div>
          <div className="space-y-2">
            <Label htmlFor="edit_sal_method">Method</Label>
            <select id="edit_sal_method" className="w-full border border-input rounded-md px-3 py-2 text-sm bg-background focus:outline-none focus:ring-1 focus:ring-primary cursor-pointer" value={editSalaryForm.payment_method} onChange={e => setEditSalaryForm({ ...editSalaryForm, payment_method: e.target.value })}>
              <option value="CASH">Cash</option>
              <option value="BANK">Bank Transfer</option>
              <option value="UPI">UPI</option>
            </select>
          </div>
          <div className="space-y-2"><Label htmlFor="edit_sal_date">Payment Date</Label><Input id="edit_sal_date" type="date" max={todayStr} required value={editSalaryForm.payment_date} onChange={e => setEditSalaryForm({ ...editSalaryForm, payment_date: e.target.value })} /></div>
          <div className="space-y-2"><Label htmlFor="edit_sal_notes">Notes</Label><Input id="edit_sal_notes" placeholder="Optional payment remarks" value={editSalaryForm.notes} onChange={e => setEditSalaryForm({ ...editSalaryForm, notes: e.target.value })} /></div>
          <div className="flex justify-end space-x-2 pt-2"><Button type="button" variant="outline" onClick={() => setIsEditSalaryOpen(false)}>Cancel</Button><Button type="submit">Save Changes</Button></div>
        </form>
      </Modal>
      <ExportStatementDialog
        isOpen={isExportOpen}
        onClose={() => setIsExportOpen(false)}
        exportPath={`/employees/${id}/export`}
        defaultPeriod="all"
      />
    </div>
  );
}
