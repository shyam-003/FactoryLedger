import React, { useState, useEffect } from 'react';
import api from '../../lib/api';
import { format } from 'date-fns';
import { ArrowDownRight, ArrowUpRight, Wallet, TrendingUp, Download } from 'lucide-react';
import toast from 'react-hot-toast';
import { exportLedger } from '../../utils/exportExcel';
import DateRangeFilter from '../../components/DateRangeFilter';
import SummaryCard from '../../components/SummaryCard';

function Ledger() {
  const [entries, setEntries] = useState([]);
  const [summary, setSummary] = useState({ moneyIn: 0, moneyOut: 0, netPosition: 0, count: 0 });
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState({ start: '', end: '' });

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
    try {
      exportLedger(entries, summary, filter);
      toast.success('Ledger exported successfully.');
    } catch (err) {
      toast.error('Failed to export ledger.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex justify-between items-center">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Ledger (Cashbook)</h1>
          <p className="text-gray-500">Track all money in and money out of the business.</p>
        </div>
        <button
          onClick={handleExport}
          className="flex items-center gap-2 px-4 py-2 bg-white border border-gray-300 text-gray-700 rounded-lg hover:bg-gray-50 shadow-sm transition-colors"
        >
          <Download size={18} />
          Export Ledger
        </button>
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

      <div className="bg-white rounded-xl shadow-sm border border-gray-200 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-gray-50 text-gray-500 border-b border-gray-200">
                <th className="p-4 font-medium text-sm">Date</th>
                <th className="p-4 font-medium text-sm">Type</th>
                <th className="p-4 font-medium text-sm">Category</th>
                <th className="p-4 font-medium text-sm">Description</th>
                <th className="p-4 font-medium text-sm">Reference</th>
                <th className="p-4 font-medium text-sm text-right">Amount</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {loading ? (
                <tr>
                  <td colSpan="6" className="p-8 text-center text-gray-500">Loading ledger...</td>
                </tr>
              ) : entries.length === 0 ? (
                <tr>
                  <td colSpan="6" className="p-8 text-center text-gray-500">No transactions found for this period.</td>
                </tr>
              ) : (
                entries.map(entry => (
                  <tr key={entry.id} className="hover:bg-gray-50 transition-colors">
                    <td className="p-4 text-sm whitespace-nowrap">{format(new Date(entry.transaction_date), 'dd MMM yyyy')}</td>
                    <td className="p-4 text-sm">
                      <span className={`inline-flex items-center px-2 py-0.5 rounded text-xs font-medium ${
                        entry.transaction_type === 'INCOME' ? 'bg-green-100 text-green-800' : 'bg-red-100 text-red-800'
                      }`}>
                        {entry.transaction_type}
                      </span>
                    </td>
                    <td className="p-4 text-sm text-gray-600">{entry.category || '-'}</td>
                    <td className="p-4 text-sm font-medium text-gray-900">{entry.description}</td>
                    <td className="p-4 text-sm text-gray-500">{entry.reference_type}</td>
                    <td className={`p-4 text-sm font-medium text-right ${
                      entry.transaction_type === 'INCOME' ? 'text-green-600' : 'text-red-600'
                    }`}>
                      {entry.transaction_type === 'INCOME' ? '+' : '-'}₹{entry.amount.toLocaleString()}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

export default Ledger;
