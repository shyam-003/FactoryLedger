import { useCallback, useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import {
  ArrowRight,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Clock,
  History,
  RefreshCw,
  Search,
  Shield,
  User,
} from 'lucide-react';
import api from '../../lib/api';
import { Button } from '../../components/ui/Button';
import { Card, CardContent } from '../../components/ui/Card';
import { Input } from '../../components/ui/Input';

const ENTITY_OPTIONS = [
  { value: 'ALL', label: 'All Modules' },
  { value: 'SALE', label: 'Sales' },
  { value: 'PAYMENT', label: 'Client Payments' },
  { value: 'PURCHASE', label: 'Purchases' },
  { value: 'VENDOR_PAYMENT', label: 'Vendor Payments' },
  { value: 'EXPENSE', label: 'Expenses' },
  { value: 'BANK_BOOK', label: 'Bank Book' },
  { value: 'CLIENT', label: 'Clients' },
  { value: 'VENDOR', label: 'Vendors' },
  { value: 'EMPLOYEE', label: 'Employees' },
  { value: 'COMPANY', label: 'Company' },
];

const ACTION_OPTIONS = [
  { value: 'ALL', label: 'All Actions' },
  { value: 'CREATE', label: 'Created' },
  { value: 'UPDATE', label: 'Updated' },
  { value: 'DELETE', label: 'Deleted' },
  { value: 'PAYMENT', label: 'Payment' },
  { value: 'REFUND', label: 'Refund' },
];

const DATE_OPTIONS = [
  { value: 'all', label: 'All Time' },
  { value: 'today', label: 'Today' },
  { value: 'week', label: 'This Week' },
  { value: 'month', label: 'This Month' },
  { value: 'quarter', label: 'This Quarter' },
];

const ENTITY_LABELS = Object.fromEntries(ENTITY_OPTIONS.map((o) => [o.value, o.label]));

function ActionBadge({ action }) {
  const styles = {
    CREATE: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    UPDATE: 'bg-blue-50 text-blue-700 border-blue-200',
    DELETE: 'bg-red-50 text-red-700 border-red-200',
    PAYMENT: 'bg-teal-50 text-teal-700 border-teal-200',
    REFUND: 'bg-amber-50 text-amber-800 border-amber-200',
  };
  return (
    <span
      className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wide border ${
        styles[action] || 'bg-muted text-foreground border-border'
      }`}
    >
      {action}
    </span>
  );
}

function formatDateTime(value) {
  if (!value) return '—';
  try {
    return new Date(value).toLocaleString('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return String(value);
  }
}

function formatDiffVal(val) {
  if (val === null || val === undefined || val === '') return '—';
  if (typeof val === 'number') {
    return val.toLocaleString('en-IN', { maximumFractionDigits: 2 });
  }
  return String(val);
}

export default function ActivityLog() {
  const [logs, setLogs] = useState([]);
  const [users, setUsers] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, limit: 25, total: 0, totalPages: 1 });
  const [loading, setLoading] = useState(true);

  const [search, setSearch] = useState('');
  const [userId, setUserId] = useState('ALL');
  const [entityType, setEntityType] = useState('ALL');
  const [action, setAction] = useState('ALL');
  const [filterType, setFilterType] = useState('all');
  const [page, setPage] = useState(1);
  const [expandedIds, setExpandedIds] = useState(() => new Set());

  const fetchLogs = useCallback(async () => {
    setLoading(true);
    try {
      const params = {
        page,
        limit: 25,
        filterType,
      };
      if (userId !== 'ALL') params.userId = userId;
      if (entityType !== 'ALL') params.entityType = entityType;
      if (action !== 'ALL') params.action = action;
      if (search.trim()) params.search = search.trim();

      const resp = await api.get('/audit-logs', { params });
      setLogs(resp.data.logs || []);
      setPagination(resp.data.pagination || { page: 1, limit: 25, total: 0, totalPages: 1 });
      if (Array.isArray(resp.data.users)) {
        setUsers(resp.data.users);
      }
    } catch (err) {
      console.error('Failed to fetch activity logs:', err);
      toast.error(err.response?.data?.error || 'Failed to load activity log');
    } finally {
      setLoading(false);
    }
  }, [page, filterType, userId, entityType, action, search]);

  useEffect(() => {
    const timer = setTimeout(() => {
      fetchLogs();
    }, 200);
    return () => clearTimeout(timer);
  }, [fetchLogs]);

  const toggleExpanded = (id) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const resetFilters = () => {
    setSearch('');
    setUserId('ALL');
    setEntityType('ALL');
    setAction('ALL');
    setFilterType('all');
    setPage(1);
  };

  const hasActiveFilters =
    search.trim() !== '' || userId !== 'ALL' || entityType !== 'ALL' || action !== 'ALL' || filterType !== 'all';

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <History className="h-6 w-6 text-primary" />
            <h1 className="text-2xl font-bold tracking-tight text-foreground">Activity Log</h1>
            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-primary/10 text-primary border border-primary/20">
              <Shield className="h-3 w-3" /> Owner Only · Immutable
            </span>
          </div>
          <p className="text-sm text-muted-foreground mt-1">
            Track every create, edit, payment, refund, and delete across Sales, Purchases, Payments, Expenses, Bank Book, Parties, Employees, and Company Settings.
          </p>
        </div>

        <Button
          variant="outline"
          onClick={fetchLogs}
          disabled={loading}
          className="gap-2 self-start sm:self-auto"
        >
          <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </Button>
      </div>

      {/* Filters */}
      <Card className="p-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          <div className="relative sm:col-span-2 lg:col-span-1">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input
              placeholder="Search summary, user..."
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              className="pl-9 h-9 text-xs"
            />
          </div>

          <select
            value={userId}
            onChange={(e) => {
              setUserId(e.target.value);
              setPage(1);
            }}
            className="h-9 px-3 rounded-lg border border-border bg-background text-xs font-medium text-foreground focus:outline-none focus:ring-2 focus:ring-primary/20"
          >
            <option value="ALL">All Users</option>
            {users.map((u) => (
              <option key={u.id} value={u.id}>
                {u.name} ({u.role})
              </option>
            ))}
          </select>

          <select
            value={entityType}
            onChange={(e) => {
              setEntityType(e.target.value);
              setPage(1);
            }}
            className="h-9 px-3 rounded-lg border border-border bg-background text-xs font-medium text-foreground focus:outline-none focus:ring-2 focus:ring-primary/20"
          >
            {ENTITY_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>

          <select
            value={action}
            onChange={(e) => {
              setAction(e.target.value);
              setPage(1);
            }}
            className="h-9 px-3 rounded-lg border border-border bg-background text-xs font-medium text-foreground focus:outline-none focus:ring-2 focus:ring-primary/20"
          >
            {ACTION_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>

          <select
            value={filterType}
            onChange={(e) => {
              setFilterType(e.target.value);
              setPage(1);
            }}
            className="h-9 px-3 rounded-lg border border-border bg-background text-xs font-medium text-foreground focus:outline-none focus:ring-2 focus:ring-primary/20"
          >
            {DATE_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>

        {hasActiveFilters && (
          <div className="mt-3 flex items-center justify-between text-xs text-muted-foreground pt-2 border-t border-border">
            <span>Showing {pagination.total} matching event{pagination.total === 1 ? '' : 's'}</span>
            <button
              type="button"
              onClick={resetFilters}
              className="text-primary font-semibold hover:underline"
            >
              Clear filters
            </button>
          </div>
        )}
      </Card>

      {/* Activity Feed */}
      {loading && logs.length === 0 ? (
        <Card className="p-12 text-center text-sm text-muted-foreground">
          Loading activity log...
        </Card>
      ) : logs.length === 0 ? (
        <Card className="p-12 text-center space-y-2">
          <History className="h-10 w-10 text-muted-foreground/50 mx-auto" />
          <p className="font-semibold text-foreground">No activity recorded yet</p>
          <p className="text-xs text-muted-foreground">
            {hasActiveFilters
              ? 'Try widening or clearing your filters.'
              : 'Changes across your company modules will appear here automatically.'}
          </p>
        </Card>
      ) : (
        <Card>
          <CardContent className="p-0 divide-y divide-border">
            {logs.map((log) => {
              const changeEntries =
                log.changes && typeof log.changes === 'object' ? Object.entries(log.changes) : [];
              const hasChanges = changeEntries.length > 0;
              const isExpanded = expandedIds.has(log.id);

              return (
                <div key={log.id} className="p-4 hover:bg-muted/20 transition-colors">
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                    <div className="space-y-1.5 min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <ActionBadge action={log.action} />
                        <span className="px-2 py-0.5 rounded-md bg-muted text-muted-foreground text-[10px] font-semibold">
                          {ENTITY_LABELS[log.entity_type] || log.entity_type}
                        </span>
                        <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                          <User className="h-3 w-3" />
                          <span className="font-semibold text-foreground">{log.user_name}</span>
                          <span className="text-[10px] uppercase">({log.user_role})</span>
                        </span>
                      </div>

                      <p className="text-sm font-medium text-foreground leading-snug">{log.summary}</p>

                      {hasChanges && (
                        <div className="pt-1">
                          <button
                            type="button"
                            onClick={() => toggleExpanded(log.id)}
                            className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline"
                          >
                            {isExpanded ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                            {isExpanded ? 'Hide' : 'View'} {changeEntries.length} changed field{changeEntries.length === 1 ? '' : 's'}
                          </button>

                          {isExpanded && (
                            <div className="mt-2 rounded-lg border border-border bg-muted/30 overflow-hidden">
                              <table className="w-full text-xs">
                                <thead>
                                  <tr className="border-b border-border bg-muted/50 text-muted-foreground">
                                    <th className="text-left py-1.5 px-3 font-semibold">Field</th>
                                    <th className="text-left py-1.5 px-3 font-semibold">Before</th>
                                    <th className="w-6" />
                                    <th className="text-left py-1.5 px-3 font-semibold">After</th>
                                  </tr>
                                </thead>
                                <tbody className="divide-y divide-border/60">
                                  {changeEntries.map(([key, change]) => (
                                    <tr key={key}>
                                      <td className="py-1.5 px-3 font-semibold text-foreground">
                                        {change?.label || key}
                                      </td>
                                      <td className="py-1.5 px-3 font-mono text-red-700 bg-red-50/40">
                                        {formatDiffVal(change?.from)}
                                      </td>
                                      <td className="py-1.5 px-1 text-center text-muted-foreground">
                                        <ArrowRight className="h-3 w-3 mx-auto" />
                                      </td>
                                      <td className="py-1.5 px-3 font-mono text-emerald-700 bg-emerald-50/40 font-semibold">
                                        {formatDiffVal(change?.to)}
                                      </td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                          )}
                        </div>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5 text-xs text-muted-foreground whitespace-nowrap shrink-0">
                      <Clock className="h-3.5 w-3.5" />
                      <span>{formatDateTime(log.created_at)}</span>
                    </div>
                  </div>
                </div>
              );
            })}
          </CardContent>
        </Card>
      )}

      {/* Pagination */}
      {pagination.totalPages > 1 && (
        <div className="flex items-center justify-between text-xs text-muted-foreground">
          <span>
            Page <strong className="text-foreground">{pagination.page}</strong> of{' '}
            <strong className="text-foreground">{pagination.totalPages}</strong> ({pagination.total} total events)
          </span>
          <div className="flex items-center gap-2">
            <Button
              size="sm"
              variant="outline"
              disabled={pagination.page <= 1 || loading}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="gap-1"
            >
              <ChevronLeft className="h-3.5 w-3.5" /> Prev
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={pagination.page >= pagination.totalPages || loading}
              onClick={() => setPage((p) => Math.min(pagination.totalPages, p + 1))}
              className="gap-1"
            >
              Next <ChevronRight className="h-3.5 w-3.5" />
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
