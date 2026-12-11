import React, { useState, useEffect, useMemo } from 'react';
import api from '../../lib/api';
import { format } from 'date-fns';
import {
  ArrowDownRight,
  ArrowUpRight,
  Wallet,
  Download,
  FileText,
  ShoppingBag,
  Search,
  Filter
} from 'lucide-react';
import toast from 'react-hot-toast';
import DateRangeFilter, { DEFAULT_DATE_FILTER } from '../../components/DateRangeFilter';
import SummaryCard from '../../components/SummaryCard';
import { Button } from '../../components/ui/Button';
import ExportStatementDialog from '../../components/ExportStatementDialog';
import { formatINR } from '../../utils/amount';

const TYPE_CONFIG = {
  SALE: {
    label: 'Sales Invoice',
    badge: 'bg-blue-500/10 text-blue-600 dark:text-blue-400 border-blue-200 dark:border-blue-900/40'
  },
  PAYMENT_IN: {
    label: 'Payment In',
    badge: 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-200 dark:border-emerald-900/40'
  },
  CLIENT_REFUND: {
    label: 'Client Refund',
    badge: 'bg-pink-500/10 text-pink-600 dark:text-pink-400 border-pink-200 dark:border-pink-900/40'
  },
  PURCHASE: {
    label: 'Purchase Bill',
    badge: 'bg-purple-500/10 text-purple-600 dark:text-purple-400 border-purple-200 dark:border-purple-900/40'
  },
  PAYMENT_OUT: {
    label: 'Vendor Payment',
    badge: 'bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-200 dark:border-amber-900/40'
  },
  VENDOR_REFUND: {
    label: 'Vendor Refund',
    badge: 'bg-teal-500/10 text-teal-600 dark:text-teal-400 border-teal-200 dark:border-teal-900/40'
  },
  EXPENSE: {
    label: 'Expense',
    badge: 'bg-rose-500/10 text-rose-600 dark:text-rose-400 border-rose-200 dark:border-rose-900/40'
  },
  SALARY: {
    label: 'Salary',
    badge: 'bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 border-indigo-200 dark:border-indigo-900/40'
  },
  MANUAL_IN: {
    label: 'Income',
    badge: 'bg-teal-500/10 text-teal-600 dark:text-teal-400 border-teal-200 dark:border-teal-900/40'
  },
  MANUAL_OUT: {
    label: 'Outgoing',
    badge: 'bg-slate-500/10 text-slate-600 dark:text-slate-400 border-slate-200 dark:border-slate-800'
  }
};

const STATUS_CONFIG = {
  PAID: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-400 border-emerald-200 dark:border-emerald-800',
  PARTIAL: 'bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-400 border-amber-200 dark:border-amber-800',
  PENDING: 'bg-rose-50 text-rose-700 dark:bg-rose-950/40 dark:text-rose-400 border-rose-200 dark:border-rose-800',
  CREDIT_NOTE: 'bg-purple-50 text-purple-700 border-purple-200',
  DEBIT_NOTE: 'bg-purple-50 text-purple-700 border-purple-200'
};

