import React, { useEffect, useState } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '../components/ui/Card';
import { IndianRupee, ArrowUpRight, ArrowDownRight, Clock, Banknote, CalendarDays } from 'lucide-react';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from 'recharts';
import { format } from 'date-fns';
import api from '../lib/api';

export default function Dashboard() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState('all'); // all, daily, weekly, monthly, yearly
  const userRole = localStorage.getItem('role');

  useEffect(() => {
    async function fetchDashboard() {
      setLoading(true);
      try {
        const response = await api.get(`/dashboard?filter=${filter}`);
        setData(response.data);
      } catch (error) {
        console.error('Failed to fetch dashboard data', error);
      } finally {
        setLoading(false);
      }
    }
    fetchDashboard();
  }, [filter]);

  if (loading && !data) {
    return <div className="flex h-[80vh] items-center justify-center text-muted-foreground font-medium">Loading dashboard stats...</div>;
  }

  if (!data) return null;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Dashboard</h1>
          <p className="text-muted-foreground text-sm">Real-time overview of your factory logistics and finances</p>
        </div>

        {/* Premium Filter Dropdown */}
        <div className="flex items-center gap-2 bg-card border border-border px-3 py-1.5 rounded-lg shadow-sm w-fit self-end">
          <CalendarDays className="h-4 w-4 text-muted-foreground" />
          <select
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            className="bg-transparent border-0 text-sm focus:outline-none focus:ring-0 cursor-pointer font-medium text-foreground"
          >
            <option value="all">All Time</option>
            <option value="daily">Daily Analysis</option>
            <option value="weekly">Weekly Analysis</option>
            <option value="monthly">Monthly Analysis</option>
            <option value="yearly">Yearly Analysis</option>
          </select>
        </div>
      </div>
      
      {/* Cards section */}
      <div className="grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3 mb-6 animate-fade-in">
        <Card className="hover:shadow-md transition-shadow">
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">Sales Summary</CardTitle>
            <Banknote className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">₹{data.total_sales.toLocaleString('en-IN')}</div>
            <p className="text-xs text-muted-foreground mt-1 mb-3">Total sales value in this range</p>
            <div className="flex justify-between text-sm">
              <div className="flex flex-col">
                <span className="text-muted-foreground">Received</span>
                <span className="font-medium text-emerald-600">₹{data.total_received.toLocaleString('en-IN')}</span>
              </div>
              <div className="flex flex-col text-right">
                <span className="text-muted-foreground">Due</span>
                <span className="font-medium text-orange-600">₹{data.total_pending.toLocaleString('en-IN')}</span>
              </div>
            </div>
          </CardContent>
        </Card>

        <Card className="hover:shadow-md transition-shadow">
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">Purchases Summary</CardTitle>
            <Clock className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">₹{(data.total_vendor_total || 0).toLocaleString('en-IN')}</div>
            <p className="text-xs text-muted-foreground mt-1 mb-3">Total purchases value in this range</p>
            <div className="flex justify-between text-sm">
              <div className="flex flex-col">
                <span className="text-muted-foreground">Paid</span>
                <span className="font-medium text-emerald-600">₹{(data.total_vendor_paid || 0).toLocaleString('en-IN')}</span>
              </div>
              <div className="flex flex-col text-right">
                <span className="text-muted-foreground">Pending</span>
                <span className="font-medium text-orange-600">₹{data.total_vendor_pending.toLocaleString('en-IN')}</span>
              </div>
            </div>
          </CardContent>
        </Card>

        <Card className="hover:shadow-md transition-shadow">
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">Overall Finances</CardTitle>
            <ArrowUpRight className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="flex flex-col gap-2 mt-2 text-sm border-b pb-3 mb-3">
              <div className="flex justify-between text-muted-foreground">
                <span>Vendor Payments</span>
                <span>₹{(data.total_vendor_paid || 0).toLocaleString('en-IN')}</span>
              </div>
              {userRole === 'OWNER' && (
                <div className="flex justify-between text-muted-foreground">
                  <span>Salaries Paid</span>
                  <span>₹{(data.total_salaries_paid || 0).toLocaleString('en-IN')}</span>
                </div>
              )}
              <div className="flex justify-between text-muted-foreground">
                <span>Operational Expenses</span>
                <span>₹{(data.total_operational_expenses || 0).toLocaleString('en-IN')}</span>
              </div>
              <div className="flex justify-between items-center mt-2 pt-2 border-t font-semibold">
                <span>Total Expenses</span>
                <span className="text-red-600">₹{data.total_expenses.toLocaleString('en-IN')}</span>
              </div>
            </div>
            <div className="flex justify-between items-center">
              <span className="text-sm font-semibold">Net Profit</span>
              <span className={`font-bold ${data.net_profit >= 0 ? 'text-emerald-600' : 'text-red-600'}`}>
                ₹{data.net_profit.toLocaleString('en-IN')}
              </span>
            </div>
          </CardContent>
        </Card>
      </div>

      <div className="grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
        <Card className="col-span-1 lg:col-span-2 hover:shadow-md transition-shadow">
          <CardHeader>
            <CardTitle>Financial Analysis</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="h-[300px]">
              {data.monthly_revenue.length > 0 ? (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={data.monthly_revenue}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="hsl(var(--border))" />
                    <XAxis 
                      dataKey="name" 
                      tickLine={false} 
                      axisLine={false} 
                      tick={{ fill: 'hsl(var(--muted-foreground))' }} 
                      tickFormatter={(value) => {
                        if (!value) return '';
                        const parts = value.split('-');
                        if (parts.length === 3) {
                          const [year, month, day] = parts;
                          return `${day} ${new Date(year, month - 1).toLocaleString('default', { month: 'short' })}`;
                        } else if (parts.length === 2) {
                          const [year, month] = parts;
                          return `${new Date(year, month - 1).toLocaleString('default', { month: 'short' })} ${year.slice(2)}`;
                        }
                        return value;
                      }}
                    />
                    <YAxis 
                      tickLine={false} 
                      axisLine={false} 
                      tick={{ fill: 'hsl(var(--muted-foreground))' }}
                      tickFormatter={(value) => `₹${value.toLocaleString('en-IN')}`}
                    />
                    <Tooltip 
                      cursor={{ fill: 'hsl(var(--muted))' }}
                      contentStyle={{ backgroundColor: 'hsl(var(--card))', borderRadius: '8px', border: '1px solid hsl(var(--border))' }}
                      labelFormatter={(value) => {
                        if (!value) return '';
                        const parts = value.split('-');
                        if (parts.length === 3) {
                          const [year, month, day] = parts;
                          return `${day} ${new Date(year, month - 1).toLocaleString('default', { month: 'long' })} ${year}`;
                        } else if (parts.length === 2) {
                          const [year, month] = parts;
                          return `${new Date(year, month - 1).toLocaleString('default', { month: 'long' })} ${year}`;
                        }
                        return value;
                      }}
                    />
                    <Bar dataKey="revenue" name="Revenue" fill="hsl(var(--primary))" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="expense" name="Expenses" fill="hsl(var(--muted))" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              ) : (
                <div className="h-full flex items-center justify-center text-muted-foreground">No financial data in this period</div>
              )}
            </div>
          </CardContent>
        </Card>

        <Card className="col-span-1 hover:shadow-md transition-shadow">
          <CardHeader>
            <CardTitle>Recent Sales</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="space-y-4">
              {data.recent_sales.length > 0 ? (
                data.recent_sales.map(sale => (
                  <div key={sale.id} className="flex items-center justify-between border-b border-border pb-4 last:border-0 last:pb-0">
                    <div>
                      <p className="text-sm font-medium leading-none">{sale.client?.name || 'Unknown Client'}</p>
                      <p className="text-sm text-muted-foreground mt-1 truncate max-w-[150px]">{sale.work_description}</p>
                    </div>
                    <div className="text-right">
                      <p className="text-sm font-medium">₹{sale.total_amount.toLocaleString('en-IN')}</p>
                      <p className="text-xs text-muted-foreground mt-1">
                        {format(new Date(sale.date), 'MMM d, yyyy')}
                      </p>
                    </div>
                  </div>
                ))
              ) : (
                <div className="text-center text-muted-foreground py-4">No recent sales</div>
              )}
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
