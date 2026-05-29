import React, { useEffect, useState } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { 
  IndianRupee, 
  ArrowUpRight, 
  ArrowDownRight, 
  Clock, 
  Banknote, 
  CalendarDays, 
  FileSpreadsheet,
  TrendingUp,
  TrendingDown,
  AlertCircle,
  ChevronRight,
  BookOpen
} from 'lucide-react';
import { 
  BarChart, 
  Bar, 
  LineChart, 
  Line, 
  AreaChart, 
  Area, 
  XAxis, 
  YAxis, 
  CartesianGrid, 
  Tooltip, 
  ResponsiveContainer, 
  Legend 
} from 'recharts';
import { format } from 'date-fns';
import toast from 'react-hot-toast';
import { exportFinancialSummary } from '../utils/exportExcel';
import api from '../lib/api';
import DateRangeFilter from '../components/DateRangeFilter';
import { Link } from 'react-router-dom';

const CustomTooltip = ({ active, payload, label }) => {
  if (active && payload && payload.length) {
    const formattedLabel = (() => {
      if (!label) return '';
      const parts = label.split('-');
      if (parts.length === 3) {
        return format(new Date(label), 'dd MMM yyyy');
      } else if (parts.length === 2) {
        return `${new Date(parts[0], parts[1] - 1).toLocaleString('default', { month: 'long' })} ${parts[0]}`;
      }
      return label;
    })();

    return (
      <div className="bg-card p-3 rounded-lg border border-border shadow-md text-xs space-y-1.5">
        <p className="font-semibold text-foreground">{formattedLabel}</p>
        {payload.map((item, idx) => (
          <p key={idx} style={{ color: item.color }} className="flex justify-between gap-4">
            <span className="text-muted-foreground">{item.name}:</span>
            <span className="font-bold">₹{item.value.toLocaleString('en-IN')}</span>
          </p>
        ))}
      </div>
    );
  }
  return null;
};

