import {
  ArrowDownLeft,
  ArrowUpRight,
  BarChart3,
  ChevronRight,
  Plus,
  Search,
  Trash2,
  UserCheck,
  Users,
  Wallet
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useConfirm } from '../../components/ConfirmDialog';
import PartyCombobox from '../../components/PartyCombobox';
import SummaryCard from '../../components/SummaryCard';
import { Button } from '../../components/ui/Button';
import { Card, CardContent, CardHeader } from '../../components/ui/Card';
import { Input, Label } from '../../components/ui/Input';
import { Modal } from '../../components/ui/Modal';
import api from '../../lib/api';
import { isValidSignedDecimalInput, round2 } from '../../utils/amount';
import { formatDate } from '../../utils/date';

function formatSignedINR(value) {
  const num = round2(value || 0);
  const abs = Math.abs(num).toLocaleString('en-IN', { maximumFractionDigits: 2 });
  if (num < 0) return `-₹${abs}`;
  return `₹${abs}`;
}

function BalanceCell({ value }) {
  const num = round2(value || 0);
  if (num > 0) {
    return (
      <div className="text-right">
        <div className="font-semibold text-emerald-700">{formatSignedINR(num)}</div>
        <div className="text-[11px] text-slate-500">With employee</div>
      </div>
    );
  }
  if (num < 0) {
    return (
      <div className="text-right">
        <div className="font-semibold text-red-700">{formatSignedINR(num)}</div>
        <div className="text-[11px] text-slate-500">Payable</div>
      </div>
    );
  }
  return (
    <div className="text-right">
      <div className="font-semibold text-muted-foreground">₹0</div>
      <div className="text-[11px] text-muted-foreground">Settled</div>
    </div>
  );
}

