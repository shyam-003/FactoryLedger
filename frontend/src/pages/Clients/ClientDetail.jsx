import React, { useEffect, useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import { Card, CardContent, CardHeader, CardTitle } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { ArrowLeft, Banknote, Clock, ArrowDownRight, Phone, MapPin, Building } from 'lucide-react';
import { format } from 'date-fns';
import api from '../../lib/api';

export default function ClientDetail() {
  const { id } = useParams();
  const [client, setClient] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    async function fetchClient() {
      try {
        const response = await api.get(`/clients/${id}`);
        setClient(response.data);
      } catch (error) {
        console.error('Failed to fetch client details', error);
      } finally {
        setLoading(false);
      }
    }
    fetchClient();
  }, [id]);

  if (loading) return <div className="flex h-full items-center justify-center">Loading client details...</div>;
  if (!client) return <div className="flex h-full items-center justify-center text-muted-foreground">Client not found</div>;

  return (
    <div className="space-y-6">
      <div className="flex items-center space-x-4">
        <Link to="/clients">
          <Button variant="ghost" size="icon" className="h-8 w-8 text-muted-foreground">
            <ArrowLeft size={18} />
          </Button>
        </Link>
        <div>
          <h1 className="text-3xl font-bold tracking-tight">{client.name}</h1>
          <p className="text-muted-foreground mt-1 text-sm flex items-center space-x-4">
            {client.company_name && <span className="flex items-center"><Building size={14} className="mr-1"/> {client.company_name}</span>}
            {client.phone && <span className="flex items-center"><Phone size={14} className="mr-1"/> {client.phone}</span>}
            {client.address && <span className="flex items-center"><MapPin size={14} className="mr-1"/> {client.address}</span>}
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 md:grid-cols-3">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">Total Work Value</CardTitle>
            <Banknote className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">₹{client.total_work_value.toLocaleString('en-IN')}</div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">Total Received</CardTitle>
            <ArrowDownRight className="h-4 w-4 text-emerald-500" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-emerald-600">₹{client.total_received.toLocaleString('en-IN')}</div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">Pending Balance</CardTitle>
            <Clock className="h-4 w-4 text-orange-500" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-orange-600">₹{client.total_pending.toLocaleString('en-IN')}</div>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Sales & Work History</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="rounded-md border border-border overflow-hidden">
            <table className="w-full text-sm text-left">
              <thead className="text-xs text-muted-foreground bg-muted/50 uppercase border-b border-border">
                <tr>
                  <th className="px-6 py-3 font-medium">Date</th>
                  <th className="px-6 py-3 font-medium">Description</th>
                  <th className="px-6 py-3 font-medium text-right">Total</th>
                  <th className="px-6 py-3 font-medium text-right">Received</th>
                  <th className="px-6 py-3 font-medium text-right">Pending</th>
                  <th className="px-6 py-3 font-medium text-center">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {client.sales.length === 0 ? (
                  <tr><td colSpan="6" className="px-6 py-8 text-center text-muted-foreground">No work history found</td></tr>
                ) : (
                  client.sales.map(sale => (
                    <tr key={sale.id} className="bg-card hover:bg-muted/50 transition-colors">
                      <td className="px-6 py-4 whitespace-nowrap text-muted-foreground">
                        {format(new Date(sale.date), 'dd MMM yyyy')}
                      </td>
                      <td className="px-6 py-4 font-medium">{sale.work_description}</td>
                      <td className="px-6 py-4 text-right">₹{sale.total_amount.toLocaleString('en-IN')}</td>
                      <td className="px-6 py-4 text-right text-emerald-600">₹{sale.received_amount.toLocaleString('en-IN')}</td>
                      <td className="px-6 py-4 text-right text-orange-600">₹{sale.pending_amount.toLocaleString('en-IN')}</td>
                      <td className="px-6 py-4 text-center">
                        <span className={`inline-flex items-center px-2 py-1 rounded-full text-xs font-medium
                          ${sale.status === 'PAID' ? 'bg-emerald-500/10 text-emerald-600' : 
                            sale.status === 'PARTIAL' ? 'bg-blue-500/10 text-blue-600' : 
                            'bg-orange-500/10 text-orange-600'}`}>
                          {sale.status}
                        </span>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
