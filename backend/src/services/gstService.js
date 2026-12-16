const { round2 } = require('../utils/amount');

// Standard Indian 15-character GSTIN format
const GSTIN_REGEX = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;

function normalizeGstin(raw) {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.trim().toUpperCase();
  return cleaned || null;
}

function isValidGstin(raw) {
  const cleaned = normalizeGstin(raw);
  if (!cleaned) return false;
  return GSTIN_REGEX.test(cleaned);
}

function isSaleCreditNote(sale) {
  return String(sale?.document_type || 'INVOICE').toUpperCase() === 'CREDIT_NOTE';
}

function isPurchaseNote(purchase) {
  const type = String(purchase?.document_type || 'INVOICE').toUpperCase();
  return type === 'DEBIT_NOTE' || type === 'CREDIT_NOTE';
}

function getEffectiveTaxable(doc) {
  const cgst = Number(doc?.cgst_amount || 0);
  const sgst = Number(doc?.sgst_amount || 0);
  const igst = Number(doc?.igst_amount || 0);
  const totalTax = round2(cgst + sgst + igst);
  const rawTaxable = Number(doc?.taxable_amount || 0);

  // Backwards compatibility for pre-GST legacy rows where taxable_amount defaulted to 0
  if (rawTaxable === 0 && totalTax === 0 && Number(doc?.total_amount || 0) > 0) {
    return round2(
      Number(doc.total_amount || 0) -
      Number(doc.transport_amount || 0) -
      Number(doc.round_off || 0)
    );
  }
  return round2(rawTaxable);
}

function getEffectiveGstRate(doc, effectiveTaxable) {
  const igstRate = Number(doc?.igst_rate || 0);
  const cgstRate = Number(doc?.cgst_rate || 0);
  const sgstRate = Number(doc?.sgst_rate || 0);

  if (igstRate > 0) return round2(igstRate);
  if (cgstRate > 0 || sgstRate > 0) return round2(cgstRate + sgstRate);

  const totalTax = round2(
    Number(doc?.cgst_amount || 0) +
    Number(doc?.sgst_amount || 0) +
    Number(doc?.igst_amount || 0)
  );
  if (totalTax > 0 && effectiveTaxable > 0) {
    return round2((totalTax / effectiveTaxable) * 100);
  }
  return 0;
}

function sumRegisterRows(rows) {
  const totals = {
    count: rows.length,
    taxable_amount: 0,
    cgst: 0,
    sgst: 0,
    igst: 0,
    total_gst: 0,
    total_amount: 0,
  };
  for (const row of rows) {
    totals.taxable_amount = round2(totals.taxable_amount + row.taxable_amount);
    totals.cgst = round2(totals.cgst + row.cgst);
    totals.sgst = round2(totals.sgst + row.sgst);
    totals.igst = round2(totals.igst + row.igst);
    totals.total_gst = round2(totals.total_gst + row.total_gst);
    totals.total_amount = round2(totals.total_amount + row.total_amount);
  }
  return totals;
}

function buildRegisterRow(doc, side, party) {
  const taxable = getEffectiveTaxable(doc);
  const cgst = round2(doc.cgst_amount || 0);
  const sgst = round2(doc.sgst_amount || 0);
  const igst = round2(doc.igst_amount || 0);
  const totalGst = round2(cgst + sgst + igst);
  const rate = getEffectiveGstRate(doc, taxable);
  const gstin = normalizeGstin(party?.gst_number);
  const invoiceNumber = typeof doc.invoice_number === 'string' && doc.invoice_number.trim()
    ? doc.invoice_number.trim()
    : null;

  return {
    id: doc.id,
    side,
    document_type: String(doc.document_type || 'INVOICE').toUpperCase(),
    date: doc.date || null,
    invoice_number: invoiceNumber,
    party_id: party?.id || doc.client_id || doc.vendor_id || null,
    party_name: party?.name || (side === 'SALES' ? 'Unknown Client' : 'Unknown Vendor'),
    party_company_name: party?.company_name || null,
    gst_number: gstin,
    gst_valid: gstin ? isValidGstin(gstin) : null,
    description: side === 'SALES' ? doc.work_description || '' : doc.description || '',
    category: side === 'PURCHASES' ? doc.category || '' : null,
    rate,
    taxable_amount: taxable,
    cgst,
    sgst,
    igst,
    total_gst: totalGst,
    transport_amount: round2(doc.transport_amount || 0),
    round_off: round2(doc.round_off || 0),
    total_amount: round2(doc.total_amount || 0),
  };
}

