import { useCallback, useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import {
  Building2,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Mail,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
  User,
  XCircle,
} from 'lucide-react';
import api from '../../lib/api';
import { Button } from '../../components/ui/Button';
import { Card, CardContent } from '../../components/ui/Card';
import { Input, Label } from '../../components/ui/Input';
import { Modal } from '../../components/ui/Modal';
import { useConfirm } from '../../components/ConfirmDialog';

const STATUS_TABS = [
  { key: 'PENDING', label: 'Pending' },
  { key: 'APPROVED', label: 'Approved' },
  { key: 'REJECTED', label: 'Rejected' },
  { key: 'ALL', label: 'All' },
];

function StatusBadge({ status }) {
  if (status === 'APPROVED') {
    return (
      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
        <CheckCircle2 className="h-3.5 w-3.5" /> Approved
      </span>
    );
  }
  if (status === 'REJECTED') {
    return (
      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-red-50 text-red-700 border border-red-200">
        <XCircle className="h-3.5 w-3.5" /> Rejected
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-amber-50 text-amber-800 border border-amber-200">
      <Clock className="h-3.5 w-3.5" /> Pending
    </span>
  );
}

function formatDateTime(value) {
  if (!value) return '—';
  try {
    return new Date(value).toLocaleString(undefined, {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return String(value);
  }
}

export default function CompanyRequests() {
  const confirm = useConfirm();
  const [activeStatus, setActiveStatus] = useState('PENDING');
  const [search, setSearch] = useState('');
  const [requests, setRequests] = useState([]);
  const [counts, setCounts] = useState({ PENDING: 0, APPROVED: 0, REJECTED: 0, ALL: 0 });
  const [loading, setLoading] = useState(true);
  const [actionId, setActionId] = useState(null);
  const [copiedId, setCopiedId] = useState(null);

  const [rejectTarget, setRejectTarget] = useState(null);
  const [rejectReason, setRejectReason] = useState('');

  const fetchRequests = useCallback(async (statusFilter = activeStatus, searchTerm = search) => {
    setLoading(true);
    try {
      const params = { status: statusFilter };
      if (searchTerm.trim()) {
        params.search = searchTerm.trim();
      }
      const resp = await api.get('/admin/company-requests', { params });
      setRequests(resp.data.requests || []);
      setCounts(resp.data.counts || { PENDING: 0, APPROVED: 0, REJECTED: 0, ALL: 0 });
    } catch (err) {
      console.error('Failed to load company requests:', err);
      toast.error(err.response?.data?.error || 'Failed to load company requests');
    } finally {
      setLoading(false);
    }
  }, [activeStatus, search]);

  useEffect(() => {
    const timer = setTimeout(() => {
      fetchRequests(activeStatus, search);
    }, 200);
    return () => clearTimeout(timer);
  }, [activeStatus, search, fetchRequests]);

  const handleApprove = async (reqItem) => {
    const ok = await confirm({
      title: 'Approve Company Request',
      message: `Allow "${reqItem.name}" (${reqItem.owner?.email || 'owner'}) to access FactoryLedger? An invite code will be generated and the owner will be able to sign in immediately.`,
      confirmLabel: 'Approve Company',
      variant: 'default',
    });
    if (!ok) return;

    setActionId(reqItem.id);
    try {
      await api.post(`/admin/company-requests/${reqItem.id}/approve`);
      toast.success(`Approved "${reqItem.name}"`);
      await fetchRequests();
    } catch (err) {
      toast.error(err.response?.data?.error || 'Failed to approve request');
    } finally {
      setActionId(null);
    }
  };

  const openRejectModal = (reqItem) => {
    setRejectTarget(reqItem);
    setRejectReason(reqItem.rejection_reason || '');
  };

  const handleConfirmReject = async (e) => {
    e.preventDefault();
    if (!rejectTarget) return;

    setActionId(rejectTarget.id);
    try {
      await api.post(`/admin/company-requests/${rejectTarget.id}/reject`, {
        reason: rejectReason.trim() || undefined,
      });
      toast.success(`Rejected "${rejectTarget.name}"`);
      setRejectTarget(null);
      setRejectReason('');
      await fetchRequests();
    } catch (err) {
      toast.error(err.response?.data?.error || 'Failed to reject request');
    } finally {
      setActionId(null);
    }
  };

  const handleDeleteRejected = async (reqItem) => {
    const ok = await confirm({
      title: 'Delete Rejected Request',
      message: `Permanently delete the rejected request for "${reqItem.name}"? This also removes the owner account so ${reqItem.owner?.email || 'the applicant'} can register again if needed.`,
      confirmLabel: 'Delete Permanently',
      variant: 'destructive',
    });
    if (!ok) return;

    setActionId(reqItem.id);
    try {
      await api.delete(`/admin/company-requests/${reqItem.id}`);
      toast.success(`Deleted rejected request "${reqItem.name}"`);
      await fetchRequests();
    } catch (err) {
      toast.error(err.response?.data?.error || 'Failed to delete request');
    } finally {
      setActionId(null);
    }
  };

  const copyInviteCode = (id, code) => {
    navigator.clipboard.writeText(code);
    setCopiedId(id);
    toast.success('Invite code copied');
    setTimeout(() => setCopiedId(null), 2000);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-6 w-6 text-primary" />
            <h1 className="text-2xl font-bold tracking-tight text-foreground">Company Approval Requests</h1>
          </div>
          <p className="text-sm text-muted-foreground mt-1">
            Review, approve, or decline requests from new users wanting to create a company on FactoryLedger.
          </p>
        </div>

        <Button
          variant="outline"
          onClick={() => fetchRequests()}
          disabled={loading}
          className="gap-2 self-start sm:self-auto"
        >
          <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </Button>
      </div>

      {/* Summary Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <Card className="p-4 border-amber-200/80 bg-amber-50/40">
          <p className="text-xs font-medium text-amber-800">Pending Review</p>
          <p className="text-2xl font-bold text-amber-900 mt-1">{counts.PENDING}</p>
        </Card>
        <Card className="p-4 border-emerald-200/80 bg-emerald-50/40">
          <p className="text-xs font-medium text-emerald-800">Approved Companies</p>
          <p className="text-2xl font-bold text-emerald-900 mt-1">{counts.APPROVED}</p>
        </Card>
        <Card className="p-4 border-red-200/80 bg-red-50/40">
          <p className="text-xs font-medium text-red-800">Rejected Requests</p>
          <p className="text-2xl font-bold text-red-900 mt-1">{counts.REJECTED}</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs font-medium text-muted-foreground">Total Companies</p>
          <p className="text-2xl font-bold text-foreground mt-1">{counts.ALL}</p>
        </Card>
      </div>

      {/* Filter Tabs + Search */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5 bg-muted/60 p-1 rounded-xl border border-border">
          {STATUS_TABS.map((tab) => {
            const isActive = activeStatus === tab.key;
            const badgeCount = counts[tab.key] ?? 0;
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => setActiveStatus(tab.key)}
                className={`inline-flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                  isActive
                    ? 'bg-card text-foreground shadow-sm border border-border/60'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                <span>{tab.label}</span>
                <span
                  className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold ${
                    tab.key === 'PENDING' && badgeCount > 0
                      ? 'bg-amber-500 text-white'
                      : 'bg-muted text-muted-foreground'
                  }`}
                >
                  {badgeCount}
                </span>
              </button>
            );
          })}
        </div>

        <div className="relative w-full md:w-72">
          <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input
            placeholder="Search company, owner, email..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-9"
          />
        </div>
      </div>

      {/* Requests List */}
      {loading ? (
        <Card className="p-12 text-center text-sm text-muted-foreground">
          Loading company requests...
        </Card>
      ) : requests.length === 0 ? (
        <Card className="p-12 text-center space-y-2">
          <Building2 className="h-10 w-10 text-muted-foreground/50 mx-auto" />
          <p className="font-semibold text-foreground">No {activeStatus !== 'ALL' ? activeStatus.toLowerCase() : ''} requests found</p>
          <p className="text-xs text-muted-foreground">
            {activeStatus === 'PENDING'
              ? 'You are all caught up! New company registration requests will appear here.'
              : 'Try switching tabs or clearing your search filter.'}
          </p>
        </Card>
      ) : (
        <div className="space-y-3">
          {requests.map((item) => {
            const busy = actionId === item.id;
            return (
              <Card key={item.id} className="overflow-hidden">
                <CardContent className="p-5">
                  <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                    <div className="space-y-2 min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2.5">
                        <div className="flex items-center gap-2 min-w-0">
                          <Building2 className="h-4 w-4 text-primary shrink-0" />
                          <h3 className="text-base font-bold text-foreground truncate">{item.name}</h3>
                        </div>
                        <StatusBadge status={item.approval_status} />
                      </div>

                      <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 text-xs text-muted-foreground">
                        {item.owner && (
                          <>
                            <span className="inline-flex items-center gap-1.5">
                              <User className="h-3.5 w-3.5" />
                              <span className="font-medium text-foreground">{item.owner.name}</span>
                            </span>
                            <span className="inline-flex items-center gap-1.5">
                              <Mail className="h-3.5 w-3.5" />
                              <span>{item.owner.email}</span>
                            </span>
                          </>
                        )}
                        <span className="inline-flex items-center gap-1.5">
                          <Clock className="h-3.5 w-3.5" />
                          <span>Requested: {formatDateTime(item.created_at)}</span>
                        </span>
                        {item.reviewed_at && (
                          <span>Reviewed: {formatDateTime(item.reviewed_at)}</span>
                        )}
                      </div>

                      {item.approval_status === 'APPROVED' && item.invite_code && (
                        <div className="flex items-center gap-2 pt-1">
                          <span className="text-xs text-muted-foreground">Invite Code:</span>
                          <code className="px-2 py-0.5 rounded bg-muted font-mono text-xs font-semibold text-foreground">
                            {item.invite_code}
                          </code>
                          <button
                            type="button"
                            onClick={() => copyInviteCode(item.id, item.invite_code)}
                            className="p-1 rounded hover:bg-muted text-muted-foreground hover:text-foreground"
                            title="Copy invite code"
                          >
                            {copiedId === item.id ? (
                              <Check className="h-3.5 w-3.5 text-emerald-600" />
                            ) : (
                              <Copy className="h-3.5 w-3.5" />
                            )}
                          </button>
                        </div>
                      )}

                      {item.approval_status === 'REJECTED' && item.rejection_reason && (
                        <div className="mt-2 p-2.5 rounded-lg bg-red-50/70 border border-red-200/70 text-xs text-red-800">
                          <span className="font-semibold">Rejection reason: </span>
                          {item.rejection_reason}
                        </div>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {item.approval_status === 'PENDING' && (
                        <>
                          <Button
                            size="sm"
                            disabled={busy}
                            onClick={() => handleApprove(item)}
                            className="bg-emerald-600 hover:bg-emerald-700 text-white gap-1.5"
                          >
                            <Check className="h-4 w-4" />
                            Approve
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={busy}
                            onClick={() => openRejectModal(item)}
                            className="text-red-600 border-red-200 hover:bg-red-50 hover:text-red-700 gap-1.5"
                          >
                            <XCircle className="h-4 w-4" />
                            Decline
                          </Button>
                        </>
                      )}

                      {item.approval_status === 'REJECTED' && (
                        <>
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={busy}
                            onClick={() => handleApprove(item)}
                            className="text-emerald-700 border-emerald-200 hover:bg-emerald-50 gap-1.5"
                          >
                            <Check className="h-4 w-4" />
                            Approve Anyway
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            disabled={busy}
                            onClick={() => handleDeleteRejected(item)}
                            className="text-red-600 hover:bg-red-50 hover:text-red-700 gap-1.5"
                          >
                            <Trash2 className="h-4 w-4" />
                            Delete
                          </Button>
                        </>
                      )}

                      {item.approval_status === 'APPROVED' && (
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={busy}
                          onClick={() => openRejectModal(item)}
                          className="text-red-600 border-red-200 hover:bg-red-50 hover:text-red-700 gap-1.5"
                        >
                          <XCircle className="h-4 w-4" />
                          Revoke Access
                        </Button>
                      )}
                    </div>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      {/* Reject / Decline Modal */}
      <Modal
        isOpen={Boolean(rejectTarget)}
        onClose={() => {
          setRejectTarget(null);
          setRejectReason('');
        }}
        title={rejectTarget?.approval_status === 'APPROVED' ? 'Revoke Company Access' : 'Decline Company Request'}
      >
        <form onSubmit={handleConfirmReject} className="space-y-4">
          <p className="text-sm text-muted-foreground">
            {rejectTarget?.approval_status === 'APPROVED'
              ? `Revoking access for "${rejectTarget?.name}" will block its users from signing in or using the dashboard.`
              : `Declining "${rejectTarget?.name}" will inform ${rejectTarget?.owner?.email || 'the applicant'} that their request to create a company was rejected.`}
          </p>

          <div className="space-y-2">
            <Label htmlFor="rejectReason" className="text-xs font-semibold">
              Reason (optional — shown to the applicant)
            </Label>
            <textarea
              id="rejectReason"
              rows={3}
              maxLength={500}
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              placeholder="e.g. Unable to verify business details. Please contact admin."
              className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/20"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setRejectTarget(null);
                setRejectReason('');
              }}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              variant="destructive"
              disabled={actionId === rejectTarget?.id}
            >
              {rejectTarget?.approval_status === 'APPROVED' ? 'Confirm Revoke' : 'Decline Request'}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
