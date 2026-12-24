import * as XLSX from 'xlsx';
import { round2 } from './amount.js';
import { getIndiaTodayIso, isoToDmy } from './date.js';

const MONTHS_MAP = {
  jan: 1, january: 1,
  feb: 2, february: 2,
  mar: 3, march: 3,
  apr: 4, april: 4,
  may: 5,
  jun: 6, june: 6,
  jul: 7, july: 7,
  aug: 8, august: 8,
  sep: 9, sept: 9, september: 9,
  oct: 10, october: 10,
  nov: 11, november: 11,
  dec: 12, december: 12
};

const HEADER_RULES = {
  date: [/^date$/i, /\bdate\b/i, /^dt\.?$/i, /tarikh/i],
  mode: [/mode\s*of\s*pay/i, /^mode$/i, /pay.*mode/i, /^type$/i, /^category$/i, /^head$/i],
  description: [/^description$/i, /^desc\.?$/i, /particular/i, /^details?$/i, /narration/i, /^title$/i, /^item$/i],
  project: [/^project$/i, /\bproject\b/i, /^site$/i, /\bsite\b/i, /^work$/i, /^job$/i],
  debit: [/^debit$/i, /\bdebit\b/i, /^dr\.?$/i, /^expense$/i, /^exp\.?$/i, /^spent$/i, /^paid$/i, /^withdrawal/i, /\bout\b/i],
  credit: [/^credit$/i, /\bcredit\b/i, /^cr\.?$/i, /^received$/i, /^rec\.?$/i, /^deposit/i, /^given$/i, /\bin\b/i],
  remarks: [/^remarks?$/i, /^notes?$/i, /^comments?$/i, /remark/i]
};

const EXTRA_HEADER_HINTS = [/^sr\.?\s*no\.?$/i, /^s\.?\s*no\.?$/i, /^bal\.?$/i, /^balance$/i];

const SUMMARY_ROW_PATTERN = /^(?:grand\s+total|sub\s*-?\s*total|total(?:\s+of\b.*)?|opening\s+bal(?:ance)?\.?|closing\s+bal(?:ance)?\.?|bal(?:ance)?\s*(?:b\/f|c\/f|brought|carried))$/i;
const NO_ACTIVITY_DESC_PATTERN = /^(?:nil|nill|none|no\s+exp(?:ense|ance)?s?|no\s+work|holiday|sunday|off|-|—|–)$/i;

function pad2(n) {
  return String(n).padStart(2, '0');
}

function isValidYmd(year, month, day) {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return false;
  if (year < 1950 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) return false;
  const dt = new Date(Date.UTC(year, month - 1, day));
  return dt.getUTCFullYear() === year && dt.getUTCMonth() === month - 1 && dt.getUTCDate() === day;
}

function expandTwoDigitYear(yy) {
  return yy < 50 ? 2000 + yy : 1900 + yy;
}

/**
 * Parses Excel serial dates, Date objects, and common Indian/ISO date strings into 'YYYY-MM-DD'.
 */
