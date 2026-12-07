import React, { useState } from 'react';
import { Check } from 'lucide-react';

export const DEFAULT_DATE_PRESET = 'year';
export const DEFAULT_DATE_FILTER = { start: DEFAULT_DATE_PRESET, end: '' };

const getCurrentIndianFYTooltip = (referenceDate = new Date()) => {
  const fyStartYear = referenceDate.getMonth() >= 3 ? referenceDate.getFullYear() : referenceDate.getFullYear() - 1;
  const fyEndYear = fyStartYear + 1;
  const fyShortEnd = String(fyEndYear).slice(-2);
  return `FY ${fyStartYear}-${fyShortEnd} (1 Apr ${fyStartYear} – 31 Mar ${fyEndYear})`;
};

const quickFilters = [
  { label: 'All Time', value: 'all' },
  { label: 'Today', value: 'today' },
  { label: 'This Week', value: 'week' },
  { label: 'This Month', value: 'month' },
  { label: 'This Quarter', value: 'quarter' },
  { label: 'This Year', value: 'year' },
  { label: 'Custom', value: 'custom' },
];

const DateRangeFilter = ({ onFilterChange, defaultValue = DEFAULT_DATE_PRESET }) => {
  const [activeFilter, setActiveFilter] = useState(defaultValue);
  const [customRange, setCustomRange] = useState({ start: '', end: '' });
  const fyTooltip = getCurrentIndianFYTooltip();

  const handleQuickFilter = (value) => {
    setActiveFilter(value);
    if (value !== 'custom') {
      onFilterChange({ start: value, end: '' });
    }
  };

  const applyCustomFilter = () => {
    if (customRange.start && customRange.end) {
      onFilterChange({ start: customRange.start, end: customRange.end });
    }
  };

  return (
    <div className="bg-card p-4 rounded-xl border border-border shadow-sm mb-6">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        
        {/* Quick Filters */}
        <div className="flex flex-wrap items-center gap-2">
          {quickFilters.map((filter) => (
            <button
              key={filter.value}
              title={filter.value === 'year' ? fyTooltip : undefined}
              onClick={() => handleQuickFilter(filter.value)}
              className={`px-4 py-2 text-sm font-medium rounded-lg transition-all duration-200 ${
                activeFilter === filter.value
                  ? 'bg-primary text-primary-foreground shadow-sm'
                  : 'bg-card text-muted-foreground hover:bg-muted hover:text-foreground border border-border'
              }`}
            >
              {filter.label}
            </button>
          ))}
        </div>

        {/* Custom Range Picker */}
        {activeFilter === 'custom' && (
          <div className="flex flex-wrap items-center gap-3 bg-muted/40 p-2 rounded-lg border border-border">
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold text-muted-foreground">From:</span>
              <input
                type="date"
                value={customRange.start}
                onChange={(e) => setCustomRange({ ...customRange, start: e.target.value })}
                className="text-xs px-2.5 py-1.5 border border-input rounded-lg bg-card text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/20 focus-visible:border-primary transition-all shadow-sm"
              />
            </div>
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold text-muted-foreground">To:</span>
              <input
                type="date"
                value={customRange.end}
                onChange={(e) => setCustomRange({ ...customRange, end: e.target.value })}
                className="text-xs px-2.5 py-1.5 border border-input rounded-lg bg-card text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/20 focus-visible:border-primary transition-all shadow-sm"
              />
            </div>
            <button
              onClick={applyCustomFilter}
              disabled={!customRange.start || !customRange.end}
              className="p-2 bg-primary text-white rounded-lg hover:bg-primary/90 disabled:opacity-50 transition-all shadow-sm flex items-center justify-center"
            >
              <Check size={14} />
            </button>
          </div>
        )}
      </div>
    </div>
  );
};

export default DateRangeFilter;
