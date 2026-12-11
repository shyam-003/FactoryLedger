const {
  buildStatementRows,
  generateCustomerStatement,
  generateVendorStatement,
  generateSalesStatement,
  generatePurchasesStatement
} = require('./statementService');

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
    expect(headerRow).toEqual([
      'Date',
      'Type',
      'Reference',
      'Description',
      'Payment Method',
      'Taxable (₹)',
      'CGST (₹)',
      'SGST (₹)',
      'IGST (₹)',
      'Transport (₹)',
      'Round Off (₹)',
      'Debit (₹)',
      'Credit (₹)',
      'Running Balance (₹)'
    ]);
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
    expect(sheet.getCell('N16').value).toBe(3000);
    // The invoice row after it should carry the balance forward, not restart at 0
    expect(sheet.getCell('N17').value).toBe(13000);
  });
});

describe('generateVendorStatement', () => {
  const company = { name: 'Test Factory', phone: '123', gst_number: 'GST123', city: 'Jodhpur' };
  const vendor = { name: 'Acme Supplies', phone: '456', address: 'MG Road' };

  test('includes GST columns for purchase bills and dashes for vendor payments', () => {
    const workbook = generateVendorStatement({
      company,
      client: vendor,
      invoices: [
        invoice({
          invoice_number: 'BILL-01',
          taxable_amount: 1000,
          cgst_amount: 90,
          sgst_amount: 90,
          igst_amount: 0,
          transport_amount: 50,
          round_off: 0,
          total_amount: 1230,
          date: new Date('2026-01-10')
        })
      ],
      payments: [payment({ amount: 500, payment_date: new Date('2026-01-12') })],
      periodLabel: 'All Time'
    });
    const sheet = workbook.getWorksheet('Vendor Statement');
    const headerRow = sheet.getRow(15).values.filter(Boolean);
    expect(headerRow).not.toContain('Notes');
    expect(headerRow).not.toContain('Status');
    expect(headerRow).toContain('Taxable (₹)');
    expect(headerRow).toContain('CGST (₹)');
    expect(headerRow).toContain('SGST (₹)');
    expect(headerRow).toContain('IGST (₹)');
    expect(headerRow).toContain('Transport (₹)');
    expect(headerRow).toContain('Round Off (₹)');

    // Row 17 is the purchase bill row (row 16 is opening balance)
    expect(sheet.getCell('C17').value).toBe('BILL-01');
    expect(sheet.getCell('F17').value).toBe(1000);
    expect(sheet.getCell('G17').value).toBe(90);
    expect(sheet.getCell('H17').value).toBe(90);
    expect(sheet.getCell('J17').value).toBe(50);
    expect(sheet.getCell('L17').value).toBe(1230);

    // Row 18 is the payment row — GST/transport/round-off columns must show dash
    ['F', 'G', 'H', 'I', 'J', 'K'].forEach(col => {
      expect(sheet.getCell(`${col}18`).value).toBe('—');
    });
    expect(sheet.getCell('M18').value).toBe(500);
  });
});