export function parseExcelDate(rawValue) {
  if (rawValue === null || rawValue === undefined || rawValue === '') return null;

  if (rawValue instanceof Date) {
    if (Number.isNaN(rawValue.getTime())) return null;
    const y = rawValue.getFullYear();
    const m = rawValue.getMonth() + 1;
    const d = rawValue.getDate();
    return isValidYmd(y, m, d) ? `${y}-${pad2(m)}-${pad2(d)}` : null;
  }

  // Excel serial date number (e.g. 44077 => 2020-09-03)
  if (typeof rawValue === 'number' && Number.isFinite(rawValue)) {
    if (rawValue >= 61 && rawValue < 100000) {
      const utcMs = Date.UTC(1899, 11, 30) + Math.floor(rawValue) * 86400000;
      const dt = new Date(utcMs);
      const y = dt.getUTCFullYear();
      const m = dt.getUTCMonth() + 1;
      const d = dt.getUTCDate();
      if (isValidYmd(y, m, d)) {
        return `${y}-${pad2(m)}-${pad2(d)}`;
      }
    }
    return null;
  }

  const str = String(rawValue).trim().replace(/\s+/g, ' ');
  if (!str) return null;

  // Numeric string representing Excel serial
  if (/^\d{5}(?:\.\d+)?$/.test(str)) {
    return parseExcelDate(Number(str));
  }

  // Strip optional trailing time component (e.g. "03/09/2020 00:00:00")
  const datePart = str.replace(/\s+\d{1,2}:\d{2}(?::\d{2})?(?:\s*[ap]m)?$/i, '').trim();

  // YYYY-MM-DD or YYYY/MM/DD
  let m = datePart.match(/^(\d{4})\s*[-/.]\s*(\d{1,2})\s*[-/.]\s*(\d{1,2})(?:T.*)?$/);
  if (m) {
    const y = Number(m[1]);
    const mo = Number(m[2]);
    const d = Number(m[3]);
    return isValidYmd(y, mo, d) ? `${y}-${pad2(mo)}-${pad2(d)}` : null;
  }

  // D-MMM-YY or DD-MMM-YYYY or D MMM YYYY (e.g. 3-Sep-20, 03 Sep. 2020)
  m = datePart.match(/^(\d{1,2})\s*[-/.,\s]+\s*([A-Za-z]{3,9})\.?\s*[-/.,\s]+\s*(\d{2,4})$/);
  if (m) {
    const d = Number(m[1]);
    const mo = MONTHS_MAP[m[2].toLowerCase()];
    const rawY = Number(m[3]);
    const y = m[3].length === 2 ? expandTwoDigitYear(rawY) : rawY;
    return mo && isValidYmd(y, mo, d) ? `${y}-${pad2(mo)}-${pad2(d)}` : null;
  }

  // MMM D, YYYY (e.g. Sep 3, 2020)
  m = datePart.match(/^([A-Za-z]{3,9})\.?\s*[-/.,\s]+\s*(\d{1,2})\s*[,.\s/-]+\s*(\d{2,4})$/);
  if (m) {
    const mo = MONTHS_MAP[m[1].toLowerCase()];
    const d = Number(m[2]);
    const rawY = Number(m[3]);
    const y = m[3].length === 2 ? expandTwoDigitYear(rawY) : rawY;
    return mo && isValidYmd(y, mo, d) ? `${y}-${pad2(mo)}-${pad2(d)}` : null;
  }

  // DD/MM/YYYY, DD-MM-YYYY, DD.MM.YY, DD,MM,YYYY (Indian DMY order by default)
  m = datePart.match(/^(\d{1,2})\s*[-/.,]\s*(\d{1,2})\s*[-/.,]\s*(\d{2,4})$/);
  if (m) {
    let first = Number(m[1]);
    let second = Number(m[2]);
    const rawY = Number(m[3]);
    const y = m[3].length === 2 ? expandTwoDigitYear(rawY) : rawY;

    // If second > 12 and first <= 12, treat as MM/DD/YYYY fallback
    if (second > 12 && first <= 12) {
      const tmp = first;
      first = second;
      second = tmp;
    }
    return isValidYmd(y, second, first) ? `${y}-${pad2(second)}-${pad2(first)}` : null;
  }

  return null;
}

/**
 * Parses a spreadsheet cell into a positive monetary amount (<= 2 decimals) or null when empty/zero.
 */
export function parseExcelAmount(rawValue) {
  if (rawValue === null || rawValue === undefined) return { value: null };
  if (typeof rawValue === 'number') {
    if (!Number.isFinite(rawValue)) return { value: null, error: 'Invalid number' };
    const rounded = round2(rawValue);
    if (rounded === 0) return { value: null };
    if (rounded < 0) return { value: null, error: 'Negative amount is not allowed' };
    return { value: rounded };
  }

  const trimmed = String(rawValue).trim();
  if (!trimmed || trimmed === '-' || trimmed === '—' || trimmed === '–' || /^nill?$/i.test(trimmed)) {
    return { value: null };
  }

  // Strip currency symbols, Rs., INR, commas, spaces, and Indian trailing "/-"
  const cleaned = trimmed
    .replace(/(?:₹|rs\.?|inr)/gi, '')
    .replace(/\/-\s*$/, '')
    .replace(/,/g, '')
    .replace(/\s+/g, '');

  if (!/^-?(?:\d+(?:\.\d+)?|\.\d+)$/.test(cleaned)) {
    return { value: null, error: `Invalid amount "${trimmed}"` };
  }

  const num = Number(cleaned);
  if (!Number.isFinite(num)) return { value: null, error: `Invalid amount "${trimmed}"` };
  const rounded = round2(num);
  if (rounded === 0) return { value: null };
  if (rounded < 0) return { value: null, error: `Negative amount "${trimmed}"` };
  return { value: rounded };
}

/**
 * Reads an Excel (.xlsx / .xls) or CSV ArrayBuffer into sheets of raw 2D row arrays.
 */
