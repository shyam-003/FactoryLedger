const { buildAccountExpenseSheetWorkbook } = require('./accountExportService');

describe('accountExportService', () => {
  test('builds styled Expense Sheet workbook matching company header, totals block, red Carry forward, and entries', async () => {
    const workbook = await buildAccountExpenseSheetWorkbook({
      companyName: 'Art Pro Interiors',
      accountName: 'Bhura RAM',
      periodLabel: '01/04/2026 – 25/12/2026',
      isFilteredPeriod: true,
      summary: {
        openingBalance: 14335,
        totalDebit: 400,
        totalCredit: 1000,
        closingBalance: 14935,
      },
      entries: [
        {
          sr_no: 2,
          date: '2026-04-05',
          mode: 'Fare',
          description: 'Auto',
          project: 'PP Parle',
          debit: 400,
          credit: null,
          balance: 14935,
          remarks: 'Site visit',
        },
        {
          sr_no: 1,
          date: '2026-04-01',
          mode: 'Rec.',
          description: 'Munnalal',
          project: 'PP Parle',
          debit: null,
          credit: 1000,
          balance: 15335,
          remarks: '',
        },
      ],
    });

    const sheet = workbook.getWorksheet('Expense Sheet');
    expect(sheet).toBeDefined();

    // Row 1: Uppercase bold underlined company name
    expect(sheet.getRow(1).getCell(1).value).toBe('ART PRO INTERIORS');
    expect(sheet.getRow(1).getCell(1).font).toMatchObject({ bold: true, underline: true });

    // Row 2: Bold underlined EXPENSE SHEET OF <Account Name>
    expect(sheet.getRow(2).getCell(1).value).toBe('EXPENSE SHEET OF Bhura RAM');
    expect(sheet.getRow(2).getCell(1).font).toMatchObject({ bold: true, underline: true });

    // Row 3: Exact period label
    expect(sheet.getRow(3).getCell(1).value).toBe('Period: 01/04/2026 – 25/12/2026');

    // Row 4: Headers
    expect(sheet.getRow(4).values.slice(1)).toEqual([
      'Sr. No',
      'Date',
      'Mode of\npayment',
      'Description',
      'Project',
      'Debit',
      'Credit',
      'Bal.',
      'Remarks',
    ]);

    // Row 5: Totals row inside header block (Debit=400, Credit=1000, Bal=14935)
    expect(sheet.getRow(5).getCell(6).value).toBe(400);
    expect(sheet.getRow(5).getCell(6).font.bold).toBe(true);
    expect(sheet.getRow(5).getCell(7).value).toBe(1000);
    expect(sheet.getRow(5).getCell(7).font.bold).toBe(true);
    expect(sheet.getRow(5).getCell(8).value).toBe(14935);

    // Row 6: Bold red Carry forward row (positive opening balance in Credit & Bal.)
    expect(sheet.getRow(6).getCell(4).value).toBe('Carry forward');
    expect(sheet.getRow(6).getCell(4).font).toMatchObject({ bold: true, color: { argb: 'FFFF0000' } });
    expect(sheet.getRow(6).getCell(7).value).toBe(14335);
    expect(sheet.getRow(6).getCell(7).font).toMatchObject({ bold: true, color: { argb: 'FFFF0000' } });
    expect(sheet.getRow(6).getCell(8).value).toBe(14335);

    // Row 7 & 8: Entries preserved in passed order (newest first)
    expect(sheet.getRow(7).getCell(1).value).toBe(2);
    expect(sheet.getRow(7).getCell(4).value).toBe('Auto');
    expect(sheet.getRow(7).getCell(6).value).toBe(400);
    expect(sheet.getRow(8).getCell(1).value).toBe(1);
    expect(sheet.getRow(8).getCell(7).value).toBe(1000);
  });

  test('omits totals row, Carry forward, and Bal. column when mode-filtered', async () => {
    const workbook = await buildAccountExpenseSheetWorkbook({
      companyName: 'Art Pro Interiors',
      accountName: 'Bhura RAM',
      periodLabel: 'All Time · Mode: Cash',
      omitBalancesAndTotals: true,
      entries: [
        {
          sr_no: 1,
          date: '2026-04-05',
          mode: 'Cash',
          description: 'Tea',
          project: '',
          debit: 30,
          credit: null,
          remarks: '',
        },
      ],
    });

    const sheet = workbook.getWorksheet('Expense Sheet');
    // Row 4 is headers without Bal.
    expect(sheet.getRow(4).values.slice(1)).toEqual([
      'Sr. No',
      'Date',
      'Mode of\npayment',
      'Description',
      'Project',
      'Debit',
      'Credit',
      'Remarks',
    ]);
    // Row 5 is directly the first entry (no totals row, no Carry forward)
    expect(sheet.getRow(5).getCell(4).value).toBe('Tea');
    expect(sheet.getRow(5).getCell(6).value).toBe(30);
  });
});
