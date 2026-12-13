import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Card, CardContent, CardHeader, CardTitle } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { Input, Label } from '../../components/ui/Input';
import { Modal } from '../../components/ui/Modal';
import { Plus, Search, ChevronRight, Trash2 } from 'lucide-react';
import toast from 'react-hot-toast';
import api from '../../lib/api';

export default function ClientList() {
  const [clients, setClients] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isDeleteOpen, setIsDeleteOpen] = useState(false);
  const [clientToDelete, setClientToDelete] = useState(null);
  const role = localStorage.getItem('role');
  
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



  const confirmDeleteClient = (client) => {
    setClientToDelete(client);
    setIsDeleteOpen(true);
  };

  const handleRemoveClient = async () => {
    if (!clientToDelete) return;
    try {
      await api.delete(`/clients/${clientToDelete.id}`);
      toast.success('Client removed.');
      setIsDeleteOpen(false);
      setClientToDelete(null);
      fetchClients();
    } catch (error) {
      toast.error(error.response?.data?.error || 'Failed to remove client');
    }
  };

  const filteredClients = clients.filter(c =>
    c.name.toLowerCase().includes(search.toLowerCase()) ||
    (c.company_name && c.company_name.toLowerCase().includes(search.toLowerCase())) ||
    (c.gst_number && c.gst_number.toLowerCase().includes(search.toLowerCase()))
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <h1 className="text-3xl font-bold tracking-tight">Clients</h1>
        <Button onClick={() => setIsModalOpen(true)}>
          <Plus size={16} className="mr-2" /> Add Client
        </Button>
      </div>

      <Card>
        <CardHeader className="pb-3">
          <div className="relative w-full max-w-sm">
            <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input 
              type="search" 
              placeholder="Search clients by name, company, or GST..." 
              className="pl-9"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto rounded-md border border-border w-full">
            <table className="w-full text-sm text-left min-w-[600px] sm:min-w-0">
              <thead className="text-xs text-muted-foreground bg-muted/50 uppercase border-b border-border">
                <tr>
                  <th className="px-6 py-3 font-medium">Client</th>
                  <th className="px-6 py-3 font-medium">GST Number</th>
                  <th className="px-6 py-3 font-medium">Phone</th>
                  <th className="px-6 py-3 font-medium text-right">Total Work</th>
                  <th className="px-6 py-3 font-medium text-right">Pending Balance</th>
                  <th className="px-6 py-3 font-medium"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {loading ? (
                  <tr><td colSpan="6" className="px-6 py-8 text-center text-muted-foreground">Loading...</td></tr>
                ) : filteredClients.length === 0 ? (
                  <tr><td colSpan="6" className="px-6 py-8 text-center text-muted-foreground">No clients found</td></tr>
                ) : (
                  filteredClients.map(client => (
                    <tr key={client.id} className="bg-card hover:bg-muted/50 transition-colors">
                      <td className="px-6 py-4">
                        <div className="font-medium text-foreground">{client.name}</div>
                        {client.company_name && <div className="text-xs text-muted-foreground mt-0.5">{client.company_name}</div>}
                      </td>
                      <td className="px-6 py-4 text-muted-foreground font-mono text-xs">{client.gst_number || '-'}</td>
                      <td className="px-6 py-4 text-muted-foreground">{client.phone || '-'}</td>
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

                          {role === 'OWNER' && (
                            <Button 
                              variant="ghost" 
                              size="icon" 
                              title="Remove client" 
                              onClick={() => confirmDeleteClient(client)}
                              className="text-danger hover:text-danger hover:bg-danger/10 transition-colors"
                            >
                              <Trash2 size={15} />
                            </Button>
                          )}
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

      {/* Delete Client Confirmation Modal */}
      <Modal isOpen={isDeleteOpen} onClose={() => setIsDeleteOpen(false)} title="Remove Client">
        <div className="space-y-4 pt-2">
          <p className="text-sm text-muted-foreground">
            Are you sure you want to remove client <strong className="text-foreground">{clientToDelete?.name}</strong>? This will hide the client without deleting database history.
          </p>
          <div className="flex justify-end space-x-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setIsDeleteOpen(false)}>Cancel</Button>
            <Button type="button" variant="destructive" onClick={handleRemoveClient}>Remove Client</Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