export function parseWorkbookBuffer(arrayBuffer) {
  const workbook = XLSX.read(arrayBuffer, { type: 'array', cellDates: false });
  const sheets = workbook.SheetNames.map((name) => {
    const ws = workbook.Sheets[name];
    const rows = XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: '' });
    return { name, rows };
  });
  const defaultSheetIndex = Math.max(
    0,
    sheets.findIndex((s) => s.rows.some((r) => r.some((cell) => String(cell ?? '').trim() !== '')))
  );
  return {
    sheets,
    defaultSheetName: sheets[defaultSheetIndex]?.name || sheets[0]?.name || ''
  };
}

/**
 * Finds the most likely header row index within the first 25 rows.
 */
export function detectHeaderRowIndex(rows = []) {
  const maxScan = Math.min(rows.length, 25);
  let bestIdx = 0;
  let bestScore = -1;

  for (let i = 0; i < maxScan; i++) {
    const row = rows[i] || [];
    const matchedFields = new Set();
    let extraMatches = 0;
    let textCells = 0;
    let numericCells = 0;

    for (const cell of row) {
      const text = String(cell ?? '').trim();
      if (!text) continue;
      if (typeof cell === 'number' || /^-?[\d,]+(?:\.\d+)?$/.test(text)) {
        numericCells += 1;
        continue;
      }
      textCells += 1;
      for (const [field, patterns] of Object.entries(HEADER_RULES)) {
        if (patterns.some((re) => re.test(text))) {
          matchedFields.add(field);
        }
      }
      if (EXTRA_HEADER_HINTS.some((re) => re.test(text))) {
        extraMatches += 1;
      }
    }

    if (textCells === 0) continue;
    // Penalize rows that are mostly numbers (e.g., top summary total rows)
    const score = matchedFields.size * 10 + extraMatches * 3 - numericCells * 2;
    if (score > bestScore && matchedFields.size >= 2) {
      bestScore = score;
      bestIdx = i;
    }
  }

  return bestIdx;
}

/**
 * Automatically maps spreadsheet column indices to Account entry fields based on header labels.
 */
export function autoMapColumns(headerRow = []) {
  const mapping = {
    date: -1,
    mode: -1,
    description: -1,
    project: -1,
    debit: -1,
    credit: -1,
    remarks: -1
  };
  const usedCols = new Set();

  // Pass 1: exact / priority patterns in field order
  const fields = ['date', 'debit', 'credit', 'description', 'mode', 'project', 'remarks'];
  for (const field of fields) {
    const patterns = HEADER_RULES[field];
    for (const pattern of patterns) {
      let foundCol = -1;
      for (let colIdx = 0; colIdx < headerRow.length; colIdx++) {
        if (usedCols.has(colIdx)) continue;
        const label = String(headerRow[colIdx] ?? '').trim();
        if (label && pattern.test(label)) {
          foundCol = colIdx;
          break;
        }
      }
      if (foundCol !== -1) {
        mapping[field] = foundCol;
        usedCols.add(foundCol);
        break;
      }
    }
  }

  // Fallback: if neither debit nor credit was matched, look for a generic "Amount" column -> debit
  if (mapping.debit === -1 && mapping.credit === -1) {
    for (let colIdx = 0; colIdx < headerRow.length; colIdx++) {
      if (usedCols.has(colIdx)) continue;
      const label = String(headerRow[colIdx] ?? '').trim();
      if (label && /^amount$/i.test(label)) {
        mapping.debit = colIdx;
        usedCols.add(colIdx);
        break;
      }
    }
  }

  return mapping;
}

function getColumnLetter(index) {
  let n = index;
  let letters = '';
  while (n >= 0) {
    letters = String.fromCharCode((n % 26) + 65) + letters;
    n = Math.floor(n / 26) - 1;
  }
  return letters;
}

export function buildColumnOptions(rows = [], headerRowIndex = 0) {
  const headerRow = rows[headerRowIndex] || [];
  let maxCols = headerRow.length;
  for (let i = headerRowIndex + 1; i < Math.min(rows.length, headerRowIndex + 15); i++) {
    if ((rows[i]?.length || 0) > maxCols) maxCols = rows[i].length;
  }
  const options = [];
  for (let c = 0; c < maxCols; c++) {
    const headerText = String(headerRow[c] ?? '').trim();
    const colLetter = getColumnLetter(c);
    options.push({
      index: c,
      label: headerText ? `${colLetter}: ${headerText}` : `Column ${colLetter}`
    });
  }
  return options;
}

