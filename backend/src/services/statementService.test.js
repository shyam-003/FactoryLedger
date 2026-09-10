const { buildStatementRows, generateCustomerStatement, generateVendorStatement } = require('./statementService');

const invoice = (overrides = {}) => ({
  id: 'sale-0001-abcd',
  work_description: 'CNC cutting job',
  total_amount: 10000,
  status: 'PENDING',
  date: new Date('2026-01-10'),
  notes: null,
  ...overrides
});

const payment = (overrides = {}) => ({
  id: 'pay-0001-abcd',
  sale_id: 'sale-0001-abcd',
  amount: 1000,
  payment_method: 'UPI',
  payment_date: new Date('2026-01-10'),
  notes: null,
  ...overrides
});

describe('buildStatementRows', () => {
  test('returns empty array for no invoices or payments', () => {
    expect(buildStatementRows([], [])).toEqual([]);
  });

  test('invoice rows debit, payment rows credit, sorted by date with running balance', () => {
    const rows = buildStatementRows(
      [
        invoice({ id: 'sale-1', total_amount: 10000, status: 'PARTIAL', date: new Date('2026-01-10') }),
        invoice({ id: 'sale-2', total_amount: 5000, status: 'PAID', date: new Date('2026-01-12') })
      ],
      [
        payment({ id: 'pay-1', sale_id: 'sale-1', amount: 4000, payment_method: 'UPI', payment_date: new Date('2026-01-15'), notes: 'advance' }),
        payment({ id: 'pay-2', sale_id: 'sale-2', amount: 5000, payment_method: 'Cash', payment_date: new Date('2026-01-12'), notes: null })
      ]
    );

    expect(rows.map(r => [r.type, r.debit, r.credit, r.balance])).toEqual([
      ['Invoice', 10000, null, 10000],   // 10 Jan
      ['Invoice', 5000, null, 15000],    // 12 Jan (invoice before same-day payment)
      ['Payment', null, 5000, 10000],    // 12 Jan
      ['Payment', null, 4000, 6000]      // 15 Jan
    ]);
  });

  test('running balance starts from the supplied opening balance', () => {
    const rows = buildStatementRows(
      [invoice({ total_amount: 5000, date: new Date('2026-02-01') })],
      [],
      2000
    );
    expect(rows[0].balance).toBe(7000);
  });

  test('a payment appears even when its invoice is outside the supplied invoice list', () => {
    // Simulates a payment dated inside the export period against an
    // invoice raised before the period (so it isn't in `invoices`).
    const rows = buildStatementRows(
      [],
      [payment({ sale_id: 'sale-old', amount: 1500, payment_date: new Date('2026-03-01') })]
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ type: 'Payment', credit: 1500, balance: -1500 });
    expect(rows[0].description).toContain('sale-old'.slice(0, 8).toUpperCase());
  });

  test('payment rows carry method and notes, blank status', () => {
    const rows = buildStatementRows(
      [invoice()],
      [payment({ amount: 2500, payment_method: 'Cheque', payment_date: new Date('2026-02-01'), notes: 'chq #123' })]
    );
    const paymentRow = rows.find(r => r.type === 'Payment');
    expect(paymentRow.payment_method).toBe('Cheque');
    expect(paymentRow.notes).toBe('chq #123');
    expect(paymentRow.status).toBe('');
    expect(rows.find(r => r.type === 'Invoice').status).toBe('PENDING');
  });
});

describe('generateCustomerStatement', () => {
  const company = { name: 'Test Factory', phone: '123', gst_number: 'GST123', city: 'Jodhpur' };
  const client = { name: 'Acme Co', phone: '456', address: 'MG Road' };

  test('builds a workbook with the Customer Statement sheet, omitting Status and Notes columns', async () => {
    const workbook = generateCustomerStatement({
      company,
      client,
      invoices: [invoice({ notes: 'Test note' })],
      payments: [],
      periodLabel: 'All Time'
    });
    const sheet = workbook.getWorksheet('Customer Statement');
    expect(sheet).toBeDefined();
    expect(sheet.getCell('A1').value).toBe('TEST FACTORY');
    expect(sheet.getCell('A2').value).toBe('CUSTOMER ACCOUNT STATEMENT');

    const headerRow = sheet.getRow(15).values.filter(Boolean);
    expect(headerRow).not.toContain('Notes');
    expect(headerRow).not.toContain('Status');
    expect(headerRow).toEqual(['Date', 'Type', 'Reference', 'Description', 'Payment Method', 'Debit (₹)', 'Credit (₹)', 'Running Balance (₹)']);
  });

  test('handles an empty dataset without throwing', () => {
    expect(() =>
      generateCustomerStatement({ company, client, invoices: [], payments: [], periodLabel: 'Today' })
    ).not.toThrow();
  });

  test('includes a Balance Brought Forward row seeded from openingBalance', () => {
    const workbook = generateCustomerStatement({
      company,
      client,
      invoices: [invoice({ date: new Date('2026-02-01') })],
      payments: [],
      openingBalance: 3000,
      periodLabel: 'This Month'
    });
    const sheet = workbook.getWorksheet('Customer Statement');
    // Row 16 is the first row after the header (row 15)
    expect(sheet.getCell('D16').value).toBe('Balance Brought Forward');
    expect(sheet.getCell('H16').value).toBe(3000);
    // The invoice row after it should carry the balance forward, not restart at 0
    expect(sheet.getCell('H17').value).toBe(13000);
  });
});

describe('generateVendorStatement', () => {
  const company = { name: 'Test Factory', phone: '123', gst_number: 'GST123', city: 'Jodhpur' };
  const vendor = { name: 'Acme Supplies', phone: '456', address: 'MG Road' };

  test('omits the Status and Notes columns', () => {
    const workbook = generateVendorStatement({
      company,
      client: vendor,
      invoices: [invoice()],
      payments: [],
      periodLabel: 'All Time'
    });
    const sheet = workbook.getWorksheet('Vendor Statement');
    const headerRow = sheet.getRow(15).values.filter(Boolean);
    expect(headerRow).not.toContain('Notes');
    expect(headerRow).not.toContain('Status');
  });
});
