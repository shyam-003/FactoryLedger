import { useEffect, useState } from 'react';
import { FileSpreadsheet, Printer, RotateCcw } from 'lucide-react';
import toast from 'react-hot-toast';
import { Modal } from './ui/Modal';
import { Button } from './ui/Button';
import {
  BALANCE_FILTERS,
  DEFAULT_PRINT_SECTIONS,
  SORT_OPTIONS,
  exportPartyReportExcel,
  getDefaultSelectedColumns,
  getPartyColumnDefinitions,
  printPartyReport,
} from '../utils/partyReport';

const SECTION_OPTIONS = [
  { key: 'header', label: 'Company Header & Report Title' },
  { key: 'meta', label: 'Printed Date & Filter Details' },
  { key: 'summary', label: 'Top Summary Cards' },
  { key: 'grandTotal', label: 'Grand Total Row' },
  { key: 'footer', label: 'Footer Timestamp' },
];

function getStorageKey(type) {
  return `party_print_prefs_${type}`;
}

function loadPreferences(type) {
  const defaults = {
    columns: getDefaultSelectedColumns(type),
    sections: { ...DEFAULT_PRINT_SECTIONS },
  };
  try {
    const raw = localStorage.getItem(getStorageKey(type));
    if (!raw) return defaults;
    const parsed = JSON.parse(raw);
    return {
      columns: { ...defaults.columns, ...(parsed.columns || {}) },
      sections: { ...defaults.sections, ...(parsed.sections || {}) },
    };
  } catch {
    return defaults;
  }
}