describe('generateLedgerStatement', () => {
  const { generateLedgerStatement } = require('./statementService');
  const company = { name: 'Test Factory', phone: '123', gst_number: 'GST123', city: 'Jodhpur' };

  test('builds Master Daybook sheet with GST columns on Sales/Purchases and dashes on Payments/Expenses/Salaries', () => {
    const workbook = generateLedgerStatement({
      company,
      entries: [
        {
          id: '1',
          date: new Date('2026-03-01'),
          type: 'SALE',
          type_label: 'Sales Invoice',
          reference: 'INV-101',
          party: 'Tata Motors',
          description: 'CNC Work',
          taxable_amount: 42372.88,
          cgst_amount: 3813.56,
          sgst_amount: 3813.56,
          igst_amount: 0,
          transport_amount: 0,
          round_off: 0,
          doc_value: 50000,
          debit: null,
          credit: null,
          payment_method: '—',
          status: 'PARTIAL',
          balance: 0
        },
        {
          id: '2',
          date: new Date('2026-03-02'),
          type: 'PAYMENT_IN',
          type_label: 'Payment Received',
          reference: 'RCPT-201',
          party: 'Tata Motors',
          description: 'Payment against INV-101',
          doc_value: 20000,
          debit: null,
          credit: 20000,
          payment_method: 'NEFT',
          status: 'PAID',
          balance: 20000
        },
        {
          id: '3',
          date: new Date('2026-03-03'),
          type: 'EXPENSE',
          type_label: 'Direct Expense',
          reference: 'EXP-301',
          party: 'Rent',
          description: 'Factory Rent',
          doc_value: 5000,
          debit: 5000,
          credit: null,
          payment_method: 'CASH',
          status: 'PAID',
          balance: 15000
        },
        {
          id: '4',
          date: new Date('2026-03-04'),
          type: 'SALARY',
          type_label: 'Salary Payout',
          reference: 'SAL-401',
          party: 'Ramesh',
          description: 'Salary for 2026-03',
          doc_value: 10000,
          debit: 10000,
          credit: null,
          payment_method: 'Direct Bank',
          status: 'PAID',
          balance: 5000
        }
      ],
      summary: {
        totalSales: 50000,
        totalPurchases: 0,
        moneyIn: 20000,
        moneyOut: 15000,
        openingBalance: 0,
        closingBalance: 5000
      },
      periodLabel: 'March 2026'
    });

    const sheet = workbook.getWorksheet('Master Daybook');
    expect(sheet).toBeDefined();
    expect(sheet.getCell('A1').value).toBe('TEST FACTORY');
    expect(sheet.getCell('A2').value).toBe('MASTER BUSINESS LEDGER & DAYBOOK');

    const headerRow = sheet.getRow(15).values.filter(Boolean);
    expect(headerRow).toEqual([
      'Date',
      'Type',
      'Reference #',
      'Party / Payee',
      'Description / Particulars',
      'Taxable (₹)',
      'CGST (₹)',
      'SGST (₹)',
      'IGST (₹)',
      'Transport (₹)',
      'Round Off (₹)',
      'Doc Value (₹)',
      'Debit / Out (₹)',
      'Credit / In (₹)',
      'Mode / Status',
      'Running Balance (₹)'
    ]);

    // Row 17 = SALE -> populated GST values
    expect(sheet.getCell('F17').value).toBe(42372.88);
    expect(sheet.getCell('G17').value).toBe(3813.56);
    expect(sheet.getCell('H17').value).toBe(3813.56);

    // Rows 18 (PAYMENT_IN), 19 (EXPENSE), 20 (SALARY) -> dashes in F..K
    [18, 19, 20].forEach(rowNum => {
      ['F', 'G', 'H', 'I', 'J', 'K'].forEach(col => {
        expect(sheet.getCell(`${col}${rowNum}`).value).toBe('—');
      });
    });
  });
});

