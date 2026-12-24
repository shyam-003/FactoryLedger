import React, { useEffect, useState } from 'react';
import { Card, CardHeader, CardContent } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { Input, Label } from '../../components/ui/Input';
import { Modal } from '../../components/ui/Modal';
import { Plus, Search, ChevronRight, SlidersHorizontal } from 'lucide-react';
import PayrollSettingsModal from '../../components/PayrollSettingsModal';
import api from '../../lib/api';
import { isValidDecimalInput } from '../../utils/amount';
import { getIndiaTodayIso } from '../../utils/date';
import { Link } from 'react-router-dom';
import toast from 'react-hot-toast';

export const renderStatusBadge = (status) => {
  const s = (status || 'ACTIVE').toUpperCase();
  if (s === 'ACTIVE') {
    return (
      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-50 text-emerald-900 border border-emerald-200">
        <span aria-hidden="true" className="w-1.5 h-1.5 rounded-full bg-emerald-600"></span> Active
      </span>
    );
  }
  if (s === 'ON_LEAVE') {
    return (
      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-amber-100 text-amber-800 border border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800">
        <span className="w-1.5 h-1.5 rounded-full bg-amber-500"></span> On Leave
      </span>
    );
  }
  if (s === 'TERMINATED') {
    return (
      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-red-100 text-red-800 border border-red-200 dark:bg-red-950/50 dark:text-red-300 dark:border-red-800">
        <span className="w-1.5 h-1.5 rounded-full bg-red-500"></span> Terminated
      </span>
    );
  }
  return <span className="text-xs text-muted-foreground">{status}</span>;
};

