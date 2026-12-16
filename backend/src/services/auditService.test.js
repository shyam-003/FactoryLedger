const { computeDiff, formatRupees, recordAuditLog } = require('./auditService');

describe('auditService', () => {
  test('computeDiff detects changed fields with labels and ignores unchanged values', () => {
    const before = {
      invoice_number: 'INV-101',
      total_amount: 45000,
      notes: '',
      date: new Date('2026-12-10T00:00:00.000Z'),
    };
    const after = {
      invoice_number: 'INV-101',
      total_amount: 40000,
      notes: 'Revised weight',
      date: new Date('2026-12-10T12:30:00.000Z'), // same calendar day
    };

    const diff = computeDiff(before, after, [
      { key: 'invoice_number', label: 'Invoice #' },
      { key: 'total_amount', label: 'Total Amount' },
      { key: 'notes', label: 'Notes' },
      { key: 'date', label: 'Date' },
    ]);

    expect(diff).toEqual({
      total_amount: { label: 'Total Amount', from: 45000, to: 40000 },
      notes: { label: 'Notes', from: null, to: 'Revised weight' },
    });
  });

  test('computeDiff returns null when nothing changed', () => {
    const diff = computeDiff(
      { total_amount: 1000, notes: null },
      { total_amount: 1000, notes: '   ' },
      ['total_amount', 'notes']
    );
    expect(diff).toBeNull();
  });

  test('formatRupees formats INR cleanly', () => {
    expect(formatRupees(118000)).toBe('₹1,18,000');
    expect(formatRupees(1250.5)).toBe('₹1,250.50');
  });

  test('recordAuditLog writes entry with actor snapshot and IP, and swallows DB errors safely', async () => {
    const create = jest.fn().mockResolvedValue({ id: 'log-1' });
    const mockPrisma = { auditLog: { create } };
    const req = {
      user: { id: 'u1', company_id: 'c1', name: 'Rahul', email: 'rahul@co.com', role: 'ACCOUNTANT' },
      headers: { 'x-forwarded-for': '203.0.113.5, 10.0.0.1' },
    };

    const res = await recordAuditLog(
      {
        req,
        action: 'update',
        entityType: 'sale',
        entityId: 's1',
        summary: 'Updated Sale INV-101',
        changes: { total_amount: { label: 'Total Amount', from: 45000, to: 40000 } },
      },
      { prisma: mockPrisma }
    );

    expect(res).toEqual({ id: 'log-1' });
    expect(create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        company_id: 'c1',
        user_id: 'u1',
        user_name: 'Rahul',
        user_role: 'ACCOUNTANT',
        action: 'UPDATE',
        entity_type: 'SALE',
        entity_id: 's1',
        ip_address: '203.0.113.5',
      }),
    });

    // Must not throw if database insert fails
    const failingPrisma = { auditLog: { create: jest.fn().mockRejectedValue(new Error('DB down')) } };
    const failedRes = await recordAuditLog(
      { req, action: 'DELETE', entityType: 'SALE', summary: 'Deleted sale' },
      { prisma: failingPrisma }
    );
    expect(failedRes).toBeNull();
  });
});
