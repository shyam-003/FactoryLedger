import React, { useEffect, useState } from 'react';
import { Card, CardHeader, CardContent } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { Input, Label } from '../../components/ui/Input';
import { Modal } from '../../components/ui/Modal';
import { Plus, Search, ChevronRight, Trash2 } from 'lucide-react';
import api from '../../lib/api';
import { Link } from 'react-router-dom';
import toast from 'react-hot-toast';

export const renderStatusBadge = (status) => {
  const s = (status || 'ACTIVE').toUpperCase();
  if (s === 'ACTIVE') {
    return (
      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-100 text-emerald-800 border border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800">
        <span className="w-1.5 h-1.5 rounded-full bg-emerald-500"></span> Active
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
  const [loading, setLoading] = useState(true);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isDeleteOpen, setIsDeleteOpen] = useState(false);
  const [employeeToDelete, setEmployeeToDelete] = useState(null);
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

  const confirmDeleteEmployee = (emp) => {
    setEmployeeToDelete(emp);
    setIsDeleteOpen(true);
  };

  const handleRemoveEmployee = async () => {
    if (!employeeToDelete) return;
    try {
      await api.delete(`/employees/${employeeToDelete.id}`);
      toast.success('Employee removed.');
      setIsDeleteOpen(false);
      setEmployeeToDelete(null);
      fetchEmployees();
    } catch (e) {
      toast.error(e.response?.data?.error || 'Failed to remove employee');
    }
  };

  const filtered = employees.filter(emp =>
    emp.name.toLowerCase().includes(search.toLowerCase()) ||
    (emp.role && emp.role.toLowerCase().includes(search.toLowerCase()))
  );

  return (
    <div className="space-y-6">
      <div className="flex justify-between items-center">
        <h1 className="text-3xl font-bold">Employees</h1>
        <Button onClick={() => setIsModalOpen(true)}><Plus size={16} className="mr-2"/>Add Employee</Button>
      </div>
      <Card>
        <CardHeader className="pb-3">
          <div className="relative w-full max-w-sm">
            <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input type="search" placeholder="Search employees..." className="pl-9" value={search} onChange={e=>setSearch(e.target.value)} />
          </div>
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto rounded-md border border-border w-full">
            <table className="w-full text-sm text-left min-w-[700px] sm:min-w-0">
              <thead className="bg-muted/50 text-xs uppercase border-b border-border">
                <tr>
                  <th className="px-6 py-3 font-medium">Name</th>
                  <th className="px-6 py-3 font-medium">Role</th>
                  <th className="px-6 py-3 font-medium">Status</th>
                  <th className="px-6 py-3 font-medium">Salary Type</th>
                  <th className="px-6 py-3 font-medium text-right">Base Salary</th>
                  <th className="px-6 py-3 font-medium text-right">Pending</th>
                  <th className="px-6 py-3 font-medium"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {loading ? (
                  <tr><td colSpan="7" className="px-6 py-8 text-center text-muted-foreground">Loading…</td></tr>
                ) : filtered.length===0 ? (
                  <tr><td colSpan="7" className="px-6 py-8 text-center text-muted-foreground">No employees</td></tr>
                ) : (
                  filtered.map(emp => (
                    <tr key={emp.id} className="hover:bg-muted/50 transition-colors">
                      <td className="px-6 py-4 font-medium">{emp.name}</td>
                      <td className="px-6 py-4 text-muted-foreground">{emp.role || '—'}</td>
                      <td className="px-6 py-4">{renderStatusBadge(emp.status)}</td>
                      <td className="px-6 py-4 text-muted-foreground">{emp.salary_type}</td>
                      <td className="px-6 py-4 text-right">₹{emp.base_salary?.toLocaleString('en-IN')||0}</td>
                      <td className="px-6 py-4 text-right text-orange-600 font-semibold">₹{emp.pending_salary?.toLocaleString('en-IN')||0}</td>
                      <td className="px-6 py-4 text-right">
                        <div className="flex justify-end gap-1">
                          <Button 
                            variant="ghost" 
                            size="icon" 
                            title="Remove employee" 
                            onClick={() => confirmDeleteEmployee(emp)}
                            className="text-danger hover:text-danger hover:bg-danger/10 transition-colors"
                          >
                            <Trash2 size={15} />
                          </Button>
                          <Link to={`/employees/${emp.id}`}>
                            <Button variant="ghost" size="icon" title="View employee">
                              <ChevronRight size={16} />
                            </Button>
                          </Link>
                        </div>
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
          <div className="space-y-2"><Label htmlFor="base_salary">Base Salary (₹)</Label><Input id="base_salary" type="number" required value={formData.base_salary} onChange={e=>setFormData({...formData, base_salary:e.target.value})} /></div>
          <div className="space-y-2"><Label htmlFor="joining_date">Joining Date</Label><Input id="joining_date" type="date" value={formData.joining_date} onChange={e=>setFormData({...formData, joining_date:e.target.value})} /></div>
          <div className="space-y-2"><Label htmlFor="notes">Notes</Label><Input id="notes" value={formData.notes} onChange={e=>setFormData({...formData, notes:e.target.value})} /></div>
          <div className="flex justify-end space-x-2"><Button type="button" variant="outline" onClick={()=>setIsModalOpen(false)}>Cancel</Button><Button type="submit" disabled={isSubmitting}>{isSubmitting ? 'Saving...' : 'Save'}</Button></div>
        </form>
      </Modal>

      {/* Delete Employee Confirmation Modal */}
      <Modal isOpen={isDeleteOpen} onClose={() => setIsDeleteOpen(false)} title="Remove Employee">
        <div className="space-y-4 pt-2">
          <p className="text-sm text-muted-foreground">
            Are you sure you want to remove employee <strong className="text-foreground">{employeeToDelete?.name}</strong>? This will hide the employee without deleting database history.
          </p>
          <div className="flex justify-end space-x-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setIsDeleteOpen(false)}>Cancel</Button>
            <Button type="button" variant="destructive" onClick={handleRemoveEmployee}>Remove Employee</Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
