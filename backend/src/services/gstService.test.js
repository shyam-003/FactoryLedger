const { isValidGstin, computeGstSetOff, buildGstSummary } = require('./gstService');

describe('gstService', () => {
  describe('computeGstSetOff (Indian GST Section 49(5) & Rule 88A)', () => {
    test('offsets matching intra-state CGST and SGST cleanly', () => {
      const result = computeGstSetOff(
        { igst: 0, cgst: 13500, sgst: 13500 },
        { igst: 0, cgst: 9000, sgst: 9000 }
      );

      expect(result.utilization.cgst_on_cgst).toBe(9000);
      expect(result.utilization.sgst_on_sgst).toBe(9000);
      expect(result.cash_payable).toEqual({ igst: 0, cgst: 4500, sgst: 4500, total: 9000 });
      expect(result.carry_forward_itc).toEqual({ igst: 0, cgst: 0, sgst: 0, total: 0 });
      expect(result.net_position).toBe('PAYABLE');
    });

    test('never uses CGST ITC to pay SGST output or vice versa', () => {
      const result = computeGstSetOff(
        { igst: 0, cgst: 0, sgst: 5000 },
        { igst: 0, cgst: 8000, sgst: 0 }
      );

      expect(result.cash_payable).toEqual({ igst: 0, cgst: 0, sgst: 5000, total: 5000 });
      expect(result.carry_forward_itc).toEqual({ igst: 0, cgst: 8000, sgst: 0, total: 8000 });
      expect(result.net_position).toBe('PAYABLE');
    });

    test('uses excess CGST and SGST ITC to offset IGST output', () => {
      const result = computeGstSetOff(
        { igst: 18000, cgst: 0, sgst: 0 },
        { igst: 0, cgst: 9000, sgst: 9000 }
      );

      expect(result.utilization.cgst_on_igst).toBe(9000);
      expect(result.utilization.sgst_on_igst).toBe(9000);
      expect(result.cash_payable.total).toBe(0);
      expect(result.carry_forward_itc.total).toBe(0);
      expect(result.net_position).toBe('NIL');
    });

    test('exhausts IGST ITC first and minimizes cash across asymmetric CGST/SGST shortfalls', () => {
      // Output: CGST 100, SGST 100 | Input: IGST 50, CGST 90, SGST 40
      // Optimal Rule 88A: 10 IGST -> CGST, 40 IGST -> SGST => only 20 cash on SGST (instead of 60)
      const result = computeGstSetOff(
        { igst: 0, cgst: 100, sgst: 100 },
        { igst: 50, cgst: 90, sgst: 40 }
      );

      expect(result.utilization.igst_on_cgst).toBe(10);
      expect(result.utilization.igst_on_sgst).toBe(40);
      expect(result.utilization.cgst_on_cgst).toBe(90);
      expect(result.utilization.sgst_on_sgst).toBe(40);
      expect(result.cash_payable).toEqual({ igst: 0, cgst: 0, sgst: 20, total: 20 });
      expect(result.carry_forward_itc).toEqual({ igst: 0, cgst: 0, sgst: 0, total: 0 });
    });

    test('carries forward excess ITC when input exceeds output', () => {
      const result = computeGstSetOff(
        { igst: 5000, cgst: 2000, sgst: 2000 },
        { igst: 15000, cgst: 3000, sgst: 3000 }
      );

      // IGST ITC (15000) covers IGST (5000), CGST (2000), SGST (2000) -> 6000 IGST left + 3000 CGST + 3000 SGST
      expect(result.cash_payable.total).toBe(0);
      expect(result.carry_forward_itc).toEqual({ igst: 6000, cgst: 3000, sgst: 3000, total: 12000 });
      expect(result.net_position).toBe('CREDIT');
    });
  });

  describe('buildGstSummary', () => {
    test('nets credit notes and debit notes and groups tax rate slabs', () => {
      const sales = [
        {
          document_type: 'INVOICE',
          taxable_amount: 100000,
          cgst_rate: 9,
          cgst_amount: 9000,
          sgst_rate: 9,
          sgst_amount: 9000,
          igst_rate: 0,
          igst_amount: 0,
          total_amount: 118000,
        },
        {
          document_type: 'CREDIT_NOTE',
          taxable_amount: 10000,
          cgst_rate: 9,
          cgst_amount: 900,
          sgst_rate: 9,
          sgst_amount: 900,
          igst_rate: 0,
          igst_amount: 0,
          total_amount: 11800,
        },
        {
          document_type: 'INVOICE',
          taxable_amount: 50000,
          cgst_rate: 0,
          cgst_amount: 0,
          sgst_rate: 0,
          sgst_amount: 0,
          igst_rate: 12,
          igst_amount: 6000,
          total_amount: 56000,
        },
      ];

      const purchases = [
        {
          document_type: 'INVOICE',
          taxable_amount: 80000,
          cgst_rate: 9,
          cgst_amount: 7200,
          sgst_rate: 9,
          sgst_amount: 7200,
          igst_rate: 0,
          igst_amount: 0,
          total_amount: 94400,
        },
        {
          document_type: 'DEBIT_NOTE',
          taxable_amount: 10000,
          cgst_rate: 9,
          cgst_amount: 900,
          sgst_rate: 9,
          sgst_amount: 900,
          igst_rate: 0,
          igst_amount: 0,
          total_amount: 11800,
        },
      ];

      const summary = buildGstSummary({
        sales,
        purchases,
        company: { name: 'Acme Steel', gst_number: '08ABCDE1234F1Z5', state: 'Rajasthan' },
        period: { startDate: '2026-12-01', endDate: '2026-12-31' },
      });

      expect(summary.output.invoice_count).toBe(2);
      expect(summary.output.credit_note_count).toBe(1);
      expect(summary.output.net_taxable).toBe(140000);
      expect(summary.output.cgst).toBe(8100);
      expect(summary.output.sgst).toBe(8100);
      expect(summary.output.igst).toBe(6000);
      expect(summary.output.total_gst).toBe(22200);

      expect(summary.input.invoice_count).toBe(1);
      expect(summary.input.note_count).toBe(1);
      expect(summary.input.net_taxable).toBe(70000);
      expect(summary.input.cgst).toBe(6300);
      expect(summary.input.sgst).toBe(6300);
      expect(summary.input.total_gst).toBe(12600);

      expect(summary.setOff.cash_payable).toEqual({ igst: 6000, cgst: 1800, sgst: 1800, total: 9600 });
      expect(summary.slabs.sales).toHaveLength(2);
      expect(summary.slabs.sales[0]).toMatchObject({ rate: 12, taxable_amount: 50000, igst: 6000 });
      expect(summary.slabs.sales[1]).toMatchObject({ rate: 18, taxable_amount: 90000, cgst: 8100, sgst: 8100 });
      expect(summary.slabs.purchases).toHaveLength(1);
      expect(summary.slabs.purchases[0]).toMatchObject({ rate: 18, taxable_amount: 70000, cgst: 6300, sgst: 6300 });
    });

    test('handles legacy non-GST invoices with taxable_amount = 0', () => {
      const summary = buildGstSummary({
        sales: [
          {
            document_type: 'INVOICE',
            taxable_amount: 0,
            cgst_rate: 0,
            cgst_amount: 0,
            sgst_rate: 0,
            sgst_amount: 0,
            igst_rate: 0,
            igst_amount: 0,
            transport_amount: 500,
            round_off: 0,
            total_amount: 10500,
          },
        ],
        purchases: [],
      });

      expect(summary.output.net_taxable).toBe(10000);
      expect(summary.output.total_gst).toBe(0);
      expect(summary.slabs.sales[0]).toMatchObject({ rate: 0, taxable_amount: 10000 });
    });

    test('validates Indian 15-character GSTIN format', () => {
      expect(isValidGstin('08ABCDE1234F1Z5')).toBe(true);
      expect(isValidGstin('27aaacm3025e1z1')).toBe(true);
      expect(isValidGstin('INVALID123')).toBe(false);
      expect(isValidGstin('')).toBe(false);
      expect(isValidGstin(null)).toBe(false);
    });

    test('splits B2B vs B2C sales, notes, purchases, and emits pre-filing warnings', () => {
      const sales = [
        {
          id: 's1',
          document_type: 'INVOICE',
          invoice_number: 'INV-001',
          date: '2026-12-05T00:00:00.000Z',
          taxable_amount: 50000,
          cgst_rate: 9,
          cgst_amount: 4500,
          sgst_rate: 9,
          sgst_amount: 4500,
          igst_rate: 0,
          igst_amount: 0,
          total_amount: 59000,
          client: { id: 'c1', name: 'Sharma Metals', gst_number: '08ABCDE1234F1Z5' },
        },
        {
          id: 's2',
          document_type: 'INVOICE',
          invoice_number: null, // missing invoice number on GST invoice -> error
          date: '2026-12-06T00:00:00.000Z',
          taxable_amount: 10000,
          cgst_rate: 9,
          cgst_amount: 900,
          sgst_rate: 9,
          sgst_amount: 900,
          igst_rate: 0,
          igst_amount: 0,
          total_amount: 11800,
          client: { id: 'c2', name: 'Walk-in Buyer', gst_number: null },
        },
        {
          id: 's3',
          document_type: 'CREDIT_NOTE',
          invoice_number: 'CN-001',
          date: '2026-12-08T00:00:00.000Z',
          taxable_amount: 5000,
          cgst_rate: 9,
          cgst_amount: 450,
          sgst_rate: 9,
          sgst_amount: 450,
          igst_rate: 0,
          igst_amount: 0,
          total_amount: 5900,
          client: { id: 'c3', name: 'Bad GST Client', gst_number: 'BADGSTIN' },
        },
      ];

      const purchases = [
        {
          id: 'p1',
          document_type: 'INVOICE',
          invoice_number: 'PB-101',
          date: '2026-12-04T00:00:00.000Z',
          taxable_amount: 20000,
          cgst_rate: 9,
          cgst_amount: 1800,
          sgst_rate: 9,
          sgst_amount: 1800,
          igst_rate: 0,
          igst_amount: 0,
          total_amount: 23600,
          vendor: { id: 'v1', name: 'Unregistered Supplier', gst_number: null },
        },
        {
          id: 'p2',
          document_type: 'DEBIT_NOTE',
          invoice_number: 'DN-01',
          date: '2026-12-07T00:00:00.000Z',
          taxable_amount: 2000,
          cgst_rate: 9,
          cgst_amount: 180,
          sgst_rate: 9,
          sgst_amount: 180,
          igst_rate: 0,
          igst_amount: 0,
          total_amount: 2360,
          vendor: { id: 'v2', name: 'Jindal Steel', gst_number: '27AAACM3025E1Z1' },
        },
      ];

      const summary = buildGstSummary({
        sales,
        purchases,
        company: { name: 'My Factory', gst_number: null, state: 'Rajasthan' },
      });

      expect(summary.registers.b2b_sales).toHaveLength(1);
      expect(summary.registers.b2b_sales[0].party_name).toBe('Sharma Metals');
      expect(summary.registers.b2c_sales).toHaveLength(1);
      expect(summary.registers.b2c_sales[0].party_name).toBe('Walk-in Buyer');
      expect(summary.registers.notes).toHaveLength(2);
      expect(summary.registers.purchases).toHaveLength(1);

      const warningCodes = summary.warnings.map((w) => w.code);
      expect(warningCodes).toContain('COMPANY_GSTIN_MISSING');
      expect(warningCodes).toContain('MISSING_INVOICE_NUMBER');
      expect(warningCodes).toContain('INVALID_PARTY_GSTIN');
      expect(warningCodes).toContain('VENDOR_GSTIN_MISSING_ON_ITC');
      expect(summary.warningCounts.error).toBe(2);
      expect(summary.warningCounts.warning).toBe(2);
    });
  });
});
