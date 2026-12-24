import React, { useRef, useState } from 'react';
import { AlertCircle, Check } from 'lucide-react';
import { Input } from './ui/Input';
import { getIstCalendarParts } from '../utils/reportFilename';
import { getIndiaTodayIso, isoToDmy, validateDateIso } from '../utils/date';

export const DEFAULT_DATE_PRESET = 'year';
export const DEFAULT_DATE_FILTER = { start: DEFAULT_DATE_PRESET, end: '' };

const getCurrentIndianFYTooltip = (referenceDate = new Date()) => {
  const { year, month } = getIstCalendarParts(referenceDate);
  const fyStartYear = month >= 4 ? year : year - 1;
  const fyEndYear = fyStartYear + 1;
  const fyShortEnd = String(fyEndYear).slice(-2);
  const todayDmy = isoToDmy(getIndiaTodayIso(referenceDate));
  return `FY ${fyStartYear}-${fyShortEnd} (April–March: 01/04/${fyStartYear} – ${todayDmy})`;
};

const quickFilters = [
  { label: 'All Time', value: 'all' },
  { label: 'Today', value: 'today' },
  { label: 'This Week', value: 'week' },
  { label: 'This Month', value: 'month' },
  { label: 'This Quarter', value: 'quarter' },
  { label: 'This Financial Year', value: 'year' },
  { label: 'Custom', value: 'custom' },
];

const DateRangeFilter = ({ onFilterChange, defaultValue = DEFAULT_DATE_PRESET }) => {
  const [activeFilter, setActiveFilter] = useState(defaultValue);
  const [customRange, setCustomRange] = useState({ start: '', end: '' });
  const [inputErrors, setInputErrors] = useState({ start: '', end: '' });
  const [submitError, setSubmitError] = useState('');
  const lastAppliedRef = useRef({ start: defaultValue, end: '' });
  const todayIso = getIndiaTodayIso();
  const fyTooltip = getCurrentIndianFYTooltip();

  const isStartFuture = Boolean(customRange.start && customRange.start > todayIso);
  const isEndFuture = Boolean(customRange.end && customRange.end > todayIso);
  const isReversed = Boolean(customRange.start && customRange.end && customRange.start > customRange.end);
  const validationError =
    inputErrors.start ||
    inputErrors.end ||
    (isStartFuture ? `Start date cannot be after today (${isoToDmy(todayIso)}).` : '') ||
    (isEndFuture ? `End date cannot be after today (${isoToDmy(todayIso)}).` : '') ||
    (isReversed ? 'Start date cannot be after end date.' : '') ||
    submitError;

  const handleQuickFilter = (value) => {
    setActiveFilter(value);
    setInputErrors({ start: '', end: '' });
    setSubmitError('');
    if (value !== 'custom') {
      if (lastAppliedRef.current.start === value && lastAppliedRef.current.end === '') {
        return;
      }
      const next = { start: value, end: '' };
      lastAppliedRef.current = next;
      onFilterChange(next);
    }
  };

  const applyCustomFilter = () => {
    if (inputErrors.start || inputErrors.end) {
      return;
    }
    if (!customRange.start || !customRange.end) {
      setSubmitError('Please select both start and end dates.');
      return;
    }
    const startErr = validateDateIso(customRange.start, { label: 'Start date', allowFuture: false });
    if (startErr) {
      setSubmitError(startErr);
      return;
    }
    const endErr = validateDateIso(customRange.end, { label: 'End date', allowFuture: false });
    if (endErr) {
      setSubmitError(endErr);
      return;
    }
    if (customRange.start > customRange.end) {
      setSubmitError('Start date cannot be after end date.');
      return;
    }

    setSubmitError('');
    if (
      lastAppliedRef.current.start === customRange.start &&
      lastAppliedRef.current.end === customRange.end
    ) {
      return;
    }
    const next = { start: customRange.start, end: customRange.end };
    lastAppliedRef.current = next;
    onFilterChange(next);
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
          <div className="flex flex-col items-start md:items-end gap-1.5">
            <div className={`flex flex-wrap items-center gap-3 bg-muted/40 p-2 rounded-lg border ${validationError ? 'border-red-300' : 'border-border'}`}>
              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold text-muted-foreground">From:</span>
                <Input
                  type="date"
                  max={todayIso}
                  value={customRange.start}
                  onChange={(e) => {
                    setSubmitError('');
                    setCustomRange((prev) => ({ ...prev, start: e.target.value }));
                  }}
                  onValidationError={(msg) => {
                    setSubmitError('');
                    setInputErrors((prev) => ({ ...prev, start: msg }));
                  }}
                  className="h-8 w-36 text-xs px-2.5 py-1.5"
                />
              </div>
              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold text-muted-foreground">To:</span>
                <Input
                  type="date"
                  max={todayIso}
                  value={customRange.end}
                  onChange={(e) => {
                    setSubmitError('');
                    setCustomRange((prev) => ({ ...prev, end: e.target.value }));
                  }}
                  onValidationError={(msg) => {
                    setSubmitError('');
                    setInputErrors((prev) => ({ ...prev, end: msg }));
                  }}
                  className="h-8 w-36 text-xs px-2.5 py-1.5"
                />
              </div>
              <button
                type="button"
                onClick={applyCustomFilter}
                disabled={Boolean(inputErrors.start || inputErrors.end || isStartFuture || isEndFuture || isReversed)}
                title="Apply date range"
                className="p-2 bg-primary text-white rounded-lg hover:bg-primary/90 disabled:opacity-50 transition-all shadow-sm flex items-center justify-center"
              >
                <Check size={14} />
              </button>
            </div>
            {validationError && (
              <p role="alert" className="flex items-center gap-1.5 text-xs font-medium text-red-600 px-1">
                <AlertCircle size={13} className="shrink-0" />
                <span>{validationError}</span>
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

export default DateRangeFilter;