function aggregateDocuments(docs, isNoteFn) {
  let invoiceCount = 0;
  let noteCount = 0;
  let grossTaxable = 0;
  let noteTaxable = 0;
  let netTaxable = 0;
  let cgst = 0;
  let sgst = 0;
  let igst = 0;
  let totalValue = 0;

  const slabMap = new Map();

  for (const doc of docs) {
    const isNote = isNoteFn(doc);
    const sign = isNote ? -1 : 1;

    const taxable = getEffectiveTaxable(doc);
    const docCgst = round2(doc.cgst_amount || 0);
    const docSgst = round2(doc.sgst_amount || 0);
    const docIgst = round2(doc.igst_amount || 0);
    const docTotal = round2(doc.total_amount || 0);
    const rate = getEffectiveGstRate(doc, taxable);

    if (isNote) {
      noteCount += 1;
      noteTaxable = round2(noteTaxable + taxable);
    } else {
      invoiceCount += 1;
      grossTaxable = round2(grossTaxable + taxable);
    }

    netTaxable = round2(netTaxable + sign * taxable);
    cgst = round2(cgst + sign * docCgst);
    sgst = round2(sgst + sign * docSgst);
    igst = round2(igst + sign * docIgst);
    totalValue = round2(totalValue + sign * docTotal);

    const key = String(rate);
    if (!slabMap.has(key)) {
      slabMap.set(key, {
        rate,
        doc_count: 0,
        invoice_count: 0,
        note_count: 0,
        taxable_amount: 0,
        cgst: 0,
        sgst: 0,
        igst: 0,
        total_gst: 0,
        total_amount: 0,
      });
    }

    const slab = slabMap.get(key);
    slab.doc_count += 1;
    if (isNote) slab.note_count += 1;
    else slab.invoice_count += 1;

    slab.taxable_amount = round2(slab.taxable_amount + sign * taxable);
    slab.cgst = round2(slab.cgst + sign * docCgst);
    slab.sgst = round2(slab.sgst + sign * docSgst);
    slab.igst = round2(slab.igst + sign * docIgst);
    slab.total_gst = round2(slab.cgst + slab.sgst + slab.igst);
    slab.total_amount = round2(slab.total_amount + sign * docTotal);
  }

  const slabs = Array.from(slabMap.values()).sort((a, b) => a.rate - b.rate);

  return {
    totals: {
      invoice_count: invoiceCount,
      note_count: noteCount,
      gross_taxable: grossTaxable,
      note_taxable: noteTaxable,
      net_taxable: netTaxable,
      cgst,
      sgst,
      igst,
      total_gst: round2(cgst + sgst + igst),
      total_value: totalValue,
    },
    slabs,
  };
}

/**
 * Computes Indian GST ITC utilization per Section 49(5) & Rule 88A:
 * 1. IGST ITC must be exhausted first: against IGST output, then optimally across CGST & SGST output.
 * 2. CGST ITC offsets CGST output, then remaining IGST output (NEVER SGST).
 * 3. SGST ITC offsets SGST output, then remaining IGST output (NEVER CGST).
 */