function isSummaryOrTotalRow(row, mapping) {
  const desc = mapping.description >= 0 ? String(row[mapping.description] ?? '').trim() : '';
  const mode = mapping.mode >= 0 ? String(row[mapping.mode] ?? '').trim() : '';
  const dateRaw = mapping.date >= 0 ? String(row[mapping.date] ?? '').trim() : '';

  // If a row has an explicit transaction mode (e.g., Exp, Bill, Fare, Payment, Rec.), do not treat it as a summary row
  const hasTransactionMode = mode !== '' && !SUMMARY_ROW_PATTERN.test(mode);

  if (!hasTransactionMode && desc && SUMMARY_ROW_PATTERN.test(desc)) return true;
  if (!desc && !dateRaw && mode && SUMMARY_ROW_PATTERN.test(mode)) return true;
  if (dateRaw && SUMMARY_ROW_PATTERN.test(dateRaw)) return true;

  // Check if any non-numeric cell explicitly starts with "TOTAL OF", "GRAND TOTAL", or "SUBTOTAL"
  if (!hasTransactionMode) {
    for (const cell of row) {
      const text = String(cell ?? '').trim();
      if (!text) continue;
      if (/^(?:grand\s+total|total\s+of\b.*|sub\s*-?\s*total)$/i.test(text)) {
        return true;
      }
    }
  }
  return false;
}

/**
 * Parses mapped spreadsheet rows into validated entry preview objects.
 */
export function parseAccountSheetRows({
  rows = [],
  headerRowIndex = 0,
  mapping = {},
  fillBlankDates = true,
  todayIso = getIndiaTodayIso()
}) {
  const parsedRows = [];
  let skippedEmpty = 0;
  let skippedSummary = 0;
  let lastValidDate = null;

  for (let i = headerRowIndex + 1; i < rows.length; i++) {
    const row = rows[i] || [];
    const sourceRow = i + 1; // 1-indexed Excel row number

    const hasAnyValue = row.some((cell) => String(cell ?? '').trim() !== '');
    if (!hasAnyValue) {
      skippedEmpty += 1;
      continue;
    }

    if (isSummaryOrTotalRow(row, mapping)) {
      skippedSummary += 1;
      continue;
    }

    const rawDate = mapping.date >= 0 ? row[mapping.date] : '';
    const rawMode = mapping.mode >= 0 ? row[mapping.mode] : '';
    const rawDesc = mapping.description >= 0 ? row[mapping.description] : '';
    const rawProject = mapping.project >= 0 ? row[mapping.project] : '';
    const rawDebit = mapping.debit >= 0 ? row[mapping.debit] : '';
    const rawCredit = mapping.credit >= 0 ? row[mapping.credit] : '';
    const rawRemarks = mapping.remarks >= 0 ? row[mapping.remarks] : '';

    const mode = String(rawMode ?? '').trim();
    const rawDescription = String(rawDesc ?? '').trim();
    const project = String(rawProject ?? '').trim();
    const remarks = String(rawRemarks ?? '').trim();

    const debitParsed = parseExcelAmount(rawDebit);
    const creditParsed = parseExcelAmount(rawCredit);

    // If description is blank but the row has an amount and a Mode/Remarks, auto-fill description so money isn't dropped
    const hasAmount = debitParsed.value !== null || creditParsed.value !== null;
    const description = rawDescription || (hasAmount ? (mode || remarks || '') : '');

    // If all mapped fields are empty, skip quietly
    const rawDateStr = String(rawDate ?? '').trim();
    if (!rawDateStr && !mode && !description && !project && !remarks && debitParsed.value === null && creditParsed.value === null && !debitParsed.error && !creditParsed.error) {
      skippedEmpty += 1;
      continue;
    }

    // Skip placeholder rows like "Nil" / "Nill" / "Holiday" with no amount
    if (
      debitParsed.value === null &&
      creditParsed.value === null &&
      !debitParsed.error &&
      !creditParsed.error &&
      description &&
      NO_ACTIVITY_DESC_PATTERN.test(description)
    ) {
      // Still advance lastValidDate if this row had a valid date so rows below carry it forward
      if (rawDateStr !== '') {
        const parsedDt = parseExcelDate(rawDate);
        if (parsedDt) lastValidDate = parsedDt;
      }
      skippedEmpty += 1;
      continue;
    }

    const rowErrors = [];

    // Date resolution with optional carry-forward
    let resolvedDate = null;
    let dateCarriedForward = false;
    if (rawDateStr !== '') {
      resolvedDate = parseExcelDate(rawDate);
      if (resolvedDate) {
        lastValidDate = resolvedDate;
      } else {
        rowErrors.push(`Invalid date "${rawDateStr}"`);
      }
    } else if (fillBlankDates && lastValidDate) {
      resolvedDate = lastValidDate;
      dateCarriedForward = true;
    } else {
      rowErrors.push('Missing date');
    }

    if (resolvedDate && todayIso && resolvedDate > todayIso) {
      rowErrors.push(`Date ${isoToDmy(resolvedDate) || resolvedDate} cannot be after today in India (${isoToDmy(todayIso) || todayIso})`);
    }

    if (!description) {
      rowErrors.push('Missing description');
    }

    if (debitParsed.error) rowErrors.push(`Debit: ${debitParsed.error}`);
    if (creditParsed.error) rowErrors.push(`Credit: ${creditParsed.error}`);

    let entryType = null;
    let amount = null;
    if (debitParsed.value !== null && creditParsed.value !== null) {
      rowErrors.push('Row has both Debit and Credit');
    } else if (creditParsed.value !== null) {
      entryType = 'CREDIT';
      amount = creditParsed.value;
    } else if (debitParsed.value !== null) {
      entryType = 'DEBIT';
      amount = debitParsed.value;
    } else if (!debitParsed.error && !creditParsed.error) {
      rowErrors.push('Missing Debit or Credit amount');
    }

    parsedRows.push({
      key: `row-${sourceRow}`,
      sourceRow,
      date: resolvedDate,
      dateCarriedForward,
      entry_type: entryType,
      mode,
      description,
      project,
      debit: entryType === 'DEBIT' ? amount : null,
      credit: entryType === 'CREDIT' ? amount : null,
      amount,
      remarks,
      errors: rowErrors,
      isValid: rowErrors.length === 0
    });
  }

  let validCount = 0;
  let errorCount = 0;
  let totalDebit = 0;
  let totalCredit = 0;
  let errorDebit = 0;
  let errorCredit = 0;

  for (const r of parsedRows) {
    if (r.isValid) {
      validCount += 1;
      if (r.debit) totalDebit = round2(totalDebit + r.debit);
      if (r.credit) totalCredit = round2(totalCredit + r.credit);
    } else {
      errorCount += 1;
      if (r.debit) errorDebit = round2(errorDebit + r.debit);
      if (r.credit) errorCredit = round2(errorCredit + r.credit);
    }
  }

  return {
    parsedRows,
    stats: {
      totalRows: parsedRows.length,
      validCount,
      errorCount,
      skippedEmpty,
      skippedSummary,
      totalDebit,
      totalCredit,
      errorDebit,
      errorCredit,
      netBalance: round2(totalCredit - totalDebit)
    }
  };
}

