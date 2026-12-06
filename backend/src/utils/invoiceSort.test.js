const { sortInvoices } = require('./invoiceSort');

describe('sortInvoices', () => {
  const fixtures = [
    { id: '1', date: new Date('2026-05-14'), invoice_number: '291/API/2026-27', created_at: new Date('2026-05-14T10:00:00Z') },
    { id: '2', date: new Date('2026-05-14'), invoice_number: '295/API/2026-27', created_at: new Date('2026-05-14T11:00:00Z') },
    { id: '3', date: new Date('2026-05-14'), invoice_number: '292/API/2026-27', created_at: new Date('2026-05-14T10:30:00Z') },
    { id: '4', date: new Date('2026-05-10'), invoice_number: '289/API/2026-27', created_at: new Date('2026-05-10T09:00:00Z') },
    { id: '5', date: new Date('2026-05-14'), invoice_number: '1000/API/2026-27', created_at: new Date('2026-05-14T12:00:00Z') }
  ];

  test('sorts same-day invoices descending in software UI (natural numeric order)', () => {
    const sorted = sortInvoices(fixtures, 'desc');
    expect(sorted.map(x => x.invoice_number)).toEqual([
      '1000/API/2026-27',
      '295/API/2026-27',
      '292/API/2026-27',
      '291/API/2026-27',
      '289/API/2026-27'
    ]);
  });

  test('sorts same-day invoices ascending in Excel reports (natural numeric order)', () => {
    const sorted = sortInvoices(fixtures, 'asc');
    expect(sorted.map(x => x.invoice_number)).toEqual([
      '289/API/2026-27',
      '291/API/2026-27',
      '292/API/2026-27',
      '295/API/2026-27',
      '1000/API/2026-27'
    ]);
  });
});
