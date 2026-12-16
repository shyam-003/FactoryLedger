const { buildGstSummary } = require('./gstService');
const { buildGstWorkbook } = require('./gstExportService');

describe('gstExportService', () => {
  test('builds a valid 5-sheet CA Excel workbook with accurate totals', async () => {
    const summary = buildGstSummary({
      sales: [
        {
          id: 's1',
          document_type: 'INVOICE',
          invoice_number: 'INV-101',
          work_description: 'Steel Fabrication',
          date: '2026-12-10T10:00:00.000Z',
          taxable_amount: 100000,
          cgst_rate: 9,
          cgst_amount: 9000,
          sgst_rate: 9,
          sgst_amount: 9000,
          igst_rate: 0,
          igst_amount: 0,
          transport_amount: 0,
          round_off: 0,
          total_amount: 118000,
          client: { id: 'c1', name: 'Sharma Metals', company_name: 'Sharma Metals Pvt Ltd', gst_number: '08ABCDE1234F1Z5' },
        },
        {
          id: 's2',
          document_type: 'INVOICE',
          invoice_number: 'INV-102',
          work_description: 'Repair Work',
          date: '2026-12-12T10:00:00.000Z',
          taxable_amount: 20000,
          cgst_rate: 9,
          cgst_amount: 1800,
          sgst_rate: 9,
          sgst_amount: 1800,
          igst_rate: 0,
          igst_amount: 0,
          transport_amount: 0,
          round_off: 0,
          total_amount: 23600,
          client: { id: 'c2', name: 'Local Buyer', company_name: null, gst_number: null },
        },
        {
          id: 's3',
          document_type: 'CREDIT_NOTE',
          invoice_number: 'CN-001',
          work_description: 'Rate adjustment',
          date: '2026-12-13T10:00:00.000Z',
          taxable_amount: 10000,
          cgst_rate: 9,
          cgst_amount: 900,
          sgst_rate: 9,
          sgst_amount: 900,
          igst_rate: 0,
          igst_amount: 0,
          transport_amount: 0,
          round_off: 0,
          total_amount: 11800,
          client: { id: 'c1', name: 'Sharma Metals', company_name: 'Sharma Metals Pvt Ltd', gst_number: '08ABCDE1234F1Z5' },
        },
      ],
      purchases: [
        {
          id: 'p1',
          document_type: 'INVOICE',
          invoice_number: 'PB-501',
          category: 'Raw Material',
          description: 'MS Plates',
          date: '2026-12-05T10:00:00.000Z',
          taxable_amount: 60000,
          cgst_rate: 9,
          cgst_amount: 5400,
          sgst_rate: 9,
          sgst_amount: 5400,
          igst_rate: 0,
          igst_amount: 0,
          transport_amount: 0,
          round_off: 0,
          total_amount: 70800,
          vendor: { id: 'v1', name: 'Jindal Steel', company_name: 'Jindal Ltd', gst_number: '27AAACM3025E1Z1' },
        },
      ],
      company: { name: 'Acme Factory', gst_number: '08AABCA1234F1Z9', state: 'Rajasthan' },
      period: { mode: 'month', month: '2026-12', startDate: '2026-12-01T00:00:00.000Z', endDate: '2026-12-31T23:59:59.999Z' },
    });

    const workbook = await buildGstWorkbook(summary, { timeZone: 'Asia/Kolkata' });

    const sheetNames = workbook.worksheets.map((ws) => ws.name);
    expect(sheetNames).toEqual([
      'Summary (GSTR-3B)',
      'B2B Sales (GSTR-1)',
      'B2C Sales',
      'Credit & Debit Notes',
      'Purchases (ITC - 2B)',
    ]);

    // Verify B2B sheet contains invoice row + total row
    const b2bSheet = workbook.getWorksheet('B2B Sales (GSTR-1)');
    const b2bValues = [];
    b2bSheet.eachRow((row) => b2bValues.push(row.values));
    expect(b2bValues.some((vals) => vals.includes('INV-101') && vals.includes('08ABCDE1234F1Z5'))).toBe(true);
    expect(b2bValues.some((vals) => vals.includes('TOTAL') && vals.includes(118000))).toBe(true);

    // Verify workbook serializes to valid XLSX buffer
    const buffer = await workbook.xlsx.writeBuffer();
    expect(Buffer.byteLength(buffer)).toBeGreaterThan(2000);
  });
});
