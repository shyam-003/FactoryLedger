import React, { useEffect, useState } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '../components/ui/Card';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from 'recharts';
import api from '../lib/api';

export default function Reports() {
  const [data, setData] = useState(null);
  const [clients, setClients] = useState([]);
  const [vendors, setVendors] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    async function fetchData() {
      try {
        const [dashRes, clientsRes, vendorsRes] = await Promise.all([
          api.get('/dashboard'),
          api.get('/clients'),
          api.get('/vendors')
        ]);
        setData(dashRes.data);
        // Sort clients by pending amount descending
        setClients(clientsRes.data.sort((a, b) => b.total_pending - a.total_pending));
        // Sort vendors by pending amount descending
        setVendors(vendorsRes.data.sort((a, b) => b.total_pending - a.total_pending));
      } catch (error) {
        console.error('Failed to fetch reports data', error);
      } finally {
        setLoading(false);
      }
    }
    fetchData();
  }, []);

  if (loading) return <div className="flex h-full items-center justify-center">Loading reports...</div>;

  return (
    <div className="space-y-6">
      <h1 className="text-3xl font-bold tracking-tight">Reports</h1>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card>
          <CardHeader>
            <CardTitle>Revenue & Pending Overview</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="h-[350px] w-full min-w-0">
              {data?.monthly_revenue.length > 0 ? (
                <ResponsiveContainer width="100%" height="100%" minWidth={0}>
                  <BarChart data={data.monthly_revenue}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="hsl(var(--border))" />
                    <XAxis dataKey="name" tickLine={false} axisLine={false} tick={{ fill: 'hsl(var(--muted-foreground))' }} />
                    <YAxis tickLine={false} axisLine={false} tick={{ fill: 'hsl(var(--muted-foreground))' }} />
                    <Tooltip contentStyle={{ backgroundColor: 'hsl(var(--card))', borderRadius: '8px', border: '1px solid hsl(var(--border))' }} />
                    <Bar dataKey="revenue" name="Revenue" fill="hsl(var(--primary))" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="expense" name="Expenses" fill="hsl(var(--muted))" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              ) : (
                <div className="h-full flex items-center justify-center text-muted-foreground">No data available</div>
              )}
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Top Client Pending (Owed to You)</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="space-y-4">
              {clients.filter(c => c.total_pending > 0).slice(0, 8).map(client => (
                <div key={client.id} className="flex items-center justify-between border-b border-border pb-3 last:border-0 last:pb-0">
                  <div>
                    <p className="font-medium">{client.name}</p>
                  </div>
                  <div className="text-right">
                    <p className="font-bold text-orange-600">₹{client.total_pending.toLocaleString('en-IN')}</p>
                  </div>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Top Vendor Pending (Owed by You)</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="space-y-4">
              {vendors.filter(v => v.total_pending > 0).slice(0, 8).map(vendor => (
                <div key={vendor.id} className="flex items-center justify-between border-b border-border pb-3 last:border-0 last:pb-0">
                  <div>
                    <p className="font-medium">{vendor.name}</p>
                  </div>
                  <div className="text-right">
                    <p className="font-bold text-red-600">₹{vendor.total_pending.toLocaleString('en-IN')}</p>
                  </div>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
