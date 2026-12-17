import { formatDate, formatDateTime } from './date';
import { buildReportFilename } from './reportFilename';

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

function formatCompanyAddress(company) {
  if (!company) return '';
  return [
    company.address_line1,
    company.address_line2,
    company.city,
    company.state,
    company.pincode,
    company.country,
  ]
    .filter(Boolean)
    .join(', ');
}

function formatPeriodLabel(period, customRange) {
  const labels = {
    all: 'All Time',
    today: 'Today',
    week: 'This Week',
    month: 'This Month',
    quarter: 'This Quarter',
    year: 'This Financial Year',
  };
  if (period === 'custom') {
    const s = customRange?.start ? formatDate(customRange.start) : '';
    const e = customRange?.end ? formatDate(customRange.end) : '';
    if (s && e) return `${s} – ${e}`;
    if (s) return `From ${s}`;
    if (e) return `Up to ${e}`;
    return 'Custom Range';
  }
  return labels[period] || 'All Time';
}

const COL_WIDTH_WEIGHTS = {
  date: 7.5,
  payment_date: 8,
  month: 8,
  type: 8,
  invoice_number: 11,
  reference: 12,
  client: 12,
  vendor: 12,
  party: 12,
  category: 9,
  work_description: 14,
  description: 13,
  title: 16,
  notes: 11,
  payment_method: 6.5,
  status: 6.5,
  status_mode: 7.5,
  taxable_amount: 7.5,
  cgst_amount: 6.5,
  sgst_amount: 6.5,
  igst_amount: 6.5,
  transport_amount: 6.5,
  round_off: 5.5,
  doc_value: 8,
  total_amount: 8.5,
  received_amount: 8,
  paid_amount: 8,
  pending_amount: 8,
  debit: 8,
  credit: 8,
  balance: 8.5,
  amount: 9,
  amount_paid: 10,
};

function buildColGroupHtml(colKeys = []) {
  if (!colKeys.length) return '';
  const weights = colKeys.map((k) => COL_WIDTH_WEIGHTS[k] || 8);
  const total = weights.reduce((s, w) => s + w, 0) || 1;
  return `<colgroup>${weights
    .map((w) => `<col style="width:${((w / total) * 100).toFixed(2)}%" />`)
    .join('')}</colgroup>`;
}