function StatusBadge({ status }) {
  const s = (status || 'ACTIVE').toUpperCase();
  if (s === 'ACTIVE') {
    return (
      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200">
        <span aria-hidden="true" className="w-1.5 h-1.5 rounded-full bg-emerald-500" /> Active
      </span>
    );
  }
  if (s === 'ON_LEAVE') {
    return (
      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-amber-50 text-amber-800 border border-amber-200">
        <span aria-hidden="true" className="w-1.5 h-1.5 rounded-full bg-amber-500" /> On Leave
      </span>
    );
  }
  if (s === 'TERMINATED') {
    return (
      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-red-50 text-red-800 border border-red-200">
        <span aria-hidden="true" className="w-1.5 h-1.5 rounded-full bg-red-500" /> Terminated
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-slate-100 text-slate-700 border border-slate-200">
      <span aria-hidden="true" className="w-1.5 h-1.5 rounded-full bg-slate-400" /> Closed
    </span>
  );
}

const INITIAL_ACCOUNT_FORM = {
  employee_id: '',
  employee_search: '',
  name: '',
  phone: '',
  status: '',
  opening_balance: '0',
  notes: ''
};

export default function AccountsList() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const confirm = useConfirm();
  const role = localStorage.getItem('role');
  const isOwner = role === 'OWNER';

  const [activeTab, setActiveTab] = useState('accounts'); // 'accounts' | 'analytics'

  // Accounts directory state
  const [accounts, setAccounts] = useState([]);
  const [summary, setSummary] = useState({
    totalAccounts: 0,
    activeAccounts: 0,
    closedAccounts: 0,
    totalOpening: 0,
    totalCredit: 0,
    totalDebit: 0,
    netBalance: 0
  });
  const [employees, setEmployees] = useState([]);
  const [loadingEmployees, setLoadingEmployees] = useState(false);
  const employeesRef = useRef([]);
  const employeesLoadedRef = useRef(false);
  const employeesRequestRef = useRef(null);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');

  // Create Account modal state
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [accountForm, setAccountForm] = useState(INITIAL_ACCOUNT_FORM);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const ensureEmployees = useCallback(async () => {
    if (employeesLoadedRef.current) {
      return employeesRef.current;
    }
    if (employeesRequestRef.current) {
      return employeesRequestRef.current;
    }
    setLoadingEmployees(true);
    const req = api
      .get('/accounts/meta?only=employees')
      .then((resp) => {
        const list = resp.data?.employees || [];
        employeesRef.current = list;
        setEmployees(list);
        employeesLoadedRef.current = true;
        return list;
      })
      .catch((err) => {
        console.error('fetch employees for account modal', err);
        return [];
      })
      .finally(() => {
        setLoadingEmployees(false);
        employeesRequestRef.current = null;
      });
    employeesRequestRef.current = req;
    return req;
  }, []);

  const fetchAccounts = useCallback(async () => {
    try {
      const resp = await api.get('/accounts');
      setAccounts(resp.data.accounts || []);
      setSummary(resp.data.summary || {});
    } catch (e) {
      console.error('fetch accounts', e);
      toast.error(e.response?.data?.error || 'Failed to load accounts');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchAccounts();
  }, [fetchAccounts]);

  // Support deep link from EmployeeDetail (?createForEmployee=<id>)
  useEffect(() => {
    const empId = searchParams.get('createForEmployee');
    if (!empId || loading) return;

    const existing = accounts.find((a) => a.employee_id === empId);
    if (existing) {
      navigate(`/accounts/${existing.id}`, { replace: true });
      return;
    }

    let cancelled = false;
    ensureEmployees().then((list) => {
      if (cancelled) return;
      const emp = list.find((e) => e.id === empId);
      if (emp) {
        setAccountForm({
          employee_id: emp.id,
          employee_search: emp.name || '',
          name: emp.name || '',
          phone: emp.phone || '',
          status: (emp.status || 'ACTIVE').toUpperCase(),
          opening_balance: '0',
          notes: ''
        });
        setIsModalOpen(true);
        setSearchParams({}, { replace: true });
      }
    });

    return () => {
      cancelled = true;
    };
  }, [searchParams, loading, accounts, ensureEmployees, navigate, setSearchParams]);

  // Available employees not yet linked to an account
  const employeeComboboxItems = useMemo(() => {
    const linkedIds = new Set(
      accounts
        .filter((a) => a.employee_id)
        .map((a) => a.employee_id)
    );
    return employees
      .filter((emp) => !linkedIds.has(emp.id))
      .map((emp) => ({
        id: emp.id,
        name: emp.name,
        company_name: [emp.role, emp.status === 'TERMINATED' ? 'Terminated' : emp.status === 'ON_LEAVE' ? 'On Leave' : 'Active']
          .filter(Boolean)
          .join(' · '),
        phone: emp.phone || '',
        status: (emp.status || 'ACTIVE').toUpperCase()
      }));
  }, [employees, accounts]);

  const openCreateModal = () => {
    setAccountForm(INITIAL_ACCOUNT_FORM);
    setIsModalOpen(true);
    ensureEmployees();
  };

  const handleSaveAccount = async (e) => {
    e.preventDefault();
    if (isSubmitting) return;
    if (!accountForm.employee_id) {
      toast.error('Please select an employee');
      return;
    }
    if (accountForm.opening_balance === '-') {
      toast.error('Enter a valid opening balance');
      return;
    }
    setIsSubmitting(true);
    try {
      const payload = {
        employee_id: accountForm.employee_id,
        phone: accountForm.phone.trim() || null,
        opening_balance: accountForm.opening_balance === '' ? 0 : accountForm.opening_balance,
        notes: accountForm.notes.trim() || null
      };

      await api.post('/accounts', payload);
      toast.success('Account created');
      setIsModalOpen(false);
      setAccountForm(INITIAL_ACCOUNT_FORM);
      fetchAccounts();
    } catch (err) {
      console.error('create account', err);
      toast.error(err.response?.data?.error || 'Failed to create account');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDeleteAccount = async (acc, e) => {
    e?.stopPropagation();
    const confirmed = await confirm({
      title: 'Delete Employee Account',
      message: `Delete "${acc.name}" and all ${acc.entry_count || 0} entries in this passbook? This does not affect your main company ledger or payroll.`,
      confirmLabel: 'Delete Account'
    });
    if (!confirmed) return;
    try {
      await api.delete(`/accounts/${acc.id}`);
      toast.success('Account removed');
      fetchAccounts();
    } catch (err) {
      console.error('delete account', err);
      toast.error(err.response?.data?.error || 'Failed to delete account');
    }
  };

  const filteredAccounts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return accounts.filter((acc) => {
      const matchesStatus = statusFilter === 'ALL' || (acc.status || 'ACTIVE') === statusFilter;
      const matchesSearch =
        !q ||
        acc.name?.toLowerCase().includes(q) ||
        acc.phone?.toLowerCase().includes(q) ||
        acc.notes?.toLowerCase().includes(q) ||
        acc.employee?.role?.toLowerCase().includes(q);
      return matchesStatus && matchesSearch;
    });
  }, [accounts, search, statusFilter]);

  return (
    <div className="space-y-6 animate-fade-in">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Accounts</h1>
          <p className="text-sm text-muted-foreground">
            Employee expense sheets &amp; passbooks — kept separate from company ledger and payroll
          </p>
        </div>
        <Button onClick={openCreateModal}>
          <Plus size={16} className="mr-2" />
          New Account
        </Button>
      </div>

      {/* Main View Tabs */}
      <div className="inline-flex rounded-lg border border-border bg-muted/40 p-1">
        <button
          type="button"
          onClick={() => setActiveTab('accounts')}
          className={`inline-flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-md transition-all ${
            activeTab === 'accounts'
              ? 'bg-card text-foreground shadow-sm'
              : 'text-muted-foreground hover:text-foreground'
          }`}
        >
          <Wallet size={16} />
          Employee Accounts ({summary.totalAccounts || 0})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('analytics')}
          className={`inline-flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-md transition-all ${
            activeTab === 'analytics'
              ? 'bg-card text-foreground shadow-sm'
              : 'text-muted-foreground hover:text-foreground'
          }`}
        >
          <BarChart3 size={16} />
          Analytics &amp; Search
        </button>
      </div>

      {activeTab === 'accounts' ? (
        <>
          {/* Summary Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <SummaryCard
              title={`Accounts (${summary.activeAccounts || 0} active · ${summary.closedAccounts || 0} closed)`}
              value={summary.totalAccounts || 0}
              icon={Users}
            />
            <SummaryCard
              title="Total Credit (Given)"
              value={formatSignedINR(summary.totalCredit || 0)}
              icon={ArrowDownLeft}
            />
            <SummaryCard
              title="Total Debit (Spent)"
              value={formatSignedINR(summary.totalDebit || 0)}
              icon={ArrowUpRight}
            />
            <SummaryCard
              title="Net Balance"
              value={formatSignedINR(summary.netBalance || 0)}
              icon={Wallet}
            />
          </div>

          {/* Directory Card */}
          <Card>
            <CardHeader className="pb-3">
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 w-full max-w-xl">
                <div className="relative flex-1">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                  <Input
                    type="search"
                    placeholder="Search account by name, phone, or notes..."
                    className="pl-9"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                  />
                </div>
                <select
                  aria-label="Filter accounts by status"
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value)}
                  className="h-10 rounded-lg border border-input bg-background px-3 text-sm text-foreground focus:outline-none focus:ring-1 focus:ring-primary cursor-pointer"
                >
                  <option value="ALL">All Statuses</option>
                  <option value="ACTIVE">Active</option>
                  <option value="ON_LEAVE">On Leave</option>
                  <option value="TERMINATED">Terminated</option>
                  <option value="CLOSED">Closed</option>
                </select>
              </div>
            </CardHeader>
            <CardContent>
              <div className="overflow-x-auto rounded-md border border-border w-full">
                <table className="w-full text-sm text-left min-w-[740px]">
                  <thead className="bg-muted/50 text-xs uppercase border-b border-border">
                    <tr>
                      <th className="px-5 py-3 font-medium">Account</th>
                      <th className="px-5 py-3 font-medium">Status</th>
                      <th className="px-5 py-3 font-medium">Entries</th>
                      <th className="px-5 py-3 font-medium text-right">Credit (₹)</th>
                      <th className="px-5 py-3 font-medium text-right">Debit (₹)</th>
                      <th className="px-5 py-3 font-medium text-right">Balance (₹)</th>
                      <th className="px-5 py-3 font-medium text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {loading ? (
                      <tr>
                        <td colSpan="7" className="px-5 py-10 text-center text-muted-foreground">
                          Loading accounts…
                        </td>
                      </tr>
                    ) : filteredAccounts.length === 0 ? (
                      <tr>
                        <td colSpan="7" className="px-5 py-10 text-center text-muted-foreground">
                          {accounts.length === 0
                            ? 'No employee accounts yet. Click "New Account" to create one.'
                            : 'No accounts match your filter.'}
                        </td>
                      </tr>
                    ) : (
                      filteredAccounts.map((acc) => (
                        <tr
                          key={acc.id}
                          onClick={() => navigate(`/accounts/${acc.id}`)}
                          className="hover:bg-muted/50 transition-colors cursor-pointer"
                        >
                          <td className="px-5 py-4">
                            <div className="flex items-center gap-2">
                              <span className="font-semibold text-foreground">{acc.name}</span>
                              {acc.employee_id && (
                                <span
                                  title="Linked to Employee directory"
                                  className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-medium bg-primary/10 text-primary"
                                >
                                  <UserCheck size={11} /> Linked
                                </span>
                              )}
                            </div>
                            {(acc.phone || acc.notes) && (
                              <p className="text-xs text-muted-foreground mt-0.5 truncate max-w-xs">
                                {[acc.phone, acc.notes].filter(Boolean).join(' · ')}
                              </p>
                            )}
                          </td>
                          <td className="px-5 py-4">
                            <StatusBadge status={acc.status} />
                          </td>
                          <td className="px-5 py-4">
                            <div className="font-medium">{acc.entry_count || 0}</div>
                            <div className="text-xs text-muted-foreground">
                              {acc.last_entry_date ? `Last: ${formatDate(acc.last_entry_date)}` : 'No entries'}
                            </div>
                          </td>
                          <td className="px-5 py-4 text-right font-semibold text-emerald-700">
                            {formatSignedINR(acc.total_credit)}
                          </td>
                          <td className="px-5 py-4 text-right font-semibold text-red-700">
                            {formatSignedINR(acc.total_debit)}
                          </td>
                          <td className="px-5 py-4">
                            <BalanceCell value={acc.current_balance} />
                          </td>
                          <td className="px-5 py-4 text-right" onClick={(e) => e.stopPropagation()}>
                            <div className="flex items-center justify-end gap-1">
                              {isOwner && (
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  className="text-red-500 hover:text-red-700 hover:bg-red-50"
                                  onClick={(e) => handleDeleteAccount(acc, e)}
                                  title="Delete Account"
                                >
                                  <Trash2 size={16} />
                                </Button>
                              )}
                              <Button
                                variant="ghost"
                                size="icon"
                                onClick={() => navigate(`/accounts/${acc.id}`)}
                                title="Open Passbook"
                              >
                                <ChevronRight size={16} />
                              </Button>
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
        </>
      ) : (
        <Card>
          <CardContent className="py-16 text-center text-muted-foreground font-medium">
            In development
          </CardContent>
        </Card>
      )}

      {/* Create Account Modal */}
      <Modal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        title="New Employee Account"
      >
        <form onSubmit={handleSaveAccount} className="space-y-4 pt-2">
          <div className="space-y-1.5">
            <Label htmlFor="select_employee">Employee *</Label>
            <PartyCombobox
              id="select_employee"
              items={employeeComboboxItems}
              selectedId={accountForm.employee_id}
              inputValue={accountForm.employee_search}
              onInputChange={(val) =>
                setAccountForm((prev) => ({
                  ...prev,
                  employee_search: val,
                  employee_id: '',
                  name: '',
                  status: ''
                }))
              }
              onSelect={(item) => {
                setAccountForm((prev) => ({
                  ...prev,
                  employee_id: item.id,
                  employee_search: item.name,
                  name: item.name,
                  phone: item.phone || prev.phone || '',
                  status: item.status || 'ACTIVE'
                }));
              }}
              placeholder={
                loadingEmployees && employees.length === 0
                  ? 'Loading employees…'
                  : 'Select an employee by name...'
              }
              entityLabel="employee"
              required
              allowCustomText={false}
              allowCreate={false}
            />
            {!loadingEmployees && employeeComboboxItems.length === 0 && (
              <p className="text-xs text-muted-foreground">
                All employees in your directory already have an account.
              </p>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <Label htmlFor="account_name">Account Name</Label>
              <Input
                id="account_name"
                readOnly
                value={accountForm.name}
                placeholder="Filled from selected employee"
                className="bg-muted/50 text-foreground cursor-default"
              />
            </div>
            <div className="space-y-1.5">
              <Label>Current Status</Label>
              <div className="h-10 rounded-lg border border-input bg-muted/50 px-3 flex items-center">
                {accountForm.employee_id ? (
                  <StatusBadge status={accountForm.status} />
                ) : (
                  <span className="text-sm text-muted-foreground">Select an employee</span>
                )}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <Label htmlFor="account_phone">Phone (Optional)</Label>
              <Input
                id="account_phone"
                placeholder="9876543210"
                value={accountForm.phone}
                onChange={(e) => setAccountForm({ ...accountForm, phone: e.target.value })}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="account_opening">Opening Balance (₹)</Label>
              <Input
                id="account_opening"
                type="text"
                inputMode="decimal"
                placeholder="0"
                value={accountForm.opening_balance}
                onChange={(e) =>
                  isValidSignedDecimalInput(e.target.value) &&
                  setAccountForm({ ...accountForm, opening_balance: e.target.value })
                }
              />
            </div>
          </div>
          <p className="text-xs text-muted-foreground -mt-2">
            Opening balance: Positive (+) = money already with employee; Negative (−) = amount payable to employee.
          </p>

          <div className="space-y-1.5">
            <Label htmlFor="account_notes">Notes (Optional)</Label>
            <Input
              id="account_notes"
              placeholder="e.g., Site supervisor 2018–2023"
              value={accountForm.notes}
              onChange={(e) => setAccountForm({ ...accountForm, notes: e.target.value })}
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setIsModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={isSubmitting || !accountForm.employee_id}>
              {isSubmitting ? 'Creating...' : 'Create Account'}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
