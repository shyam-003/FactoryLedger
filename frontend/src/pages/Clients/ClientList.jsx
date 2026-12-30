import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Card, CardContent, CardHeader } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { Input, Label } from '../../components/ui/Input';
import { Modal } from '../../components/ui/Modal';
import Pagination from '../../components/Pagination';
import { Plus, Search, ChevronRight, Printer, Loader2 } from 'lucide-react';
import toast from 'react-hot-toast';
import api from '../../lib/api';
import {
  BALANCE_FILTERS,
  SORT_OPTIONS,
} from '../../utils/partyReport';
import PrintPartyReportDialog from '../../components/PrintPartyReportDialog';

const DEFAULT_PAGE_SIZE = 30;

export default function ClientList() {
  const [clients, setClients] = useState([]);
  const [counts, setCounts] = useState({ all: 0, pending: 0, advance: 0, settled: 0 });
  const [totals, setTotals] = useState({ work: 0, pending: 0 });
  const [pagination, setPagination] = useState({
    page: 1,
    pageSize: DEFAULT_PAGE_SIZE,
    totalCount: 0,
    totalPages: 1,
    hasPrevPage: false,
    hasNextPage: false
  });
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [fetchingPage, setFetchingPage] = useState(false);
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const prevDebouncedSearchRef = useRef('');
  const requestIdRef = useRef(0);
  const [balanceFilter, setBalanceFilter] = useState('all');
  const [sortBy, setSortBy] = useState('default');
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isPrintModalOpen, setIsPrintModalOpen] = useState(false);
  const [printParties, setPrintParties] = useState([]);
  const [preparingPrint, setPreparingPrint] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  
  // Form state
  const [formData, setFormData] = useState({
    name: '',
    company_name: '',
    gst_number: '',
    phone: '',
    address: '',
    notes: ''
  });

  useEffect(() => {
    const trimmed = search.trim();
    if (trimmed === prevDebouncedSearchRef.current) return;
    const t = setTimeout(() => {
      prevDebouncedSearchRef.current = trimmed;
      setDebouncedSearch(trimmed);
      setPage(1);
    }, 200);
    return () => clearTimeout(t);
  }, [search]);

  const buildQueryParams = useCallback(
    ({ includeAll = false } = {}) => {
      const params = new URLSearchParams();
      if (debouncedSearch) params.set('search', debouncedSearch);
      if (balanceFilter && balanceFilter !== 'all') params.set('balanceFilter', balanceFilter);
      if (sortBy && sortBy !== 'default') params.set('sortBy', sortBy);
      if (includeAll) {
        params.set('all', 'true');
      } else {
        params.set('page', String(page));
        params.set('pageSize', String(DEFAULT_PAGE_SIZE));
      }
      return params;
    },
    [debouncedSearch, balanceFilter, sortBy, page]
  );

  const fetchClients = useCallback(async () => {
    const reqId = ++requestIdRef.current;
    setFetchingPage(true);
    try {
      const params = buildQueryParams();
      const response = await api.get(`/clients?${params.toString()}`);
      if (reqId !== requestIdRef.current) return;

      const pageRows = response.data.clients || [];
      const nextCounts = response.data.counts || { all: pageRows.length, pending: 0, advance: 0, settled: 0 };
      const nextTotals = response.data.totals || { work: 0, pending: 0 };
      const nextPagination = response.data.pagination || {
        page: 1,
        pageSize: DEFAULT_PAGE_SIZE,
        totalCount: pageRows.length,
        totalPages: 1,
        hasPrevPage: false,
        hasNextPage: false
      };

      setClients(pageRows);
      setCounts(nextCounts);
      setTotals(nextTotals);
      setPagination(nextPagination);
      if (nextPagination.page && nextPagination.page !== page) {
        setPage(nextPagination.page);
      }
    } catch (error) {
      if (reqId !== requestIdRef.current) return;
      console.error('Failed to fetch clients', error);
      toast.error(error.response?.data?.error || 'Failed to load clients');
    } finally {
      if (reqId === requestIdRef.current) {
        setLoading(false);
        setFetchingPage(false);
      }
    }
  }, [buildQueryParams, page]);

  useEffect(() => {
    fetchClients();
  }, [fetchClients]);

  const handleAddClient = async (e) => {
    e.preventDefault();
    if (isSubmitting) return;
    const trimmedName = (formData.name || '').trim();
    if (clients.some(c => c.name.trim().toLowerCase() === trimmedName.toLowerCase())) {
      toast.error('Client already exists with this name');
      return;
    }
    const trimmedGst = (formData.gst_number || '').trim().toUpperCase();
    if (trimmedGst) {
      const existingGst = clients.find(c => (c.gst_number || '').trim().toUpperCase() === trimmedGst);
      if (existingGst) {
        toast.error(`A client with GST number "${trimmedGst}" already exists (${existingGst.name})`);
        return;
      }
    }
    setIsSubmitting(true);
    try {
      await api.post('/clients', formData);
      toast.success('Client saved successfully.');
      setIsModalOpen(false);
      setFormData({ name: '', company_name: '', gst_number: '', phone: '', address: '', notes: '' });
      if (page !== 1) {
        setPage(1);
      } else {
        fetchClients();
      }
    } catch (error) {
      console.error('Failed to add client', error);
      toast.error(error.response?.data?.error || 'Failed to add client');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSortChange = (nextSort) => {
    setSortBy(nextSort);
    setPage(1);
  };

  const handleBalanceFilterChange = (nextFilter) => {
    setBalanceFilter(nextFilter);
    if (nextFilter === 'pending' && sortBy === 'default') {
      setSortBy('pending_desc');
    }
    setPage(1);
  };

  const handlePrint = async () => {
    const totalMatches = pagination.totalCount || 0;
    if (totalMatches === 0) {
      toast.error('No clients to print or export for the current filter');
      return;
    }
    if (pagination.totalPages <= 1 && clients.length === totalMatches) {
      setPrintParties(clients);
      setIsPrintModalOpen(true);
      return;
    }
    setPreparingPrint(true);
    try {
      const params = buildQueryParams({ includeAll: true });
      const resp = await api.get(`/clients?${params.toString()}`);
      const allClients = resp.data?.clients || [];
      if (allClients.length === 0) {
        toast.error('No clients to print or export for the current filter');
        return;
      }
      setPrintParties(allClients);
      setIsPrintModalOpen(true);
    } catch (error) {
      toast.error(error.response?.data?.error || 'Failed to prepare clients report');
    } finally {
      setPreparingPrint(false);
    }
  };

  const totalMatchingCount = pagination.totalCount || 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Clients</h1>
          {!loading && counts.pending > 0 && (
            <p className="text-xs text-muted-foreground mt-1">
              <span className="font-semibold text-orange-600">{counts.pending.toLocaleString('en-IN')}</span> client{counts.pending === 1 ? '' : 's'} with pending balance
            </p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            onClick={handlePrint}
            disabled={loading || preparingPrint || totalMatchingCount === 0}
            title="Print, Save as PDF, or Export Excel (uses current filter)"
          >
            {preparingPrint ? <Loader2 size={16} className="mr-2 animate-spin" /> : <Printer size={16} className="mr-2" />}
            {preparingPrint ? 'Preparing...' : 'Print / Export'}
          </Button>
          <Button onClick={() => setIsModalOpen(true)}>
            <Plus size={16} className="mr-2" /> Add Client
          </Button>
        </div>
      </div>

      <Card>
        <CardHeader className="pb-3 space-y-3">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="relative w-full md:max-w-sm">
              <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
              <Input
                type="search"
                placeholder="Search by name, company, GST, or phone..."
                className="pl-9"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>

            <div className="flex items-center gap-2">
              <span className="text-xs font-medium text-muted-foreground whitespace-nowrap">Sort:</span>
              <select
                value={sortBy}
                onChange={(e) => handleSortChange(e.target.value)}
                className="h-9 px-3 rounded-lg border border-border bg-background text-xs font-medium text-foreground focus:outline-none focus:ring-2 focus:ring-primary/20"
              >
                {SORT_OPTIONS.map((opt) => (
                  <option key={opt.key} value={opt.key}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex flex-wrap gap-1.5 bg-muted/60 p-1 rounded-xl border border-border w-fit">
            {BALANCE_FILTERS.map((f) => {
              const isActive = balanceFilter === f.key;
              const badgeCount = counts[f.key] ?? 0;
              return (
                <button
                  key={f.key}
                  type="button"
                  onClick={() => handleBalanceFilterChange(f.key)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                    isActive
                      ? 'bg-card text-foreground shadow-sm border border-border/60'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  <span>{f.label}</span>
                  <span
                    className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold ${
                      f.key === 'pending' && badgeCount > 0
                        ? 'bg-orange-100 text-orange-700'
                        : 'bg-muted text-muted-foreground'
                    }`}
                  >
                    {badgeCount}
                  </span>
                </button>
              );
            })}
          </div>
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto rounded-md border border-border w-full">
            <table className="w-full text-sm text-left min-w-[600px] sm:min-w-0">
              <thead className="text-xs text-muted-foreground bg-muted/50 uppercase border-b border-border">
                <tr>
                  <th className="px-6 py-3 font-medium">Client</th>
                  <th className="px-6 py-3 font-medium">GST Number</th>
                  <th className="px-6 py-3 font-medium text-right">Total Work</th>
                  <th className="px-6 py-3 font-medium text-right">Pending Balance</th>
                  <th className="px-6 py-3 font-medium"></th>
                </tr>
              </thead>
              <tbody className={`divide-y divide-border ${fetchingPage && !loading ? 'opacity-60 transition-opacity' : ''}`}>
                {loading ? (
                  <tr><td colSpan="5" className="px-6 py-8 text-center text-muted-foreground">Loading...</td></tr>
                ) : clients.length === 0 ? (
                  <tr><td colSpan="5" className="px-6 py-8 text-center text-muted-foreground">No clients found</td></tr>
                ) : (
                  clients.map(client => (
                    <tr key={client.id} className="bg-card hover:bg-muted/50 transition-colors">
                      <td className="px-6 py-4">
                        <div className="font-medium text-foreground">{client.name}</div>
                        {client.company_name && <div className="text-xs text-muted-foreground mt-0.5">{client.company_name}</div>}
                      </td>
                      <td className="px-6 py-4 text-muted-foreground font-mono text-xs">{client.gst_number || '-'}</td>
                      <td className="px-6 py-4 text-right">₹{client.total_work_value?.toLocaleString('en-IN') || 0}</td>
                      <td className="px-6 py-4 text-right whitespace-nowrap">
                        {!(client.total_pending > 0) && (client.advance_balance || 0) > 0 ? (
                          <span className="font-semibold text-primary">
                            Advance ₹{client.advance_balance.toLocaleString('en-IN')}
                          </span>
                        ) : (
                          <>
                            <span className={client.total_pending > 0 ? "text-orange-600 font-medium" : "text-muted-foreground"}>
                              ₹{client.total_pending?.toLocaleString('en-IN') || 0}
                            </span>
                            {(client.advance_balance || 0) > 0 && (
                              <div className="text-xs font-semibold text-primary mt-0.5">
                                Advance ₹{client.advance_balance.toLocaleString('en-IN')}
                              </div>
                            )}
                          </>
                        )}
                      </td>
                      <td className="px-6 py-4 text-right">
                        <div className="flex justify-end gap-1">
                          <Link to={`/clients/${client.id}`}>
                            <Button variant="ghost" size="icon" title="View client">
                              <ChevronRight size={16} />
                            </Button>
                          </Link>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
              {!loading && totalMatchingCount > 0 && (
                <tfoot>
                  <tr className="bg-muted/50 border-t-2 border-border font-bold text-sm">
                    <td colSpan="2" className="px-6 py-3 text-foreground">
                      Total ({totalMatchingCount.toLocaleString('en-IN')} client{totalMatchingCount === 1 ? '' : 's'})
                    </td>
                    <td className="px-6 py-3 text-right whitespace-nowrap">
                      ₹{(totals.work || 0).toLocaleString('en-IN')}
                    </td>
                    <td className="px-6 py-3 text-right whitespace-nowrap text-orange-600">
                      ₹{(totals.pending || 0).toLocaleString('en-IN')}
                    </td>
                    <td className="px-6 py-3" />
                  </tr>
                </tfoot>
              )}
            </table>
          </div>

          <Pagination
            page={pagination.page}
            pageSize={pagination.pageSize}
            totalCount={pagination.totalCount}
            totalPages={pagination.totalPages}
            hasPrevPage={pagination.hasPrevPage}
            hasNextPage={pagination.hasNextPage}
            onPageChange={setPage}
            disabled={fetchingPage}
            singularLabel="client"
            pluralLabel="clients"
          />
        </CardContent>
      </Card>

      <Modal isOpen={isModalOpen} onClose={() => setIsModalOpen(false)} title="Add New Client">
        <form onSubmit={handleAddClient} className="space-y-4 pt-2">
          <div className="space-y-2">
            <Label htmlFor="name">Client Name *</Label>
            <Input 
              id="name" 
              required 
              value={formData.name} 
              onChange={e => setFormData({...formData, name: e.target.value})} 
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="company_name">Company Name</Label>
            <Input 
              id="company_name" 
              value={formData.company_name} 
              onChange={e => setFormData({...formData, company_name: e.target.value})} 
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="gst_number">GST Number</Label>
            <Input
              id="gst_number"
              placeholder="22AAAAA0000A1Z5"
              className="font-mono uppercase"
              value={formData.gst_number}
              onChange={e => setFormData({ ...formData, gst_number: e.target.value.toUpperCase() })}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="phone">Phone Number</Label>
            <Input 
              id="phone" 
              type="tel"
              value={formData.phone} 
              onChange={e => setFormData({...formData, phone: e.target.value})} 
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="address">Address</Label>
            <Input 
              id="address" 
              value={formData.address} 
              onChange={e => setFormData({...formData, address: e.target.value})} 
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="notes">Notes</Label>
            <Input 
              id="notes" 
              value={formData.notes} 
              onChange={e => setFormData({...formData, notes: e.target.value})} 
            />
          </div>
          <div className="flex justify-end pt-4 space-x-2">
            <Button type="button" variant="outline" onClick={() => setIsModalOpen(false)}>Cancel</Button>
            <Button type="submit" disabled={isSubmitting}>{isSubmitting ? 'Saving...' : 'Save Client'}</Button>
          </div>
        </form>
      </Modal>

      <PrintPartyReportDialog
        isOpen={isPrintModalOpen}
        onClose={() => setIsPrintModalOpen(false)}
        parties={printParties}
        type="clients"
        balanceFilter={balanceFilter}
        sortBy={sortBy}
        searchQuery={debouncedSearch}
      />
    </div>
  );
}
