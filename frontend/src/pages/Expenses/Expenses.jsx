import React, { useEffect, useState } from 'react';
import { Card, CardHeader, CardContent, CardTitle } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { Input, Label } from '../../components/ui/Input';
import { Modal } from '../../components/ui/Modal';
import { Plus, Search } from 'lucide-react';
import api from '../../lib/api';

const CATEGORIES = ['Rent', 'Food', 'Maintenance', 'Cleaning', 'Bills', 'Others'];

export default function Expenses() {
  const [expenses, setExpenses] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [formData, setFormData] = useState({
    title: '',
    amount: '',
    date: new Date().toISOString().split('T')[0],
    category: '',
    notes: ''
  });

  const fetchExpenses = async () => {
    try {
      const resp = await api.get('/expenses');
      setExpenses(resp.data);
    } catch (e) {
      console.error('fetch expenses', e);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { fetchExpenses(); }, []);

  const handleAdd = async e => {
    e.preventDefault();
    try {
      await api.post('/expenses', formData);
      setIsModalOpen(false);
      setFormData({ title: '', amount: '', date: new Date().toISOString().split('T')[0], category: '', notes: '' });
      fetchExpenses();
    } catch (e) { console.error(e); }
  };

  const filtered = expenses.filter(exp => {
    const matchesSearch =
      exp.title?.toLowerCase().includes(search.toLowerCase()) ||
      (exp.notes && exp.notes.toLowerCase().includes(search.toLowerCase()));
    
    const matchesCategory = categoryFilter ? exp.category === categoryFilter : true;
    
    return matchesSearch && matchesCategory;
  });

  const totalAmount = filtered.reduce((sum, exp) => sum + (Number(exp.amount) || 0), 0);

  return (
    <div className="space-y-6 animate-fade-in">
      <div className="flex justify-between items-center">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Expenses</h1>
          <p className="text-sm text-muted-foreground">Manage your operational and factory overhead expenses</p>
        </div>
        <Button onClick={() => setIsModalOpen(true)}><Plus size={16} className="mr-2"/>Add Expense</Button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mb-6">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">Total Displayed Expenses</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-red-600">₹{totalAmount.toLocaleString('en-IN')}</div>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader className="pb-3">
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 w-full max-w-xl">
            <div className="relative flex-1">
              <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
              <Input type="search" placeholder="Search by title or notes..." className="pl-9" value={search} onChange={e => setSearch(e.target.value)} />
            </div>
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="border border-input rounded-md px-3 py-1.5 text-sm bg-background h-9 focus:outline-none focus:ring-1 focus:ring-primary cursor-pointer"
            >
              <option value="">All Categories</option>
              {CATEGORIES.map(c => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          </div>
        </CardHeader>
        <CardContent>
          <div className="rounded-md border overflow-hidden">
            <table className="w-full text-sm text-left">
              <thead className="bg-muted/50 text-xs uppercase border-b">
                <tr>
                  <th className="px-6 py-3">Date</th>
                  <th className="px-6 py-3">Title</th>
                  <th className="px-6 py-3">Category</th>
                  <th className="px-6 py-3 text-right">Amount (₹)</th>
                  <th className="px-6 py-3">Notes</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {loading ? (
                  <tr><td colSpan="5" className="px-6 py-8 text-center text-muted-foreground">Loading…</td></tr>
                ) : filtered.length===0 ? (
                  <tr><td colSpan="5" className="px-6 py-8 text-center text-muted-foreground">No expenses found</td></tr>
                ) : (
                  filtered.map(exp => (
                    <tr key={exp.id} className="hover:bg-muted/50 transition-colors">
                      <td className="px-6 py-4">{new Date(exp.date).toLocaleDateString()}</td>
                      <td className="px-6 py-4 font-medium">{exp.title}</td>
                      <td className="px-6 py-4">
                        <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium bg-slate-100 text-slate-800 border">
                          {exp.category}
                        </span>
                      </td>
                      <td className="px-6 py-4 text-right font-medium">₹{exp.amount?.toLocaleString('en-IN')||0}</td>
                      <td className="px-6 py-4 text-muted-foreground">{exp.notes}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>

      <Modal isOpen={isModalOpen} onClose={() => setIsModalOpen(false)} title="Add Expense">
        <form onSubmit={handleAdd} className="space-y-4 pt-2">
          <div className="space-y-2">
            <Label htmlFor="date">Date</Label>
            <Input id="date" type="date" required value={formData.date} onChange={e=>setFormData({...formData, date:e.target.value})} />
          </div>
          <div className="space-y-2">
            <Label htmlFor="title">Title</Label>
            <Input id="title" placeholder="Office stationery" required value={formData.title} onChange={e=>setFormData({...formData, title:e.target.value})} />
          </div>
          <div className="space-y-2">
            <Label htmlFor="category">Category</Label>
            <select
              id="category"
              required
              value={formData.category}
              onChange={e=>setFormData({...formData, category:e.target.value})}
              className="w-full border border-input rounded-md px-3 py-2 text-sm bg-background h-9 focus:outline-none focus:ring-1 focus:ring-primary cursor-pointer"
            >
              <option value="">Select Category</option>
              {CATEGORIES.map(c => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          </div>
          <div className="space-y-2">
            <Label htmlFor="amount">Amount (₹)</Label>
            <Input id="amount" type="number" min="0" required value={formData.amount} onChange={e=>setFormData({...formData, amount:e.target.value})} />
          </div>
          <div className="space-y-2">
            <Label htmlFor="notes">Notes</Label>
            <Input id="notes" placeholder="Optional notes" value={formData.notes} onChange={e=>setFormData({...formData, notes:e.target.value})} />
          </div>
          <div className="flex justify-end space-x-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setIsModalOpen(false)}>Cancel</Button>
            <Button type="submit">Save</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
