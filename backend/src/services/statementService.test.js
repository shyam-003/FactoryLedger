const {
  buildStatementRows,
  generateCustomerStatement,
  generateVendorStatement,
  generateSalesStatement,
  generatePurchasesStatement,
  generateEmployeeStatement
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
  const client = { name: 'Acme Co', gst_number: '27CLIENT0001Z5', phone: '456', address: 'MG Road' };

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
    expect(sheet.getCell('A11').value).toBe('GST Number');
    expect(sheet.getCell('C11').value).toBe('27CLIENT0001Z5');

    const headerRow = sheet.getRow(19).values.filter(Boolean);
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
    // Row 20 is the first row after the header (row 19)
    expect(sheet.getCell('D20').value).toBe('Balance Brought Forward');
    expect(sheet.getCell('N20').value).toBe(3000);
    // The invoice row after it should carry the balance forward, not restart at 0
    expect(sheet.getCell('N21').value).toBe(13000);
  });
});

describe('generateVendorStatement', () => {
  const company = { name: 'Test Factory', phone: '123', email: 'ops@factory.in', gst_number: 'GST123', city: 'Jodhpur' };
  const vendor = { name: 'Acme Supplies', company_name: 'Acme Pvt Ltd', gst_number: '27VENDOR001Z5', phone: '456', address: 'MG Road', notes: 'Preferred' };

  test('includes GST columns for purchase bills and dashes for vendor payments', () => {
    const workbook = generateVendorStatement({
      company,
      client: vendor,
      invoices: [
        invoice({
          id: 'pur-0001',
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
      payments: [payment({ id: 'vpay-0001', sale_id: 'pur-0001', amount: 500, payment_date: new Date('2026-01-12') })],
      periodLabel: 'All Time'
    });
    const sheet = workbook.getWorksheet('Vendor Statement');
    const headerRow = sheet.getRow(19).values.filter(Boolean);
    expect(headerRow).not.toContain('Notes');
    expect(headerRow).not.toContain('Status');
    expect(headerRow).toContain('Taxable (₹)');
    expect(headerRow).toContain('CGST (₹)');
    expect(headerRow).toContain('SGST (₹)');
    expect(headerRow).toContain('IGST (₹)');
    expect(headerRow).toContain('Transport (₹)');
    expect(headerRow).toContain('Round Off (₹)');

    // Row 21 is the purchase bill row (row 20 is opening balance)
    expect(sheet.getCell('C21').value).toBe('BILL-01');
    expect(sheet.getCell('F21').value).toBe(1000);
    expect(sheet.getCell('G21').value).toBe(90);
    expect(sheet.getCell('H21').value).toBe(90);
    expect(sheet.getCell('J21').value).toBe(50);
    expect(sheet.getCell('L21').value).toBe(1230);

    // Row 22 is the payment row — GST/transport/round-off columns must show dash
    ['F', 'G', 'H', 'I', 'J', 'K'].forEach(col => {
      expect(sheet.getCell(`${col}22`).value).toBe('—');
    });
    expect(sheet.getCell('C22').value).toBe('UPI');
    expect(sheet.getCell('D22').value).toBe('Payment against BILL-01');
    expect(sheet.getCell('M22').value).toBe(500);
  });

  test('stacks FROM above VENDOR DETAILS with GST and horizontal statement info below (no Statement Details box, no Currency)', () => {
    const workbook = generateVendorStatement({
      company,
      client: vendor,
      invoices: [],
      payments: [],
      periodLabel: '01 Apr 2026 – 31 Mar 2027'
    });
    const sheet = workbook.getWorksheet('Vendor Statement');

    // FROM box (rows 4-7): Company Name, GST Number, Address (no Phone, no Email)
    expect(sheet.getCell('A4').value).toBe('FROM (COMPANY DETAILS)');
    expect(sheet.getCell('A5').value).toBe('Company Name');
    expect(sheet.getCell('C5').value).toBe('Test Factory');
    expect(sheet.getCell('A6').value).toBe('GST Number');
    expect(sheet.getCell('C6').value).toBe('GST123');
    expect(sheet.getCell('A7').value).toBe('Address');
    expect(sheet.getCell('C7').value).toBe('Jodhpur');

    // VENDOR DETAILS box (rows 9-12): Vendor Name, GST Number, Address (no Company Name, Phone, Notes)
    expect(sheet.getCell('A9').value).toBe('VENDOR DETAILS');
    expect(sheet.getCell('A10').value).toBe('Vendor Name');
    expect(sheet.getCell('C10').value).toBe('Acme Supplies');
    expect(sheet.getCell('A11').value).toBe('GST Number');
    expect(sheet.getCell('C11').value).toBe('27VENDOR001Z5');
    expect(sheet.getCell('A12').value).toBe('Address');
    expect(sheet.getCell('C12').value).toBe('MG Road');

    // No side-by-side STATEMENT DETAILS box in column F
    expect(sheet.getCell('F4').value).toBeNull();

    // Horizontal simple text row below Vendor (row 14) with Statement Period & Generated On, no Currency
    const infoText = String(sheet.getCell('A14').value || '');
    expect(infoText).toContain('Statement Period: 01 Apr 2026 – 31 Mar 2027');
    expect(infoText).toContain('Generated On:');
    expect(infoText).not.toContain('Currency');
    expect(sheet.getCell('A14').border).toBeUndefined();

    // Summary cards at rows 16-17, table header at row 19, printTitlesRow updated
    expect(sheet.getCell('A16').value).toBe('Taxable Value');
    expect(sheet.getCell('A19').value).toBe('Date');
    expect(sheet.pageSetup.printTitlesRow).toBe('19:19');
  });

  test('never creates extra columns beyond the selected columns count', () => {
    // 3 columns selected with all 5 summary cards -> wraps cards within cols A..C only
    const threeColWb = generateVendorStatement({
      company,
      client: vendor,
      invoices: [invoice({ id: 'p1', invoice_number: 'B-1', total_amount: 500, taxable_amount: 500 })],
      payments: [],
      openingBalance: 100,
      periodLabel: 'This Month',
      columns: 'date,reference,balance'
    });
    const threeSheet = threeColWb.getWorksheet('Vendor Statement');
    expect(threeSheet.columnCount).toBe(3);
    // Summary cards wrap into 2 rows (rows 16-17 = 3 cards, rows 18-19 = 2 cards), table header at row 21
    expect(threeSheet.getCell('A16').value).toBe('Taxable Value');
    expect(threeSheet.getCell('B16').value).toBe('Total GST');
    expect(threeSheet.getCell('C16').value).toBe('Total Purchase Value');
    expect(threeSheet.getCell('A18').value).toBe('Total Paid');
    expect(threeSheet.getCell('C18').value).toBe('Outstanding Balance');
    expect(threeSheet.getCell('D16').value).toBeNull();
    expect(threeSheet.getRow(21).values.filter(Boolean)).toEqual(['Date', 'Reference', 'Running Balance (₹)']);
    expect(threeSheet.pageSetup.printTitlesRow).toBe('21:21');

    // 5 columns selected with 5 summary cards -> all 5 cards fit on 1 row across A..E, zero extra cols
    const fiveColWb = generateVendorStatement({
      company,
      client: vendor,
      invoices: [],
      payments: [],
      periodLabel: 'This Month',
      columns: 'date,type,reference,debit,balance'
    });
    const fiveSheet = fiveColWb.getWorksheet('Vendor Statement');
    expect(fiveSheet.columnCount).toBe(5);
    expect(fiveSheet.getCell('A16').value).toBe('Taxable Value');
    expect(fiveSheet.getCell('E16').value).toBe('Outstanding Balance');
    expect(fiveSheet.getCell('F16').value).toBeNull();
    expect(fiveSheet.getRow(19).values.filter(Boolean)).toEqual([
      'Date', 'Type', 'Reference', 'Debit (₹)', 'Running Balance (₹)'
    ]);
  });

  test('supports customizing which fields and summary cards appear in the header (subset and none)', () => {
    const subsetWb = generateVendorStatement({
      company,
      client: vendor,
      invoices: [invoice({ id: 'p1', invoice_number: 'B-1', total_amount: 500, taxable_amount: 500 })],
      payments: [],
      openingBalance: 100,
      periodLabel: 'This Month',
      headerFields: 'company_name,party_name,statement_period,summary_total_value,summary_outstanding'
    });
    const subsetSheet = subsetWb.getWorksheet('Vendor Statement');

    // FROM (rows 4-5), gap row 6, VENDOR DETAILS (rows 7-8), gap row 9, Statement info row 10
    expect(subsetSheet.getCell('A4').value).toBe('FROM (COMPANY DETAILS)');
    expect(subsetSheet.getCell('A5').value).toBe('Company Name');
    expect(subsetSheet.getCell('A7').value).toBe('VENDOR DETAILS');
    expect(subsetSheet.getCell('A8').value).toBe('Vendor Name');
    expect(subsetSheet.getCell('A10').value).toBe('Statement Period: This Month');
    // Only the 2 selected summary cards at rows 12-13 (A:B and C:D)
    expect(subsetSheet.getCell('A12').value).toBe('Total Purchase Value');
    expect(subsetSheet.getCell('A13').value).toBe(500);
    expect(subsetSheet.getCell('C12').value).toBe('Outstanding Balance');
    expect(subsetSheet.getCell('C13').value).toBe(600);
    expect(subsetSheet.getCell('E12').value).toBeNull();
    // Table header at row 15, opening balance at row 16
    expect(subsetSheet.getCell('A15').value).toBe('Date');
    expect(subsetSheet.getCell('D16').value).toBe('Balance Brought Forward');
    expect(subsetSheet.getCell('N16').value).toBe(100);
    expect(subsetSheet.pageSetup.printTitlesRow).toBe('15:15');

    // Omitting all summary cards shifts the table straight up below the horizontal info row
    const noCardsWb = generateVendorStatement({
      company,
      client: vendor,
      invoices: [],
      payments: [],
      periodLabel: 'This Month',
      headerFields: 'company_name,party_name,statement_period'
    });
    const noCardsSheet = noCardsWb.getWorksheet('Vendor Statement');
    expect(noCardsSheet.getCell('A10').value).toBe('Statement Period: This Month');
    expect(noCardsSheet.getCell('A12').value).toBe('Date');
    expect(noCardsSheet.pageSetup.printTitlesRow).toBe('12:12');

    // Hiding all header details and summary cards ("none")
    const noneWb = generateVendorStatement({
      company,
      client: vendor,
      invoices: [],
      payments: [],
      periodLabel: 'All Time',
      headerFields: 'none'
    });
    const noneSheet = noneWb.getWorksheet('Vendor Statement');
    expect(noneSheet.getCell('A4').value).toBe('Date');
    expect(noneSheet.pageSetup.printTitlesRow).toBe('4:4');
  });

  test('renders vendor Credit Notes (including legacy DEBIT_NOTE records) as credits with negated tax values and vendor payment phrasing', () => {
    const workbook = generateVendorStatement({
      company,
      client: vendor,
      invoices: [
        invoice({
          id: 'p-1',
          document_type: 'INVOICE',
          invoice_number: 'BILL-10',
          taxable_amount: 10000,
          cgst_amount: 900,
          sgst_amount: 900,
          total_amount: 11800,
          date: new Date('2026-04-01')
        }),
        invoice({
          id: 'cn-1',
          document_type: 'DEBIT_NOTE',
          invoice_number: 'CN-01',
          work_description: 'Damaged goods return',
          taxable_amount: 1000,
          cgst_amount: 90,
          sgst_amount: 90,
          total_amount: 1180,
          date: new Date('2026-04-02')
        })
      ],
      payments: [
        payment({
          id: 'vp-1',
          sale_id: null,
          sale_ids: [],
          amount: 5000,
          payment_method: 'NEFT',
          payment_date: new Date('2026-04-03')
        }),
        payment({
          id: 'vp-2',
          sale_id: 'older-bill-id',
          invoice_refs: ['OLD-BILL-99'],
          amount: 1000,
          payment_method: 'UPI',
          payment_date: new Date('2026-04-04')
        })
      ],
      openingBalance: 0,
      periodLabel: 'April 2026'
    });

    const sheet = workbook.getWorksheet('Vendor Statement');
    // Row 22 = Credit Note: Type='Credit Note', negated taxable/GST, Credit=1180, Balance=10620
    expect(sheet.getCell('B22').value).toBe('Credit Note');
    expect(sheet.getCell('F22').value).toBe(-1000);
    expect(sheet.getCell('L22').value).toBeNull();
    expect(sheet.getCell('M22').value).toBe(1180);
    expect(sheet.getCell('N22').value).toBe(10620);

    // Row 23 = Unallocated vendor payment: shows payment method in Reference and "Payment made" description
    expect(sheet.getCell('C23').value).toBe('NEFT');
    expect(sheet.getCell('D23').value).toBe('Payment made');
    expect(sheet.getCell('M23').value).toBe(5000);
    expect(sheet.getCell('N23').value).toBe(5620);

    // Row 24 = Payment with explicit invoice_refs
    expect(sheet.getCell('D24').value).toBe('Payment against OLD-BILL-99');
    expect(sheet.getCell('N24').value).toBe(4620);

    // Summary cards at row 17: Total Purchase Value = 10620, Total Paid = 6000, Outstanding = 4620
    expect(sheet.getCell('E17').value).toBe(10620);
    expect(sheet.getCell('G17').value).toBe(6000);
    expect(sheet.getCell('I17').value).toBe(4620);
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

    const headerRow = sheet.getRow(14).values.filter(Boolean);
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

    // Row 16 = SALE -> populated GST values
    expect(sheet.getCell('F16').value).toBe(42372.88);
    expect(sheet.getCell('G16').value).toBe(3813.56);
    expect(sheet.getCell('H16').value).toBe(3813.56);

    // Rows 17 (PAYMENT_IN), 18 (EXPENSE), 19 (SALARY) -> dashes in F..K
    [17, 18, 19].forEach(rowNum => {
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
    const headerRow = sheet.getRow(14).values.filter(Boolean);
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
    expect(sheet.getCell('B15').value).toBe('INV-2026-01');
    expect(sheet.getCell('E15').value).toBe(1000.5);
    expect(sheet.getCell('F15').value).toBe(90.05);
    expect(sheet.getCell('G15').value).toBe(90.05);
    expect(sheet.getCell('I15').value).toBe(50);
    expect(sheet.getCell('J15').value).toBe(0.4);
    expect(sheet.getCell('K15').value).toBe(1231);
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
    const headerRow = sheet.getRow(14).values.filter(Boolean);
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
    expect(sheet.getCell('B15').value).toBe('BILL-88');
    expect(sheet.getCell('F15').value).toBe(2000);
    expect(sheet.getCell('I15').value).toBe(360);
    expect(sheet.getCell('J15').value).toBe(100.25);
    expect(sheet.getCell('K15').value).toBe(-0.25);
    expect(sheet.getCell('L15').value).toBe(2460);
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
    expect(sheet.columnCount).toBe(8);
    const headerRow = sheet.getRow(14).values.filter(Boolean);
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
    // Row 15 data cells align with filtered columns: D=Taxable, E=CGST, F=SGST, G=Total
    expect(sheet.getCell('B15').value).toBe('INV-101');
    expect(sheet.getCell('D15').value).toBe(1000);
    expect(sheet.getCell('E15').value).toBe(90);
    expect(sheet.getCell('F15').value).toBe(90);
    expect(sheet.getCell('G15').value).toBe(1230);
    // Row 16 TOTAL row aligns under the filtered numeric columns
    expect(sheet.getCell('A16').value).toBe('TOTAL');
    expect(sheet.getCell('D16').value).toBe(1000);
    expect(sheet.getCell('G16').value).toBe(1230);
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
    expect(sheet.columnCount).toBe(8);
    const headerRow = sheet.getRow(19).values.filter(Boolean);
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
    // Opening row (row 20): C=Balance Brought Forward, H=500
    expect(sheet.getCell('C20').value).toBe('Balance Brought Forward');
    expect(sheet.getCell('H20').value).toBe(500);
    // Data row (row 21): G=11800, H=12300
    expect(sheet.getCell('G21').value).toBe(11800);
    expect(sheet.getCell('H21').value).toBe(12300);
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
    // Row 16 = Credit Note -> negative values + CREDIT NOTE badge
    expect(salesSheet.getCell('E16').value).toBe(-2000);
    expect(salesSheet.getCell('F16').value).toBe(-180);
    expect(salesSheet.getCell('G16').value).toBe(-180);
    expect(salesSheet.getCell('K16').value).toBe(-2360);
    expect(salesSheet.getCell('O16').value).toBe('CREDIT NOTE');
    // Row 17 = TOTAL -> Net Taxable 8000, Net CGST 720, Net SGST 720, Net Sales 9440
    expect(salesSheet.getCell('E17').value).toBe(8000);
    expect(salesSheet.getCell('F17').value).toBe(720);
    expect(salesSheet.getCell('G17').value).toBe(720);
    expect(salesSheet.getCell('K17').value).toBe(9440);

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
    // Row 22 = Credit Note: Type='Credit Note', Credit=2360, Running Balance=9440
    expect(custSheet.getCell('B22').value).toBe('Credit Note');
    expect(custSheet.getCell('F22').value).toBe(-2000);
    expect(custSheet.getCell('M22').value).toBe(2360);
    expect(custSheet.getCell('N22').value).toBe(9440);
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
    // Row 21 = Invoice (Debit 10000, Balance 10000)
    expect(sheet.getCell('L21').value).toBe(10000);
    expect(sheet.getCell('N21').value).toBe(10000);
    // Row 22 = Payment (Credit 15000, Balance -5000)
    expect(sheet.getCell('M22').value).toBe(15000);
    expect(sheet.getCell('N22').value).toBe(-5000);
    // Row 23 = Refund (Type='Refund', Debit 5000, Balance 0)
    expect(sheet.getCell('B23').value).toBe('Refund');
    expect(sheet.getCell('L23').value).toBe(5000);
    expect(sheet.getCell('M23').value).toBeNull();
    expect(sheet.getCell('N23').value).toBe(0);
    // Summary cards at row 17: Total Received = 10000 (15000 - 5000), Outstanding = 0
    expect(sheet.getCell('G17').value).toBe(10000);
    expect(sheet.getCell('I17').value).toBe(0);
  });
});

describe('generateEmployeeStatement (Unified Running Salary Ledger)', () => {
  test('combines monthly salary (dated 1st of month) and salary payments with separate attendance/OT columns and opening balance', () => {
    const wb = generateEmployeeStatement({
      company: { name: 'Art Pro Interiors', gst_number: '27ABCDE1234F1Z5', address_line1: 'Mumbai' },
      employee: {
        name: 'Bhuraram',
        role: 'Supervisor',
        phone: '9999999999',
        base_salary: 15000,
        salary_type: 'MONTHLY',
        monthly_payroll: [
          {
            monthKey: '2020-09',
            monthLabel: 'September 2020',
            daysInMonth: 30,
            dailyRate: 500,
            workingDays: 30,
            present: 28,
            absent: 1,
            halfDay: 1,
            overtimeHours: 4,
            overtimeEarned: 500,
            earnedSalary: 15000,
          },
          {
            monthKey: '2020-08',
            monthLabel: 'August 2020',
            daysInMonth: 31,
            dailyRate: 500,
            workingDays: 15,
            present: 15,
            absent: 0,
            halfDay: 0,
            overtimeHours: 0,
            overtimeEarned: 0,
            earnedSalary: 7500,
          },
        ],
        salary_payments: [
          {
            id: 'sp-1',
            amount_paid: 10000,
            payment_method: 'NEFT',
            payment_date: new Date('2020-09-15T00:00:00.000Z'),
            notes: 'Jogaram',
          },
        ],
        salary_history: [
          {
            id: 'sh-2',
            salary_type: 'DAILY',
            base_salary: 666.67,
            effective_date: new Date('2021-01-01T00:00:00.000Z'),
            reason: 'Annual increment',
          },
          {
            id: 'sh-1',
            salary_type: 'DAILY',
            base_salary: 500,
            effective_date: new Date('2020-08-17T00:00:00.000Z'),
            reason: 'Joining salary',
          },
        ],
      },
      startDate: new Date(2020, 8, 1), // 01/09/2020 -> August 2020 (₹7,500) becomes Opening Balance
      endDate: new Date(2020, 8, 30),
      periodLabel: '01/09/2020 – 30/09/2020',
      timezone: 'Asia/Kolkata',
    });

    const sheet = wb.getWorksheet('Employee Statement');
    expect(sheet).toBeDefined();

    // Locate header row dynamically
    let headerRowIdx = -1;
    for (let r = 1; r <= sheet.rowCount; r++) {
      if (sheet.getCell(r, 1).value === 'Date' && sheet.getCell(r, 2).value === 'Type') {
        headerRowIdx = r;
        break;
      }
    }
    expect(headerRowIdx).toBeGreaterThan(0);
    expect(sheet.getCell(headerRowIdx, 4).value).toBe('Working Days');
    expect(sheet.getCell(headerRowIdx, 5).value).toBe('Present');
    expect(sheet.getCell(headerRowIdx, 6).value).toBe('Absent');
    expect(sheet.getCell(headerRowIdx, 7).value).toBe('Half Day');
    expect(sheet.getCell(headerRowIdx, 8).value).toBe('Daily Wage (₹)');
    expect(sheet.getCell(headerRowIdx, 9).value).toBe('OT (hrs)');
    expect(sheet.getCell(headerRowIdx, 10).value).toBe('Overtime (₹)');

    // Row header+1 = Opening Balance (₹7,500 from Aug 2020)
    expect(String(sheet.getCell(headerRowIdx + 1, 1).value)).toMatch(/Opening Balance/i);
    expect(sheet.getCell(headerRowIdx + 1, 13).value).toBe(7500);

    // Row header+2 = Monthly Salary dated 1st of September 2020
    const salRow = headerRowIdx + 2;
    const salDate = sheet.getCell(salRow, 1).value;
    expect(salDate instanceof Date).toBe(true);
    expect(salDate.getUTCDate()).toBe(1);
    expect(salDate.getUTCMonth()).toBe(8); // September
    expect(sheet.getCell(salRow, 2).value).toBe('Monthly Salary');
    expect(sheet.getCell(salRow, 4).value).toBe(30);
    expect(sheet.getCell(salRow, 5).value).toBe(28);
    expect(sheet.getCell(salRow, 6).value).toBe(1);
    expect(sheet.getCell(salRow, 7).value).toBe(1);
    expect(sheet.getCell(salRow, 8).value).toBe(500);
    expect(sheet.getCell(salRow, 9).value).toBe(4);
    expect(sheet.getCell(salRow, 10).value).toBe(500);
    expect(sheet.getCell(salRow, 11).value).toBe(15000);
    expect(sheet.getCell(salRow, 13).value).toBe(22500); // 7500 + 15000

    // Row header+3 = Salary Paid on 15/09/2020
    const payRow = headerRowIdx + 3;
    expect(sheet.getCell(payRow, 2).value).toBe('Salary Paid');
    expect(sheet.getCell(payRow, 3).value).toBe('NEFT — Jogaram');
    expect(sheet.getCell(payRow, 12).value).toBe(10000);
    expect(sheet.getCell(payRow, 13).value).toBe(12500); // 22500 - 10000

    // Salary History Timeline section rendered chronologically below ledger
    let histHeaderIdx = -1;
    for (let r = payRow + 1; r <= sheet.rowCount; r++) {
      if (sheet.getCell(r, 1).value === 'Effective Date' && sheet.getCell(r, 3).value === 'Base Salary (₹)') {
        histHeaderIdx = r;
        break;
      }
    }
    expect(histHeaderIdx).toBeGreaterThan(payRow);
    expect(sheet.getCell(histHeaderIdx, 4).value).toBe('Monthly Equivalent (₹)');
    expect(sheet.getCell(histHeaderIdx + 1, 3).value).toBe(500);
    expect(sheet.getCell(histHeaderIdx + 1, 4).value).toBe(15000);
    expect(sheet.getCell(histHeaderIdx + 1, 5).value).toBe('Initial Salary');
    expect(sheet.getCell(histHeaderIdx + 2, 3).value).toBe(666.67);
    expect(sheet.getCell(histHeaderIdx + 2, 4).value).toBe(20000);
    expect(String(sheet.getCell(histHeaderIdx + 2, 5).value)).toMatch(/\+₹166\.67/);
  });
});