function buildPrintDocumentHtml({ title, companyName, useLandscape = false, columnCount = 0, bodyHtml, generatedOn }) {
  const isDense = columnCount >= 11;
  const isMedium = !isDense && (columnCount >= 8 || useLandscape);
  const landscape = useLandscape || columnCount >= 8;
  const pageMargin = isDense ? '6mm' : isMedium ? '8mm' : '10mm';
  const bodyFont = isDense ? '7.5px' : isMedium ? '8.5px' : '10px';
  const thFont = isDense ? '7px' : isMedium ? '8px' : '9px';
  const thPad = isDense ? '4px 3px' : isMedium ? '5px 4px' : '6px 6px';
  const tdPad = isDense ? '3.5px 3px' : isMedium ? '4.5px 4px' : '5px 6px';
  const monoFont = isDense ? '6.8px' : isMedium ? '7.8px' : '9px';

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>${escapeHtml(companyName)} — ${escapeHtml(title)}</title>
  <style>
    @page { size: A4 ${landscape ? 'landscape' : 'portrait'}; margin: ${pageMargin}; }
    * { box-sizing: border-box; }
    body {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      color: #111827;
      margin: 0;
      padding: 0;
      font-size: ${bodyFont};
      line-height: ${isDense ? '1.25' : '1.35'};
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    .header {
      border-bottom: 2px solid #111827;
      padding-bottom: 7px;
      margin-bottom: 10px;
      display: flex;
      justify-content: space-between;
      align-items: flex-end;
      gap: 12px;
    }
    .company { font-size: ${isDense ? '15px' : '17px'}; font-weight: 800; margin: 0 0 2px 0; }
    .title { font-size: ${isDense ? '11px' : '12px'}; font-weight: 600; color: #374151; margin: 0; }
    .company-sub { font-size: ${isDense ? '8.5px' : '9.5px'}; color: #4b5563; margin-top: 2px; }
    .meta { text-align: right; font-size: ${isDense ? '8.5px' : '9.5px'}; color: #4b5563; }
    .party-box {
      border: 1px solid #d1d5db;
      border-radius: 6px;
      padding: 7px 10px;
      margin-bottom: 10px;
      background: #f9fafb;
    }
    .party-box-label { font-size: 8px; text-transform: uppercase; color: #6b7280; font-weight: 700; }
    .party-box-name { font-size: ${isDense ? '11.5px' : '13px'}; font-weight: 700; color: #111827; margin-top: 2px; }
    .party-box-sub { font-size: ${isDense ? '8.5px' : '9.5px'}; color: #4b5563; margin-top: 2px; }
    .summary-bar {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      margin-bottom: 10px;
    }
    .summary-box {
      flex: 1;
      min-width: 100px;
      border: 1px solid #d1d5db;
      border-radius: 6px;
      padding: 6px 8px;
      background: #f9fafb;
    }
    .summary-label { font-size: 8px; text-transform: uppercase; color: #6b7280; font-weight: 600; }
    .summary-value { font-size: ${isDense ? '11px' : '12px'}; font-weight: 700; margin-top: 2px; }
    .summary-value.pending { color: #c2410c; }
    .summary-value.positive { color: #1d4ed8; }
    .section-title {
      font-size: 11px;
      font-weight: 700;
      margin: 12px 0 6px 0;
      color: #111827;
      border-left: 3px solid #1f2937;
      padding-left: 7px;
      page-break-after: avoid;
    }
    table { width: 100%; border-collapse: collapse; margin-bottom: 10px; }
    table.fixed-table { table-layout: fixed; width: 100%; }
    thead { display: table-header-group; }
    tr { page-break-inside: avoid; }
    th {
      background: #e5e7eb;
      color: #111827;
      font-weight: 700;
      text-align: left;
      padding: ${thPad};
      font-size: ${thFont};
      border: 1px solid #9ca3af;
      border-bottom: 2px solid #111827;
      white-space: normal;
      overflow-wrap: break-word;
    }
    th.num, td.num {
      text-align: right;
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
      word-break: normal;
      overflow-wrap: normal;
    }
    td {
      padding: ${tdPad};
      border: 1px solid #d1d5db;
      vertical-align: top;
      overflow-wrap: break-word;
      word-break: break-word;
    }
    tbody tr:nth-child(even) { background: #fafafa; }
    tr.opening-row td { background: #eff6ff; font-weight: 600; }
    .party-name { font-weight: 600; color: #111827; }
    .mono { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: ${monoFont}; }
    .wrap-ref { white-space: normal; overflow-wrap: anywhere; word-break: break-word; }
    .nowrap { white-space: nowrap; }
    .bold { font-weight: 700; }
    .pending { color: #c2410c; font-weight: 700; }
    .positive { color: #1d4ed8; font-weight: 600; }
    .muted { color: #9ca3af; }
    tr.note-row td:not(.balance-col),
    tr.note-row .party-name {
      color: #1d4ed8;
    }
    .note-tag {
      display: inline-block;
      padding: 0 3px;
      border-radius: 3px;
      font-size: 7px;
      font-weight: 700;
      background: #dbeafe;
      color: #1d4ed8;
      font-family: sans-serif;
    }
    tfoot td {
      background: #f3f4f6;
      font-weight: 700;
      border-top: 2px solid #111827;
      padding: ${isDense ? '4.5px 3px' : '6px 5px'};
      font-size: ${bodyFont};
    }
    .footer {
      margin-top: 10px;
      font-size: 8.5px;
      color: #6b7280;
      text-align: right;
    }
  </style>
</head>
<body>
  ${bodyHtml}
  <div class="footer">Generated by FactoryLedger · ${escapeHtml(generatedOn)}</div>
</body>
</html>`;
}

function triggerIframePrint(html, pdfFilename = '') {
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

  const originalTitle = document.title;
  let cleaned = false;
  const restoreTitle = () => {
    if (pdfFilename && document.title === pdfFilename) {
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
    if (pdfFilename) {
      document.title = pdfFilename;
      window.addEventListener('focus', handleFocusRestore, { once: true });
    }
    iframe.contentWindow.focus();
    iframe.contentWindow.print();
    setTimeout(cleanup, 15000);
  }, 150);

  return true;
}

function buildHeaderHtml({ company, reportTitle, periodLabel, generatedOn, entryCount, headerSet }) {
  const companyName = company?.name || localStorage.getItem('companyName') || 'FactoryLedger';
  const companyGst = company?.gst_number || '';
  const companyAddress = formatCompanyAddress(company);

  const showCompanyBlock =
    !headerSet || headerSet.has('company_name') || headerSet.has('company_gst') || headerSet.has('company_address');
  const showMetaBlock = !headerSet || headerSet.has('statement_period') || headerSet.has('generated_on');

  if (!showCompanyBlock && !showMetaBlock) return '';

  return `<div class="header">
    <div>
      ${!headerSet || headerSet.has('company_name') ? `<h1 class="company">${escapeHtml(companyName)}</h1>` : ''}
      <p class="title">${escapeHtml(reportTitle)}</p>
      ${(!headerSet || headerSet.has('company_gst')) && companyGst ? `<div class="company-sub">GSTIN: ${escapeHtml(companyGst)}</div>` : ''}
      ${(!headerSet || headerSet.has('company_address')) && companyAddress ? `<div class="company-sub">${escapeHtml(companyAddress)}</div>` : ''}
    </div>
    ${
      showMetaBlock
        ? `<div class="meta">
            ${(!headerSet || headerSet.has('statement_period')) && periodLabel ? `<div><strong>Period:</strong> ${escapeHtml(periodLabel)}</div>` : ''}
            ${!headerSet || headerSet.has('generated_on') ? `<div><strong>Printed:</strong> ${escapeHtml(generatedOn)}</div>` : ''}
            ${entryCount !== undefined ? `<div><strong>Entries:</strong> ${entryCount}</div>` : ''}
          </div>`
        : ''
    }
  </div>`;
}

function buildSummaryCardsHtml(boxes) {
  if (!boxes.length) return '';
  return `<div class="summary-bar">
    ${boxes
      .map(
        (b) => `<div class="summary-box">
          <div class="summary-label">${escapeHtml(b.label)}</div>
          <div class="summary-value ${b.cls || ''}">${b.value}</div>
        </div>`
      )
      .join('')}
  </div>`;
}

// ---------------------------------------------------------------------------
// 1. Sales & Purchases Reports
// ---------------------------------------------------------------------------

const SALES_COL_META = {
  date: { label: 'Date', align: '' },
  invoice_number: { label: 'Invoice #', align: '' },
  client: { label: 'Client', align: '' },
  work_description: { label: 'Description', align: '' },
  taxable_amount: { label: 'Taxable', align: 'num', sumKey: 'taxable' },
  cgst_amount: { label: 'CGST', align: 'num', sumKey: 'cgst' },
  sgst_amount: { label: 'SGST', align: 'num', sumKey: 'sgst' },
  igst_amount: { label: 'IGST', align: 'num', sumKey: 'igst' },
  transport_amount: { label: 'Transport', align: 'num', sumKey: 'transport' },
  round_off: { label: 'Round Off', align: 'num', sumKey: 'round_off' },
  total_amount: { label: 'Total', align: 'num', sumKey: 'total' },
  received_amount: { label: 'Received', align: 'num', sumKey: 'settled' },
  pending_amount: { label: 'Pending', align: 'num', sumKey: 'pending' },
  payment_method: { label: 'Method', align: '' },
  status: { label: 'Status', align: '' },
  notes: { label: 'Notes', align: '' },
};

const PURCHASES_COL_META = {
  date: { label: 'Date', align: '' },
  invoice_number: { label: 'Bill #', align: '' },
  vendor: { label: 'Vendor', align: '' },
  category: { label: 'Category', align: '' },
  description: { label: 'Description', align: '' },
  taxable_amount: { label: 'Taxable', align: 'num', sumKey: 'taxable' },
  cgst_amount: { label: 'CGST', align: 'num', sumKey: 'cgst' },
  sgst_amount: { label: 'SGST', align: 'num', sumKey: 'sgst' },
  igst_amount: { label: 'IGST', align: 'num', sumKey: 'igst' },
  transport_amount: { label: 'Transport', align: 'num', sumKey: 'transport' },
  round_off: { label: 'Round Off', align: 'num', sumKey: 'round_off' },
  total_amount: { label: 'Total', align: 'num', sumKey: 'total' },
  paid_amount: { label: 'Paid', align: 'num', sumKey: 'settled' },
  pending_amount: { label: 'Pending', align: 'num', sumKey: 'pending' },
  status: { label: 'Status', align: '' },
  notes: { label: 'Notes', align: '' },
};

export function printTransactionReport({
  type = 'sales',
  rows = [],
  company = null,
  period = 'year',
  customRange = null,
  selectedColumns = [],
  selectedHeaderKeys = [],
}) {
  if (!rows.length) return false;

  const isSales = type === 'sales';
  const colMetaMap = isSales ? SALES_COL_META : PURCHASES_COL_META;
  const activeColKeys = selectedColumns.filter((k) => Boolean(colMetaMap[k]));
  if (activeColKeys.length === 0) return false;

  const headerSet = new Set(selectedHeaderKeys);
  const companyName = company?.name || localStorage.getItem('companyName') || 'FactoryLedger';
  const periodLabel = formatPeriodLabel(period, customRange);
  const generatedOn = formatDateTime(new Date());
  const reportTitle = isSales ? 'Sales & Work Entries Report' : 'Purchases Report';

  const totals = {
    taxable: 0, cgst: 0, sgst: 0, igst: 0, gst: 0, transport: 0, round_off: 0, total: 0, settled: 0, pending: 0,
  };

  const normalizedRows = rows.map((row) => {
    const docType = String(row.document_type || 'INVOICE').toUpperCase();
    const isNote = isSales ? docType === 'CREDIT_NOTE' : docType === 'DEBIT_NOTE' || docType === 'CREDIT_NOTE';
    const sign = isNote ? -1 : 1;

    const cgst = Number(row.cgst_amount || 0);
    const sgst = Number(row.sgst_amount || 0);
    const igst = Number(row.igst_amount || 0);
    const taxable = Number(row.taxable_amount || (cgst + sgst + igst === 0 ? row.total_amount : 0) || 0);
    const transport = Number(row.transport_amount || 0);
    const roundOff = Number(row.round_off || 0);
    const total = Number(row.total_amount || 0);
    const settled = isNote ? 0 : Number(isSales ? row.received_amount || 0 : row.paid_amount || 0);
    const pending = isNote ? 0 : Number(row.pending_amount || 0);

    totals.taxable += sign * taxable;
    totals.cgst += sign * cgst;
    totals.sgst += sign * sgst;
    totals.igst += sign * igst;
    totals.gst += sign * (cgst + sgst + igst);
    totals.transport += sign * transport;
    totals.round_off += sign * roundOff;
    totals.total += sign * total;
    totals.settled += settled;
    totals.pending += pending;

    return {
      raw: row,
      isNote,
      docType,
      taxable: sign * taxable,
      cgst: sign * cgst,
      sgst: sign * sgst,
      igst: sign * igst,
      transport: sign * transport,
      round_off: sign * roundOff,
      total: sign * total,
      settled,
      pending,
    };
  });

  const headerCellsHtml = activeColKeys
    .map((key) => `<th class="${colMetaMap[key].align}">${escapeHtml(colMetaMap[key].label)}</th>`)
    .join('');

  const bodyRowsHtml = normalizedRows
    .map((entry) => {
      const r = entry.raw;
      const cells = activeColKeys
        .map((key) => {
          switch (key) {
            case 'date':
              return `<td class="nowrap">${escapeHtml(formatDate(r.date))}</td>`;
            case 'invoice_number':
              return `<td class="mono wrap-ref">${escapeHtml(r.invoice_number || '—')}${entry.isNote ? ` <span class="note-tag">${entry.docType === 'DEBIT_NOTE' ? 'DN' : 'CN'}</span>` : ''}</td>`;
            case 'client':
              return `<td><div class="party-name">${escapeHtml(r.client?.name || '—')}</div></td>`;
            case 'vendor':
              return `<td><div class="party-name">${escapeHtml(r.vendor?.name || '—')}</div></td>`;
            case 'category':
              return `<td>${escapeHtml(r.category || '—')}</td>`;
            case 'work_description':
              return `<td>${escapeHtml(r.work_description || '—')}</td>`;
            case 'description':
              return `<td>${escapeHtml(r.description || '—')}</td>`;
            case 'taxable_amount':
              return `<td class="num">${formatINR(entry.taxable)}</td>`;
            case 'cgst_amount':
              return `<td class="num">${formatINR(entry.cgst)}</td>`;
            case 'sgst_amount':
              return `<td class="num">${formatINR(entry.sgst)}</td>`;
            case 'igst_amount':
              return `<td class="num">${formatINR(entry.igst)}</td>`;
            case 'transport_amount':
              return `<td class="num">${formatINR(entry.transport)}</td>`;
            case 'round_off':
              return `<td class="num">${formatINR(entry.round_off)}</td>`;
            case 'total_amount':
              return `<td class="num bold">${formatINR(entry.total)}</td>`;
            case 'received_amount':
            case 'paid_amount':
              return `<td class="num ${entry.isNote ? 'muted' : entry.settled > 0 ? 'positive' : ''}">${entry.isNote ? '—' : formatINR(entry.settled)}</td>`;
            case 'pending_amount':
              return `<td class="num ${entry.isNote ? 'muted' : entry.pending > 0 ? 'pending' : 'muted'}">${entry.isNote ? '—' : formatINR(entry.pending)}</td>`;
            case 'payment_method':
              return `<td>${escapeHtml(r.payment_method || '—')}</td>`;
            case 'status':
              return `<td>${escapeHtml(r.status || '—')}</td>`;
            case 'notes':
              return `<td>${escapeHtml(r.notes || '—')}</td>`;
            default:
              return '<td>—</td>';
          }
        })
        .join('');
      return `<tr${entry.isNote ? ' class="note-row"' : ''}>${cells}</tr>`;
    })
    .join('');

  const firstSumIdx = activeColKeys.findIndex((k) => Boolean(colMetaMap[k]?.sumKey));
  let tfootHtml = '';
  if (firstSumIdx === -1) {
    tfootHtml = `<tfoot><tr><td colspan="${activeColKeys.length}">TOTAL: ${rows.length} entries</td></tr></tfoot>`;
  } else {
    const trailing = activeColKeys
      .slice(firstSumIdx)
      .map((key) => {
        const sumKey = colMetaMap[key]?.sumKey;
        if (!sumKey) return '<td></td>';
        const val = totals[sumKey] ?? 0;
        const cls = sumKey === 'pending' && val > 0 ? 'num pending' : 'num';
        return `<td class="${cls}">${formatINR(val)}</td>`;
      })
      .join('');
    tfootHtml = `<tfoot><tr><td colspan="${firstSumIdx}">GRAND TOTAL (${rows.length} entr${rows.length === 1 ? 'y' : 'ies'})</td>${trailing}</tr></tfoot>`;
  }

  const summaryBoxes = [];
  if (headerSet.has('summary_taxable')) summaryBoxes.push({ label: 'Net Taxable', value: formatINR(totals.taxable) });
  if (headerSet.has('summary_gst')) summaryBoxes.push({ label: 'Total GST', value: formatINR(totals.gst) });
  if (headerSet.has('summary_total_value')) summaryBoxes.push({ label: isSales ? 'Total Sales' : 'Total Purchases', value: formatINR(totals.total) });
  if (headerSet.has('summary_total_settled')) summaryBoxes.push({ label: isSales ? 'Total Received' : 'Total Paid', value: formatINR(totals.settled), cls: 'positive' });
  if (headerSet.has('summary_outstanding')) summaryBoxes.push({ label: 'Total Pending', value: formatINR(totals.pending), cls: 'pending' });

  const bodyHtml = `
    ${buildHeaderHtml({ company, reportTitle, periodLabel, generatedOn, entryCount: rows.length, headerSet })}
    ${buildSummaryCardsHtml(summaryBoxes)}
    <table class="fixed-table">
      ${buildColGroupHtml(activeColKeys)}
      <thead><tr>${headerCellsHtml}</tr></thead>
      <tbody>${bodyRowsHtml}</tbody>
      ${tfootHtml}
    </table>
  `;

  const pdfFilename = buildReportFilename({
    reportName: isSales ? 'Sales-Report' : 'Purchase-Report',
    period,
    customRange,
    fallbackDates: rows.map((r) => r.date),
  });

  return triggerIframePrint(
    buildPrintDocumentHtml({
      title: reportTitle,
      companyName,
      useLandscape: activeColKeys.length > 7,
      columnCount: activeColKeys.length,
      bodyHtml,
      generatedOn,
    }),
    pdfFilename
  );
}

// ---------------------------------------------------------------------------
// 2. Client & Vendor Account Statement
// ---------------------------------------------------------------------------

const STATEMENT_COL_META = {
  date: { label: 'Date', align: '' },
  type: { label: 'Type', align: '' },
  reference: { label: 'Reference', align: '' },
  description: { label: 'Description', align: '' },
  payment_method: { label: 'Method', align: '' },
  taxable_amount: { label: 'Taxable', align: 'num', sumKey: 'taxable' },
  cgst_amount: { label: 'CGST', align: 'num', sumKey: 'cgst' },
  sgst_amount: { label: 'SGST', align: 'num', sumKey: 'sgst' },
  igst_amount: { label: 'IGST', align: 'num', sumKey: 'igst' },
  transport_amount: { label: 'Transport', align: 'num', sumKey: 'transport' },
  round_off: { label: 'Round Off', align: 'num', sumKey: 'round_off' },
  debit: { label: 'Debit', align: 'num', sumKey: 'debit' },
  credit: { label: 'Credit', align: 'num', sumKey: 'credit' },
  balance: { label: 'Balance', align: 'num' },
};

export function printAccountStatementReport({
  partyType = 'client', // 'client' | 'vendor'
  partyData,
  company = null,
  period = 'all',
  customRange = null,
  selectedColumns = [],
  selectedHeaderKeys = [],
}) {
  if (!partyData) return false;
  const isClient = partyType === 'client';
  const activeColKeys = selectedColumns.filter((k) => Boolean(STATEMENT_COL_META[k]));
  if (activeColKeys.length === 0) return false;

  const headerSet = new Set(selectedHeaderKeys);
  const companyName = company?.name || localStorage.getItem('companyName') || 'FactoryLedger';
  const periodLabel = formatPeriodLabel(period, customRange);
  const generatedOn = formatDateTime(new Date());
  const reportTitle = isClient ? 'Customer Account Statement' : 'Vendor Account Statement';

  const docs = isClient ? (partyData.sales || []) : (partyData.purchases || []);
  const payments = partyData.payment_history || [];

  const events = [];
  let totalTaxable = 0;
  let totalGst = 0;

  for (const d of docs) {
    const docType = String(d.document_type || 'INVOICE').toUpperCase();
    const isNote = isClient ? docType === 'CREDIT_NOTE' : docType === 'DEBIT_NOTE' || docType === 'CREDIT_NOTE';
    const sign = isNote ? -1 : 1;
    const cgst = Number(d.cgst_amount || 0);
    const sgst = Number(d.sgst_amount || 0);
    const igst = Number(d.igst_amount || 0);
    const taxable = Number(d.taxable_amount || (cgst + sgst + igst === 0 ? d.total_amount : 0) || 0);
    const total = Number(d.total_amount || 0);

    totalTaxable += sign * taxable;
    totalGst += sign * (cgst + sgst + igst);

    events.push({
      date: d.date,
      tier: isNote ? 2 : 1,
      isNote,
      type: isNote ? (docType === 'DEBIT_NOTE' ? 'Debit Note' : 'Credit Note') : (isClient ? 'Invoice' : 'Purchase Bill'),
      reference: d.invoice_number || '—',
      description: isClient ? (d.work_description || '—') : (d.description || d.category || '—'),
      payment_method: '—',
      taxable_amount: sign * taxable,
      cgst_amount: sign * cgst,
      sgst_amount: sign * sgst,
      igst_amount: sign * igst,
      transport_amount: sign * Number(d.transport_amount || 0),
      round_off: sign * Number(d.round_off || 0),
      debit: isNote ? 0 : total,
      credit: isNote ? total : 0,
    });
  }

  for (const p of payments) {
    const isRefund = String(p.transaction_type || '').toUpperCase() === 'REFUND';
    const amt = Number(p.payment_amount ?? p.amount ?? 0);
    const methodText = String(p.payment_method || '').trim();
    const refText = String(p.reference_number || '').trim();
    const notesText = String(p.notes || '').trim();
    const refParts = [];
    if (methodText) refParts.push(methodText);
    if (refText && refText.toLowerCase() !== methodText.toLowerCase()) refParts.push(refText);
    if (
      notesText &&
      notesText.toLowerCase() !== methodText.toLowerCase() &&
      notesText.toLowerCase() !== refText.toLowerCase()
    ) {
      refParts.push(notesText);
    }
    events.push({
      date: p.payment_date,
      tier: isRefund ? 4 : 3,
      isPayment: true,
      type: isRefund ? (isClient ? 'Refund Paid' : 'Refund Received') : (isClient ? 'Payment Received' : 'Payment Made'),
      reference: refParts.length > 0 ? refParts.join(' — ') : '—',
      description: notesText || (isRefund ? 'Refund' : 'Payment'),
      payment_method: methodText || '—',
      taxable_amount: null,
      cgst_amount: null,
      sgst_amount: null,
      igst_amount: null,
      transport_amount: null,
      round_off: null,
      debit: isRefund ? amt : 0,
      credit: isRefund ? 0 : amt,
    });
  }

  events.sort((a, b) => {
    const tA = new Date(a.date || 0).getTime();
    const tB = new Date(b.date || 0).getTime();
    if (tA !== tB) return tA - tB;
    return a.tier - b.tier;
  });

  let running = 0;
  const sums = { taxable: 0, cgst: 0, sgst: 0, igst: 0, transport: 0, round_off: 0, debit: 0, credit: 0 };
  for (const ev of events) {
    running += ev.debit - ev.credit;
    ev.balance = running;
    if (ev.taxable_amount !== null) sums.taxable += ev.taxable_amount;
    if (ev.cgst_amount !== null) sums.cgst += ev.cgst_amount;
    if (ev.sgst_amount !== null) sums.sgst += ev.sgst_amount;
    if (ev.igst_amount !== null) sums.igst += ev.igst_amount;
    if (ev.transport_amount !== null) sums.transport += ev.transport_amount;
    if (ev.round_off !== null) sums.round_off += ev.round_off;
    sums.debit += ev.debit;
    sums.credit += ev.credit;
  }

  const headerCellsHtml = activeColKeys
    .map((k) => `<th class="${STATEMENT_COL_META[k].align}">${escapeHtml(STATEMENT_COL_META[k].label)}</th>`)
    .join('');

  const rowsHtml = events
    .map((ev) => {
      const cells = activeColKeys
        .map((k) => {
          switch (k) {
            case 'date': return `<td class="nowrap">${escapeHtml(formatDate(ev.date))}</td>`;
            case 'type': return `<td class="bold">${escapeHtml(ev.type)}</td>`;
            case 'reference': return `<td class="${ev.isPayment ? 'wrap-ref' : 'mono wrap-ref'}">${escapeHtml(ev.reference)}</td>`;
            case 'description': return `<td>${escapeHtml(ev.description)}</td>`;
            case 'payment_method': return `<td>${escapeHtml(ev.payment_method)}</td>`;
            case 'taxable_amount':
            case 'cgst_amount':
            case 'sgst_amount':
            case 'igst_amount':
            case 'transport_amount':
            case 'round_off':
              return `<td class="num ${ev[k] === null ? 'muted' : ''}">${ev[k] === null ? '—' : formatINR(ev[k])}</td>`;
            case 'debit':
              return `<td class="num ${ev.debit > 0 ? '' : 'muted'}">${ev.debit > 0 ? formatINR(ev.debit) : '—'}</td>`;
            case 'credit':
              return `<td class="num ${ev.credit > 0 ? 'positive' : 'muted'}">${ev.credit > 0 ? formatINR(ev.credit) : '—'}</td>`;
            case 'balance':
              return `<td class="num bold balance-col ${ev.balance > 0 ? 'pending' : ''}">${formatINR(ev.balance)}</td>`;
            default:
              return '<td>—</td>';
          }
        })
        .join('');
      return `<tr${ev.isNote ? ' class="note-row"' : ''}>${cells}</tr>`;
    })
    .join('');

  const firstSumIdx = activeColKeys.findIndex((k) => Boolean(STATEMENT_COL_META[k]?.sumKey) || k === 'balance');
  const trailing = firstSumIdx === -1
    ? ''
    : activeColKeys
        .slice(firstSumIdx)
        .map((k) => {
          if (k === 'balance') return `<td class="num ${running > 0 ? 'pending' : ''}">${formatINR(running)}</td>`;
          const sumKey = STATEMENT_COL_META[k]?.sumKey;
          return sumKey ? `<td class="num">${formatINR(sums[sumKey])}</td>` : '<td></td>';
        })
        .join('');
  const tfootHtml = firstSumIdx === -1
    ? `<tfoot><tr><td colspan="${activeColKeys.length}">TOTAL (${events.length} entries)</td></tr></tfoot>`
    : `<tfoot><tr><td colspan="${firstSumIdx}">TOTAL (${events.length} entries)</td>${trailing}</tr></tfoot>`;

  const showParty = headerSet.has('party_name') || headerSet.has('party_gst') || headerSet.has('party_address');
  const partyBoxHtml = showParty
    ? `<div class="party-box">
        <div class="party-box-label">${isClient ? 'Bill To / Client' : 'Vendor Details'}</div>
        ${headerSet.has('party_name') ? `<div class="party-box-name">${escapeHtml(partyData.name)}${partyData.company_name ? ` — ${escapeHtml(partyData.company_name)}` : ''}</div>` : ''}
        <div class="party-box-sub">
          ${headerSet.has('party_gst') && partyData.gst_number ? `GSTIN: <span class="mono">${escapeHtml(partyData.gst_number)}</span>` : ''}
          ${partyData.phone ? `${headerSet.has('party_gst') && partyData.gst_number ? ' · ' : ''}Phone: ${escapeHtml(partyData.phone)}` : ''}
          ${headerSet.has('party_address') && partyData.address ? `<br/>${escapeHtml(partyData.address)}` : ''}
        </div>
      </div>`
    : '';

  const totalValue = Number(isClient ? partyData.total_work_value || 0 : partyData.total_purchased_amount || 0);
  const totalSettled = Number(isClient ? partyData.total_received || 0 : partyData.total_paid_amount || 0);
  const outstanding = Number(partyData.total_pending || 0);

  const summaryBoxes = [];
  if (headerSet.has('summary_taxable')) summaryBoxes.push({ label: 'Taxable Value', value: formatINR(totalTaxable) });
  if (headerSet.has('summary_gst')) summaryBoxes.push({ label: 'Total GST', value: formatINR(totalGst) });
  if (headerSet.has('summary_total_value')) summaryBoxes.push({ label: isClient ? 'Total Work Value' : 'Total Purchases', value: formatINR(totalValue) });
  if (headerSet.has('summary_total_settled')) summaryBoxes.push({ label: isClient ? 'Total Received' : 'Total Paid', value: formatINR(totalSettled), cls: 'positive' });
  if (headerSet.has('summary_outstanding')) summaryBoxes.push({ label: 'Pending Balance', value: formatINR(outstanding), cls: outstanding > 0 ? 'pending' : '' });

  const bodyHtml = `
    ${buildHeaderHtml({ company, reportTitle, periodLabel, generatedOn, entryCount: events.length, headerSet })}
    ${partyBoxHtml}
    ${buildSummaryCardsHtml(summaryBoxes)}
    <table class="fixed-table">
      ${buildColGroupHtml(activeColKeys)}
      <thead><tr>${headerCellsHtml}</tr></thead>
      <tbody>${rowsHtml || `<tr><td colspan="${activeColKeys.length}" style="text-align:center;padding:16px;">No entries in this period</td></tr>`}</tbody>
      ${tfootHtml}
    </table>
  `;

  const pdfFilename = buildReportFilename({
    reportName: isClient ? 'Customer-Statement' : 'Vendor-Statement',
    partyName: partyData.name,
    period,
    customRange,
    fallbackDates: events.map((ev) => ev.date),
  });

  return triggerIframePrint(
    buildPrintDocumentHtml({
      title: `${reportTitle} — ${partyData.name}`,
      companyName,
      useLandscape: activeColKeys.length > 7,
      columnCount: activeColKeys.length,
      bodyHtml,
      generatedOn,
    }),
    pdfFilename
  );
}

// ---------------------------------------------------------------------------
// 3. Master Ledger / Daybook Report
// ---------------------------------------------------------------------------

const LEDGER_COL_META = {
  date: { label: 'Date', align: '' },
  type: { label: 'Type', align: '' },
  reference: { label: 'Ref #', align: '' },
  party: { label: 'Party / Payee', align: '' },
  description: { label: 'Description', align: '' },
  taxable_amount: { label: 'Taxable', align: 'num', sumKey: 'taxable' },
  cgst_amount: { label: 'CGST', align: 'num', sumKey: 'cgst' },
  sgst_amount: { label: 'SGST', align: 'num', sumKey: 'sgst' },
  igst_amount: { label: 'IGST', align: 'num', sumKey: 'igst' },
  transport_amount: { label: 'Transport', align: 'num', sumKey: 'transport' },
  round_off: { label: 'Round Off', align: 'num', sumKey: 'round_off' },
  doc_value: { label: 'Doc Value', align: 'num', sumKey: 'doc_value' },
  debit: { label: 'Debit / Out', align: 'num', sumKey: 'debit' },
  credit: { label: 'Credit / In', align: 'num', sumKey: 'credit' },
  status_mode: { label: 'Mode / Status', align: '' },
  balance: { label: 'Balance', align: 'num' },
};

export function printLedgerReport({
  entries = [],
  summary = {},
  company = null,
  period = 'year',
  customRange = null,
  selectedColumns = [],
  selectedHeaderKeys = [],
}) {
  const activeColKeys = selectedColumns.filter((k) => Boolean(LEDGER_COL_META[k]));
  if (activeColKeys.length === 0) return false;

  const headerSet = new Set(selectedHeaderKeys);
  const companyName = company?.name || localStorage.getItem('companyName') || 'FactoryLedger';
  const periodLabel = formatPeriodLabel(period, customRange);
  const generatedOn = formatDateTime(new Date());
  const reportTitle = 'Master Ledger / Daybook Report';

  const sums = { taxable: 0, cgst: 0, sgst: 0, igst: 0, transport: 0, round_off: 0, doc_value: 0, debit: 0, credit: 0 };
  for (const e of entries) {
    if (e.taxable_amount) sums.taxable += Number(e.taxable_amount);
    if (e.cgst_amount) sums.cgst += Number(e.cgst_amount);
    if (e.sgst_amount) sums.sgst += Number(e.sgst_amount);
    if (e.igst_amount) sums.igst += Number(e.igst_amount);
    if (e.transport_amount) sums.transport += Number(e.transport_amount);
    if (e.round_off) sums.round_off += Number(e.round_off);
    if (e.doc_value) sums.doc_value += Number(e.doc_value);
    if (e.debit) sums.debit += Number(e.debit);
    if (e.credit) sums.credit += Number(e.credit);
  }

  const headerCellsHtml = activeColKeys
    .map((k) => `<th class="${LEDGER_COL_META[k].align}">${escapeHtml(LEDGER_COL_META[k].label)}</th>`)
    .join('');

  const rowsHtml = entries
    .map((e) => {
      const cells = activeColKeys
        .map((k) => {
          switch (k) {
            case 'date': return `<td class="nowrap">${escapeHtml(formatDate(e.date))}</td>`;
            case 'type': return `<td class="bold">${escapeHtml(e.type_label || e.type || '—')}</td>`;
            case 'reference': return `<td class="mono wrap-ref">${escapeHtml(e.reference || '—')}</td>`;
            case 'party': return `<td><div class="party-name">${escapeHtml(e.party || '—')}</div></td>`;
            case 'description': return `<td>${escapeHtml(e.description || '—')}</td>`;
            case 'taxable_amount':
            case 'cgst_amount':
            case 'sgst_amount':
            case 'igst_amount':
            case 'transport_amount':
            case 'round_off':
            case 'doc_value':
              return `<td class="num ${e[k] == null ? 'muted' : ''}">${e[k] == null ? '—' : formatINR(e[k])}</td>`;
            case 'debit':
              return `<td class="num ${e.debit ? 'pending' : 'muted'}">${e.debit ? formatINR(e.debit) : '—'}</td>`;
            case 'credit':
              return `<td class="num ${e.credit ? 'positive' : 'muted'}">${e.credit ? formatINR(e.credit) : '—'}</td>`;
            case 'status_mode':
              return `<td>${escapeHtml(e.payment_method || e.status || '—')}</td>`;
            case 'balance':
              return `<td class="num bold balance-col">${formatINR(e.balance)}</td>`;
            default:
              return '<td>—</td>';
          }
        })
        .join('');
      const isNoteRow =
        String(e.type || '').toUpperCase().includes('NOTE') ||
        /credit note|debit note/i.test(String(e.type_label || ''));
      return `<tr${isNoteRow ? ' class="note-row"' : ''}>${cells}</tr>`;
    })
    .join('');

  const closingBalance = summary.closingBalance ?? (entries.length ? entries[entries.length - 1].balance : 0);
  const firstSumIdx = activeColKeys.findIndex((k) => Boolean(LEDGER_COL_META[k]?.sumKey) || k === 'balance');
  const trailing = firstSumIdx === -1
    ? ''
    : activeColKeys
        .slice(firstSumIdx)
        .map((k) => {
          if (k === 'balance') return `<td class="num">${formatINR(closingBalance)}</td>`;
          const sumKey = LEDGER_COL_META[k]?.sumKey;
          return sumKey ? `<td class="num">${formatINR(sums[sumKey])}</td>` : '<td></td>';
        })
        .join('');
  const tfootHtml = firstSumIdx === -1
    ? `<tfoot><tr><td colspan="${activeColKeys.length}">TOTAL (${entries.length} entries)</td></tr></tfoot>`
    : `<tfoot><tr><td colspan="${firstSumIdx}">TOTAL (${entries.length} entries)</td>${trailing}</tr></tfoot>`;

  const summaryBoxes = [];
  if (headerSet.has('summary_total_sales')) summaryBoxes.push({ label: 'Total Sales', value: formatINR(summary.totalSales || 0) });
  if (headerSet.has('summary_total_purchases')) summaryBoxes.push({ label: 'Total Purchases', value: formatINR(summary.totalPurchases || 0) });
  if (headerSet.has('summary_money_in')) summaryBoxes.push({ label: 'Money In', value: formatINR(summary.totalMoneyIn ?? summary.moneyIn ?? sums.credit), cls: 'positive' });
  if (headerSet.has('summary_money_out')) summaryBoxes.push({ label: 'Money Out', value: formatINR(summary.totalMoneyOut ?? summary.moneyOut ?? sums.debit), cls: 'pending' });
  if (headerSet.has('summary_closing_balance')) summaryBoxes.push({ label: 'Closing Balance', value: formatINR(closingBalance) });

  const bodyHtml = `
    ${buildHeaderHtml({ company, reportTitle, periodLabel, generatedOn, entryCount: entries.length, headerSet })}
    ${buildSummaryCardsHtml(summaryBoxes)}
    <table class="fixed-table">
      ${buildColGroupHtml(activeColKeys)}
      <thead><tr>${headerCellsHtml}</tr></thead>
      <tbody>${rowsHtml || `<tr><td colspan="${activeColKeys.length}" style="text-align:center;padding:16px;">No ledger entries in this period</td></tr>`}</tbody>
      ${tfootHtml}
    </table>
  `;

  const pdfFilename = buildReportFilename({
    reportName: 'Master-Ledger',
    period,
    customRange,
    fallbackDates: entries.map((e) => e.date),
  });

  return triggerIframePrint(
    buildPrintDocumentHtml({
      title: reportTitle,
      companyName,
      useLandscape: activeColKeys.length > 7,
      columnCount: activeColKeys.length,
      bodyHtml,
      generatedOn,
    }),
    pdfFilename
  );
}

// ---------------------------------------------------------------------------
// 4. Bank Book Report
// ---------------------------------------------------------------------------

const BANK_COL_META = {
  date: { label: 'Date', align: '' },
  type: { label: 'Type', align: '' },
  reference: { label: 'Reference / UTR', align: '' },
  party: { label: 'Party / Payee', align: '' },
  description: { label: 'Description', align: '' },
  payment_method: { label: 'Mode', align: '' },
  debit: { label: 'Debit / Out', align: 'num', sumKey: 'debit' },
  credit: { label: 'Credit / In', align: 'num', sumKey: 'credit' },
  balance: { label: 'Bank Balance', align: 'num' },
};

export function printBankBookReport({
  entries = [],
  summary = {},
  company = null,
  period = 'year',
  customRange = null,
  selectedColumns = [],
  selectedHeaderKeys = [],
}) {
  const activeColKeys = selectedColumns.filter((k) => Boolean(BANK_COL_META[k]));
  if (activeColKeys.length === 0) return false;

  // API returns newest-first for UI; print chronologically oldest-first so running balance reads top-to-bottom
  const chronological = [...entries].reverse();

  const headerSet = new Set(selectedHeaderKeys);
  const companyName = company?.name || localStorage.getItem('companyName') || 'FactoryLedger';
  const periodLabel = formatPeriodLabel(period, customRange);
  const generatedOn = formatDateTime(new Date());
  const reportTitle = 'Bank Book Statement';

  const sums = { debit: 0, credit: 0 };
  for (const e of chronological) {
    if (e.debit) sums.debit += Number(e.debit);
    if (e.credit) sums.credit += Number(e.credit);
  }

  const headerCellsHtml = activeColKeys
    .map((k) => `<th class="${BANK_COL_META[k].align}">${escapeHtml(BANK_COL_META[k].label)}</th>`)
    .join('');

  const openingRowHtml =
    activeColKeys.includes('balance')
      ? `<tr class="opening-row">
          <td colspan="${activeColKeys.length - 1}">Opening Bank Balance</td>
          <td class="num">${formatINR(summary.openingBalance || 0)}</td>
        </tr>`
      : '';

  const rowsHtml = chronological
    .map((e) => {
      const cells = activeColKeys
        .map((k) => {
          switch (k) {
            case 'date': return `<td class="nowrap">${escapeHtml(formatDate(e.date))}</td>`;
            case 'type': return `<td class="bold">${escapeHtml(e.type_label || e.category || e.type || '—')}</td>`;
            case 'reference': return `<td class="mono wrap-ref">${escapeHtml(e.reference || e.reference_number || '—')}</td>`;
            case 'party': return `<td><div class="party-name">${escapeHtml(e.party || '—')}</div></td>`;
            case 'description': return `<td>${escapeHtml(e.description || '—')}</td>`;
            case 'payment_method': return `<td>${escapeHtml(e.payment_method || 'BANK')}</td>`;
            case 'debit': return `<td class="num ${e.debit ? 'pending' : 'muted'}">${e.debit ? formatINR(e.debit) : '—'}</td>`;
            case 'credit': return `<td class="num ${e.credit ? 'positive' : 'muted'}">${e.credit ? formatINR(e.credit) : '—'}</td>`;
            case 'balance': return `<td class="num bold">${formatINR(e.balance)}</td>`;
            default: return '<td>—</td>';
          }
        })
        .join('');
      return `<tr>${cells}</tr>`;
    })
    .join('');

  const closingBalance = summary.closingBalance ?? (summary.openingBalance || 0) + sums.credit - sums.debit;
  const firstSumIdx = activeColKeys.findIndex((k) => Boolean(BANK_COL_META[k]?.sumKey) || k === 'balance');
  const trailing = firstSumIdx === -1
    ? ''
    : activeColKeys
        .slice(firstSumIdx)
        .map((k) => {
          if (k === 'balance') return `<td class="num">${formatINR(closingBalance)}</td>`;
          const sumKey = BANK_COL_META[k]?.sumKey;
          return sumKey ? `<td class="num">${formatINR(sums[sumKey])}</td>` : '<td></td>';
        })
        .join('');
  const tfootHtml = firstSumIdx === -1
    ? `<tfoot><tr><td colspan="${activeColKeys.length}">TOTAL (${chronological.length} entries)</td></tr></tfoot>`
    : `<tfoot><tr><td colspan="${firstSumIdx}">TOTAL (${chronological.length} entries)</td>${trailing}</tr></tfoot>`;

  const summaryBoxes = [
    { label: 'Opening Balance', value: formatINR(summary.openingBalance || 0) },
  ];
  if (headerSet.has('summary_money_in')) summaryBoxes.push({ label: 'Total Money In', value: formatINR(summary.totalIn ?? sums.credit), cls: 'positive' });
  if (headerSet.has('summary_money_out')) summaryBoxes.push({ label: 'Total Money Out', value: formatINR(summary.totalOut ?? sums.debit), cls: 'pending' });
  if (headerSet.has('summary_closing_balance')) summaryBoxes.push({ label: 'Closing Bank Balance', value: formatINR(closingBalance) });

  const bodyHtml = `
    ${buildHeaderHtml({ company, reportTitle, periodLabel, generatedOn, entryCount: chronological.length, headerSet })}
    ${buildSummaryCardsHtml(summaryBoxes)}
    <table class="fixed-table">
      ${buildColGroupHtml(activeColKeys)}
      <thead><tr>${headerCellsHtml}</tr></thead>
      <tbody>${openingRowHtml}${rowsHtml}</tbody>
      ${tfootHtml}
    </table>
  `;

  const pdfFilename = buildReportFilename({
    reportName: 'Bank-Book',
    period,
    customRange,
    fallbackDates: chronological.map((e) => e.date),
  });

  return triggerIframePrint(
    buildPrintDocumentHtml({
      title: reportTitle,
      companyName,
      useLandscape: activeColKeys.length > 7,
      columnCount: activeColKeys.length,
      bodyHtml,
      generatedOn,
    }),
    pdfFilename
  );
}

// ---------------------------------------------------------------------------
// 5. Employee Payroll & Salary Report
// ---------------------------------------------------------------------------

const EMP_COL_META = {
  month: { label: 'Month', align: '' },
  amount_paid: { label: 'Amount Paid', align: 'num', sumKey: 'amount_paid' },
  payment_method: { label: 'Method', align: '' },
  payment_date: { label: 'Date Paid', align: '' },
  notes: { label: 'Notes', align: '' },
};

export function printEmployeeReport({
  employee,
  company = null,
  period = 'all',
  customRange = null,
  selectedColumns = [],
  selectedHeaderKeys = [],
}) {
  if (!employee) return false;
  const activeColKeys = selectedColumns.filter((k) => Boolean(EMP_COL_META[k]));
  if (activeColKeys.length === 0) return false;

  const headerSet = new Set(selectedHeaderKeys);
  const companyName = company?.name || localStorage.getItem('companyName') || 'FactoryLedger';
  const generatedOn = formatDateTime(new Date());
  const reportTitle = `Employee Payroll & Salary Report — ${employee.name}`;

  const payments = employee.salary_payments || [];
  const monthlyPayroll = employee.monthly_payroll || [];
  const totalPaid = payments.reduce((s, p) => s + Number(p.amount_paid || 0), 0);

  const partyBoxHtml =
    headerSet.has('party_name') || headerSet.has('party_address')
      ? `<div class="party-box">
          <div class="party-box-label">Employee Profile</div>
          ${headerSet.has('party_name') ? `<div class="party-box-name">${escapeHtml(employee.name)}</div>` : ''}
          ${
            headerSet.has('party_address')
              ? `<div class="party-box-sub">
                  ${employee.role ? `Role: ${escapeHtml(employee.role)} · ` : ''}
                  Base Salary: ${formatINR(employee.base_salary)} / ${escapeHtml(employee.salary_type || 'MONTHLY')}
                  ${employee.joining_date ? ` · Joined: ${escapeHtml(formatDate(employee.joining_date))}` : ''}
                </div>`
              : ''
          }
        </div>`
      : '';

  const summaryBoxes = [];
  if (headerSet.has('summary_base_salary')) summaryBoxes.push({ label: 'Base Salary', value: `${formatINR(employee.base_salary)} / ${employee.salary_type || 'MONTHLY'}` });
  if (headerSet.has('summary_total_earned')) summaryBoxes.push({ label: 'Total Earned', value: formatINR(employee.total_earned_salary || 0) });
  if (headerSet.has('summary_total_paid')) summaryBoxes.push({ label: 'Total Paid', value: formatINR(employee.total_paid_salary ?? totalPaid), cls: 'positive' });
  if (headerSet.has('summary_net_balance')) {
    const pending = Number(employee.pending_salary || 0);
    const adv = Number(employee.advance_salary || 0);
    summaryBoxes.push({
      label: pending > 0 ? 'Pending Salary' : adv > 0 ? 'Advance Paid' : 'Balance',
      value: pending > 0 ? formatINR(pending) : adv > 0 ? formatINR(adv) : formatINR(0),
      cls: pending > 0 ? 'pending' : '',
    });
  }

  const payrollHtml = monthlyPayroll.length > 0
    ? `<div class="section-title">Monthly Attendance &amp; Payroll Summary</div>
       <table>
         <thead>
           <tr>
             <th>Month</th>
             <th class="num">Present</th>
             <th class="num">Absent</th>
             <th class="num">Half</th>
             <th class="num">OT (hrs)</th>
             <th class="num">Earned</th>
             <th class="num">Paid</th>
             <th class="num">Due / Adv</th>
           </tr>
         </thead>
         <tbody>
           ${monthlyPayroll
             .map(
               (m) => `<tr>
                 <td class="bold">${escapeHtml(m.monthLabel || m.monthKey)}</td>
                 <td class="num">${m.presentDays ?? 0}</td>
                 <td class="num">${m.absentDays ?? 0}</td>
                 <td class="num">${m.halfDays ?? 0}</td>
                 <td class="num">${m.overtimeHours ?? 0}</td>
                 <td class="num">${formatINR(m.earnedSalary || 0)}</td>
                 <td class="num positive">${formatINR(m.paidSalary || 0)}</td>
                 <td class="num ${(m.pendingSalary || 0) > 0 ? 'pending' : ''}">
                   ${(m.pendingSalary || 0) > 0 ? `Due ${formatINR(m.pendingSalary)}` : (m.advanceSalary || 0) > 0 ? `Adv ${formatINR(m.advanceSalary)}` : 'Settled'}
                 </td>
               </tr>`
             )
             .join('')}
         </tbody>
       </table>`
    : '';

  const payHeaderHtml = activeColKeys
    .map((k) => `<th class="${EMP_COL_META[k].align}">${escapeHtml(EMP_COL_META[k].label)}</th>`)
    .join('');

  const payRowsHtml = payments
    .map((p) => {
      const cells = activeColKeys
        .map((k) => {
          switch (k) {
            case 'month': return `<td class="bold">${escapeHtml(p.month || '—')}</td>`;
            case 'amount_paid': return `<td class="num positive bold">${formatINR(p.amount_paid)}</td>`;
            case 'payment_method': return `<td class="nowrap">${escapeHtml(p.payment_method || 'BANK')}</td>`;
            case 'payment_date': return `<td class="nowrap">${escapeHtml(formatDate(p.payment_date))}</td>`;
            case 'notes': return `<td>${escapeHtml(p.notes || '—')}</td>`;
            default: return '<td>—</td>';
          }
        })
        .join('');
      return `<tr>${cells}</tr>`;
    })
    .join('');

  const bodyHtml = `
    ${buildHeaderHtml({ company, reportTitle, periodLabel: 'All Time', generatedOn, entryCount: payments.length, headerSet })}
    ${partyBoxHtml}
    ${buildSummaryCardsHtml(summaryBoxes)}
    ${payrollHtml}
    <div class="section-title">Salary Payment History (${payments.length})</div>
    <table>
      <thead><tr>${payHeaderHtml}</tr></thead>
      <tbody>${payRowsHtml || `<tr><td colspan="${activeColKeys.length}" style="text-align:center;padding:14px;">No salary payments recorded</td></tr>`}</tbody>
      <tfoot>
        <tr>
          <td colspan="${activeColKeys.length}">Total Salary Paid: ${formatINR(totalPaid)} (${payments.length} payment${payments.length === 1 ? '' : 's'})</td>
        </tr>
      </tfoot>
    </table>
  `;

  const pdfFilename = buildReportFilename({
    reportName: 'Employee-Payroll',
    partyName: employee.name,
    period,
    customRange,
    fallbackDates: payments.map((p) => p.payment_date),
  });

  return triggerIframePrint(
    buildPrintDocumentHtml({
      title: reportTitle,
      companyName,
      useLandscape: false,
      bodyHtml,
      generatedOn,
    }),
    pdfFilename
  );
}

// ---------------------------------------------------------------------------
// 6. Expenses Report
// ---------------------------------------------------------------------------

export const EXPENSE_COLUMNS = [
  { key: 'date', label: 'Date', defaultEnabled: true },
  { key: 'category', label: 'Category', defaultEnabled: true },
  { key: 'title', label: 'Title / Description', defaultEnabled: true },
  { key: 'payment_method', label: 'Payment Method', defaultEnabled: true },
  { key: 'notes', label: 'Notes', defaultEnabled: true },
  { key: 'amount', label: 'Amount (₹)', defaultEnabled: true },
];

export function printExpensesReport({
  expenses = [],
  company = null,
  selectedColumns = null,
  periodLabel = 'Filtered Period',
  filter = null,
  includeSummary = true,
}) {
  if (!expenses.length) return false;
  const cols = selectedColumns || EXPENSE_COLUMNS.map((c) => c.key);
  const colMap = Object.fromEntries(EXPENSE_COLUMNS.map((c) => [c.key, c]));
  const activeCols = cols.filter((k) => Boolean(colMap[k]));
  if (activeCols.length === 0) return false;

  const companyName = company?.name || localStorage.getItem('companyName') || 'FactoryLedger';
  const generatedOn = formatDateTime(new Date());
  const reportTitle = 'Expenses Report';
  const totalAmount = expenses.reduce((s, e) => s + Number(e.amount || 0), 0);

  const headerCellsHtml = activeCols
    .map((k) => `<th class="${k === 'amount' ? 'num' : ''}">${escapeHtml(colMap[k].label)}</th>`)
    .join('');

  const rowsHtml = expenses
    .map((e) => {
      const cells = activeCols
        .map((k) => {
          switch (k) {
            case 'date': return `<td class="nowrap">${escapeHtml(formatDate(e.date))}</td>`;
            case 'category': return `<td class="nowrap bold">${escapeHtml(e.category || '—')}</td>`;
            case 'title': return `<td>${escapeHtml(e.title || '—')}</td>`;
            case 'payment_method': return `<td class="nowrap">${escapeHtml(e.payment_method || '—')}</td>`;
            case 'notes': return `<td>${escapeHtml(e.notes || '—')}</td>`;
            case 'amount': return `<td class="num pending">${formatINR(e.amount)}</td>`;
            default: return '<td>—</td>';
          }
        })
        .join('');
      return `<tr>${cells}</tr>`;
    })
    .join('');

  const amtIdx = activeCols.indexOf('amount');
  let tfootHtml = `<tfoot><tr><td colspan="${activeCols.length}">TOTAL (${expenses.length} expenses): ${formatINR(totalAmount)}</td></tr></tfoot>`;
  if (amtIdx > 0 && amtIdx === activeCols.length - 1) {
    tfootHtml = `<tfoot><tr><td colspan="${amtIdx}">GRAND TOTAL (${expenses.length} expenses)</td><td class="num pending">${formatINR(totalAmount)}</td></tr></tfoot>`;
  }

  const summaryBoxes = includeSummary
    ? [
        { label: 'Total Expenses', value: formatINR(totalAmount), cls: 'pending' },
        { label: 'Number of Entries', value: String(expenses.length) },
        { label: 'Average Expense', value: formatINR(expenses.length ? totalAmount / expenses.length : 0) },
      ]
    : [];

  const bodyHtml = `
    ${buildHeaderHtml({ company, reportTitle, periodLabel, generatedOn, entryCount: expenses.length })}
    ${buildSummaryCardsHtml(summaryBoxes)}
    <table>
      <thead><tr>${headerCellsHtml}</tr></thead>
      <tbody>${rowsHtml}</tbody>
      ${tfootHtml}
    </table>
  `;

  const quickPresets = ['all', 'today', 'week', 'month', 'quarter', 'year'];
  const isQuick = filter && quickPresets.includes(filter.start);
  const pdfFilename = buildReportFilename({
    reportName: 'Expenses-Report',
    period: isQuick ? filter.start : filter ? 'custom' : 'all',
    customRange: !isQuick && filter ? filter : null,
    fallbackDates: expenses.map((e) => e.date),
  });

  return triggerIframePrint(
    buildPrintDocumentHtml({
      title: reportTitle,
      companyName,
      useLandscape: false,
      bodyHtml,
      generatedOn,
    }),
    pdfFilename
  );
}

// ---------------------------------------------------------------------------
// 7. GST Summary & Registers Report
// ---------------------------------------------------------------------------

export function printGstSummaryReport({ summary, periodLabel = '', sections = {} }) {
  if (!summary) return false;

  const opts = {
    setOff: true,
    salesSlabs: true,
    purchaseSlabs: true,
    b2bSales: true,
    b2cSales: true,
    notes: true,
    purchases: true,
    warnings: true,
    ...sections,
  };

  const company = summary.company;
  const companyName = company?.name || localStorage.getItem('companyName') || 'FactoryLedger';
  const generatedOn = formatDateTime(new Date());
  const reportTitle = 'GST Summary & Tax Registers Report';
  const { output, input, setOff, slabs, registers, warnings } = summary;
  const u = setOff.utilization;

  const summaryBoxes = [
    { label: 'Output GST (Sales)', value: formatINR(output.total_gst) },
    { label: 'Input ITC (Purchases)', value: formatINR(input.total_gst), cls: 'positive' },
    {
      label: setOff.cash_payable.total > 0 ? 'Cash GST Payable' : 'Excess ITC Carry-Forward',
      value: formatINR(setOff.cash_payable.total > 0 ? setOff.cash_payable.total : setOff.carry_forward_itc.total),
      cls: setOff.cash_payable.total > 0 ? 'pending' : 'positive',
    },
    { label: 'Net Taxable Sales', value: formatINR(output.net_taxable) },
  ];

  let sectionsHtml = '';

  if (opts.setOff) {
    const headRows = [
      ['IGST', output.igst, input.igst, u.igst_on_igst + u.cgst_on_igst + u.sgst_on_igst, setOff.cash_payable.igst, setOff.carry_forward_itc.igst],
      ['CGST', output.cgst, input.cgst, u.igst_on_cgst + u.cgst_on_cgst, setOff.cash_payable.cgst, setOff.carry_forward_itc.cgst],
      ['SGST', output.sgst, input.sgst, u.igst_on_sgst + u.sgst_on_sgst, setOff.cash_payable.sgst, setOff.carry_forward_itc.sgst],
    ];
    sectionsHtml += `
      <div class="section-title">GSTR-3B Head-Wise Liability &amp; Rule 88A ITC Set-Off</div>
      <table>
        <thead>
          <tr>
            <th>Tax Head</th>
            <th class="num">Output GST</th>
            <th class="num">Input ITC</th>
            <th class="num">ITC Applied</th>
            <th class="num">Cash Payable</th>
            <th class="num">ITC Carry-Forward</th>
          </tr>
        </thead>
        <tbody>
          ${headRows
            .map(
              ([h, o, i, app, c, cf]) => `<tr>
                <td class="bold">${h}</td>
                <td class="num">${formatINR(o)}</td>
                <td class="num">${formatINR(i)}</td>
                <td class="num positive">${formatINR(app)}</td>
                <td class="num pending">${formatINR(c)}</td>
                <td class="num positive">${formatINR(cf)}</td>
              </tr>`
            )
            .join('')}
        </tbody>
        <tfoot>
          <tr>
            <td>TOTAL</td>
            <td class="num">${formatINR(output.total_gst)}</td>
            <td class="num">${formatINR(input.total_gst)}</td>
            <td class="num positive">${formatINR(u.total_itc_utilized)}</td>
            <td class="num pending">${formatINR(setOff.cash_payable.total)}</td>
            <td class="num positive">${formatINR(setOff.carry_forward_itc.total)}</td>
          </tr>
        </tfoot>
      </table>
    `;
  }

  const renderSlabTable = (title, list, totals) => `
    <div class="section-title">${escapeHtml(title)}</div>
    <table>
      <thead>
        <tr>
          <th>GST Slab</th>
          <th class="num">Invoices</th>
          <th class="num">Notes</th>
          <th class="num">Net Taxable</th>
          <th class="num">CGST</th>
          <th class="num">SGST</th>
          <th class="num">IGST</th>
          <th class="num">Total GST</th>
          <th class="num">Net Value</th>
        </tr>
      </thead>
      <tbody>
        ${
          list.length
            ? list
                .map(
                  (s) => `<tr>
                    <td class="bold">${s.rate === 0 ? '0% (Exempt/Nil)' : `${s.rate}%`}</td>
                    <td class="num">${s.invoice_count}</td>
                    <td class="num">${s.note_count}</td>
                    <td class="num">${formatINR(s.taxable_amount)}</td>
                    <td class="num">${formatINR(s.cgst)}</td>
                    <td class="num">${formatINR(s.sgst)}</td>
                    <td class="num">${formatINR(s.igst)}</td>
                    <td class="num bold">${formatINR(s.total_gst)}</td>
                    <td class="num bold">${formatINR(s.total_amount)}</td>
                  </tr>`
                )
                .join('')
            : `<tr><td colspan="9" style="text-align:center;">No entries</td></tr>`
        }
      </tbody>
      <tfoot>
        <tr>
          <td>TOTAL</td>
          <td class="num">${totals.invoice_count}</td>
          <td class="num">${totals.credit_note_count ?? totals.note_count ?? 0}</td>
          <td class="num">${formatINR(totals.net_taxable)}</td>
          <td class="num">${formatINR(totals.cgst)}</td>
          <td class="num">${formatINR(totals.sgst)}</td>
          <td class="num">${formatINR(totals.igst)}</td>
          <td class="num">${formatINR(totals.total_gst)}</td>
          <td class="num">${formatINR(totals.total_value)}</td>
        </tr>
      </tfoot>
    </table>
  `;

  if (opts.salesSlabs) sectionsHtml += renderSlabTable('Sales Tax-Rate Slabs (Output GST)', slabs?.sales || [], output);
  if (opts.purchaseSlabs) sectionsHtml += renderSlabTable('Purchase Tax-Rate Slabs (Input ITC)', slabs?.purchases || [], input);

  const renderRegisterTable = (title, rows, showGstin = true) => {
    const totals = rows.reduce(
      (a, r) => ({
        taxable: a.taxable + r.taxable_amount,
        cgst: a.cgst + r.cgst,
        sgst: a.sgst + r.sgst,
        igst: a.igst + r.igst,
        gst: a.gst + r.total_gst,
        total: a.total + r.total_amount,
      }),
      { taxable: 0, cgst: 0, sgst: 0, igst: 0, gst: 0, total: 0 }
    );
    return `
      <div class="section-title">${escapeHtml(title)} (${rows.length})</div>
      <table>
        <thead>
          <tr>
            <th>Date</th>
            <th>Invoice / Note #</th>
            <th>Party</th>
            ${showGstin ? '<th>GSTIN</th>' : ''}
            <th class="num">Rate</th>
            <th class="num">Taxable</th>
            <th class="num">CGST</th>
            <th class="num">SGST</th>
            <th class="num">IGST</th>
            <th class="num">Total GST</th>
            <th class="num">Total</th>
          </tr>
        </thead>
        <tbody>
          ${
            rows.length
              ? rows
                  .map(
                    (r) => {
                      const isNoteRow =
                        /credit|debit/i.test(title) ||
                        r.document_type === 'CREDIT_NOTE' ||
                        r.document_type === 'DEBIT_NOTE';
                      return `<tr${isNoteRow ? ' class="note-row"' : ''}>
                      <td class="nowrap">${escapeHtml(formatDate(r.date))}</td>
                      <td class="mono wrap-ref">${escapeHtml(r.invoice_number || 'Missing')}</td>
                      <td class="party-name">${escapeHtml(r.party_name)}</td>
                      ${showGstin ? `<td class="mono wrap-ref">${escapeHtml(r.gst_number || '—')}</td>` : ''}
                      <td class="num">${r.rate}%</td>
                      <td class="num">${formatINR(r.taxable_amount)}</td>
                      <td class="num">${formatINR(r.cgst)}</td>
                      <td class="num">${formatINR(r.sgst)}</td>
                      <td class="num">${formatINR(r.igst)}</td>
                      <td class="num bold">${formatINR(r.total_gst)}</td>
                      <td class="num bold">${formatINR(r.total_amount)}</td>
                    </tr>`;
                    }
                  )
                  .join('')
              : `<tr><td colspan="${showGstin ? 11 : 10}" style="text-align:center;">No entries</td></tr>`
          }
        </tbody>
        <tfoot>
          <tr>
            <td colspan="${showGstin ? 5 : 4}">TOTAL (${rows.length})</td>
            <td class="num">${formatINR(totals.taxable)}</td>
            <td class="num">${formatINR(totals.cgst)}</td>
            <td class="num">${formatINR(totals.sgst)}</td>
            <td class="num">${formatINR(totals.igst)}</td>
            <td class="num">${formatINR(totals.gst)}</td>
            <td class="num">${formatINR(totals.total)}</td>
          </tr>
        </tfoot>
      </table>
    `;
  };

  if (opts.b2bSales) sectionsHtml += renderRegisterTable('B2B Sales Register (GSTR-1)', registers?.b2b_sales || [], true);
  if (opts.b2cSales) sectionsHtml += renderRegisterTable('B2C Sales Register', registers?.b2c_sales || [], false);
  if (opts.notes) sectionsHtml += renderRegisterTable('Credit & Debit Notes (CDNR)', registers?.notes || [], true);
  if (opts.purchases) sectionsHtml += renderRegisterTable('Purchase Register (ITC / GSTR-2B Match)', registers?.purchases || [], true);

  if (opts.warnings && warnings?.length > 0) {
    sectionsHtml += `
      <div class="section-title">Pre-Filing Data Checks (${warnings.length})</div>
      <table>
        <thead><tr><th>Severity</th><th>Section</th><th>Party</th><th>Issue</th></tr></thead>
        <tbody>
          ${warnings
            .map(
              (w) => `<tr>
                <td class="bold ${w.severity === 'error' ? 'pending' : ''}">${escapeHtml(w.severity.toUpperCase())}</td>
                <td>${escapeHtml(w.side)}</td>
                <td>${escapeHtml(w.party_name || '—')}</td>
                <td>${escapeHtml(w.message)}</td>
              </tr>`
            )
            .join('')}
        </tbody>
      </table>
    `;
  }

  const bodyHtml = `
    ${buildHeaderHtml({ company, reportTitle, periodLabel, generatedOn })}
    ${buildSummaryCardsHtml(summaryBoxes)}
    ${sectionsHtml}
  `;

  const gstPeriod = summary.period || {};
  const pdfFilename = buildReportFilename({
    reportName: 'GST-Report',
    month: gstPeriod.month || null,
    startDate: gstPeriod.startDate || null,
    endDate: gstPeriod.endDate || null,
  });

  return triggerIframePrint(
    buildPrintDocumentHtml({
      title: reportTitle,
      companyName,
      useLandscape: true,
      columnCount: 11,
      bodyHtml,
      generatedOn,
    }),
    pdfFilename
  );
}
