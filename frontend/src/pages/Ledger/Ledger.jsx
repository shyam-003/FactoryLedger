import React, { useState, useEffect } from 'react';
import api from '../../lib/api';
import { format } from 'date-fns';
import { ArrowDownRight, ArrowUpRight, Wallet, TrendingUp, Download } from 'lucide-react';
import toast from 'react-hot-toast';
import DateRangeFilter from '../../components/DateRangeFilter';
import SummaryCard from '../../components/SummaryCard';
import { Button } from '../../components/ui/Button';
import ExportStatementDialog from '../../components/ExportStatementDialog';

function Ledger() {
  const [entries, setEntries] = useState([]);
  const [summary, setSummary] = useState({ moneyIn: 0, moneyOut: 0, netPosition: 0, count: 0 });
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState({ start: '', end: '' });
  const [isExportOpen, setIsExportOpen] = useState(false);

  const fetchLedger = async () => {
    try {
      setLoading(true);
      const query = new URLSearchParams(filter).toString();
      console.log('[FRONTEND] Fetching ledger entries with query:', query);
      const res = await api.get(`/ledger?${query}`);
      console.log('[FRONTEND] Received ledger entries response:', res.data);
      setEntries(res.data.entries || []);
      setSummary(res.data.summary || { moneyIn: 0, moneyOut: 0, netPosition: 0, count: 0 });
    } catch (error) {
      console.error('[FRONTEND] Failed to fetch ledger entries:', error);
      toast.error('Failed to fetch ledger entries');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchLedger();
  }, [filter]);

  const handleExport = () => {
    if (entries.length === 0) {
      toast.error('No data available to export.');
      return;
    }
    setIsExportOpen(true);
  };

  return (
    <div className="space-y-6">
      <div className="flex justify-between items-center">
        <div>
          <h1 className="text-2xl font-bold text-foreground">Ledger (Cashbook)</h1>
          <p className="text-muted-foreground text-sm pt-1">Track all money in and money out of the business.</p>
        </div>
        <Button
          onClick={handleExport}
          variant="outline"
          className="flex items-center gap-2 text-sm font-semibold h-10 px-4"
        >
          <Download size={16} />
          Export Ledger
        </Button>
      </div>

      <DateRangeFilter onFilterChange={setFilter} />

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
        <SummaryCard 
          title="Money In" 
          value={`₹${summary.moneyIn.toLocaleString()}`} 
          icon={ArrowDownRight} 
        />
        <SummaryCard 
          title="Money Out" 
          value={`₹${summary.moneyOut.toLocaleString()}`} 
          icon={ArrowUpRight} 
        />
        <SummaryCard 
          title="Net Position" 
          value={`₹${summary.netPosition.toLocaleString()}`} 
          icon={Wallet} 
          trend={{ isPositive: summary.netPosition >= 0, value: summary.netPosition >= 0 ? 'Surplus' : 'Deficit' }}
        />
        <SummaryCard 
          title="Total Transactions" 
          value={summary.count} 
          icon={TrendingUp} 
        />
      </div>

      <div className="bg-card rounded-xl border border-border shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-muted/40 text-muted-foreground border-b border-border">
                <th className="p-4 font-semibold text-xs uppercase tracking-wider">Date</th>
                <th className="p-4 font-semibold text-xs uppercase tracking-wider">Type</th>
                <th className="p-4 font-semibold text-xs uppercase tracking-wider">Category</th>
                <th className="p-4 font-semibold text-xs uppercase tracking-wider">Description</th>
                <th className="p-4 font-semibold text-xs uppercase tracking-wider">Reference</th>
                <th className="p-4 font-semibold text-xs uppercase tracking-wider text-right">Amount</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {loading ? (
                <tr>
                  <td colSpan="6" className="p-8 text-center text-muted-foreground text-sm font-medium">Loading ledger...</td>
                </tr>
              ) : entries.length === 0 ? (
                <tr>
                  <td colSpan="6" className="p-8 text-center text-muted-foreground text-sm font-medium">No transactions found for this period.</td>
                </tr>
              ) : (
                entries.map(entry => {
                  const isIncome = entry.transaction_type === 'INCOME';
                  return (
                    <tr key={entry.id} className="hover:bg-muted/30 transition-all duration-150">
                      <td className="p-4 text-xs font-medium text-muted-foreground whitespace-nowrap">
                        {format(new Date(entry.transaction_date), 'dd MMM yyyy')}
                      </td>
                      <td className="p-4 text-sm">
                        <span className={`inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold ${
                          isIncome 
                            ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' 
                            : 'bg-rose-50 text-rose-700 border border-rose-200'
                        }`}>
                          {entry.transaction_type}
                        </span>
                      </td>
                      <td className="p-4 text-xs font-semibold text-muted-foreground">{entry.category || '-'}</td>
                      <td className="p-4 text-sm font-semibold text-foreground">{entry.description}</td>
                      <td className="p-4 text-xs text-muted-foreground font-semibold">{entry.reference_type}</td>
                      <td className={`p-4 text-sm font-bold text-right ${
                        isIncome ? 'text-emerald-600' : 'text-red-600'
                      }`}>
                        {isIncome ? '+' : '-'}₹{entry.amount.toLocaleString('en-IN')}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
      <ExportStatementDialog
        isOpen={isExportOpen}
        onClose={() => setIsExportOpen(false)}
        exportPath="/ledger/export"
      />
    </div>
  );
}

export default Ledger;
