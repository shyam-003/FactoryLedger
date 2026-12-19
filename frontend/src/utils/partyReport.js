import * as XLSX from 'xlsx';
import { saveAs } from 'file-saver';
import { formatDateTime } from './date';
import { formatFullFilenameDate, sanitizeFilenameSegment } from './reportFilename';

const EXCEL_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet;charset=UTF-8';

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatINR(value) {
  const num = Number(value || 0);
  const abs = Math.abs(num).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return num < 0 ? `-₹${abs}` : `₹${abs}`;
}

function sanitizeFilename(value) {
  return (value || '').replace(/[^a-zA-Z0-9-_ ]/g, '').trim().replace(/\s+/g, '-');
}

export const BALANCE_FILTERS = [
  { key: 'all', label: 'All' },
  { key: 'pending', label: 'Pending Balance' },
  { key: 'advance', label: 'Advance' },
  { key: 'settled', label: 'Settled' },
];

export const SORT_OPTIONS = [
  { key: 'default', label: 'Recent First' },
  { key: 'pending_desc', label: 'Highest Pending First' },
  { key: 'name_asc', label: 'Name (A–Z)' },
];

export function getPartyColumnDefinitions(type = 'clients') {
  const isClient = type === 'clients';
  return [
    { key: 'index', label: 'Sr. No. (#)', defaultEnabled: true },
    { key: 'company_name', label: 'Company Name', defaultEnabled: true },
    { key: 'phone', label: 'Phone Number', defaultEnabled: true },
    { key: 'gst_number', label: 'GSTIN', defaultEnabled: true },
    { key: 'work', label: isClient ? 'Total Work' : 'Total Purchases', defaultEnabled: true },
    { key: 'paid', label: isClient ? 'Received' : 'Paid', defaultEnabled: true },
    { key: 'pending', label: isClient ? 'Pending Balance' : 'Pending Dues', defaultEnabled: true },
    { key: 'advance', label: 'Advance Balance', defaultEnabled: true },
    { key: 'notes', label: 'Notes', defaultEnabled: false },
  ];
}

export const DEFAULT_PRINT_SECTIONS = {
  header: true,
  meta: true,
  summary: true,
  grandTotal: true,
  footer: true,
};

export function getDefaultSelectedColumns(type = 'clients') {
  const cols = {};
  for (const col of getPartyColumnDefinitions(type)) {
    cols[col.key] = col.defaultEnabled;
  }
  return cols;
}

export function matchesBalanceFilter(party, balanceFilter) {
  const pending = Number(party?.total_pending || 0);
  const advance = Number(party?.advance_balance || 0);

  if (balanceFilter === 'pending') return pending > 0.001;
  if (balanceFilter === 'advance') return advance > 0.001;
  if (balanceFilter === 'settled') return pending <= 0.001 && advance <= 0.001;
  return true;
}

export function filterAndSortParties(parties = [], { search = '', balanceFilter = 'all', sortBy = 'default' } = {}) {
  const q = search.trim().toLowerCase();

  const filtered = parties.filter((p) => {
    if (!matchesBalanceFilter(p, balanceFilter)) return false;
    if (!q) return true;
    return (
      (p.name && p.name.toLowerCase().includes(q)) ||
      (p.company_name && p.company_name.toLowerCase().includes(q)) ||
      (p.gst_number && p.gst_number.toLowerCase().includes(q)) ||
      (p.phone && String(p.phone).toLowerCase().includes(q))
    );
  });

  if (sortBy === 'pending_desc') {
    return [...filtered].sort((a, b) => (b.total_pending || 0) - (a.total_pending || 0));
  }
  if (sortBy === 'name_asc') {
    return [...filtered].sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')));
  }
  return filtered;
}

export function getPartyCounts(parties = []) {
  return {
    all: parties.length,
    pending: parties.filter((p) => matchesBalanceFilter(p, 'pending')).length,
    advance: parties.filter((p) => matchesBalanceFilter(p, 'advance')).length,
    settled: parties.filter((p) => matchesBalanceFilter(p, 'settled')).length,
  };
}

/**
 * Opens a clean A4 printable view of the filtered Clients or Vendors list
 * respecting user-selected columns and report sections.
 */