function computeGstSetOff(output, input) {
  let remOutIgst = Math.max(0, round2(output?.igst || 0));
  let remOutCgst = Math.max(0, round2(output?.cgst || 0));
  let remOutSgst = Math.max(0, round2(output?.sgst || 0));

  let remInIgst = Math.max(0, round2(input?.igst || 0));
  let remInCgst = Math.max(0, round2(input?.cgst || 0));
  let remInSgst = Math.max(0, round2(input?.sgst || 0));

  // Step 1a: IGST ITC -> IGST Output
  const igstOnIgst = round2(Math.min(remInIgst, remOutIgst));
  remInIgst = round2(remInIgst - igstOnIgst);
  remOutIgst = round2(remOutIgst - igstOnIgst);

  // Step 1b: Remaining IGST ITC -> CGST & SGST Output (prioritize cash shortfalls first to minimize cash payable)
  let igstOnCgst = 0;
  let igstOnSgst = 0;

  if (remInIgst > 0) {
    const cgstShortfall = Math.max(0, round2(remOutCgst - remInCgst));
    const sgstShortfall = Math.max(0, round2(remOutSgst - remInSgst));

    const allocCgstShortfall = round2(Math.min(remInIgst, cgstShortfall));
    igstOnCgst = round2(igstOnCgst + allocCgstShortfall);
    remInIgst = round2(remInIgst - allocCgstShortfall);
    remOutCgst = round2(remOutCgst - allocCgstShortfall);

    const allocSgstShortfall = round2(Math.min(remInIgst, sgstShortfall));
    igstOnSgst = round2(igstOnSgst + allocSgstShortfall);
    remInIgst = round2(remInIgst - allocSgstShortfall);
    remOutSgst = round2(remOutSgst - allocSgstShortfall);

    // Exhaust any still-remaining IGST ITC per Section 49A (must exhaust IGST before CGST/SGST)
    if (remInIgst > 0 && remOutCgst > 0) {
      const extraCgst = round2(Math.min(remInIgst, remOutCgst));
      igstOnCgst = round2(igstOnCgst + extraCgst);
      remInIgst = round2(remInIgst - extraCgst);
      remOutCgst = round2(remOutCgst - extraCgst);
    }
    if (remInIgst > 0 && remOutSgst > 0) {
      const extraSgst = round2(Math.min(remInIgst, remOutSgst));
      igstOnSgst = round2(igstOnSgst + extraSgst);
      remInIgst = round2(remInIgst - extraSgst);
      remOutSgst = round2(remOutSgst - extraSgst);
    }
  }

  // Step 2: CGST ITC -> CGST Output, then remaining IGST Output (never SGST)
  const cgstOnCgst = round2(Math.min(remInCgst, remOutCgst));
  remInCgst = round2(remInCgst - cgstOnCgst);
  remOutCgst = round2(remOutCgst - cgstOnCgst);

  const cgstOnIgst = round2(Math.min(remInCgst, remOutIgst));
  remInCgst = round2(remInCgst - cgstOnIgst);
  remOutIgst = round2(remOutIgst - cgstOnIgst);

  // Step 3: SGST ITC -> SGST Output, then remaining IGST Output (never CGST)
  const sgstOnSgst = round2(Math.min(remInSgst, remOutSgst));
  remInSgst = round2(remInSgst - sgstOnSgst);
  remOutSgst = round2(remOutSgst - sgstOnSgst);

  const sgstOnIgst = round2(Math.min(remInSgst, remOutIgst));
  remInSgst = round2(remInSgst - sgstOnIgst);
  remOutIgst = round2(remOutIgst - sgstOnIgst);

  const totalCashPayable = round2(remOutIgst + remOutCgst + remOutSgst);
  const totalCarryForward = round2(remInIgst + remInCgst + remInSgst);
  const totalItcUtilized = round2(
    igstOnIgst + igstOnCgst + igstOnSgst + cgstOnCgst + cgstOnIgst + sgstOnSgst + sgstOnIgst
  );

  let netPosition = 'NIL';
  if (totalCashPayable > 0) netPosition = 'PAYABLE';
  else if (totalCarryForward > 0) netPosition = 'CREDIT';

  return {
    utilization: {
      igst_on_igst: igstOnIgst,
      igst_on_cgst: igstOnCgst,
      igst_on_sgst: igstOnSgst,
      cgst_on_cgst: cgstOnCgst,
      cgst_on_igst: cgstOnIgst,
      sgst_on_sgst: sgstOnSgst,
      sgst_on_igst: sgstOnIgst,
      total_itc_utilized: totalItcUtilized,
    },
    cash_payable: {
      igst: remOutIgst,
      cgst: remOutCgst,
      sgst: remOutSgst,
      total: totalCashPayable,
    },
    carry_forward_itc: {
      igst: remInIgst,
      cgst: remInCgst,
      sgst: remInSgst,
      total: totalCarryForward,
    },
    net_position: netPosition,
  };
}