export default function Dashboard() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState({ start: '', end: '' });
  const userRole = localStorage.getItem('role');

  useEffect(() => {
    async function fetchDashboard() {
      setLoading(true);
      try {
        const query = new URLSearchParams(filter).toString();
        const response = await api.get(`/dashboard?${query}`);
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

        <div className="flex flex-wrap items-center gap-2 self-start sm:self-end">
          <Button variant="outline" onClick={() => {
            if (!data) {
              toast.error('No data available to export.');
              return;
            }
            try {
              exportFinancialSummary(data, filter);
              toast.success('Financial summary exported successfully.');
            } catch (err) {
              toast.error('Failed to export financial summary.');
            }
          }}>
            <FileSpreadsheet size={16} className="mr-2" /> Export Report
          </Button>
        </div>
      </div>
      
      <DateRangeFilter onFilterChange={setFilter} />

      {/* Cards section */}
      <div className="grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3 mb-6 animate-fade-in">
        <Card className="hover:shadow-md transition-shadow">
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">Sales Summary</CardTitle>
            <Banknote className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">₹{(data.total_sales || 0).toLocaleString('en-IN')}</div>
            <p className="text-xs text-muted-foreground mt-1 mb-3">Total sales value in this range</p>
            <div className="flex justify-between text-sm">
              <div className="flex flex-col">
                <span className="text-muted-foreground">Received</span>
                <span className="font-medium text-emerald-600">₹{(data.total_received || 0).toLocaleString('en-IN')}</span>
              </div>
              <div className="flex flex-col text-right">
                <span className="text-muted-foreground">Due</span>
                <span className="font-medium text-orange-600">₹{(data.total_pending || 0).toLocaleString('en-IN')}</span>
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
                <span className="font-medium text-orange-600">₹{(data.total_vendor_pending || 0).toLocaleString('en-IN')}</span>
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
                <span className="text-red-600">₹{(data.total_expenses || 0).toLocaleString('en-IN')}</span>
              </div>
            </div>
            <div className="flex justify-between items-center">
              <span className="text-sm font-semibold">Net Profit</span>
              <span className={`font-bold ${(data.net_profit || 0) >= 0 ? 'text-emerald-600' : 'text-red-600'}`}>
                ₹{(data.net_profit || 0).toLocaleString('en-IN')}
              </span>
            </div>
          </CardContent>
        </Card>

        <Card className="hover:shadow-md transition-shadow">
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">Ledger Net Position</CardTitle>
            <Banknote className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="flex flex-col gap-2 mt-2 text-sm border-b pb-3 mb-3">
              <div className="flex justify-between text-muted-foreground">
                <span>Total Money In</span>
                <span className="text-emerald-600">₹{(data.money_in || 0).toLocaleString('en-IN')}</span>
              </div>
              <div className="flex justify-between text-muted-foreground">
                <span>Total Money Out</span>
                <span className="text-red-600">₹{(data.money_out || 0).toLocaleString('en-IN')}</span>
              </div>
            </div>
            <div className="flex justify-between items-center">
              <span className="text-sm font-semibold">Net Position</span>
              <span className={`font-bold ${(data.net_position || 0) >= 0 ? 'text-emerald-600' : 'text-red-600'}`}>
                ₹{(data.net_position || 0).toLocaleString('en-IN')}
              </span>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* 2-Column Grid Layout for Charts on Left, Alerts on Right */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 mb-6 animate-fade-in">
        
        {/* Left Column: Financial Charts (70% width on Desktop) */}
        <div className="lg:col-span-2 space-y-6">
          
          {/* SECTION 1: Cash Flow Trend */}
          <Card className="hover:shadow-md transition-shadow">
            <CardHeader className="flex flex-row items-center justify-between pb-2">
              <div>
                <CardTitle className="text-lg font-bold">Cash Flow Trend</CardTitle>
                <p className="text-xs text-muted-foreground mt-0.5">Tracking client payments vs. outgoing business costs</p>
              </div>
              <Banknote className="h-5 w-5 text-muted-foreground" />
            </CardHeader>
            <CardContent>
              {/* Insights Panel */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-6 p-4 bg-muted/40 rounded-xl border border-border">
                <div className="flex flex-col">
                  <span className="text-xs font-medium text-muted-foreground">Money In (Client Payments)</span>
                  <span className="text-lg font-bold text-emerald-600 mt-0.5">
                    ₹{(data.total_received || 0).toLocaleString('en-IN')}
                  </span>
                </div>
                <div className="flex flex-col">
                  <span className="text-xs font-medium text-muted-foreground">Money Out (Expenses & Salaries)</span>
                  <span className="text-lg font-bold text-red-600 mt-0.5">
                    ₹{((data.total_vendor_paid || 0) + (data.total_operational_expenses || 0) + (data.total_salaries_paid || 0)).toLocaleString('en-IN')}
                  </span>
                </div>
                <div className="flex flex-col">
                  <span className="text-xs font-medium text-muted-foreground">Net Cash Flow</span>
                  <span className={`text-lg font-bold mt-0.5 ${(data.net_profit || 0) >= 0 ? 'text-emerald-600' : 'text-red-600'}`}>
                    ₹{(data.net_profit || 0).toLocaleString('en-IN')}
                  </span>
                </div>
              </div>

              {/* Dual Line Chart */}
              <div className="h-[300px] w-full min-w-0">
                {data.cash_flow_trend && data.cash_flow_trend.length > 0 ? (
                  <ResponsiveContainer width="100%" height="100%" minWidth={0}>
                    <LineChart data={data.cash_flow_trend}>
                      <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="hsl(var(--border))" />
                      <XAxis 
                        dataKey="name" 
                        tickLine={false} 
                        axisLine={false} 
                        tick={{ fill: 'hsl(var(--muted-foreground))', fontSize: 11 }} 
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
                        tick={{ fill: 'hsl(var(--muted-foreground))', fontSize: 11 }}
                        tickFormatter={(value) => `₹${value.toLocaleString('en-IN')}`}
                      />
                      <Tooltip 
                        content={<CustomTooltip />}
                      />
                      <Legend 
                        verticalAlign="top" 
                        height={36} 
                        iconType="circle"
                        iconSize={8}
                        wrapperStyle={{ fontSize: '12px' }}
                      />
                      <Line 
                        type="monotone" 
                        dataKey="money_in" 
                        name="Money In" 
                        stroke="#10b981" 
                        strokeWidth={2.5} 
                        dot={{ r: 3 }} 
                        activeDot={{ r: 6 }} 
                      />
                      <Line 
                        type="monotone" 
                        dataKey="money_out" 
                        name="Money Out" 
                        stroke="#ef4444" 
                        strokeWidth={2.5} 
                        dot={{ r: 3 }} 
                        activeDot={{ r: 6 }} 
                      />
                    </LineChart>
                  </ResponsiveContainer>
                ) : (
                  <div className="h-full flex items-center justify-center text-muted-foreground text-sm font-medium">
                    No cash flow data in this period
                  </div>
                )}
              </div>
            </CardContent>
          </Card>

          {/* SECTION 2: Monthly Profit Trend */}
          <Card className="hover:shadow-md transition-shadow">
            <CardHeader className="flex flex-row items-center justify-between pb-2">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <CardTitle className="text-lg font-bold">Monthly Profit Trend</CardTitle>
                  {/* Trend Indicator Badge */}
                  {data.trend_direction && (
                    <span className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold ${
                      data.trend_direction === 'increasing' 
                        ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' 
                        : data.trend_direction === 'decreasing'
                        ? 'bg-rose-50 text-rose-700 border border-rose-200'
                        : 'bg-slate-50 text-slate-700 border border-slate-200'
                    }`}>
                      {data.trend_direction === 'increasing' && <TrendingUp size={12} />}
                      {data.trend_direction === 'decreasing' && <TrendingDown size={12} />}
                      {data.trend_direction.charAt(0).toUpperCase() + data.trend_direction.slice(1)}
                    </span>
                  )}
                </div>
                <p className="text-xs text-muted-foreground mt-0.5">Net profitability over time (rolling 6 months or filtered range)</p>
              </div>
              <ArrowUpRight className="h-5 w-5 text-muted-foreground" />
            </CardHeader>
            <CardContent>
              {/* Area Chart with gradient */}
              <div className="h-[280px] w-full min-w-0">
                {data.profit_trend && data.profit_trend.length > 0 ? (
                  <ResponsiveContainer width="100%" height="100%" minWidth={0}>
                    <AreaChart data={data.profit_trend}>
                      <defs>
                        <linearGradient id="profitGrad" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor="#6366f1" stopOpacity={0.2}/>
                          <stop offset="95%" stopColor="#6366f1" stopOpacity={0}/>
                        </linearGradient>
                      </defs>
                      <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="hsl(var(--border))" />
                      <XAxis 
                        dataKey="name" 
                        tickLine={false} 
                        axisLine={false} 
                        tick={{ fill: 'hsl(var(--muted-foreground))', fontSize: 11 }} 
                        tickFormatter={(val) => {
                          if (!val) return '';
                          const parts = val.split('-');
                          if (parts.length === 2) {
                            return new Date(parts[0], parts[1] - 1).toLocaleString('default', { month: 'short' });
                          }
                          return val;
                        }}
                      />
                      <YAxis 
                        tickLine={false} 
                        axisLine={false} 
                        tick={{ fill: 'hsl(var(--muted-foreground))', fontSize: 11 }}
                        tickFormatter={(value) => `₹${value.toLocaleString('en-IN')}`}
                      />
                      <Tooltip 
                        contentStyle={{ backgroundColor: 'hsl(var(--card))', borderRadius: '8px', border: '1px solid hsl(var(--border))' }}
                        labelFormatter={(val) => {
                          if (!val) return '';
                          const parts = val.split('-');
                          if (parts.length === 2) {
                            return `${new Date(parts[0], parts[1] - 1).toLocaleString('default', { month: 'long' })} ${parts[0]}`;
                          }
                          return val;
                        }}
                        formatter={(value) => [`₹${value.toLocaleString('en-IN')}`, 'Net Profit']}
                      />
                      <Area 
                        type="monotone" 
                        dataKey="profit" 
                        stroke="#6366f1" 
                        strokeWidth={2}
                        fillOpacity={1} 
                        fill="url(#profitGrad)" 
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                ) : (
                  <div className="h-full flex items-center justify-center text-muted-foreground text-sm font-medium">
                    No profit history available
                  </div>
                )}
              </div>
            </CardContent>
          </Card>
        </div>

        {/* Right Column: Business Alerts (30% width on Desktop) */}
        <div className="lg:col-span-1 space-y-6">
          
          {/* Card 1: Pending Collections */}
          <Card className="hover:shadow-md transition-shadow flex flex-col h-[340px] justify-between">
            <div>
              <CardHeader className="flex flex-row items-center justify-between pb-2">
                <div>
                  <CardTitle className="text-lg font-bold">Pending Collections</CardTitle>
                  <p className="text-xs text-muted-foreground mt-0.5">Outstanding customer payments</p>
                </div>
                <AlertCircle className="h-5 w-5 text-orange-500" />
              </CardHeader>
              <CardContent className="pb-2">
                <div className="mb-4">
                  <span className="text-xs font-semibold text-muted-foreground block uppercase tracking-wider">Total Outstanding</span>
                  <span className="text-2xl font-black text-orange-600 mt-0.5">
                    ₹{(data.total_pending_collections || 0).toLocaleString('en-IN')}
                  </span>
                </div>
                
                {/* Client List */}
                <div className="space-y-2 max-h-[140px] overflow-y-auto pr-1">
                  {data.pending_collections && data.pending_collections.length > 0 ? (
                    data.pending_collections.slice(0, 4).map((client, idx) => (
                      <div key={idx} className="flex items-center justify-between py-1.5 border-b border-border last:border-0">
                        <span className="text-sm font-medium text-foreground truncate max-w-[140px]">{client.name}</span>
                        <span className="text-sm font-semibold text-orange-600">₹{client.amount.toLocaleString('en-IN')}</span>
                      </div>
                    ))
                  ) : (
                    <div className="text-center text-xs text-muted-foreground py-6">All client payments collected!</div>
                  )}
                </div>
              </CardContent>
            </div>
            
            <div className="p-6 pt-0 border-t border-border mt-auto flex">
              <Link to="/clients" className="w-full">
                <Button variant="outline" className="w-full text-xs font-semibold gap-1.5 h-8">
                  View All Clients <ChevronRight size={14} />
                </Button>
              </Link>
            </div>
          </Card>

          {/* Card 2: Vendor Dues */}
          <Card className="hover:shadow-md transition-shadow flex flex-col h-[340px] justify-between">
            <div>
              <CardHeader className="flex flex-row items-center justify-between pb-2">
                <div>
                  <CardTitle className="text-lg font-bold">Vendor Dues</CardTitle>
                  <p className="text-xs text-muted-foreground mt-0.5">Unpaid purchases to suppliers</p>
                </div>
                <Clock className="h-5 w-5 text-red-500" />
              </CardHeader>
              <CardContent className="pb-2">
                <div className="mb-4">
                  <span className="text-xs font-semibold text-muted-foreground block uppercase tracking-wider">Total Payables</span>
                  <span className="text-2xl font-black text-red-600 mt-0.5">
                    ₹{(data.total_vendor_dues || 0).toLocaleString('en-IN')}
                  </span>
                </div>
                
                {/* Vendor List */}
                <div className="space-y-2 max-h-[140px] overflow-y-auto pr-1">
                  {data.vendor_dues && data.vendor_dues.length > 0 ? (
                    data.vendor_dues.slice(0, 4).map((vendor, idx) => (
                      <div key={idx} className="flex items-center justify-between py-1.5 border-b border-border last:border-0">
                        <span className="text-sm font-medium text-foreground truncate max-w-[140px]">{vendor.name}</span>
                        <span className="text-sm font-semibold text-red-600">₹{vendor.amount.toLocaleString('en-IN')}</span>
                      </div>
                    ))
                  ) : (
                    <div className="text-center text-xs text-muted-foreground py-6">All supplier bills cleared!</div>
                  )}
                </div>
              </CardContent>
            </div>
            
            <div className="p-6 pt-0 border-t border-border mt-auto flex">
              <Link to="/vendors" className="w-full">
                <Button variant="outline" className="w-full text-xs font-semibold gap-1.5 h-8">
                  View All Vendors <ChevronRight size={14} />
                </Button>
              </Link>
            </div>
          </Card>
        </div>
      </div>

      {/* SECTION 4: Recent Ledger Activity (Full Width) */}
      <Card className="hover:shadow-md transition-shadow mb-6">
        <CardHeader className="flex flex-row items-center justify-between pb-3">
          <div>
            <CardTitle className="text-lg font-bold">Recent Ledger Activity</CardTitle>
            <p className="text-xs text-muted-foreground mt-0.5">Quick ledger transaction log in this range</p>
          </div>
          <BookOpen className="h-5 w-5 text-muted-foreground" />
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto">
            <table className="w-full text-sm border-collapse text-left">
              <thead>
                <tr className="border-b border-border text-muted-foreground font-semibold">
                  <th className="pb-3 pr-4">Date</th>
                  <th className="pb-3 px-4">Transaction Type</th>
                  <th className="pb-3 px-4">Description</th>
                  <th className="pb-3 px-4 text-right">Amount</th>
                  <th className="pb-3 pl-4 text-center">Direction</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {data.recent_ledger && data.recent_ledger.length > 0 ? (
                  data.recent_ledger.map((entry) => {
                    const isIncome = entry.transaction_type === 'INCOME';
                    return (
                      <tr key={entry.id} className="hover:bg-muted/40 transition-colors">
                        <td className="py-3.5 pr-4 text-muted-foreground font-medium">
                          {format(new Date(entry.transaction_date), 'dd MMM yyyy')}
                        </td>
                        <td className="py-3.5 px-4 font-semibold text-foreground">
                          {entry.reference_type === 'Sale' ? 'Client Payment' 
                           : entry.reference_type === 'Purchase' ? 'Vendor Payment' 
                           : entry.reference_type === 'Salary' ? 'Salary Payment'
                           : entry.reference_type === 'Expense' ? `${entry.category || 'Business'} Expense`
                           : entry.reference_type}
                        </td>
                        <td className="py-3.5 px-4 text-muted-foreground truncate max-w-[200px]" title={entry.description}>
                          {entry.description}
                        </td>
                        <td className={`py-3.5 px-4 text-right font-bold ${isIncome ? 'text-emerald-600' : 'text-red-600'}`}>
                          ₹{entry.amount.toLocaleString('en-IN')}
                        </td>
                        <td className="py-3.5 pl-4 text-center">
                          <span className={`inline-flex px-2 py-0.5 rounded text-xs font-black ${
                            isIncome 
                              ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' 
                              : 'bg-rose-50 text-rose-700 border border-rose-200'
                          }`}>
                            {isIncome ? 'IN' : 'OUT'}
                          </span>
                        </td>
                      </tr>
                    );
                  })
                ) : (
                  <tr>
                    <td colSpan={5} className="text-center text-muted-foreground py-8">
                      No ledger records found in this range
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <div className="mt-4 pt-4 border-t border-border flex justify-end">
            <Link to="/ledger">
              <Button variant="outline" className="text-xs font-semibold gap-1.5 h-8">
                View Full Ledger <ChevronRight size={14} />
              </Button>
            </Link>
          </div>
        </CardContent>
      </Card>

      {/* SECTION 5: Recent Sales (Full Width) */}
      <Card className="hover:shadow-md transition-shadow">
        <CardHeader className="flex flex-row items-center justify-between pb-3">
          <div>
            <CardTitle className="text-lg font-bold">Recent Sales</CardTitle>
            <p className="text-xs text-muted-foreground mt-0.5">Overview of latest sales orders logged</p>
          </div>
          <Banknote className="h-5 w-5 text-muted-foreground" />
        </CardHeader>
        <CardContent>
          <div className="space-y-4">
            {data.recent_sales && data.recent_sales.length > 0 ? (
              data.recent_sales.map(sale => (
                <div key={sale.id} className="flex items-center justify-between border-b border-border pb-4 last:border-0 last:pb-0">
                  <div>
                    <p className="text-sm font-semibold text-foreground">{sale.client?.name || 'Unknown Client'}</p>
                    <p className="text-xs text-muted-foreground mt-1 truncate max-w-[280px]" title={sale.work_description}>
                      {sale.work_description}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="text-sm font-bold text-foreground">₹{sale.total_amount.toLocaleString('en-IN')}</p>
                    <p className="text-xs text-muted-foreground mt-1">
                      {format(new Date(sale.date), 'MMM d, yyyy')}
                    </p>
                  </div>
                </div>
              ))
            ) : (
              <div className="text-center text-muted-foreground py-6">No recent sales records</div>
            )}
          </div>
          <div className="mt-5 pt-4 border-t border-border flex justify-end">
            <Link to="/sales">
              <Button variant="outline" className="text-xs font-semibold gap-1.5 h-8">
                View All Sales <ChevronRight size={14} />
              </Button>
            </Link>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
