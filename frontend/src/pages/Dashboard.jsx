import { format } from 'date-fns';
import {
  AlertCircle,
  ArrowUpRight,
  Banknote,
  ChevronRight,
  Clock,
  TrendingDown,
  TrendingUp
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { round2 } from '../utils/amount';
import {
  Area,
  AreaChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis
} from 'recharts';
import DateRangeFilter, { DEFAULT_DATE_FILTER } from '../components/DateRangeFilter';
import { Button } from '../components/ui/Button';
import { Card, CardContent, CardHeader, CardTitle } from '../components/ui/Card';
import api from '../lib/api';

function getDuplicatePartyNames(items = []) {
  const counts = new Map();
  for (const item of items) {
    const key = String(item?.name || '').trim().toLowerCase();
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  const duplicates = new Set();
  for (const [key, count] of counts.entries()) {
    if (count > 1) duplicates.add(key);
  }
  return duplicates;
}

const CustomTooltip = ({ active, payload, label }) => {
  if (active && payload && payload.length) {
    const formattedLabel = (() => {
      if (!label) return '';
      const parts = label.split('-');
      if (parts.length === 3) {
        return format(new Date(label), 'dd/MM/yyyy');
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
  const [filter, setFilter] = useState(DEFAULT_DATE_FILTER);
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

  const topPendingCollections = (data.pending_collections || []).slice(0, 5);
  const duplicateClientNames = getDuplicatePartyNames(topPendingCollections);
  const topVendorDues = (data.vendor_dues || []).slice(0, 5);
  const duplicateVendorNames = getDuplicatePartyNames(topVendorDues);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-bold tracking-tight">Dashboard</h1>
        <p className="text-muted-foreground pt-2 text-sm">Real-time overview of your factory logistics and finances</p>
      </div>
      
      <DateRangeFilter onFilterChange={setFilter} />

      {/* Metric Cards section */}
      <div className="grid grid-cols-1 gap-6 md:grid-cols-2 mb-6 animate-fade-in">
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
              {userRole === 'OWNER' && (
                <div className="flex justify-between text-muted-foreground">
                  <span>Salary Paid</span>
                  <span>₹{(data.total_salaries_paid || 0).toLocaleString('en-IN')}</span>
                </div>
              )}
              <div className="flex justify-between text-muted-foreground">
                <span>Expense</span>
                <span>₹{(data.total_operational_expenses || 0).toLocaleString('en-IN')}</span>
              </div>
              <div className="flex justify-between font-semibold text-foreground pt-1 border-t">
                <span>Total Expense (Salary + Expense)</span>
                <span className="text-red-600">₹{round2((data.total_salaries_paid || 0) + (data.total_operational_expenses || 0)).toLocaleString('en-IN')}</span>
              </div>
              <div className="flex justify-between text-muted-foreground pt-1">
                <span>Total Vendor Payment</span>
                <span>₹{(data.total_vendor_paid || 0).toLocaleString('en-IN')}</span>
              </div>
              <div className="flex justify-between text-muted-foreground">
                <span>Total Sales</span>
                <span>₹{(data.total_sales || 0).toLocaleString('en-IN')}</span>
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

      {/* Pending Collections & Vendor Dues (Adjacent Side-by-Side) */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mb-6 animate-fade-in">
        {/* Pending Collections */}
        <Card className="hover:shadow-md transition-shadow flex flex-col justify-between min-h-[340px]">
          <div>
            <CardHeader className="flex flex-row items-center justify-between pb-2">
              <div>
                <div className="flex items-center gap-2">
                  <CardTitle className="text-lg font-bold">Pending Collections</CardTitle>
                  <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium bg-muted text-muted-foreground border border-border">
                    All time
                  </span>
                </div>
                <p className="text-xs text-muted-foreground mt-0.5">All-time outstanding customer payments</p>
              </div>
              <AlertCircle className="h-5 w-5 text-orange-500" />
            </CardHeader>
            <CardContent className="pb-2">
              <div className="mb-4 pb-4 border-b border-border">
                <span className="text-xs font-semibold text-muted-foreground block uppercase tracking-wider">Total Outstanding</span>
                <span className="text-2xl font-black text-orange-600 block mt-1">
                  ₹{(data.total_pending_collections || 0).toLocaleString('en-IN')}
                </span>
              </div>

              {/* Client List */}
              <div className="space-y-1 max-h-[160px] overflow-y-auto pr-1">
                {topPendingCollections.length > 0 ? (
                  topPendingCollections.map((client) => {
                    const isDuplicate = duplicateClientNames.has(String(client.name || '').trim().toLowerCase());
                    const shortId = client.id ? String(client.id).slice(0, 6) : '';
                    return (
                      <div key={client.id} className="flex items-center justify-between gap-2 py-2 px-2 -mx-2 rounded-lg hover:bg-muted/60 transition-colors border-b border-border last:border-0">
                        <div className="flex items-center gap-1.5 min-w-0 max-w-[200px]">
                          <span className="text-sm font-medium text-foreground truncate">{client.name}</span>
                          {isDuplicate && shortId && (
                            <span className="text-[11px] font-mono text-muted-foreground shrink-0">#{shortId}</span>
                          )}
                        </div>
                        <span className="text-sm font-semibold text-orange-600 shrink-0">₹{client.amount.toLocaleString('en-IN')}</span>
                      </div>
                    );
                  })
                ) : (
                  <div className="text-center text-xs text-muted-foreground py-6">All client payments collected!</div>
                )}
              </div>
            </CardContent>
          </div>
          
          <div className="p-6 pt-2 border-t border-border mt-auto flex">
            <Link to="/clients" className="w-full">
              <Button variant="outline" className="w-full text-xs font-semibold gap-1.5 h-8">
                View All Clients <ChevronRight size={14} />
              </Button>
            </Link>
          </div>
        </Card>

        {/* Vendor Dues */}
        <Card className="hover:shadow-md transition-shadow flex flex-col justify-between min-h-[340px]">
          <div>
            <CardHeader className="flex flex-row items-center justify-between pb-2">
              <div>
                <div className="flex items-center gap-2">
                  <CardTitle className="text-lg font-bold">Vendor Dues</CardTitle>
                  <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium bg-muted text-muted-foreground border border-border">
                    All time
                  </span>
                </div>
                <p className="text-xs text-muted-foreground mt-0.5">All-time unpaid purchases to suppliers</p>
              </div>
              <Clock className="h-5 w-5 text-red-500" />
            </CardHeader>
            <CardContent className="pb-2">
              <div className="mb-4 pb-4 border-b border-border">
                <span className="text-xs font-semibold text-muted-foreground block uppercase tracking-wider">Total Payables</span>
                <span className="text-2xl font-black text-red-600 block mt-1">
                  ₹{(data.total_vendor_dues || 0).toLocaleString('en-IN')}
                </span>
              </div>

              {/* Vendor List */}
              <div className="space-y-1 max-h-[160px] overflow-y-auto pr-1">
                {topVendorDues.length > 0 ? (
                  topVendorDues.map((vendor) => {
                    const isDuplicate = duplicateVendorNames.has(String(vendor.name || '').trim().toLowerCase());
                    const shortId = vendor.id ? String(vendor.id).slice(0, 6) : '';
                    return (
                      <div key={vendor.id} className="flex items-center justify-between gap-2 py-2 px-2 -mx-2 rounded-lg hover:bg-muted/60 transition-colors border-b border-border last:border-0">
                        <div className="flex items-center gap-1.5 min-w-0 max-w-[200px]">
                          <span className="text-sm font-medium text-foreground truncate">{vendor.name}</span>
                          {isDuplicate && shortId && (
                            <span className="text-[11px] font-mono text-muted-foreground shrink-0">#{shortId}</span>
                          )}
                        </div>
                        <span className="text-sm font-semibold text-red-600 shrink-0">₹{vendor.amount.toLocaleString('en-IN')}</span>
                      </div>
                    );
                  })
                ) : (
                  <div className="text-center text-xs text-muted-foreground py-6">All supplier bills cleared!</div>
                )}
              </div>
            </CardContent>
          </div>
          
          <div className="p-6 pt-2 border-t border-border mt-auto flex">
            <Link to="/vendors" className="w-full">
              <Button variant="outline" className="w-full text-xs font-semibold gap-1.5 h-8">
                View All Vendors <ChevronRight size={14} />
              </Button>
            </Link>
          </div>
        </Card>
      </div>

      {/* Financial Plots & Trend Charts (Stacked One Below the Other) */}
      <div className="grid grid-cols-1 gap-6 mb-6 animate-fade-in">
        
        {/* Plot 1: Cash Flow Trend */}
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
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-6 p-3.5 bg-muted/40 rounded-xl border border-border">
              <div className="flex flex-col">
                <span className="text-[11px] font-medium text-muted-foreground">Money In</span>
                <span className="text-base font-bold text-emerald-600 mt-0.5">
                  ₹{(data.total_received || 0).toLocaleString('en-IN')}
                </span>
              </div>
              <div className="flex flex-col">
                <span className="text-[11px] font-medium text-muted-foreground">Money Out</span>
                <span className="text-base font-bold text-red-600 mt-0.5">
                  ₹{round2((data.total_vendor_paid || 0) + (data.total_operational_expenses || 0) + (data.total_salaries_paid || 0)).toLocaleString('en-IN')}
                </span>
              </div>
              <div className="flex flex-col">
                <span className="text-[11px] font-medium text-muted-foreground">Net Cash Flow</span>
                <span className={`text-base font-bold mt-0.5 ${(data.net_profit || 0) >= 0 ? 'text-emerald-600' : 'text-red-600'}`}>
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
                          const [, month, day] = parts;
                          return `${day}/${month}`;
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

        {/* Plot 2: Monthly Profit Trend */}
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
            <div className="h-[355px] w-full min-w-0">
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
    </div>
  );
}