/**
 * Re-validates a single preview row after inline user edits in the import modal.
 */
export function revalidatePreviewRow(baseRow, edits = {}, todayIso = getIndiaTodayIso()) {
  const rawDate = edits.date !== undefined ? edits.date : baseRow.date;
  const mode = String(edits.mode !== undefined ? edits.mode : (baseRow.mode || '')).trim();
  const description = String(edits.description !== undefined ? edits.description : (baseRow.description || '')).trim();
  const project = String(edits.project !== undefined ? edits.project : (baseRow.project || '')).trim();
  const remarks = String(edits.remarks !== undefined ? edits.remarks : (baseRow.remarks || '')).trim();

  const rawDebit = edits.debit !== undefined ? edits.debit : (baseRow.debit ?? '');
  const rawCredit = edits.credit !== undefined ? edits.credit : (baseRow.credit ?? '');

  const debitParsed = parseExcelAmount(rawDebit);
  const creditParsed = parseExcelAmount(rawCredit);
  const rawDateText = String(rawDate ?? '').trim();
  const resolvedDate = rawDateText ? parseExcelDate(rawDate) : null;

  const rowErrors = [];
  if (!rawDateText) {
    rowErrors.push('Missing date');
  } else if (!resolvedDate) {
    rowErrors.push(`Invalid date "${rawDateText}"`);
  } else if (todayIso && resolvedDate > todayIso) {
    rowErrors.push(`Date ${isoToDmy(resolvedDate) || resolvedDate} cannot be after today in India (${isoToDmy(todayIso) || todayIso})`);
  }

  if (!description) {
    rowErrors.push('Missing description');
  }

  if (debitParsed.error) rowErrors.push(`Debit: ${debitParsed.error}`);
  if (creditParsed.error) rowErrors.push(`Credit: ${creditParsed.error}`);

  let entryType = null;
  let amount = null;
  if (debitParsed.value !== null && creditParsed.value !== null) {
    rowErrors.push('Row has both Debit and Credit');
  } else if (creditParsed.value !== null) {
    entryType = 'CREDIT';
    amount = creditParsed.value;
  } else if (debitParsed.value !== null) {
    entryType = 'DEBIT';
    amount = debitParsed.value;
  } else if (!debitParsed.error && !creditParsed.error) {
    rowErrors.push('Missing Debit or Credit amount');
  }

  return {
    ...baseRow,
    date: resolvedDate,
    dateCarriedForward: edits.date !== undefined ? false : baseRow.dateCarriedForward,
    entry_type: entryType,
    mode,
    description,
    project,
    debit: entryType === 'DEBIT' ? amount : null,
    credit: entryType === 'CREDIT' ? amount : null,
    amount,
    remarks,
    errors: rowErrors,
    isValid: rowErrors.length === 0,
    isEdited: true
  };
}