export default function EmployeeList() {
  const [employees, setEmployees] = useState([]);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ACTIVE');
  const [loading, setLoading] = useState(true);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isPayrollSettingsOpen, setIsPayrollSettingsOpen] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [formData, setFormData] = useState({
    name: '',
    phone: '',
    role: '',
    salary_type: 'MONTHLY',
    base_salary: '',
    joining_date: '',
    notes: ''
  });

  const fetchEmployees = async () => {
    try {
      const resp = await api.get('/employees');
      setEmployees(resp.data);
    } catch (e) {
      console.error('fetch employees', e);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { fetchEmployees(); }, []);

  const handleAdd = async e => {
    e.preventDefault();
    if (isSubmitting) return;
    setIsSubmitting(true);
    try {
      await api.post('/employees', formData);
      toast.success('Employee saved successfully.');
      setIsModalOpen(false);
      setFormData({ name: '', phone: '', role: '', salary_type: 'MONTHLY', base_salary: '', joining_date: '', notes: '' });
      fetchEmployees();
    } catch (e) {
      console.error(e);
      toast.error(e.response?.data?.error || 'Failed to add employee');
    } finally {
      setIsSubmitting(false);
    }
  };

  const searchTerm = search.toLowerCase();
  const filtered = employees.filter(emp => {
    const matchesSearch = emp.name.toLowerCase().includes(searchTerm) ||
      emp.role?.toLowerCase().includes(searchTerm);
    const matchesStatus = !statusFilter || (emp.status || 'ACTIVE').toUpperCase() === statusFilter;
    return matchesSearch && matchesStatus;
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap justify-between items-center gap-3">
        <h1 className="text-3xl font-bold">Employees</h1>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" onClick={() => setIsPayrollSettingsOpen(true)}>
            <SlidersHorizontal size={16} className="mr-2" />Payroll Settings
          </Button>
          <Button onClick={() => setIsModalOpen(true)}><Plus size={16} className="mr-2"/>Add Employee</Button>
        </div>
      </div>
      <Card>
        <CardHeader className="flex flex-col gap-3 pb-3 sm:flex-row sm:items-center">
          <div className="relative w-full max-w-sm">
            <Search aria-hidden="true" className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              type="search"
              aria-label="Search employees"
              placeholder="Search employees..."
              className="pl-9"
              value={search}
              onChange={e => setSearch(e.target.value)}
            />
          </div>
          <select
            aria-label="Filter employees by status"
            value={statusFilter}
            onChange={e => setStatusFilter(e.target.value)}
            className="h-10 w-full max-w-sm rounded-lg border border-border bg-card px-3 text-sm text-foreground shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30 sm:w-auto"
          >
            <option value="">All statuses</option>
            <option value="ACTIVE">Active</option>
            <option value="ON_LEAVE">On leave</option>
            <option value="TERMINATED">Terminated</option>
          </select>
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto rounded-md border border-border w-full">
            <table className="w-full text-sm text-left">
              <thead className="bg-muted/50 text-xs uppercase border-b border-border">
                <tr>
                  <th className="px-6 py-3 font-medium">Name</th>
                  <th className="px-6 py-3 font-medium">Role</th>
                  <th className="px-6 py-3 font-medium">Status</th>
                  <th className="px-6 py-3 font-medium text-right">Total Earned</th>
                  <th className="px-6 py-3 font-medium text-right">Total Paid</th>
                  <th className="px-6 py-3 font-medium text-right">Balance</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {loading ? (
                  <tr><td colSpan="6" className="px-6 py-8 text-center text-muted-foreground">Loading…</td></tr>
                ) : filtered.length === 0 ? (
                  <tr>
                    <td colSpan="6" className="px-6 py-8 text-center text-muted-foreground">
                      {employees.length === 0 ? 'No employees' : 'No employees match your filters'}
                    </td>
                  </tr>
                ) : (
                  filtered.map(emp => (
                    <tr key={emp.id} className="hover:bg-muted/50 transition-colors">
                      <td className="px-6 py-4 font-medium">
                        <Link
                          to={`/employees/${emp.id}`}
                          className="inline-flex items-center gap-1 rounded-sm text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30"
                        >
                          {emp.name}
                          <ChevronRight size={15} aria-hidden="true" className="shrink-0" />
                        </Link>
                      </td>
                      <td className="px-6 py-4 text-muted-foreground">{emp.role || '—'}</td>
                      <td className="px-6 py-4">{renderStatusBadge(emp.status)}</td>
                      <td className="px-6 py-4 text-right font-medium whitespace-nowrap">
                        ₹{(emp.total_earned || 0).toLocaleString('en-IN')}
                      </td>
                      <td className="px-6 py-4 text-right font-medium text-emerald-600 whitespace-nowrap">
                        ₹{(emp.total_paid || 0).toLocaleString('en-IN')}
                      </td>
                      <td className="px-6 py-4 text-right font-semibold whitespace-nowrap">
                        {emp.pending_salary > 0 ? (
                          <span className="text-amber-600">Due ₹{emp.pending_salary.toLocaleString('en-IN')}</span>
                        ) : emp.advance_salary > 0 ? (
                          <span className="text-blue-600">Adv ₹{emp.advance_salary.toLocaleString('en-IN')}</span>
                        ) : (
                          <span className="text-xs font-normal text-muted-foreground">Settled</span>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>
      <Modal isOpen={isModalOpen} onClose={()=>setIsModalOpen(false)} title="Add Employee">
        <form onSubmit={handleAdd} className="space-y-4 pt-2">
          <div className="space-y-2"><Label htmlFor="name">Name</Label><Input id="name" required value={formData.name} onChange={e=>setFormData({...formData, name:e.target.value})} /></div>
          <div className="space-y-2"><Label htmlFor="phone">Phone</Label><Input id="phone" value={formData.phone} onChange={e=>setFormData({...formData, phone:e.target.value})} /></div>
          <div className="space-y-2"><Label htmlFor="role">Role</Label><Input id="role" value={formData.role} onChange={e=>setFormData({...formData, role:e.target.value})} /></div>
          <div className="space-y-2"><Label htmlFor="salary_type">Salary Type</Label><select id="salary_type" value={formData.salary_type} onChange={e=>setFormData({...formData, salary_type:e.target.value})} className="w-full border rounded-md px-3 py-2 text-sm bg-background"><option value="MONTHLY">Monthly</option><option value="DAILY">Daily</option></select></div>
          <div className="space-y-2"><Label htmlFor="base_salary">Base Salary (₹)</Label><Input id="base_salary" type="number" step="0.01" min="0" placeholder="Optional" value={formData.base_salary} onChange={e=>isValidDecimalInput(e.target.value) && setFormData({...formData, base_salary:e.target.value})} /></div>
          <div className="space-y-2"><Label htmlFor="joining_date">Joining Date</Label><Input id="joining_date" type="date" max={getIndiaTodayIso()} value={formData.joining_date} onChange={e=>setFormData({...formData, joining_date:e.target.value})} /></div>
          <div className="space-y-2"><Label htmlFor="notes">Notes</Label><Input id="notes" value={formData.notes} onChange={e=>setFormData({...formData, notes:e.target.value})} /></div>
          <div className="flex justify-end space-x-2"><Button type="button" variant="outline" onClick={()=>setIsModalOpen(false)}>Cancel</Button><Button type="submit" disabled={isSubmitting}>{isSubmitting ? 'Saving...' : 'Save'}</Button></div>
        </form>
      </Modal>

      <PayrollSettingsModal
        isOpen={isPayrollSettingsOpen}
        onClose={() => setIsPayrollSettingsOpen(false)}
        onSaved={() => fetchEmployees()}
      />

    </div>
  );
}