function Ledger() {
  const [entries, setEntries] = useState([]);
  const [summary, setSummary] = useState({
    totalSales: 0,
    totalPurchases: 0,
    moneyIn: 0,
    moneyOut: 0,
    netCashFlow: 0,
    openingBalance: 0,
    closingBalance: 0,
    count: 0
  });
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState(DEFAULT_DATE_FILTER);
  const [typeFilter, setTypeFilter] = useState('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [isExportOpen, setIsExportOpen] = useState(false);

  const fetchLedger = async () => {
    try {
      setLoading(true);
      const query = new URLSearchParams(filter).toString();
      const res = await api.get(`/ledger?${query}`);
      setEntries(res.data.entries || []);
      setSummary(
        res.data.summary || {
          totalSales: 0,
          totalPurchases: 0,
          moneyIn: 0,
          moneyOut: 0,
          netCashFlow: 0,
          openingBalance: 0,
          closingBalance: 0,
          count: 0
        }
      );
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

  const filteredEntries = useMemo(() => {
    return entries.filter((entry) => {
      if (typeFilter !== 'ALL') {
        if (typeFilter === 'SALES' && entry.type !== 'SALE') return false;
        if (typeFilter === 'PURCHASES' && entry.type !== 'PURCHASE') return false;
        if (typeFilter === 'REFUNDS' && entry.type !== 'CLIENT_REFUND' && entry.type !== 'VENDOR_REFUND') return false;
        if (
          typeFilter === 'RECEIPTS' &&
          entry.type !== 'PAYMENT_IN' &&
          entry.type !== 'VENDOR_REFUND' &&
          entry.type !== 'MANUAL_IN'
        ) {
          return false;
        }
        if (
          typeFilter === 'PAYMENTS' &&
          entry.type !== 'PAYMENT_OUT' &&
          entry.type !== 'CLIENT_REFUND' &&
          entry.type !== 'EXPENSE' &&
          entry.type !== 'SALARY' &&
          entry.type !== 'MANUAL_OUT'
        ) {
          return false;
        }
      }

      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const partyMatch = (entry.party || '').toLowerCase().includes(q);
        const refMatch = (entry.reference || '').toLowerCase().includes(q);
        const descMatch = (entry.description || '').toLowerCase().includes(q);
        const typeMatch = (entry.type_label || entry.type || '').toLowerCase().includes(q);
        return partyMatch || refMatch || descMatch || typeMatch;
      }

      return true;
    });
  }, [entries, typeFilter, searchQuery]);

  const handleExport = () => {
    if (entries.length === 0) {
      toast.error('No data available to export.');
      return;
    }
    setIsExportOpen(true);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-foreground">Master Business Ledger (Daybook)</h1>
          <p className="text-muted-foreground text-sm pt-1">
            Complete audit trail of sales invoices, payments received, purchases, vendor payouts, and expenses.
          </p>
        </div>
        <Button
          onClick={handleExport}
          variant="outline"
          className="flex items-center gap-2 text-sm font-semibold h-10 px-4"
        >
          <Download size={16} />
          Export Master Ledger
        </Button>
      </div>

      <DateRangeFilter onFilterChange={setFilter} />

      {/* 5 Key Metrics Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-4">
        <SummaryCard
          title="Total Sales"
          value={formatINR(summary.totalSales)}
          icon={FileText}
        />
        <SummaryCard
          title="Total Purchases"
          value={formatINR(summary.totalPurchases)}
          icon={ShoppingBag}
        />
        <SummaryCard
          title="Money In"
          value={formatINR(summary.moneyIn)}
          icon={ArrowDownRight}
        />
        <SummaryCard
          title="Money Out"
          value={formatINR(summary.moneyOut)}
          icon={ArrowUpRight}
        />
        <SummaryCard
          title="Cash Balance"
          value={formatINR(summary.closingBalance)}
          icon={Wallet}
          trend={{
            isPositive: (summary.closingBalance || 0) >= 0,
            value: (summary.closingBalance || 0) >= 0 ? 'Surplus' : 'Deficit'
          }}
        />
      </div>

      {/* Filter and Search Bar */}
      <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-3 bg-card p-3 rounded-xl border border-border">
        <div className="flex flex-wrap items-center gap-1.5">
          {[
            { key: 'ALL', label: 'All Activity' },
            { key: 'SALES', label: 'Sales Invoices' },
            { key: 'RECEIPTS', label: 'Customer Payments' },
            { key: 'PURCHASES', label: 'Purchases' },
            { key: 'PAYMENTS', label: 'All Payouts' },
            { key: 'REFUNDS', label: 'Refunds' }
          ].map((tab) => (
            <button
              key={tab.key}
              onClick={() => setTypeFilter(tab.key)}
              className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-all ${
                typeFilter === tab.key
                  ? 'bg-primary text-primary-foreground shadow-sm'
                  : 'text-muted-foreground hover:bg-muted hover:text-foreground'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="relative w-full md:w-64">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <input
            type="text"
            placeholder="Search party, ref, memo..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full pl-9 pr-3 py-1.5 text-xs rounded-lg border border-border bg-background focus:outline-none focus:ring-1 focus:ring-primary"
          />
        </div>
      </div>

      {/* Main Daybook Table */}
      <div className="bg-card rounded-xl border border-border shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[920px] text-left border-collapse">
            <thead>
              <tr className="bg-muted/40 text-muted-foreground border-b border-border">
                <th className="px-4 py-3 font-semibold text-xs uppercase tracking-wider whitespace-nowrap">Date</th>
                <th className="px-4 py-3 font-semibold text-xs uppercase tracking-wider whitespace-nowrap">Type / Ref</th>
                <th className="px-4 py-3 font-semibold text-xs uppercase tracking-wider">Party & Details</th>
                <th className="px-4 py-3 font-semibold text-xs uppercase tracking-wider text-right whitespace-nowrap">Bill / Invoice</th>
                <th className="px-4 py-3 font-semibold text-xs uppercase tracking-wider text-right whitespace-nowrap">Money Out</th>
                <th className="px-4 py-3 font-semibold text-xs uppercase tracking-wider text-right whitespace-nowrap">Money In</th>
                <th className="px-4 py-3 font-semibold text-xs uppercase tracking-wider text-center whitespace-nowrap">Status / Mode</th>
                <th className="px-4 py-3 font-semibold text-xs uppercase tracking-wider text-right whitespace-nowrap">Cash Balance</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {!loading && (filter.start || summary.openingBalance !== 0) && typeFilter === 'ALL' && !searchQuery.trim() && (
                <tr className="bg-muted/25">
                  <td colSpan="7" className="px-4 py-2.5 text-xs italic font-semibold text-muted-foreground">
                    Balance Brought Forward (Opening Cash Balance)
                  </td>
                  <td
                    className={`px-4 py-2.5 text-xs font-bold text-right whitespace-nowrap ${
                      (summary.openingBalance || 0) < 0 ? 'text-rose-600 dark:text-rose-400' : 'text-foreground'
                    }`}
                  >
                    {formatINR(summary.openingBalance)}
                  </td>
                </tr>
              )}

              {loading ? (
                <tr>
                  <td colSpan="8" className="p-8 text-center text-muted-foreground text-sm font-medium">
                    Loading master ledger...
                  </td>
                </tr>
              ) : filteredEntries.length === 0 ? (
                <tr>
                  <td colSpan="8" className="p-8 text-center text-muted-foreground text-sm font-medium">
                    No transactions found for this selection.
                  </td>
                </tr>
              ) : (
                filteredEntries.map((entry) => {
                  const typeCfg = TYPE_CONFIG[entry.type] || {
                    label: entry.type_label || entry.type,
                    badge: 'bg-slate-100 text-slate-700 border-slate-200'
                  };
                  const statusStyle = STATUS_CONFIG[entry.status];
                  const isBill = entry.type === 'SALE' || entry.type === 'PURCHASE';
                  const gstTotal = (entry.cgst_amount || 0) + (entry.sgst_amount || 0) + (entry.igst_amount || 0);
                  const hasBreakdown = isBill && (
                    gstTotal > 0 || (entry.transport_amount || 0) > 0 || (entry.round_off || 0) !== 0
                  );

                  return (
                    <tr key={`${entry.type}-${entry.id}`} className="hover:bg-muted/30 transition-colors">
                      {/* Date */}
                      <td className="px-4 py-3 text-xs font-medium text-muted-foreground whitespace-nowrap align-top">
                        {entry.date ? format(new Date(entry.date), 'dd MMM yyyy') : '—'}
                      </td>

                      {/* Type & Reference */}
                      <td className="px-4 py-3 whitespace-nowrap align-top">
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-semibold border ${typeCfg.badge}`}
                        >
                          {entry.type_label || typeCfg.label}
                        </span>
                        {entry.reference && (
                          <div className="text-[11px] font-mono text-muted-foreground mt-1">
                            {entry.reference}
                          </div>
                        )}
                      </td>

                      {/* Party & Description */}
                      <td className="px-4 py-3 max-w-xs align-top">
                        <div className="text-xs font-semibold text-foreground truncate" title={entry.party}>
                          {entry.party || '—'}
                        </div>
                        <div className="text-xs text-muted-foreground truncate mt-0.5" title={entry.description}>
                          {entry.description || '—'}
                        </div>
                      </td>

                      {/* Bill / Invoice Value (Sales & Purchases only) */}
                      <td className="px-4 py-3 text-xs font-semibold text-right text-foreground whitespace-nowrap align-top">
                        {isBill && entry.doc_value != null ? (
                          <>
                            <div>{formatINR(entry.doc_value)}</div>
                            {hasBreakdown && (
                              <div className="text-[10px] font-normal text-muted-foreground mt-0.5">
                                Tax {formatINR(entry.taxable_amount ?? entry.doc_value)}
                                {gstTotal > 0 ? ` + GST ${formatINR(gstTotal)}` : ''}
                                {(entry.transport_amount || 0) > 0 ? ` + Tr ${formatINR(entry.transport_amount)}` : ''}
                              </div>
                            )}
                          </>
                        ) : (
                          <span className="text-muted-foreground font-normal">—</span>
                        )}
                      </td>

                      {/* Money Out (Debit) */}
                      <td className="px-4 py-3 text-xs font-bold text-right text-rose-600 dark:text-rose-400 whitespace-nowrap align-top">
                        {entry.debit != null ? `-${formatINR(entry.debit)}` : <span className="text-muted-foreground font-normal">—</span>}
                      </td>

                      {/* Money In (Credit) */}
                      <td className="px-4 py-3 text-xs font-bold text-right text-emerald-600 dark:text-emerald-400 whitespace-nowrap align-top">
                        {entry.credit != null ? `+${formatINR(entry.credit)}` : <span className="text-muted-foreground font-normal">—</span>}
                      </td>

                      {/* Status / Mode */}
                      <td className="px-4 py-3 text-center whitespace-nowrap align-top">
                        <div className="inline-flex items-center gap-1.5">
                          {entry.status && (
                            <span
                              className={`px-2 py-0.5 rounded text-[10px] font-bold border ${
                                statusStyle || 'bg-muted text-muted-foreground border-border'
                              }`}
                            >
                              {entry.status.replace(/_/g, ' ')}
                            </span>
                          )}
                          {!isBill && entry.payment_method && entry.payment_method !== '—' && (
                            <span className="text-[10px] font-medium text-muted-foreground bg-muted px-2 py-0.5 rounded border border-border">
                              {entry.payment_method}
                            </span>
                          )}
                          {!entry.status && (isBill || !entry.payment_method || entry.payment_method === '—') && (
                            <span className="text-xs text-muted-foreground">—</span>
                          )}
                        </div>
                      </td>

                      {/* Running Cash Balance */}
                      <td
                        className={`px-4 py-3 text-xs font-bold text-right whitespace-nowrap align-top ${
                          (entry.balance || 0) < 0
                            ? 'text-rose-600 dark:text-rose-400'
                            : 'text-foreground'
                        }`}
                      >
                        {formatINR(entry.balance)}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
            {!loading && filteredEntries.length > 0 && typeFilter === 'ALL' && !searchQuery.trim() && (
              <tfoot>
                <tr className="bg-muted/40 border-t border-border font-bold text-xs">
                  <td colSpan="3" className="px-4 py-3 text-foreground uppercase tracking-wider">
                    Period Totals ({filteredEntries.length} entries)
                  </td>
                  <td className="px-4 py-3 text-right whitespace-nowrap text-foreground">
                    {formatINR((summary.totalSales || 0) + (summary.totalPurchases || 0))}
                  </td>
                  <td className="px-4 py-3 text-right whitespace-nowrap text-rose-600 dark:text-rose-400">
                    -{formatINR(summary.moneyOut)}
                  </td>
                  <td className="px-4 py-3 text-right whitespace-nowrap text-emerald-600 dark:text-emerald-400">
                    +{formatINR(summary.moneyIn)}
                  </td>
                  <td className="px-4 py-3 text-center text-muted-foreground">—</td>
                  <td
                    className={`px-4 py-3 text-right whitespace-nowrap ${
                      (summary.closingBalance || 0) < 0 ? 'text-rose-600 dark:text-rose-400' : 'text-foreground'
                    }`}
                  >
                    {formatINR(summary.closingBalance)}
                  </td>
                </tr>
              </tfoot>
            )}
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