function buildRegistersAndWarnings({ sales = [], purchases = [], company = null }) {
  const b2bSales = [];
  const b2cSales = [];
  const notes = [];
  const purchaseInvoices = [];
  const warnings = [];

  let hasAnyGstActivity = false;

  for (const sale of sales) {
    const row = buildRegisterRow(sale, 'SALES', sale.client);
    if (row.total_gst > 0) hasAnyGstActivity = true;

    if (isSaleCreditNote(sale)) {
      notes.push(row);
    } else if (row.gst_number) {
      b2bSales.push(row);
    } else {
      b2cSales.push(row);
    }

    if (row.total_gst > 0 && !row.invoice_number) {
      warnings.push({
        code: 'MISSING_INVOICE_NUMBER',
        severity: 'error',
        side: 'SALES',
        doc_id: row.id,
        party_id: row.party_id,
        party_name: row.party_name,
        invoice_number: null,
        date: row.date,
        amount: row.total_amount,
        message: `Sales ${row.document_type === 'CREDIT_NOTE' ? 'Credit Note' : 'Invoice'} for ${row.party_name} has GST of ₹${row.total_gst.toFixed(2)} but is missing an invoice number.`,
      });
    }

    if (row.gst_number && !row.gst_valid) {
      warnings.push({
        code: 'INVALID_PARTY_GSTIN',
        severity: 'error',
        side: 'SALES',
        doc_id: row.id,
        party_id: row.party_id,
        party_name: row.party_name,
        invoice_number: row.invoice_number,
        date: row.date,
        amount: row.total_amount,
        message: `Client "${row.party_name}" has an invalid GSTIN format ("${row.gst_number}"). Standard Indian GSTIN is 15 characters.`,
      });
    }
  }

  for (const purchase of purchases) {
    const row = buildRegisterRow(purchase, 'PURCHASES', purchase.vendor);
    if (row.total_gst > 0) hasAnyGstActivity = true;

    if (isPurchaseNote(purchase)) {
      notes.push(row);
    } else {
      purchaseInvoices.push(row);
    }

    if (row.total_gst > 0 && !row.invoice_number) {
      warnings.push({
        code: 'MISSING_INVOICE_NUMBER',
        severity: 'error',
        side: 'PURCHASES',
        doc_id: row.id,
        party_id: row.party_id,
        party_name: row.party_name,
        invoice_number: null,
        date: row.date,
        amount: row.total_amount,
        message: `Purchase ${row.document_type !== 'INVOICE' ? 'Note' : 'Bill'} from ${row.party_name} has ITC of ₹${row.total_gst.toFixed(2)} but is missing a bill/invoice number.`,
      });
    }

    if (row.gst_number && !row.gst_valid) {
      warnings.push({
        code: 'INVALID_PARTY_GSTIN',
        severity: 'error',
        side: 'PURCHASES',
        doc_id: row.id,
        party_id: row.party_id,
        party_name: row.party_name,
        invoice_number: row.invoice_number,
        date: row.date,
        amount: row.total_amount,
        message: `Vendor "${row.party_name}" has an invalid GSTIN format ("${row.gst_number}"). Standard Indian GSTIN is 15 characters.`,
      });
    } else if (row.total_gst > 0 && !row.gst_number) {
      warnings.push({
        code: 'VENDOR_GSTIN_MISSING_ON_ITC',
        severity: 'warning',
        side: 'PURCHASES',
        doc_id: row.id,
        party_id: row.party_id,
        party_name: row.party_name,
        invoice_number: row.invoice_number,
        date: row.date,
        amount: row.total_amount,
        message: `Purchase from "${row.party_name}" claims ₹${row.total_gst.toFixed(2)} ITC, but the vendor has no GSTIN saved (needed for GSTR-2B reconciliation).`,
      });
    }
  }

  // Company-level GSTIN check
  const companyGstin = normalizeGstin(company?.gst_number);
  if (company) {
    if (companyGstin && !isValidGstin(companyGstin)) {
      warnings.unshift({
        code: 'COMPANY_GSTIN_INVALID',
        severity: 'error',
        side: 'COMPANY',
        doc_id: null,
        party_id: null,
        party_name: company.name,
        invoice_number: null,
        date: null,
        amount: null,
        message: `Your company GSTIN ("${companyGstin}") does not match the 15-character Indian GSTIN format. Update it in Company Profile.`,
      });
    } else if (!companyGstin && hasAnyGstActivity) {
      warnings.unshift({
        code: 'COMPANY_GSTIN_MISSING',
        severity: 'warning',
        side: 'COMPANY',
        doc_id: null,
        party_id: null,
        party_name: company.name,
        invoice_number: null,
        date: null,
        amount: null,
        message: 'Your company GSTIN is not set in Company Profile yet. Add it before exporting reports for your CA.',
      });
    }
  }

  // Sort notes chronologically descending
  notes.sort((a, b) => new Date(b.date || 0).getTime() - new Date(a.date || 0).getTime());

  const salesNotes = notes.filter((n) => n.side === 'SALES');
  const purchaseNotes = notes.filter((n) => n.side === 'PURCHASES');

  const warningCounts = {
    total: warnings.length,
    error: warnings.filter((w) => w.severity === 'error').length,
    warning: warnings.filter((w) => w.severity === 'warning').length,
  };

  return {
    registers: {
      b2b_sales: b2bSales,
      b2c_sales: b2cSales,
      notes,
      purchases: purchaseInvoices,
    },
    registerTotals: {
      b2b_sales: sumRegisterRows(b2bSales),
      b2c_sales: sumRegisterRows(b2cSales),
      sales_notes: sumRegisterRows(salesNotes),
      purchase_notes: sumRegisterRows(purchaseNotes),
      purchases: sumRegisterRows(purchaseInvoices),
    },
    warnings,
    warningCounts,
  };
}