function normalizeFingerprintText(value) {
  return String(value ?? '').trim().replace(/\s+/g, ' ').toLowerCase();
}

function normalizeDateKey(value) {
  if (!value) return '';
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}/.test(value.trim())) {
    return value.trim().slice(0, 10);
  }
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  return d.toISOString().slice(0, 10);
}

export function buildExactEntryFingerprint({ date, entry_type, amount, description, project, mode }) {
  return [
    normalizeDateKey(date),
    String(entry_type || '').toUpperCase(),
    round2(amount || 0).toFixed(2),
    normalizeFingerprintText(description),
    normalizeFingerprintText(project),
    normalizeFingerprintText(mode)
  ].join('|');
}

export function buildSimilarEntryFingerprint({ date, entry_type, description }) {
  return [
    normalizeDateKey(date),
    String(entry_type || '').toUpperCase(),
    normalizeFingerprintText(description)
  ].join('|');
}

/**
 * Count-aware duplicate & similar-entry detection against existing entries in the account.
 * - Exact match (Date + Type + Amount + Description + Project + Mode): marked `isDuplicate: true`
 *   up to the number of times that exact fingerprint already exists in the account.
 * - Similar match (same Date + Type + Description, different Amount/Project/Mode): marked
 *   `isSimilar: true` as a soft review hint while staying selected by default.
 */
export function annotateDuplicateRows(parsedRows = [], existingEntries = [], defaultProject = '') {
  const exactCounts = new Map();
  const similarMap = new Map();

  for (const existing of existingEntries) {
    const exactKey = buildExactEntryFingerprint(existing);
    exactCounts.set(exactKey, (exactCounts.get(exactKey) || 0) + 1);

    const simKey = buildSimilarEntryFingerprint(existing);
    if (!similarMap.has(simKey)) similarMap.set(simKey, []);
    similarMap.get(simKey).push({
      amount: round2(existing.amount || 0),
      project: existing.project || '',
      mode: existing.mode || ''
    });
  }

  const fallbackProject = String(defaultProject || '').trim();
  let duplicateCount = 0;
  let similarCount = 0;
  let newCount = 0;

  const annotatedRows = parsedRows.map((row) => {
    if (!row.isValid) {
      return { ...row, isDuplicate: false, isSimilar: false, similarMatch: null };
    }

    const effectiveProject = row.project || fallbackProject;
    const exactKey = buildExactEntryFingerprint({
      date: row.date,
      entry_type: row.entry_type,
      amount: row.amount,
      description: row.description,
      project: effectiveProject,
      mode: row.mode
    });

    const remaining = exactCounts.get(exactKey) || 0;
    if (remaining > 0) {
      exactCounts.set(exactKey, remaining - 1);
      duplicateCount += 1;
      return { ...row, isDuplicate: true, isSimilar: false, similarMatch: null };
    }

    const simKey = buildSimilarEntryFingerprint(row);
    const simMatches = similarMap.get(simKey);
    if (simMatches && simMatches.length > 0) {
      similarCount += 1;
      newCount += 1;
      return { ...row, isDuplicate: false, isSimilar: true, similarMatch: simMatches[0] };
    }

    newCount += 1;
    return { ...row, isDuplicate: false, isSimilar: false, similarMatch: null };
  });

  return {
    rows: annotatedRows,
    duplicateCount,
    similarCount,
    newCount
  };
}
