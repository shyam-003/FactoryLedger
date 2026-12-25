import {
  AlertCircle,
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  FileSpreadsheet,
  Loader2,
  Pencil,
  RefreshCw,
  Upload,
  X
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import api from '../lib/api';
import {
  annotateDuplicateRows,
  autoMapColumns,
  buildColumnOptions,
  detectHeaderRowIndex,
  parseAccountSheetRows,
  parseWorkbookBuffer,
  revalidatePreviewRow
} from '../utils/accountExcelParser';
import { isValidDecimalInput, round2 } from '../utils/amount';
import { formatDate, getIndiaTodayIso } from '../utils/date';
import { Button } from './ui/Button';
import { Input, Label } from './ui/Input';
import { Modal } from './ui/Modal';

const MAPPING_FIELDS = [
  { key: 'date', label: 'Date', required: true },
  { key: 'description', label: 'Description', required: true },
  { key: 'debit', label: 'Debit (Spent)', required: false },
  { key: 'credit', label: 'Credit (Received)', required: false },
  { key: 'mode', label: 'Mode of Payment', required: false },
  { key: 'project', label: 'Project', required: false },
  { key: 'remarks', label: 'Remarks', required: false }
];

const INITIAL_PREVIEW_LIMIT = 200;

function generateImportId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `imp-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
}

function formatSignedINR(value) {
  const num = round2(value || 0);
  const abs = Math.abs(num).toLocaleString('en-IN', { maximumFractionDigits: 2 });
  return num < 0 ? `-₹${abs}` : `₹${abs}`;
}

export default function AccountExcelImportModal({
  isOpen,
  onClose,
  accountId,
  accountName,
  projectOptions = [],
  onImported
}) {
  const fileInputRef = useRef(null);
  const todayIso = getIndiaTodayIso();

  const [fileName, setFileName] = useState('');
  const [sheets, setSheets] = useState([]);
  const [selectedSheetName, setSelectedSheetName] = useState('');
  const [headerRowIndex, setHeaderRowIndex] = useState(0);
  const [mapping, setMapping] = useState({
    date: -1,
    mode: -1,
    description: -1,
    project: -1,
    debit: -1,
    credit: -1,
    remarks: -1
  });
  const [fillBlankDates, setFillBlankDates] = useState(true);
  const [skipDuplicates, setSkipDuplicates] = useState(true);
  const [defaultProject, setDefaultProject] = useState('');
  const [manualOverrides, setManualOverrides] = useState(() => new Map());
  const [rowEdits, setRowEdits] = useState(() => new Map());
  const [editingRowKey, setEditingRowKey] = useState(null);
  const [editDraft, setEditDraft] = useState({
    date: '',
    mode: '',
    description: '',
    project: '',
    debit: '',
    credit: '',
    remarks: ''
  });
  const [previewFilter, setPreviewFilter] = useState('all'); // 'all' | 'new' | 'duplicates' | 'similar' | 'errors'
  const [showAllRows, setShowAllRows] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [importing, setImporting] = useState(false);
  const importingRef = useRef(false);

  // Stable idempotency key for the current import attempt (kept on retry, regenerated on new file or row edits)
  const importIdRef = useRef(generateImportId());
  const committedPayloadSignatureRef = useRef(null);

  // Full list of existing entries in this account (all-time) for accurate duplicate detection
  const [existingEntries, setExistingEntries] = useState([]);
  const [duplicateCheckStatus, setDuplicateCheckStatus] = useState('idle'); // 'idle' | 'loading' | 'succeeded' | 'failed'
  const [duplicateCheckError, setDuplicateCheckError] = useState('');
  const dupCheckSeqRef = useRef(0);
  const loadingExisting = duplicateCheckStatus === 'loading';

  const resetState = () => {
    setFileName('');
    setSheets([]);
    setSelectedSheetName('');
    setHeaderRowIndex(0);
    setMapping({
      date: -1,
      mode: -1,
      description: -1,
      project: -1,
      debit: -1,
      credit: -1,
      remarks: -1
    });
    setFillBlankDates(true);
    setSkipDuplicates(true);
    setDefaultProject('');
    setManualOverrides(new Map());
    setRowEdits(new Map());
    setEditingRowKey(null);
    setPreviewFilter('all');
    setShowAllRows(false);
    setImporting(false);
    importingRef.current = false;
    importIdRef.current = generateImportId();
    committedPayloadSignatureRef.current = null;
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const runDuplicateCheck = useCallback(async () => {
    if (!accountId) return;
    const seq = ++dupCheckSeqRef.current;
    setDuplicateCheckStatus('loading');
    setDuplicateCheckError('');
    try {
      const resp = await api.get(`/accounts/${accountId}?start=all&all=true`);
      if (seq !== dupCheckSeqRef.current) return;
      setExistingEntries(resp.data?.entries || []);
      setDuplicateCheckStatus('succeeded');
      setDuplicateCheckError('');
    } catch (err) {
      if (seq !== dupCheckSeqRef.current) return;
      console.error('Failed to check existing entries for duplicates', err);
      setExistingEntries([]);
      setDuplicateCheckStatus('failed');
      setDuplicateCheckError(
        err.response?.data?.error || 'Could not load existing entries to check for duplicates.'
      );
    }
  }, [accountId]);

  useEffect(() => {
    if (!isOpen || !accountId) {
      dupCheckSeqRef.current += 1;
      setDuplicateCheckStatus('idle');
      setDuplicateCheckError('');
      return;
    }
    importIdRef.current = generateImportId();
    committedPayloadSignatureRef.current = null;
    runDuplicateCheck();
    return () => {
      dupCheckSeqRef.current += 1;
    };
  }, [isOpen, accountId, runDuplicateCheck]);

  const handleClose = () => {
    if (importing) return;
    resetState();
    onClose();
  };

  const activeRows = useMemo(() => {
    const activeSheet = sheets.find((s) => s.name === selectedSheetName) || sheets[0] || null;
    return activeSheet?.rows || [];
  }, [sheets, selectedSheetName]);

  const applySheetDefaults = (sheetRows) => {
    const detectedIdx = detectHeaderRowIndex(sheetRows);
    const detectedMap = autoMapColumns(sheetRows[detectedIdx] || []);
    setHeaderRowIndex(detectedIdx);
    setMapping(detectedMap);
    setManualOverrides(new Map());
    setRowEdits(new Map());
    setEditingRowKey(null);
    setPreviewFilter('all');
    setShowAllRows(false);
  };

  const handleFile = async (file) => {
    if (!file) return;
    try {
      const buffer = await file.arrayBuffer();
      const parsed = parseWorkbookBuffer(buffer);
      if (!parsed.sheets.length) {
        toast.error('No worksheets found in this file.');
        return;
      }
      if (fileName) {
        importIdRef.current = generateImportId();
      }
      committedPayloadSignatureRef.current = null;
      setFileName(file.name);
      setSheets(parsed.sheets);
      setSelectedSheetName(parsed.defaultSheetName);
      const firstSheet = parsed.sheets.find((s) => s.name === parsed.defaultSheetName) || parsed.sheets[0];
      applySheetDefaults(firstSheet?.rows || []);
    } catch (err) {
      console.error('Failed to parse workbook', err);
      toast.error('Could not read file. Please upload a valid .xlsx, .xls, or .csv file.');
    }
  };

  const handleSheetChange = (nextSheetName) => {
    setSelectedSheetName(nextSheetName);
    const nextSheet = sheets.find((s) => s.name === nextSheetName);
    applySheetDefaults(nextSheet?.rows || []);
  };

  const handleHeaderRowChange = (nextRowNum) => {
    const idx = Math.max(0, Math.min(activeRows.length - 1, Number(nextRowNum) - 1));
    setHeaderRowIndex(idx);
    setMapping(autoMapColumns(activeRows[idx] || []));
    setManualOverrides(new Map());
    setRowEdits(new Map());
    setEditingRowKey(null);
  };

  const columnOptions = useMemo(
    () => buildColumnOptions(activeRows, headerRowIndex),
    [activeRows, headerRowIndex]
  );

  const hasRequiredMapping =
    mapping.date >= 0 &&
    mapping.description >= 0 &&
    (mapping.debit >= 0 || mapping.credit >= 0);

  const { parsedRows: rawParsedRows, stats: rawStats } = useMemo(() => {
    if (!activeRows.length || !hasRequiredMapping) {
      return {
        parsedRows: [],
        stats: {
          totalRows: 0,
          validCount: 0,
          errorCount: 0,
          skippedEmpty: 0,
          skippedSummary: 0,
          totalDebit: 0,
          totalCredit: 0,
          netBalance: 0
        }
      };
    }
    return parseAccountSheetRows({
      rows: activeRows,
      headerRowIndex,
      mapping,
      fillBlankDates,
      todayIso
    });
  }, [activeRows, headerRowIndex, mapping, fillBlankDates, hasRequiredMapping, todayIso]);

  const { parsedRows, stats } = useMemo(() => {
    if (rowEdits.size === 0) {
      return { parsedRows: rawParsedRows, stats: rawStats };
    }
    let validCount = 0;
    let errorCount = 0;
    let totalDebit = 0;
    let totalCredit = 0;
    let errorDebit = 0;
    let errorCredit = 0;
    const merged = rawParsedRows.map((row) => {
      const edits = rowEdits.get(row.key);
      const resolved = edits ? revalidatePreviewRow(row, edits, todayIso) : row;
      if (resolved.isValid) {
        validCount += 1;
        if (resolved.debit) totalDebit = round2(totalDebit + resolved.debit);
        if (resolved.credit) totalCredit = round2(totalCredit + resolved.credit);
      } else {
        errorCount += 1;
        if (resolved.debit) errorDebit = round2(errorDebit + resolved.debit);
        if (resolved.credit) errorCredit = round2(errorCredit + resolved.credit);
      }
      return resolved;
    });
    return {
      parsedRows: merged,
      stats: {
        ...rawStats,
        totalRows: merged.length,
        validCount,
        errorCount,
        totalDebit,
        totalCredit,
        errorDebit,
        errorCredit,
        netBalance: round2(totalCredit - totalDebit)
      }
    };
  }, [rawParsedRows, rawStats, rowEdits, todayIso]);

  const startInlineEdit = (row) => {
    setEditingRowKey(row.key);
    setEditDraft({
      date: row.date || '',
      mode: row.mode || '',
      description: row.description || '',
      project: row.project || '',
      debit: row.debit != null ? String(row.debit) : '',
      credit: row.credit != null ? String(row.credit) : '',
      remarks: row.remarks || ''
    });
  };

  const cancelInlineEdit = () => {
    setEditingRowKey(null);
  };

  const saveInlineEdit = (row) => {
    const candidate = revalidatePreviewRow(row, editDraft, todayIso);
    if (!candidate.isValid) {
      toast.error(`Row ${row.sourceRow}: ${candidate.errors[0] || 'Please fix the invalid fields'}`);
      return;
    }
    setRowEdits((prev) => {
      const next = new Map(prev);
      next.set(row.key, { ...editDraft });
      return next;
    });
    setManualOverrides((prev) => {
      const next = new Map(prev);
      next.set(row.key, true);
      return next;
    });
    setEditingRowKey(null);
    toast.success(`Row ${row.sourceRow} fixed and marked Ready`);
  };

  const handleDraftKeyDown = (e, row) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      saveInlineEdit(row);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      cancelInlineEdit();
    }
  };

  const {
    rows: annotatedRows,
    duplicateCount,
    similarCount,
    newCount
  } = useMemo(
    () => annotateDuplicateRows(parsedRows, existingEntries, defaultProject),
    [parsedRows, existingEntries, defaultProject]
  );

  const isRowSelected = (row) => {
    if (!row.isValid) return false;
    if (manualOverrides.has(row.key)) return manualOverrides.get(row.key);
    if (skipDuplicates && row.isDuplicate) return false;
    return true;
  };

  const selectedRows = useMemo(
    () => annotatedRows.filter((row) => {
      if (!row.isValid) return false;
      if (manualOverrides.has(row.key)) return manualOverrides.get(row.key);
      if (skipDuplicates && row.isDuplicate) return false;
      return true;
    }),
    [annotatedRows, manualOverrides, skipDuplicates]
  );

  const selectedTotals = useMemo(() => {
    let credit = 0;
    let debit = 0;
    for (const r of selectedRows) {
      if (r.credit) credit = round2(credit + r.credit);
      if (r.debit) debit = round2(debit + r.debit);
    }
    return {
      count: selectedRows.length,
      credit,
      debit,
      net: round2(credit - debit)
    };
  }, [selectedRows]);

  // Regenerate import ID only when the selected rows/payload actually change after initial file selection
  const payloadSignature = useMemo(() => {
    if (!fileName) return '';
    const fallbackProject = defaultProject.trim();
    return selectedRows
      .map(
        (r) =>
          `${r.sourceRow}|${r.date}|${r.entry_type}|${r.mode || ''}|${r.description}|${r.project || fallbackProject}|${r.amount}|${r.remarks || ''}`
      )
      .join('\n');
  }, [fileName, selectedRows, defaultProject]);

  useEffect(() => {
    if (!fileName || duplicateCheckStatus !== 'succeeded') return;
    if (committedPayloadSignatureRef.current === null) {
      committedPayloadSignatureRef.current = payloadSignature;
      return;
    }
    if (committedPayloadSignatureRef.current !== payloadSignature) {
      committedPayloadSignatureRef.current = payloadSignature;
      importIdRef.current = generateImportId();
    }
  }, [fileName, duplicateCheckStatus, payloadSignature]);

  const filteredPreviewRows = useMemo(() => {
    if (previewFilter === 'new') return annotatedRows.filter((r) => r.isValid && !r.isDuplicate);
    if (previewFilter === 'duplicates') return annotatedRows.filter((r) => r.isDuplicate);
    if (previewFilter === 'similar') return annotatedRows.filter((r) => r.isSimilar);
    if (previewFilter === 'errors') return annotatedRows.filter((r) => !r.isValid);
    return annotatedRows;
  }, [annotatedRows, previewFilter]);

  const visiblePreviewRows = showAllRows
    ? filteredPreviewRows
    : filteredPreviewRows.slice(0, INITIAL_PREVIEW_LIMIT);

  const toggleRow = (row) => {
    if (!row.isValid) return;
    const currentlySelected = isRowSelected(row);
    setManualOverrides((prev) => {
      const next = new Map(prev);
      next.set(row.key, !currentlySelected);
      return next;
    });
  };

  const toggleAllVisibleValid = () => {
    const validInView = filteredPreviewRows.filter((r) => r.isValid);
    if (validInView.length === 0) return;
    const allSelected = validInView.every((r) => isRowSelected(r));
    setManualOverrides((prev) => {
      const next = new Map(prev);
      for (const r of validInView) {
        next.set(r.key, !allSelected);
      }
      return next;
    });
  };

  const handleToggleSkipDuplicates = (checked) => {
    setSkipDuplicates(checked);
    // Clear manual overrides on duplicate rows so the toggle takes clean effect
    setManualOverrides((prev) => {
      const next = new Map(prev);
      for (const r of annotatedRows) {
        if (r.isDuplicate) next.delete(r.key);
      }
      return next;
    });
  };

  const handleImport = async () => {
    if (importingRef.current || importing || duplicateCheckStatus !== 'succeeded' || selectedRows.length === 0) {
      return;
    }
    importingRef.current = true;
    setImporting(true);
    try {
      const fallbackProject = defaultProject.trim();
      const payloadEntries = selectedRows.map((r) => ({
        source_row: r.sourceRow,
        date: r.date,
        entry_type: r.entry_type,
        mode: r.mode || null,
        description: r.description,
        project: r.project || fallbackProject || null,
        amount: r.amount,
        remarks: r.remarks || null
      }));

      const importId = importIdRef.current || generateImportId();
      importIdRef.current = importId;

      const resp = await api.post(
        `/accounts/${accountId}/entries/bulk`,
        {
          import_id: importId,
          entries: payloadEntries
        },
        {
          headers: {
            'Idempotency-Key': importId
          }
        }
      );

      toast.success(
        `Imported ${resp.data.importedCount} new ${resp.data.importedCount === 1 ? 'entry' : 'entries'} into ${accountName}`
      );
      onImported?.();
      resetState();
      onClose();
    } catch (err) {
      console.error('bulk import failed', err);
      toast.error(err.response?.data?.error || 'Failed to import entries');
    } finally {
      importingRef.current = false;
      setImporting(false);
    }
  };

  const maxHeaderRowChoice = Math.min(Math.max(activeRows.length, 1), 30);
  const validVisibleRows = filteredPreviewRows.filter((r) => r.isValid);
  const allVisibleSelected =
    validVisibleRows.length > 0 && validVisibleRows.every((r) => isRowSelected(r));

  return (
    <Modal
      isOpen={isOpen}
      onClose={handleClose}
      title={`Import Excel / CSV — ${accountName}`}
      maxWidthClass="max-w-5xl"
    >
      <div className="space-y-5">
        {duplicateCheckStatus === 'failed' && (
          <div className="rounded-lg border border-red-300 bg-red-50 px-3.5 py-2.5 text-xs text-red-900 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <AlertCircle size={15} className="text-red-700 shrink-0" />
              <span>
                <strong>Duplicate check failed:</strong> {duplicateCheckError} Import is disabled until existing entries are verified.
              </span>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={runDuplicateCheck}
              disabled={importing}
              className="border-red-300 bg-white text-red-800 hover:bg-red-100 shrink-0"
            >
              <RefreshCw size={13} className="mr-1.5" />
              Retry duplicate check
            </Button>
          </div>
        )}

        {!fileName ? (
          /* File Dropzone */
          <div className="space-y-4">
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragging(true);
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setIsDragging(false);
                const dropped = e.dataTransfer?.files?.[0];
                if (dropped) handleFile(dropped);
              }}
              onClick={() => fileInputRef.current?.click()}
              className={`border-2 border-dashed rounded-xl p-10 text-center cursor-pointer transition-colors ${
                isDragging
                  ? 'border-primary bg-primary/5'
                  : 'border-border hover:border-primary/50 hover:bg-muted/30'
              }`}
            >
              <input
                ref={fileInputRef}
                type="file"
                accept=".xlsx,.xls,.csv"
                className="hidden"
                onChange={(e) => handleFile(e.target.files?.[0])}
              />
              <div className="mx-auto w-12 h-12 rounded-xl bg-primary/10 text-primary flex items-center justify-center mb-3">
                <Upload size={22} />
              </div>
              <p className="text-sm font-semibold text-foreground">
                Drop your Excel (.xlsx / .xls) or CSV file here, or click to browse
              </p>
              <p className="text-xs text-muted-foreground mt-1.5">
                Auto-detects header row, maps columns, carries forward blank dates, skips total rows, and detects duplicates against existing entries.
              </p>
            </div>

            <div className="rounded-lg border border-border bg-muted/30 p-3.5 text-xs text-muted-foreground space-y-1">
              <p className="font-semibold text-foreground">Duplicate protection built-in:</p>
              <p>• Uploading an updated/extended file automatically flags rows already in this account and unchecks them.</p>
              <p>• Count-aware: legitimate repeat entries on the same day are preserved if the sheet has more copies than the account.</p>
              <p>• Same Date + Description with a different amount is flagged with a soft warning so you can review edits.</p>
            </div>
          </div>
        ) : (
          /* Configure & Preview */
          <>
            {/* File & Sheet Controls */}
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-muted/30 px-4 py-3">
              <div className="flex flex-wrap items-center gap-2.5 min-w-0">
                <FileSpreadsheet size={18} className="text-primary shrink-0" />
                <span className="text-sm font-semibold truncate">{fileName}</span>
                <span className="text-xs text-muted-foreground shrink-0">
                  ({activeRows.length} rows)
                </span>
                {loadingExisting ? (
                  <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                    <Loader2 size={12} className="animate-spin" /> Checking existing entries…
                  </span>
                ) : duplicateCheckStatus === 'failed' ? (
                  <span className="inline-flex items-center gap-1 text-xs font-medium text-red-700">
                    <AlertCircle size={12} /> Duplicate check failed
                  </span>
                ) : duplicateCheckStatus === 'succeeded' ? (
                  <span className="text-xs text-muted-foreground">
                    · Checked against {existingEntries.length} existing {existingEntries.length === 1 ? 'entry' : 'entries'}
                  </span>
                ) : null}
              </div>
              <Button type="button" variant="outline" size="sm" onClick={resetState} disabled={importing}>
                <X size={14} className="mr-1" /> Change File
              </Button>
            </div>

            {/* Sheet, Header Row, Default Project, Options */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {sheets.length > 1 && (
                <div className="space-y-1">
                  <Label htmlFor="import_sheet" className="text-xs">Worksheet Tab</Label>
                  <select
                    id="import_sheet"
                    value={selectedSheetName}
                    onChange={(e) => handleSheetChange(e.target.value)}
                    className="w-full h-9 rounded-lg border border-input bg-background px-2.5 text-sm focus:outline-none focus:ring-1 focus:ring-primary"
                  >
                    {sheets.map((s) => (
                      <option key={s.name} value={s.name}>
                        {s.name} ({s.rows.length} rows)
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="space-y-1">
                <Label htmlFor="import_header_row" className="text-xs">Header Row #</Label>
                <select
                  id="import_header_row"
                  value={headerRowIndex + 1}
                  onChange={(e) => handleHeaderRowChange(e.target.value)}
                  className="w-full h-9 rounded-lg border border-input bg-background px-2.5 text-sm focus:outline-none focus:ring-1 focus:ring-primary"
                >
                  {Array.from({ length: maxHeaderRowChoice }, (_, i) => (
                    <option key={i} value={i + 1}>
                      Row {i + 1}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1">
                <Label htmlFor="import_default_project" className="text-xs">Default Project (if blank)</Label>
                <Input
                  id="import_default_project"
                  list="import-project-options"
                  placeholder="Optional (e.g., PP Parle)"
                  className="h-9 text-sm"
                  value={defaultProject}
                  onChange={(e) => setDefaultProject(e.target.value)}
                />
                <datalist id="import-project-options">
                  {projectOptions.map((project) => (
                    <option key={project} value={project} />
                  ))}
                </datalist>
              </div>

              <div className="flex flex-col justify-end gap-1.5 pb-0.5">
                <label className="flex items-center gap-2 text-xs font-medium cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={fillBlankDates}
                    onChange={(e) => setFillBlankDates(e.target.checked)}
                    className="h-4 w-4 rounded accent-primary cursor-pointer"
                  />
                  <span>Fill blank dates from above</span>
                </label>
                <label className="flex items-center gap-2 text-xs font-medium cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={skipDuplicates}
                    onChange={(e) => handleToggleSkipDuplicates(e.target.checked)}
                    className="h-4 w-4 rounded accent-primary cursor-pointer"
                  />
                  <span>Skip existing duplicates</span>
                </label>
              </div>
            </div>

            {/* Column Mapping Grid */}
            <div className="rounded-lg border border-border p-3.5 space-y-2.5">
              <div className="flex items-center justify-between">
                <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Column Mapping
                </p>
                {!hasRequiredMapping && (
                  <span className="text-xs text-rose-600 font-medium">
                    Map Date, Description, and at least Debit or Credit
                  </span>
                )}
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2">
                {MAPPING_FIELDS.map((field) => (
                  <div key={field.key} className="space-y-1">
                    <Label htmlFor={`map_${field.key}`} className="text-[11px] text-muted-foreground">
                      {field.label} {field.required && <span className="text-rose-500">*</span>}
                    </Label>
                    <select
                      id={`map_${field.key}`}
                      value={mapping[field.key]}
                      onChange={(e) =>
                        setMapping((prev) => ({ ...prev, [field.key]: Number(e.target.value) }))
                      }
                      className="w-full h-8 rounded-md border border-input bg-background px-2 text-xs focus:outline-none focus:ring-1 focus:ring-primary"
                    >
                      <option value={-1}>— Not mapped —</option>
                      {columnOptions.map((col) => (
                        <option key={col.index} value={col.index}>
                          {col.label}
                        </option>
                      ))}
                    </select>
                  </div>
                ))}
              </div>
            </div>

            {/* Error Amount Warning Banner (so no rupee is silently missed vs Excel) */}
            {hasRequiredMapping && stats.errorCount > 0 && (() => {
              const errorRowNums = parsedRows.filter((r) => !r.isValid).map((r) => `Row ${r.sourceRow}`);
              const previewNums = errorRowNums.slice(0, 6).join(', ');
              const extraCount = errorRowNums.length - 6;
              return (
                <div className="rounded-lg border border-red-300 bg-red-50 px-3.5 py-2.5 text-xs text-red-900 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <AlertCircle size={15} className="text-red-700 shrink-0" />
                    <span>
                      <strong>{stats.errorCount}</strong> row{stats.errorCount === 1 ? '' : 's'} need fixing ({previewNums}
                      {extraCount > 0 ? ` +${extraCount} more` : ''})
                      {(stats.errorCredit > 0 || stats.errorDebit > 0) && (
                        <>
                          {' '}— holding{' '}
                          {stats.errorCredit > 0 && <strong>{formatSignedINR(stats.errorCredit)} Credit</strong>}
                          {stats.errorCredit > 0 && stats.errorDebit > 0 && ' & '}
                          {stats.errorDebit > 0 && <strong>{formatSignedINR(stats.errorDebit)} Debit</strong>}
                        </>
                      )}
                      . Click <strong>Fix</strong> on those rows so your totals match Excel.
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setPreviewFilter('errors')}
                    className="px-2.5 py-1 rounded-md bg-red-700 text-white text-xs font-semibold hover:bg-red-800 transition-colors shrink-0"
                  >
                    View {stats.errorCount} Error{stats.errorCount === 1 ? '' : 's'}
                  </button>
                </div>
              );
            })()}

            {/* Duplicate Summary Banner */}
            {hasRequiredMapping && (duplicateCount > 0 || similarCount > 0) && (
              <div className="rounded-lg border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-950 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Copy size={14} className="text-amber-800 shrink-0" />
                  <span>
                    {duplicateCount > 0 && (
                      <>
                        <strong>{duplicateCount}</strong> already-existing duplicate{duplicateCount === 1 ? '' : 's'} detected
                        {skipDuplicates ? ' (unchecked automatically)' : ''}.{' '}
                      </>
                    )}
                    {similarCount > 0 && (
                      <>
                        <strong>{similarCount}</strong> row{similarCount === 1 ? '' : 's'} share the same Date &amp; Description with an existing entry (different amount/details) — please review.
                      </>
                    )}
                  </span>
                </div>
              </div>
            )}

            {/* Verification Totals Bar (reflects ONLY selected rows to be imported) */}
            {hasRequiredMapping && (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="rounded-lg border border-border bg-card px-3.5 py-2.5">
                  <div className="text-[11px] font-medium text-slate-600">Selected to Import</div>
                  <div className="text-lg font-bold text-slate-900">
                    {selectedTotals.count}{' '}
                    <span className="text-xs font-normal text-slate-500">
                      / {stats.totalRows} rows
                    </span>
                  </div>
                </div>
                <div className="rounded-lg border border-border bg-card px-3.5 py-2.5">
                  <div className="text-[11px] font-medium text-slate-600">Import Credit</div>
                  <div className="text-lg font-bold text-emerald-700">
                    {formatSignedINR(selectedTotals.credit)}
                  </div>
                </div>
                <div className="rounded-lg border border-border bg-card px-3.5 py-2.5">
                  <div className="text-[11px] font-medium text-slate-600">Import Debit</div>
                  <div className="text-lg font-bold text-red-700">
                    {formatSignedINR(selectedTotals.debit)}
                  </div>
                </div>
                <div className="rounded-lg border border-border bg-card px-3.5 py-2.5">
                  <div className="text-[11px] font-medium text-slate-600">Import Net</div>
                  <div className="text-lg font-bold text-slate-900">
                    {formatSignedINR(selectedTotals.net)}
                  </div>
                </div>
              </div>
            )}

            {/* Preview Filter Pills + Skipped Info */}
            {hasRequiredMapping && (
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setPreviewFilter('all')}
                    className={`px-2.5 py-1 rounded-md font-medium border ${
                      previewFilter === 'all'
                        ? 'bg-primary text-primary-foreground border-primary'
                        : 'bg-card text-muted-foreground border-border hover:bg-muted'
                    }`}
                  >
                    All ({stats.totalRows})
                  </button>
                  <button
                    type="button"
                    onClick={() => setPreviewFilter('new')}
                    className={`px-2.5 py-1 rounded-md font-medium border ${
                      previewFilter === 'new'
                        ? 'bg-emerald-600 text-white border-emerald-600'
                        : 'bg-card text-muted-foreground border-border hover:bg-muted'
                    }`}
                  >
                    New ({newCount})
                  </button>
                  {duplicateCount > 0 && (
                    <button
                      type="button"
                      onClick={() => setPreviewFilter('duplicates')}
                      className={`px-2.5 py-1 rounded-md font-medium border ${
                        previewFilter === 'duplicates'
                          ? 'bg-amber-600 text-white border-amber-600'
                          : 'bg-amber-50 text-amber-800 border-amber-200 hover:bg-amber-100'
                      }`}
                    >
                      Duplicates ({duplicateCount})
                    </button>
                  )}
                  {similarCount > 0 && (
                    <button
                      type="button"
                      onClick={() => setPreviewFilter('similar')}
                      className={`px-2.5 py-1 rounded-md font-medium border ${
                        previewFilter === 'similar'
                          ? 'bg-yellow-600 text-white border-yellow-600'
                          : 'bg-yellow-50 text-yellow-800 border-yellow-200 hover:bg-yellow-100'
                      }`}
                    >
                      Similar ({similarCount})
                    </button>
                  )}
                  {stats.errorCount > 0 && (
                    <button
                      type="button"
                      onClick={() => setPreviewFilter('errors')}
                      className={`px-2.5 py-1 rounded-md font-medium border ${
                        previewFilter === 'errors'
                          ? 'bg-rose-600 text-white border-rose-600'
                          : 'bg-rose-50 text-rose-700 border-rose-200 hover:bg-rose-100'
                      }`}
                    >
                      Errors ({stats.errorCount})
                    </button>
                  )}
                </div>

                {(stats.skippedEmpty > 0 || stats.skippedSummary > 0) && (
                  <span className="text-muted-foreground">
                    Auto-skipped: {stats.skippedSummary} total row(s), {stats.skippedEmpty} blank row(s)
                  </span>
                )}
              </div>
            )}

            {/* Preview Table */}
            {hasRequiredMapping && (
              <div className="overflow-x-auto max-h-[320px] rounded-md border border-border">
                <table className="w-full text-xs text-left min-w-[780px]">
                  <thead className="bg-muted/70 sticky top-0 z-10 border-b border-border uppercase text-[11px]">
                    <tr>
                      <th className="px-2.5 py-2 w-8">
                        <input
                          type="checkbox"
                          checked={allVisibleSelected}
                          onChange={toggleAllVisibleValid}
                          aria-label="Toggle all visible valid rows"
                          className="h-3.5 w-3.5 rounded accent-primary cursor-pointer"
                        />
                      </th>
                      <th className="px-2.5 py-2 w-12">Row</th>
                      <th className="px-2.5 py-2">Date</th>
                      <th className="px-2.5 py-2">Mode</th>
                      <th className="px-2.5 py-2">Description</th>
                      <th className="px-2.5 py-2">Project</th>
                      <th className="px-2.5 py-2 text-right">Debit (₹)</th>
                      <th className="px-2.5 py-2 text-right">Credit (₹)</th>
                      <th className="px-2.5 py-2">Remarks</th>
                      <th className="px-2.5 py-2">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {visiblePreviewRows.length === 0 ? (
                      <tr>
                        <td colSpan="10" className="px-4 py-8 text-center text-muted-foreground">
                          No rows match this view.
                        </td>
                      </tr>
                    ) : (
                      visiblePreviewRows.map((row) => {
                        const checked = isRowSelected(row);
                        const effectiveProject = row.project || defaultProject.trim();
                        const isEditing = editingRowKey === row.key;

                        if (isEditing) {
                          return (
                            <tr key={row.key} className="bg-primary/5">
                              <td className="px-2 py-2 text-center text-primary">
                                <Pencil size={12} />
                              </td>
                              <td className="px-2 py-2 text-muted-foreground tabular-nums">{row.sourceRow}</td>
                              <td className="px-1.5 py-1.5">
                                <input
                                  type="date"
                                  max={todayIso}
                                  value={editDraft.date}
                                  onChange={(e) => setEditDraft((prev) => ({ ...prev, date: e.target.value }))}
                                  onKeyDown={(e) => handleDraftKeyDown(e, row)}
                                  className="h-7 w-[124px] rounded border border-input bg-background px-1.5 text-xs focus:outline-none focus:ring-1 focus:ring-primary"
                                />
                              </td>
                              <td className="px-1.5 py-1.5">
                                <input
                                  type="text"
                                  placeholder="Mode"
                                  value={editDraft.mode}
                                  onChange={(e) => setEditDraft((prev) => ({ ...prev, mode: e.target.value }))}
                                  onKeyDown={(e) => handleDraftKeyDown(e, row)}
                                  className="h-7 w-[76px] rounded border border-input bg-background px-1.5 text-xs focus:outline-none focus:ring-1 focus:ring-primary"
                                />
                              </td>
                              <td className="px-1.5 py-1.5">
                                <input
                                  type="text"
                                  placeholder="Description *"
                                  value={editDraft.description}
                                  onChange={(e) => setEditDraft((prev) => ({ ...prev, description: e.target.value }))}
                                  onKeyDown={(e) => handleDraftKeyDown(e, row)}
                                  className="h-7 w-[150px] rounded border border-input bg-background px-1.5 text-xs focus:outline-none focus:ring-1 focus:ring-primary"
                                />
                              </td>
                              <td className="px-1.5 py-1.5">
                                <input
                                  type="text"
                                  list="import-project-options"
                                  placeholder="Project"
                                  value={editDraft.project}
                                  onChange={(e) => setEditDraft((prev) => ({ ...prev, project: e.target.value }))}
                                  onKeyDown={(e) => handleDraftKeyDown(e, row)}
                                  className="h-7 w-[105px] rounded border border-input bg-background px-1.5 text-xs focus:outline-none focus:ring-1 focus:ring-primary"
                                />
                              </td>
                              <td className="px-1.5 py-1.5">
                                <input
                                  type="text"
                                  inputMode="decimal"
                                  placeholder="Debit"
                                  value={editDraft.debit}
                                  onChange={(e) =>
                                    isValidDecimalInput(e.target.value) &&
                                    setEditDraft((prev) => ({
                                      ...prev,
                                      debit: e.target.value,
                                      credit: e.target.value ? '' : prev.credit
                                    }))
                                  }
                                  onKeyDown={(e) => handleDraftKeyDown(e, row)}
                                  className="h-7 w-[82px] text-right rounded border border-input bg-background px-1.5 text-xs focus:outline-none focus:ring-1 focus:ring-primary"
                                />
                              </td>
                              <td className="px-1.5 py-1.5">
                                <input
                                  type="text"
                                  inputMode="decimal"
                                  placeholder="Credit"
                                  value={editDraft.credit}
                                  onChange={(e) =>
                                    isValidDecimalInput(e.target.value) &&
                                    setEditDraft((prev) => ({
                                      ...prev,
                                      credit: e.target.value,
                                      debit: e.target.value ? '' : prev.debit
                                    }))
                                  }
                                  onKeyDown={(e) => handleDraftKeyDown(e, row)}
                                  className="h-7 w-[82px] text-right rounded border border-input bg-background px-1.5 text-xs focus:outline-none focus:ring-1 focus:ring-primary"
                                />
                              </td>
                              <td className="px-1.5 py-1.5">
                                <input
                                  type="text"
                                  placeholder="Remarks"
                                  value={editDraft.remarks}
                                  onChange={(e) => setEditDraft((prev) => ({ ...prev, remarks: e.target.value }))}
                                  onKeyDown={(e) => handleDraftKeyDown(e, row)}
                                  className="h-7 w-[105px] rounded border border-input bg-background px-1.5 text-xs focus:outline-none focus:ring-1 focus:ring-primary"
                                />
                              </td>
                              <td className="px-2 py-1.5 whitespace-nowrap">
                                <div className="inline-flex items-center gap-1">
                                  <button
                                    type="button"
                                    onClick={() => saveInlineEdit(row)}
                                    className="inline-flex items-center gap-1 px-2 py-1 rounded bg-emerald-600 text-white text-[11px] font-medium hover:bg-emerald-700"
                                    title="Save fix"
                                  >
                                    <Check size={12} /> Save
                                  </button>
                                  <button
                                    type="button"
                                    onClick={cancelInlineEdit}
                                    className="inline-flex items-center p-1 rounded border border-border bg-background text-muted-foreground hover:text-foreground"
                                    title="Cancel"
                                  >
                                    <X size={12} />
                                  </button>
                                </div>
                              </td>
                            </tr>
                          );
                        }

                        return (
                          <tr
                            key={row.key}
                            className={
                              !row.isValid
                                ? 'bg-red-50 hover:bg-red-100/70'
                                : row.isDuplicate && !checked
                                  ? 'bg-slate-100 hover:bg-slate-200/60'
                                  : row.isSimilar
                                    ? 'bg-amber-50/80 hover:bg-amber-100/60'
                                    : checked
                                      ? 'bg-white hover:bg-slate-50'
                                      : 'bg-slate-50 text-slate-500 hover:bg-slate-100'
                            }
                          >
                            <td className="px-2.5 py-2">
                              <input
                                type="checkbox"
                                disabled={!row.isValid}
                                checked={checked}
                                onChange={() => toggleRow(row)}
                                className="h-3.5 w-3.5 rounded accent-primary cursor-pointer disabled:cursor-not-allowed"
                              />
                            </td>
                            <td className="px-2.5 py-2 text-slate-600 tabular-nums font-medium">{row.sourceRow}</td>
                            <td className="px-2.5 py-2 whitespace-nowrap text-slate-800">
                              {row.date ? (
                                <span title={row.dateCarriedForward ? 'Date carried forward from row above' : ''}>
                                  {row.dateCarriedForward && (
                                    <span className="text-slate-400 mr-1">↳</span>
                                  )}
                                  {formatDate(row.date)}
                                </span>
                              ) : (
                                <span className="text-red-700 font-semibold">Missing</span>
                              )}
                            </td>
                            <td className="px-2.5 py-2 whitespace-nowrap text-slate-700">
                              {row.mode || '—'}
                            </td>
                            <td className="px-2.5 py-2 font-medium text-slate-900 max-w-[200px] truncate" title={row.description}>
                              {row.description || <span className="text-red-700 font-semibold">Missing</span>}
                            </td>
                            <td className="px-2.5 py-2 text-slate-700 max-w-[140px] truncate">
                              {effectiveProject || '—'}
                            </td>
                            <td className="px-2.5 py-2 text-right font-semibold tabular-nums text-red-700">
                              {row.debit != null ? formatSignedINR(row.debit) : <span className="text-slate-400 font-normal">—</span>}
                            </td>
                            <td className="px-2.5 py-2 text-right font-semibold tabular-nums text-emerald-700">
                              {row.credit != null ? formatSignedINR(row.credit) : <span className="text-slate-400 font-normal">—</span>}
                            </td>
                            <td className="px-2.5 py-2 text-slate-600 max-w-[140px] truncate" title={row.remarks}>
                              {row.remarks || '—'}
                            </td>
                            <td className="px-2.5 py-2 whitespace-nowrap">
                              <div className="inline-flex items-center gap-2">
                                {!row.isValid ? (
                                  <>
                                    <span
                                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-red-100 text-red-800 border border-red-300 font-semibold"
                                      title={row.errors.join(', ')}
                                    >
                                      <AlertCircle size={12} /> {row.errors[0]}
                                    </span>
                                    <button
                                      type="button"
                                      onClick={() => startInlineEdit(row)}
                                      className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md bg-primary text-white text-[11px] font-semibold hover:bg-primary/90 transition-colors shadow-sm"
                                    >
                                      <Pencil size={11} /> Fix
                                    </button>
                                  </>
                                ) : row.isDuplicate ? (
                                  <>
                                    <span
                                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 border border-amber-300 font-semibold"
                                      title="An identical entry (same Date, Type, Amount, Description, Project, Mode) already exists in this account. Check the box if you still want to import it."
                                    >
                                      <Copy size={12} /> Already exists
                                    </span>
                                    <button
                                      type="button"
                                      onClick={() => startInlineEdit(row)}
                                      className="p-1 rounded text-slate-600 hover:text-slate-900 hover:bg-slate-200"
                                      title="Edit row inline"
                                    >
                                      <Pencil size={12} />
                                    </button>
                                  </>
                                ) : row.isSimilar ? (
                                  <>
                                    <span
                                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 border border-amber-300 font-semibold"
                                      title={`Similar entry exists on this date for "${row.description}" with amount ${formatSignedINR(row.similarMatch?.amount)}`}
                                    >
                                      <AlertTriangle size={12} /> Similar ({formatSignedINR(row.similarMatch?.amount)})
                                    </span>
                                    <button
                                      type="button"
                                      onClick={() => startInlineEdit(row)}
                                      className="p-1 rounded text-slate-600 hover:text-slate-900 hover:bg-amber-200/70"
                                      title="Edit row inline"
                                    >
                                      <Pencil size={12} />
                                    </button>
                                  </>
                                ) : (
                                  <>
                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200 font-semibold">
                                      <CheckCircle2 size={12} /> {row.isEdited ? 'Fixed' : 'Ready'}
                                    </span>
                                    <button
                                      type="button"
                                      onClick={() => startInlineEdit(row)}
                                      className="p-1 rounded text-slate-500 hover:text-slate-900 hover:bg-slate-100"
                                      title="Edit row inline"
                                    >
                                      <Pencil size={12} />
                                    </button>
                                  </>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            )}

            {hasRequiredMapping && !showAllRows && filteredPreviewRows.length > INITIAL_PREVIEW_LIMIT && (
              <div className="text-center">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setShowAllRows(true)}
                >
                  Show all {filteredPreviewRows.length} rows (all {selectedTotals.count} selected rows will be imported)
                </Button>
              </div>
            )}
          </>
        )}

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-border">
          <div className="text-xs text-muted-foreground">
            {duplicateCheckStatus === 'failed'
              ? 'Duplicate check failed — click "Retry duplicate check" before importing.'
              : fileName && selectedTotals.count === 0 && duplicateCount > 0
                ? 'All valid rows already exist in this account — nothing new to import.'
                : fileName && stats.errorCount > 0
                  ? `${stats.errorCount} error row(s) — click "Fix" to edit inline, or leave them skipped.`
                  : ''}
          </div>
          <div className="flex items-center gap-2">
            <Button type="button" variant="outline" onClick={handleClose} disabled={importing}>
              Cancel
            </Button>
            {fileName && (
              <Button
                type="button"
                onClick={handleImport}
                disabled={importing || duplicateCheckStatus !== 'succeeded' || selectedTotals.count === 0}
              >
                {importing ? (
                  <>
                    <Loader2 size={16} className="mr-1.5 animate-spin" />
                    Importing {selectedTotals.count} entries…
                  </>
                ) : (
                  <>
                    <Upload size={16} className="mr-1.5" />
                    Import {selectedTotals.count} {selectedTotals.count === 1 ? 'Entry' : 'Entries'}
                  </>
                )}
              </Button>
            )}
          </div>
        </div>
      </div>
    </Modal>
  );
}