function buildGstSummary({ sales = [], purchases = [], company = null, period = null }) {
  const salesAgg = aggregateDocuments(sales, isSaleCreditNote);
  const purchasesAgg = aggregateDocuments(purchases, isPurchaseNote);
  const setOff = computeGstSetOff(salesAgg.totals, purchasesAgg.totals);
  const { registers, registerTotals, warnings, warningCounts } = buildRegistersAndWarnings({
    sales,
    purchases,
    company,
  });

  return {
    company: company
      ? {
          name: company.name,
          gst_number: normalizeGstin(company.gst_number),
          state: company.state || null,
        }
      : null,
    period,
    output: {
      invoice_count: salesAgg.totals.invoice_count,
      credit_note_count: salesAgg.totals.note_count,
      gross_taxable: salesAgg.totals.gross_taxable,
      credit_note_taxable: salesAgg.totals.note_taxable,
      net_taxable: salesAgg.totals.net_taxable,
      cgst: salesAgg.totals.cgst,
      sgst: salesAgg.totals.sgst,
      igst: salesAgg.totals.igst,
      total_gst: salesAgg.totals.total_gst,
      total_value: salesAgg.totals.total_value,
    },
    input: {
      invoice_count: purchasesAgg.totals.invoice_count,
      note_count: purchasesAgg.totals.note_count,
      gross_taxable: purchasesAgg.totals.gross_taxable,
      note_taxable: purchasesAgg.totals.note_taxable,
      net_taxable: purchasesAgg.totals.net_taxable,
      cgst: purchasesAgg.totals.cgst,
      sgst: purchasesAgg.totals.sgst,
      igst: purchasesAgg.totals.igst,
      total_gst: purchasesAgg.totals.total_gst,
      total_value: purchasesAgg.totals.total_value,
    },
    setOff,
    slabs: {
      sales: salesAgg.slabs,
      purchases: purchasesAgg.slabs,
    },
    registers,
    registerTotals,
    warnings,
    warningCounts,
  };
}

module.exports = {
  GSTIN_REGEX,
  normalizeGstin,
  isValidGstin,
  isSaleCreditNote,
  isPurchaseNote,
  getEffectiveTaxable,
  getEffectiveGstRate,
  computeGstSetOff,
  buildGstSummary,
};
