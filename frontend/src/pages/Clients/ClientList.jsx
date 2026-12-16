import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Card, CardContent, CardHeader } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { Input, Label } from '../../components/ui/Input';
import { Modal } from '../../components/ui/Modal';
import { Plus, Search, ChevronRight, Printer } from 'lucide-react';
import toast from 'react-hot-toast';
import api from '../../lib/api';
import {
  BALANCE_FILTERS,
  SORT_OPTIONS,
  filterAndSortParties,
  getPartyCounts,
} from '../../utils/partyReport';
import PrintPartyReportDialog from '../../components/PrintPartyReportDialog';

export default function ClientList() {
  const [clients, setClients] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [balanceFilter, setBalanceFilter] = useState('all');
  const [sortBy, setSortBy] = useState('default');
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isPrintModalOpen, setIsPrintModalOpen] = useState(false);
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

  const fetchClients = async () => {
    try {
      const response = await api.get('/clients');
      setClients(response.data);
    } catch (error) {
      console.error('Failed to fetch clients', error);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchClients();
  }, []);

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
      fetchClients();
    } catch (error) {
      console.error('Failed to add client', error);
      toast.error(error.response?.data?.error || 'Failed to add client');
    } finally {
      setIsSubmitting(false);
    }
  };



  const counts = useMemo(() => getPartyCounts(clients), [clients]);
  const filteredClients = useMemo(
    () => filterAndSortParties(clients, { search, balanceFilter, sortBy }),
    [clients, search, balanceFilter, sortBy]
  );

  const filteredTotals = useMemo(
    () =>
      filteredClients.reduce(
        (acc, c) => ({
          work: acc.work + Number(c.total_work_value || 0),
          pending: acc.pending + Number(c.total_pending || 0),
        }),
        { work: 0, pending: 0 }
      ),
    [filteredClients]
  );

  const handlePrint = () => {
    if (filteredClients.length === 0) {
      toast.error('No clients to print or export for the current filter');
      return;
    }
    setIsPrintModalOpen(true);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Clients</h1>
          {!loading && counts.pending > 0 && (
            <p className="text-xs text-muted-foreground mt-1">
              <span className="font-semibold text-orange-600">{counts.pending}</span> client{counts.pending === 1 ? '' : 's'} with pending balance
            </p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            onClick={handlePrint}
            disabled={loading || filteredClients.length === 0}
            title="Print, Save as PDF, or Export Excel (uses current filter)"
          >
            <Printer size={16} className="mr-2" /> Print / Export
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
                onChange={(e) => setSortBy(e.target.value)}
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
                  onClick={() => {
                    setBalanceFilter(f.key);
                    if (f.key === 'pending' && sortBy === 'default') {
                      setSortBy('pending_desc');
                    }
                  }}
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
              <tbody className="divide-y divide-border">
                {loading ? (
                  <tr><td colSpan="5" className="px-6 py-8 text-center text-muted-foreground">Loading...</td></tr>
                ) : filteredClients.length === 0 ? (
                  <tr><td colSpan="5" className="px-6 py-8 text-center text-muted-foreground">No clients found</td></tr>
                ) : (
                  filteredClients.map(client => (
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
              {!loading && filteredClients.length > 0 && (
                <tfoot>
                  <tr className="bg-muted/50 border-t-2 border-border font-bold text-sm">
                    <td colSpan="2" className="px-6 py-3 text-foreground">
                      Total ({filteredClients.length} client{filteredClients.length === 1 ? '' : 's'})
                    </td>
                    <td className="px-6 py-3 text-right whitespace-nowrap">
                      ₹{filteredTotals.work.toLocaleString('en-IN')}
                    </td>
                    <td className="px-6 py-3 text-right whitespace-nowrap text-orange-600">
                      ₹{filteredTotals.pending.toLocaleString('en-IN')}
                    </td>
                    <td className="px-6 py-3" />
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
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
        parties={filteredClients}
        type="clients"
        balanceFilter={balanceFilter}
        sortBy={sortBy}
        searchQuery={search}
      />
    </div>
  );
}
