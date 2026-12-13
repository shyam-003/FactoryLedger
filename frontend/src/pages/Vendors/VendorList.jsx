import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Card, CardContent, CardHeader } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { Input, Label } from '../../components/ui/Input';
import { Modal } from '../../components/ui/Modal';
import { Plus, Search, ChevronRight, Trash2 } from 'lucide-react';
import toast from 'react-hot-toast';
import api from '../../lib/api';

export default function VendorList() {
  const [vendors, setVendors] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isDeleteOpen, setIsDeleteOpen] = useState(false);
  const [vendorToDelete, setVendorToDelete] = useState(null);
  const role = localStorage.getItem('role');
  
  const [formData, setFormData] = useState({
    name: '',
    company_name: '',
    gst_number: '',
    phone: '',
    address: '',
    notes: ''
  });

  const fetchVendors = async () => {
    try {
      const response = await api.get('/vendors');
      setVendors(response.data);
    } catch (error) {
      console.error('Failed to fetch vendors', error);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchVendors();
  }, []);

  const handleAddVendor = async (e) => {
    e.preventDefault();
    if (isSubmitting) return;
    setIsSubmitting(true);
    try {
      await api.post('/vendors', formData);
      toast.success('Vendor saved successfully.');
      setIsModalOpen(false);
      setFormData({ name: '', company_name: '', gst_number: '', phone: '', address: '', notes: '' });
      fetchVendors();
    } catch (error) {
      console.error('Failed to add vendor', error);
      toast.error(error.response?.data?.error || 'Failed to add vendor');
    } finally {
      setIsSubmitting(false);
    }
  };



  const confirmDeleteVendor = (vendor) => {
    setVendorToDelete(vendor);
    setIsDeleteOpen(true);
  };

  const handleRemoveVendor = async () => {
    if (!vendorToDelete) return;
    try {
      await api.delete(`/vendors/${vendorToDelete.id}`);
      toast.success('Vendor removed.');
      setIsDeleteOpen(false);
      setVendorToDelete(null);
      fetchVendors();
    } catch (error) {
      toast.error(error.response?.data?.error || 'Failed to remove vendor');
    }
  };

  const filteredVendors = vendors.filter(v =>
    v.name.toLowerCase().includes(search.toLowerCase()) ||
    (v.company_name && v.company_name.toLowerCase().includes(search.toLowerCase())) ||
    (v.gst_number && v.gst_number.toLowerCase().includes(search.toLowerCase()))
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <h1 className="text-3xl font-bold tracking-tight">Vendors</h1>
        <Button onClick={() => setIsModalOpen(true)}>
          <Plus size={16} className="mr-2" /> Add Vendor
        </Button>
      </div>

      <Card>
        <CardHeader className="pb-3">
          <div className="relative w-full max-w-sm">
            <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input 
              type="search" 
              placeholder="Search vendors by name, company, or GST..." 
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
                  <th className="px-6 py-3 font-medium">Vendor</th>
                  <th className="px-6 py-3 font-medium">GST Number</th>
                  <th className="px-6 py-3 font-medium">Phone</th>
                  <th className="px-6 py-3 font-medium text-right">Total Purchases</th>
                  <th className="px-6 py-3 font-medium text-right">Pending Dues</th>
                  <th className="px-6 py-3 font-medium"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {loading ? (
                  <tr><td colSpan="6" className="px-6 py-8 text-center text-muted-foreground">Loading...</td></tr>
                ) : filteredVendors.length === 0 ? (
                  <tr><td colSpan="6" className="px-6 py-8 text-center text-muted-foreground">No vendors found</td></tr>
                ) : (
                  filteredVendors.map(vendor => (
                    <tr key={vendor.id} className="bg-card hover:bg-muted/50 transition-colors">
                      <td className="px-6 py-4">
                        <div className="font-medium text-foreground">{vendor.name}</div>
                        {vendor.company_name && <div className="text-xs text-muted-foreground mt-0.5">{vendor.company_name}</div>}
                      </td>
                      <td className="px-6 py-4 text-muted-foreground font-mono text-xs">{vendor.gst_number || '-'}</td>
                      <td className="px-6 py-4 text-muted-foreground">{vendor.phone || '-'}</td>
                      <td className="px-6 py-4 text-right">₹{vendor.total_purchased_amount?.toLocaleString('en-IN') || 0}</td>
                      <td className="px-6 py-4 text-right whitespace-nowrap">
                        {!(vendor.total_pending > 0) && (vendor.advance_balance || 0) > 0 ? (
                          <span className="font-semibold text-primary">
                            Advance ₹{vendor.advance_balance.toLocaleString('en-IN')}
                          </span>
                        ) : (
                          <>
                            <span className={vendor.total_pending > 0 ? "text-orange-600 font-medium" : "text-muted-foreground"}>
                              ₹{vendor.total_pending?.toLocaleString('en-IN') || 0}
                            </span>
                            {(vendor.advance_balance || 0) > 0 && (
                              <div className="text-xs font-semibold text-primary mt-0.5">
                                Advance ₹{vendor.advance_balance.toLocaleString('en-IN')}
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
                              title="Remove vendor" 
                              onClick={() => confirmDeleteVendor(vendor)}
                              className="text-danger hover:text-danger hover:bg-danger/10 transition-colors"
                            >
                              <Trash2 size={15} />
                            </Button>
                          )}
                          <Link to={`/vendors/${vendor.id}`}>
                            <Button variant="ghost" size="icon" title="View vendor">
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

      <Modal isOpen={isModalOpen} onClose={() => setIsModalOpen(false)} title="Add New Vendor">
        <form onSubmit={handleAddVendor} className="space-y-4 pt-2">
          <div className="space-y-2">
            <Label htmlFor="name">Vendor Name *</Label>
            <Input id="name" required value={formData.name} onChange={e => setFormData({...formData, name: e.target.value})} />
          </div>
          <div className="space-y-2">
            <Label htmlFor="company_name">Company Name</Label>
            <Input id="company_name" value={formData.company_name} onChange={e => setFormData({...formData, company_name: e.target.value})} />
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
            <Input id="phone" type="tel" value={formData.phone} onChange={e => setFormData({...formData, phone: e.target.value})} />
          </div>
          <div className="space-y-2">
            <Label htmlFor="address">Address</Label>
            <Input id="address" value={formData.address} onChange={e => setFormData({...formData, address: e.target.value})} />
          </div>
          <div className="space-y-2">
            <Label htmlFor="notes">Notes</Label>
            <Input id="notes" value={formData.notes} onChange={e => setFormData({...formData, notes: e.target.value})} />
          </div>
          <div className="flex justify-end pt-4 space-x-2">
            <Button type="button" variant="outline" onClick={() => setIsModalOpen(false)}>Cancel</Button>
            <Button type="submit" disabled={isSubmitting}>{isSubmitting ? 'Saving...' : 'Save Vendor'}</Button>
          </div>
        </form>
      </Modal>

      {/* Delete Vendor Confirmation Modal */}
      <Modal isOpen={isDeleteOpen} onClose={() => setIsDeleteOpen(false)} title="Remove Vendor">
        <div className="space-y-4 pt-2">
          <p className="text-sm text-muted-foreground">
            Are you sure you want to remove vendor <strong className="text-foreground">{vendorToDelete?.name}</strong>? This will hide the vendor without deleting database history.
          </p>
          <div className="flex justify-end space-x-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setIsDeleteOpen(false)}>Cancel</Button>
            <Button type="button" variant="destructive" onClick={handleRemoveVendor}>Remove Vendor</Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