export default function PrintPartyReportDialog({
  isOpen,
  onClose,
  parties = [],
  type = 'clients',
  balanceFilter = 'all',
  sortBy = 'default',
  searchQuery = '',
}) {
  const isClient = type === 'clients';
  const entityLabel = isClient ? 'Clients' : 'Vendors';
  const columnDefs = getPartyColumnDefinitions(type);

  const [columns, setColumns] = useState(() => loadPreferences(type).columns);
  const [sections, setSections] = useState(() => loadPreferences(type).sections);

  useEffect(() => {
    if (isOpen) {
      const prefs = loadPreferences(type);
      setColumns(prefs.columns);
      setSections(prefs.sections);
    }
  }, [isOpen, type]);

  const savePrefs = (nextCols, nextSecs) => {
    try {
      localStorage.setItem(
        getStorageKey(type),
        JSON.stringify({ columns: nextCols, sections: nextSecs })
      );
    } catch {
      // Ignore storage quota errors
    }
  };

  const toggleColumn = (key) => {
    setColumns((prev) => {
      const next = { ...prev, [key]: !prev[key] };
      savePrefs(next, sections);
      return next;
    });
  };

  const toggleSection = (key) => {
    setSections((prev) => {
      const next = { ...prev, [key]: !prev[key] };
      savePrefs(columns, next);
      return next;
    });
  };

  const applyCompactCallList = () => {
    const nextCols = {};
    for (const def of columnDefs) {
      nextCols[def.key] = ['index', 'company_name', 'phone', 'pending'].includes(def.key);
    }
    const nextSecs = {
      header: true,
      meta: true,
      summary: false,
      grandTotal: true,
      footer: true,
    };
    setColumns(nextCols);
    setSections(nextSecs);
    savePrefs(nextCols, nextSecs);
  };

  const resetDefaults = () => {
    const nextCols = getDefaultSelectedColumns(type);
    const nextSecs = { ...DEFAULT_PRINT_SECTIONS };
    setColumns(nextCols);
    setSections(nextSecs);
    savePrefs(nextCols, nextSecs);
  };

  const selectAllColumns = () => {
    const nextCols = {};
    for (const def of columnDefs) nextCols[def.key] = true;
    setColumns(nextCols);
    savePrefs(nextCols, sections);
  };

  const handlePrint = () => {
    if (!parties.length) {
      toast.error(`No ${entityLabel.toLowerCase()} to print`);
      return;
    }
    printPartyReport({
      parties,
      type,
      balanceFilter,
      searchQuery,
      columns,
      sections,
    });
    onClose();
  };

  const handleExportExcel = () => {
    if (!parties.length) {
      toast.error(`No ${entityLabel.toLowerCase()} to export`);
      return;
    }
    exportPartyReportExcel({
      parties,
      type,
      balanceFilter,
      columns,
    });
    toast.success(`${entityLabel} Excel exported`);
    onClose();
  };

  const filterLabel = BALANCE_FILTERS.find((f) => f.key === balanceFilter)?.label || 'All';
  const sortLabel = SORT_OPTIONS.find((s) => s.key === sortBy)?.label || 'Recent First';

  return (
    <Modal isOpen={isOpen} onClose={onClose} title={`Print / Export ${entityLabel} Report`}>
      <div className="space-y-5">
        {/* Active scope banner */}
        <div className="p-3 rounded-lg bg-muted/50 border border-border text-xs text-muted-foreground space-y-1">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-semibold text-foreground">
              {parties.length} {entityLabel.toLowerCase()} ready
            </span>
            <span>
              Filter: <strong className="text-foreground">{filterLabel}</strong> · Sort:{' '}
              <strong className="text-foreground">{sortLabel}</strong>
            </span>
          </div>
          {searchQuery.trim() && (
            <div>
              Search: <strong className="text-foreground">"{searchQuery.trim()}"</strong>
            </div>
          )}
        </div>

        {/* Quick Presets */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">
            Quick Presets
          </span>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={resetDefaults}
              className="px-2.5 py-1 text-xs font-semibold rounded-md border border-border bg-card hover:bg-muted text-foreground transition-colors"
            >
              Standard Report
            </button>
            <button
              type="button"
              onClick={applyCompactCallList}
              className="px-2.5 py-1 text-xs font-semibold rounded-md border border-border bg-card hover:bg-muted text-foreground transition-colors"
            >
              Call List (Name + Phone + Pending)
            </button>
          </div>
        </div>

        {/* Columns Selection */}
        <div className="space-y-2.5">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-bold uppercase tracking-wide text-foreground">
              Columns to Include
            </h3>
            <div className="flex items-center gap-3 text-xs">
              <button
                type="button"
                onClick={selectAllColumns}
                className="text-primary font-semibold hover:underline"
              >
                Select all
              </button>
              <button
                type="button"
                onClick={resetDefaults}
                className="inline-flex items-center gap-1 text-muted-foreground hover:text-foreground font-medium"
              >
                <RotateCcw className="h-3 w-3" /> Reset
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2 p-3 rounded-xl border border-border bg-muted/20">
            <label className="flex items-center gap-2 text-xs text-muted-foreground cursor-not-allowed">
              <input type="checkbox" checked disabled className="rounded border-border accent-primary" />
              <span className="font-semibold text-foreground">{isClient ? 'Client Name' : 'Vendor Name'}</span>
              <span className="text-[10px]">(required)</span>
            </label>

            {columnDefs.map((col) => (
              <label
                key={col.key}
                className="flex items-center gap-2 text-xs text-foreground cursor-pointer select-none hover:text-primary"
              >
                <input
                  type="checkbox"
                  checked={Boolean(columns[col.key])}
                  onChange={() => toggleColumn(col.key)}
                  className="rounded border-border accent-primary cursor-pointer"
                />
                <span>{col.label}</span>
              </label>
            ))}
          </div>
        </div>

        {/* Report Features / Sections */}
        <div className="space-y-2.5">
          <h3 className="text-xs font-bold uppercase tracking-wide text-foreground">
            Print Sections &amp; Features
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 p-3 rounded-xl border border-border bg-muted/20">
            {SECTION_OPTIONS.map((sec) => (
              <label
                key={sec.key}
                className="flex items-center gap-2 text-xs text-foreground cursor-pointer select-none hover:text-primary"
              >
                <input
                  type="checkbox"
                  checked={Boolean(sections[sec.key])}
                  onChange={() => toggleSection(sec.key)}
                  className="rounded border-border accent-primary cursor-pointer"
                />
                <span>{sec.label}</span>
              </label>
            ))}
          </div>
        </div>

        {/* Actions */}
        <div className="flex flex-wrap items-center justify-end gap-2 pt-3 border-t border-border">
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="button" variant="outline" onClick={handleExportExcel} className="gap-1.5">
            <FileSpreadsheet size={15} /> Export Excel
          </Button>
          <Button type="button" onClick={handlePrint} className="gap-1.5">
            <Printer size={15} /> Print / Save PDF
          </Button>
        </div>
      </div>
    </Modal>
  );
}