export function printPartyReport({
  parties = [],
  type = 'clients',
  balanceFilter = 'all',
  searchQuery = '',
  companyName = '',
  columns = null,
  sections = null,
}) {
  if (!parties.length) return false;

  const isClient = type === 'clients';
  const entityPlural = isClient ? 'Clients' : 'Vendors';
  const workColLabel = isClient ? 'Total Work' : 'Total Purchases';
  const paidColLabel = isClient ? 'Received' : 'Paid';
  const pendingColLabel = isClient ? 'Pending Balance' : 'Pending Dues';

  const cols = { ...getDefaultSelectedColumns(type), ...(columns || {}) };
  const secs = { ...DEFAULT_PRINT_SECTIONS, ...(sections || {}) };

  const filterLabel =
    BALANCE_FILTERS.find((f) => f.key === balanceFilter)?.label || 'All';
  const title =
    balanceFilter === 'pending'
      ? `${entityPlural} — Pending ${isClient ? 'Receivables' : 'Payables'} Report`
      : `${entityPlural} Directory (${filterLabel})`;

  const resolvedCompany = companyName || localStorage.getItem('companyName') || 'FactoryLedger';
  const printedOn = formatDateTime(new Date());

  const totals = parties.reduce(
    (acc, p) => ({
      work: acc.work + Number(isClient ? p.total_work_value || 0 : p.total_purchased_amount || 0),
      paid: acc.paid + Number(isClient ? p.total_received || 0 : p.total_paid_amount || 0),
      pending: acc.pending + Number(p.total_pending || 0),
      advance: acc.advance + Number(p.advance_balance || 0),
    }),
    { work: 0, paid: 0, pending: 0, advance: 0 }
  );

  // Build ordered active columns (Party Name is always shown)
  const activeCols = [];
  if (cols.index) activeCols.push({ key: 'index', label: '#', align: 'num', width: '28px' });
  activeCols.push({ key: 'name', label: isClient ? 'Client' : 'Vendor', align: '' });
  if (cols.phone) activeCols.push({ key: 'phone', label: 'Phone', align: '' });
  if (cols.gst_number) activeCols.push({ key: 'gst_number', label: 'GSTIN', align: '' });
  if (cols.work) activeCols.push({ key: 'work', label: workColLabel, align: 'num', isTotal: true });
  if (cols.paid) activeCols.push({ key: 'paid', label: paidColLabel, align: 'num', isTotal: true });
  if (cols.pending) activeCols.push({ key: 'pending', label: pendingColLabel, align: 'num', isTotal: true });
  if (cols.advance) activeCols.push({ key: 'advance', label: 'Advance', align: 'num', isTotal: true });
  if (cols.notes) activeCols.push({ key: 'notes', label: 'Notes', align: '' });

  const headerCellsHtml = activeCols
    .map(
      (c) =>
        `<th class="${c.align}"${c.width ? ` style="width: ${c.width};"` : ''}>${escapeHtml(c.label)}</th>`
    )
    .join('');

  const rowsHtml = parties
    .map((p, index) => {
      const workVal = Number(isClient ? p.total_work_value || 0 : p.total_purchased_amount || 0);
      const paidVal = Number(isClient ? p.total_received || 0 : p.total_paid_amount || 0);
      const pendingVal = Number(p.total_pending || 0);
      const advanceVal = Number(p.advance_balance || 0);

      const cells = activeCols
        .map((c) => {
          switch (c.key) {
            case 'index':
              return `<td class="num">${index + 1}</td>`;
            case 'name':
              return `<td>
                <div class="party-name">${escapeHtml(p.name)}</div>
                ${cols.company_name && p.company_name ? `<div class="party-sub">${escapeHtml(p.company_name)}</div>` : ''}
              </td>`;
            case 'phone':
              return `<td class="nowrap">${escapeHtml(p.phone || '—')}</td>`;
            case 'gst_number':
              return `<td class="mono nowrap">${escapeHtml(p.gst_number || '—')}</td>`;
            case 'work':
              return `<td class="num">${formatINR(workVal)}</td>`;
            case 'paid':
              return `<td class="num">${formatINR(paidVal)}</td>`;
            case 'pending':
              return `<td class="num ${pendingVal > 0 ? 'pending' : 'muted'}">${formatINR(pendingVal)}</td>`;
            case 'advance':
              return `<td class="num ${advanceVal > 0 ? 'advance' : 'muted'}">${advanceVal > 0 ? formatINR(advanceVal) : '—'}</td>`;
            case 'notes':
              return `<td>${escapeHtml(p.notes || '—')}</td>`;
            default:
              return '<td></td>';
          }
        })
        .join('');

      return `<tr>${cells}</tr>`;
    })
    .join('');

  // Build Grand Total row aligning cleanly with active numeric columns
  const firstTotalIdx = activeCols.findIndex((c) => c.isTotal);
  let tfootHtml = '';
  if (secs.grandTotal) {
    if (firstTotalIdx === -1) {
      tfootHtml = `<tfoot><tr><td colspan="${activeCols.length}">TOTAL: ${parties.length} ${escapeHtml(entityPlural.toLowerCase())}</td></tr></tfoot>`;
    } else {
      const trailingCells = activeCols
        .slice(firstTotalIdx)
        .map((c) => {
          if (c.key === 'work') return `<td class="num">${formatINR(totals.work)}</td>`;
          if (c.key === 'paid') return `<td class="num">${formatINR(totals.paid)}</td>`;
          if (c.key === 'pending') return `<td class="num pending">${formatINR(totals.pending)}</td>`;
          if (c.key === 'advance')
            return `<td class="num advance">${totals.advance > 0 ? formatINR(totals.advance) : '—'}</td>`;
          return '<td></td>';
        })
        .join('');

      tfootHtml = `<tfoot><tr><td colspan="${firstTotalIdx}">GRAND TOTAL (${parties.length} ${escapeHtml(entityPlural.toLowerCase())})</td>${trailingCells}</tr></tfoot>`;
    }
  }

  const headerHtml =
    secs.header || secs.meta
      ? `<div class="header">
          <div>
            ${secs.header ? `<h1 class="company">${escapeHtml(resolvedCompany)}</h1><p class="title">${escapeHtml(title)}</p>` : ''}
          </div>
          ${
            secs.meta
              ? `<div class="meta">
                  <div><strong>Printed:</strong> ${escapeHtml(printedOn)}</div>
                  <div><strong>Filter:</strong> ${escapeHtml(filterLabel)}${searchQuery.trim() ? ` · Search: "${escapeHtml(searchQuery.trim())}"` : ''}</div>
                  <div><strong>Count:</strong> ${parties.length} ${escapeHtml(entityPlural.toLowerCase())}</div>
                </div>`
              : ''
          }
        </div>`
      : '';

  const summaryHtml = secs.summary
    ? `<div class="summary-bar">
        <div class="summary-box">
          <div class="summary-label">Total ${escapeHtml(entityPlural)}</div>
          <div class="summary-value">${parties.length}</div>
        </div>
        ${
          cols.work
            ? `<div class="summary-box">
                <div class="summary-label">${escapeHtml(workColLabel)}</div>
                <div class="summary-value">${formatINR(totals.work)}</div>
              </div>`
            : ''
        }
        ${
          cols.paid
            ? `<div class="summary-box">
                <div class="summary-label">${escapeHtml(paidColLabel)}</div>
                <div class="summary-value">${formatINR(totals.paid)}</div>
              </div>`
            : ''
        }
        ${
          cols.pending
            ? `<div class="summary-box">
                <div class="summary-label">Total ${escapeHtml(pendingColLabel)}</div>
                <div class="summary-value pending">${formatINR(totals.pending)}</div>
              </div>`
            : ''
        }
      </div>`
    : '';

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>${escapeHtml(resolvedCompany)} — ${escapeHtml(title)}</title>
  <style>
    @page {
      size: A4;
      margin: 12mm;
      @top-left { content: ""; }
      @top-center { content: ""; }
      @top-right { content: ""; }
      @bottom-left {
        content: "Generated by FactoryLedger";
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
        font-size: 7.5px;
        color: #6b7280;
      }
      @bottom-center { content: ""; }
      @bottom-right {
        content: "Page " counter(page) " of " counter(pages);
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
        font-size: 7.5px;
        color: #6b7280;
      }
    }
    * { box-sizing: border-box; }
    body {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      color: #111827;
      margin: 0;
      padding: 0;
      font-size: 11px;
      line-height: 1.4;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    .header {
      border-bottom: 2px solid #111827;
      padding-bottom: 10px;
      margin-bottom: 14px;
      display: flex;
      justify-content: space-between;
      align-items: flex-end;
      gap: 12px;
    }
    .company { font-size: 18px; font-weight: 800; margin: 0 0 2px 0; }
    .title { font-size: 13px; font-weight: 600; color: #374151; margin: 0; }
    .meta { text-align: right; font-size: 10px; color: #4b5563; }
    .summary-bar {
      display: flex;
      gap: 12px;
      margin-bottom: 14px;
    }
    .summary-box {
      flex: 1;
      border: 1px solid #d1d5db;
      border-radius: 6px;
      padding: 8px 10px;
      background: #f9fafb;
    }
    .summary-label { font-size: 9px; text-transform: uppercase; color: #6b7280; font-weight: 600; }
    .summary-value { font-size: 13px; font-weight: 700; margin-top: 2px; }
    .summary-value.pending { color: #c2410c; }
    table { width: 100%; border-collapse: collapse; }
    thead { display: table-header-group; }
    tr { page-break-inside: avoid; }
    th {
      background: #1f2937;
      color: #ffffff;
      font-weight: 600;
      text-align: left;
      padding: 7px 8px;
      font-size: 10px;
      border: 1px solid #1f2937;
    }
    th.num, td.num { text-align: right; font-variant-numeric: tabular-nums; }
    td {
      padding: 6px 8px;
      border: 1px solid #e5e7eb;
      vertical-align: top;
    }
    tbody tr:nth-child(even) { background: #fafafa; }
    .party-name { font-weight: 600; color: #111827; }
    .party-sub { font-size: 9.5px; color: #6b7280; margin-top: 1px; }
    .mono { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 9.5px; }
    .nowrap { white-space: nowrap; }
    .pending { color: #c2410c; font-weight: 700; }
    .advance { color: #1d4ed8; font-weight: 600; }
    .muted { color: #9ca3af; }
    tfoot td {
      background: #f3f4f6;
      font-weight: 700;
      border-top: 2px solid #111827;
      padding: 8px;
    }
    .footer {
      margin-top: 14px;
      font-size: 9.5px;
      color: #6b7280;
      text-align: right;
    }
  </style>
</head>
<body>
  ${headerHtml}
  ${summaryHtml}

  <table>
    <thead>
      <tr>${headerCellsHtml}</tr>
    </thead>
    <tbody>
      ${rowsHtml}
    </tbody>
    ${tfootHtml}
  </table>

  ${secs.footer ? `<div class="footer">Generated by FactoryLedger · ${escapeHtml(printedOn)}</div>` : ''}
</body>
</html>`;

  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  document.body.appendChild(iframe);

  const doc = iframe.contentWindow.document;
  doc.open();
  doc.write(html);
  doc.close();

  const filterSlug =
    balanceFilter === 'all'
      ? 'All'
      : sanitizeFilenameSegment(BALANCE_FILTERS.find((f) => f.key === balanceFilter)?.label || balanceFilter);
  const pdfFilename = `${isClient ? 'Clients-Report' : 'Vendors-Report'}_${filterSlug}_${formatFullFilenameDate(new Date())}`;

  const originalTitle = document.title;
  let cleaned = false;
  const restoreTitle = () => {
    if (document.title === pdfFilename) {
      document.title = originalTitle;
    }
  };
  const handleFocusRestore = () => {
    setTimeout(restoreTitle, 300);
  };
  const cleanup = () => {
    if (cleaned) return;
    cleaned = true;
    restoreTitle();
    window.removeEventListener('focus', handleFocusRestore);
    setTimeout(() => {
      if (iframe.parentNode) {
        iframe.parentNode.removeChild(iframe);
      }
    }, 1000);
  };

  iframe.contentWindow.onafterprint = cleanup;
  setTimeout(() => {
    document.title = pdfFilename;
    window.addEventListener('focus', handleFocusRestore, { once: true });
    iframe.contentWindow.focus();
    iframe.contentWindow.print();
    setTimeout(cleanup, 15000);
  }, 150);

  return true;
}

/**
 * Exports the currently filtered Clients or Vendors list to an .xlsx spreadsheet,
 * respecting selected columns if provided.
 */
export function exportPartyReportExcel({
  parties = [],
  type = 'clients',
  balanceFilter = 'all',
  companyName = '',
  columns = null,
}) {
  if (!parties.length) return false;

  const isClient = type === 'clients';
  const cols = { ...getDefaultSelectedColumns(type), ...(columns || {}) };
  const nameCol = isClient ? 'Client Name' : 'Vendor Name';
  const workCol = isClient ? 'Total Work (₹)' : 'Total Purchases (₹)';
  const paidCol = isClient ? 'Received (₹)' : 'Paid (₹)';
  const pendingCol = isClient ? 'Pending Balance (₹)' : 'Pending Dues (₹)';

  let totalWork = 0;
  let totalPaid = 0;
  let totalPending = 0;
  let totalAdvance = 0;

  const rows = parties.map((p, idx) => {
    const workVal = Number(isClient ? p.total_work_value || 0 : p.total_purchased_amount || 0);
    const paidVal = Number(isClient ? p.total_received || 0 : p.total_paid_amount || 0);
    const pendingVal = Number(p.total_pending || 0);
    const advanceVal = Number(p.advance_balance || 0);

    totalWork += workVal;
    totalPaid += paidVal;
    totalPending += pendingVal;
    totalAdvance += advanceVal;

    const row = {};
    if (cols.index) row['#'] = idx + 1;
    row[nameCol] = p.name || '';
    if (cols.company_name) row['Company Name'] = p.company_name || '';
    if (cols.phone) row['Phone'] = p.phone || '';
    if (cols.gst_number) row['GSTIN'] = p.gst_number || '';
    if (cols.work) row[workCol] = workVal;
    if (cols.paid) row[paidCol] = paidVal;
    if (cols.pending) row[pendingCol] = pendingVal;
    if (cols.advance) row['Advance (₹)'] = advanceVal;
    if (cols.notes) row['Notes'] = p.notes || '';
    return row;
  });

  const totalRow = {};
  if (cols.index) totalRow['#'] = '';
  totalRow[nameCol] = `TOTAL (${parties.length})`;
  if (cols.company_name) totalRow['Company Name'] = '';
  if (cols.phone) totalRow['Phone'] = '';
  if (cols.gst_number) totalRow['GSTIN'] = '';
  if (cols.work) totalRow[workCol] = Math.round(totalWork * 100) / 100;
  if (cols.paid) totalRow[paidCol] = Math.round(totalPaid * 100) / 100;
  if (cols.pending) totalRow[pendingCol] = Math.round(totalPending * 100) / 100;
  if (cols.advance) totalRow['Advance (₹)'] = Math.round(totalAdvance * 100) / 100;
  if (cols.notes) totalRow['Notes'] = '';
  rows.push(totalRow);

  const worksheet = XLSX.utils.json_to_sheet(rows);
  const keys = Object.keys(rows[0] || {});
  worksheet['!cols'] = keys.map((key) => ({
    wch: Math.max(key.length, ...rows.map((r) => String(r[key] ?? '').length)) + 3,
  }));

  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, isClient ? 'Clients' : 'Vendors');

  const filterSlug =
    balanceFilter === 'all'
      ? 'All'
      : sanitizeFilenameSegment(BALANCE_FILTERS.find((f) => f.key === balanceFilter)?.label || balanceFilter);
  const dateStr = formatFullFilenameDate(new Date());
  const filename = `${isClient ? 'Clients-Report' : 'Vendors-Report'}_${filterSlug}_${dateStr}.xlsx`;

  const excelBuffer = XLSX.write(workbook, { bookType: 'xlsx', type: 'array' });
  saveAs(new Blob([excelBuffer], { type: EXCEL_TYPE }), filename);
  return true;
}