describe('generateSalesStatement & generatePurchasesStatement GST columns', () => {
  const company = { name: 'Test Factory', phone: '123', gst_number: 'GST123', city: 'Jodhpur' };

  test('exports Sales Report with invoice number, GST, transport, and round-off columns', () => {
    const workbook = generateSalesStatement({
      company,
      sales: [
        {
          id: 'sale-1',
          date: new Date('2026-04-01'),
          invoice_number: 'INV-2026-01',
          client: { name: 'Acme Co' },
          work_description: 'CNC Shaft',
          taxable_amount: 1000.5,
          cgst_amount: 90.05,
          sgst_amount: 90.05,
          igst_amount: 0,
          transport_amount: 50,
          round_off: 0.4,
          total_amount: 1231,
          received_amount: 500,
          pending_amount: 731,
          payment_method: 'UPI',
          status: 'PARTIAL',
          notes: ''
        }
      ],
      summary: { totalSales: 1231, totalReceived: 500, totalPending: 731 },
      periodLabel: 'April 2026'
    });

    const sheet = workbook.getWorksheet('Sales Report');
    const headerRow = sheet.getRow(15).values.filter(Boolean);
    expect(headerRow).toEqual([
      'Date',
      'Invoice #',
      'Client Name',
      'Description',
      'Taxable (₹)',
      'CGST (₹)',
      'SGST (₹)',
      'IGST (₹)',
      'Transport (₹)',
      'Round Off (₹)',
      'Total Amount (₹)',
      'Received (₹)',
      'Pending (₹)',
      'Payment Method',
      'Status'
    ]);
    expect(sheet.getCell('B16').value).toBe('INV-2026-01');
    expect(sheet.getCell('E16').value).toBe(1000.5);
    expect(sheet.getCell('F16').value).toBe(90.05);
    expect(sheet.getCell('G16').value).toBe(90.05);
    expect(sheet.getCell('I16').value).toBe(50);
    expect(sheet.getCell('J16').value).toBe(0.4);
    expect(sheet.getCell('K16').value).toBe(1231);
  });

  test('exports Purchases Report with invoice number, GST, transport, and round-off columns', () => {
    const workbook = generatePurchasesStatement({
      company,
      purchases: [
        {
          id: 'pur-1',
          date: new Date('2026-04-02'),
          invoice_number: 'BILL-88',
          vendor: { name: 'Steel Corp' },
          category: 'Raw Material',
          description: 'MS Rods',
          taxable_amount: 2000,
          cgst_amount: 0,
          sgst_amount: 0,
          igst_amount: 360,
          transport_amount: 100.25,
          round_off: -0.25,
          total_amount: 2460,
          paid_amount: 2460,
          pending_amount: 0,
          status: 'PAID',
          notes: ''
        }
      ],
      summary: { totalPurchased: 2460, totalPaid: 2460, totalPending: 0 },
      periodLabel: 'April 2026'
    });

    const sheet = workbook.getWorksheet('Purchases Report');
    const headerRow = sheet.getRow(15).values.filter(Boolean);
    expect(headerRow).toEqual([
      'Date',
      'Invoice #',
      'Vendor Name',
      'Category',
      'Description',
      'Taxable (₹)',
      'CGST (₹)',
      'SGST (₹)',
      'IGST (₹)',
      'Transport (₹)',
      'Round Off (₹)',
      'Total Amount (₹)',
      'Paid (₹)',
      'Pending (₹)',
      'Status'
    ]);
    expect(sheet.getCell('B16').value).toBe('BILL-88');
    expect(sheet.getCell('F16').value).toBe(2000);
    expect(sheet.getCell('I16').value).toBe(360);
    expect(sheet.getCell('J16').value).toBe(100.25);
    expect(sheet.getCell('K16').value).toBe(-0.25);
    expect(sheet.getCell('L16').value).toBe(2460);
  });

  test('exports only selected columns when columns param excludes IGST and Round Off', () => {
    const workbook = generateSalesStatement({
      company: { name: 'Test Factory' },
      sales: [
        {
          id: 's1',
          date: new Date('2026-04-02'),
          invoice_number: 'INV-101',
          client: { name: 'Alpha Corp' },
          work_description: 'Cabinet Work',
          taxable_amount: 1000,
          cgst_amount: 90,
          sgst_amount: 90,
          igst_amount: 0,
          transport_amount: 50,
          round_off: 0,
          total_amount: 1230,
          received_amount: 1230,
          pending_amount: 0,
          payment_method: 'NEFT',
          status: 'PAID',
          notes: ''
        }
      ],
      summary: { totalSales: 1230, totalReceived: 1230, totalPending: 0 },
      periodLabel: 'April 2026',
      columns: 'date,invoice_number,client,taxable_amount,cgst_amount,sgst_amount,total_amount,status'
    });

    const sheet = workbook.getWorksheet('Sales Report');
    const headerRow = sheet.getRow(15).values.filter(Boolean);
    expect(headerRow).toEqual([
      'Date',
      'Invoice #',
      'Client Name',
      'Taxable (₹)',
      'CGST (₹)',
      'SGST (₹)',
      'Total Amount (₹)',
      'Status'
    ]);
    expect(headerRow).not.toContain('IGST (₹)');
    expect(headerRow).not.toContain('Round Off (₹)');
    // Row 16 data cells align with filtered columns: D=Taxable, E=CGST, F=SGST, G=Total
    expect(sheet.getCell('B16').value).toBe('INV-101');
    expect(sheet.getCell('D16').value).toBe(1000);
    expect(sheet.getCell('E16').value).toBe(90);
    expect(sheet.getCell('F16').value).toBe(90);
    expect(sheet.getCell('G16').value).toBe(1230);
    // Row 17 TOTAL row aligns under the filtered numeric columns
    expect(sheet.getCell('A17').value).toBe('TOTAL');
    expect(sheet.getCell('D17').value).toBe(1000);
    expect(sheet.getCell('G17').value).toBe(1230);
  });

  test('customer statement respects selected columns without breaking opening balance row', () => {
    const workbook = generateCustomerStatement({
      company: { name: 'Test Factory' },
      client: { name: 'Beta Co' },
      invoices: [
        {
          id: 'inv-1',
          date: new Date('2026-04-10'),
          invoice_number: '289/API',
          work_description: 'Woodwork',
          taxable_amount: 10000,
          cgst_amount: 900,
          sgst_amount: 900,
          igst_amount: 0,
          transport_amount: 0,
          round_off: 0,
          total_amount: 11800,
          status: 'PENDING'
        }
      ],
      payments: [],
      openingBalance: 500,
      periodLabel: 'April 2026',
      columns: ['date', 'reference', 'description', 'taxable_amount', 'cgst_amount', 'sgst_amount', 'debit', 'balance']
    });

    const sheet = workbook.getWorksheet('Customer Statement');
    const headerRow = sheet.getRow(15).values.filter(Boolean);
    expect(headerRow).toEqual([
      'Date',
      'Reference',
      'Description',
      'Taxable (₹)',
      'CGST (₹)',
      'SGST (₹)',
      'Debit (₹)',
      'Running Balance (₹)'
    ]);
    // Opening row (row 16): C=Balance Brought Forward, H=500
    expect(sheet.getCell('C16').value).toBe('Balance Brought Forward');
    expect(sheet.getCell('H16').value).toBe(500);
    // Data row (row 17): G=11800, H=12300
    expect(sheet.getCell('G17').value).toBe(11800);
    expect(sheet.getCell('H17').value).toBe(12300);
  });

  test('subtracts Credit Note values in Sales Report and Customer Statement Excel exports', () => {
    const salesWb = generateSalesStatement({
      company: { name: 'Test Factory' },
      sales: [
        {
          id: 'inv-1',
          document_type: 'INVOICE',
          date: new Date('2026-04-10'),
          invoice_number: '289/API',
          client: { name: 'Alpha Corp' },
          work_description: 'Cabinet Work',
          taxable_amount: 10000,
          cgst_amount: 900,
          sgst_amount: 900,
          igst_amount: 0,
          transport_amount: 0,
          round_off: 0,
          total_amount: 11800,
          received_amount: 0,
          pending_amount: 11800,
          status: 'PENDING'
        },
        {
          id: 'cn-1',
          document_type: 'CREDIT_NOTE',
          date: new Date('2026-04-12'),
          invoice_number: 'CN-01',
          client: { name: 'Alpha Corp' },
          work_description: 'Material return',
          taxable_amount: 2000,
          cgst_amount: 180,
          sgst_amount: 180,
          igst_amount: 0,
          transport_amount: 0,
          round_off: 0,
          total_amount: 2360,
          received_amount: 0,
          pending_amount: 0,
          status: 'CREDIT_NOTE'
        }
      ],
      summary: { totalSales: 9440, totalReceived: 0, totalPending: 9440 },
      periodLabel: 'April 2026'
    });

    const salesSheet = salesWb.getWorksheet('Sales Report');
    // Row 17 = Credit Note -> negative values + CREDIT NOTE badge
    expect(salesSheet.getCell('E17').value).toBe(-2000);
    expect(salesSheet.getCell('F17').value).toBe(-180);
    expect(salesSheet.getCell('G17').value).toBe(-180);
    expect(salesSheet.getCell('K17').value).toBe(-2360);
    expect(salesSheet.getCell('O17').value).toBe('CREDIT NOTE');
    // Row 18 = TOTAL -> Net Taxable 8000, Net CGST 720, Net SGST 720, Net Sales 9440
    expect(salesSheet.getCell('E18').value).toBe(8000);
    expect(salesSheet.getCell('F18').value).toBe(720);
    expect(salesSheet.getCell('G18').value).toBe(720);
    expect(salesSheet.getCell('K18').value).toBe(9440);

    const custWb = generateCustomerStatement({
      company: { name: 'Test Factory' },
      client: { name: 'Alpha Corp' },
      invoices: [
        {
          id: 'inv-1',
          document_type: 'INVOICE',
          date: new Date('2026-04-10'),
          invoice_number: '289/API',
          work_description: 'Cabinet Work',
          taxable_amount: 10000,
          cgst_amount: 900,
          sgst_amount: 900,
          total_amount: 11800,
          status: 'PENDING'
        },
        {
          id: 'cn-1',
          document_type: 'CREDIT_NOTE',
          date: new Date('2026-04-12'),
          invoice_number: 'CN-01',
          work_description: 'Material return',
          taxable_amount: 2000,
          cgst_amount: 180,
          sgst_amount: 180,
          total_amount: 2360,
          status: 'CREDIT_NOTE'
        }
      ],
      payments: [],
      openingBalance: 0,
      periodLabel: 'April 2026'
    });

    const custSheet = custWb.getWorksheet('Customer Statement');
    // Row 18 = Credit Note: Type='Credit Note', Credit=2360, Running Balance=9440
    expect(custSheet.getCell('B18').value).toBe('Credit Note');
    expect(custSheet.getCell('F18').value).toBe(-2000);
    expect(custSheet.getCell('M18').value).toBe(2360);
    expect(custSheet.getCell('N18').value).toBe(9440);
  });

  test('renders Refund rows in Debit column and nets refunds out of Total Received/Paid in account statements', () => {
    const custWb = generateCustomerStatement({
      company: { name: 'Test Factory' },
      client: { name: 'Alpha Corp' },
      invoices: [
        invoice({
          id: 'inv-1',
          invoice_number: 'INV-01',
          total_amount: 10000,
          taxable_amount: 10000,
          date: new Date('2026-04-01')
        })
      ],
      payments: [
        payment({
          id: 'pay-1',
          transaction_type: 'PAYMENT',
          amount: 15000,
          payment_method: 'NEFT',
          payment_date: new Date('2026-04-05')
        }),
        payment({
          id: 'rf-1',
          transaction_type: 'REFUND',
          amount: 5000,
          payment_method: 'NEFT',
          payment_date: new Date('2026-04-08'),
          notes: 'Excess advance returned'
        })
      ],
      openingBalance: 0,
      periodLabel: 'April 2026'
    });

    const sheet = custWb.getWorksheet('Customer Statement');
    // Row 17 = Invoice (Debit 10000, Balance 10000)
    expect(sheet.getCell('L17').value).toBe(10000);
    expect(sheet.getCell('N17').value).toBe(10000);
    // Row 18 = Payment (Credit 15000, Balance -5000)
    expect(sheet.getCell('M18').value).toBe(15000);
    expect(sheet.getCell('N18').value).toBe(-5000);
    // Row 19 = Refund (Type='Refund', Debit 5000, Balance 0)
    expect(sheet.getCell('B19').value).toBe('Refund');
    expect(sheet.getCell('L19').value).toBe(5000);
    expect(sheet.getCell('M19').value).toBeNull();
    expect(sheet.getCell('N19').value).toBe(0);
    // Summary cards: Total Received = 10000 (15000 - 5000), Outstanding = 0
    expect(sheet.getCell('G13').value).toBe(10000);
    expect(sheet.getCell('I13').value).toBe(0);
  });
});
