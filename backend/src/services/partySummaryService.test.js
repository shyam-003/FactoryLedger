const {
  assembleClientSummaries,
  assembleVendorSummaries,
  getClientListWithSummaries,
  getVendorListWithSummaries
} = require('./partySummaryService');

describe('partySummaryService', () => {
  describe('assembleClientSummaries', () => {
    test('covers advance with no invoice, partly allocated payment, refund, credit note, legacy payment, and party with no records', () => {
      const clients = [
        { id: 'c-advance', name: 'Advance Only' },
        { id: 'c-partial', name: 'Partly Allocated + Credit Note' },
        { id: 'c-refund', name: 'Refunded Advance' },
        { id: 'c-legacy', name: 'Legacy Paid Direct' },
        { id: 'c-empty', name: 'No Records' }
      ];

      const saleGroups = [
        // c-partial: 10000 invoice (6000 received, 4000 pending) + 1500 credit note
        {
          client_id: 'c-partial',
          document_type: 'INVOICE',
          _sum: { total_amount: 10000, received_amount: 6000, pending_amount: 4000 }
        },
        {
          client_id: 'c-partial',
          document_type: 'CREDIT_NOTE',
          _sum: { total_amount: 1500, received_amount: 0, pending_amount: 0 }
        },
        // c-refund: 5000 invoice fully paid
        {
          client_id: 'c-refund',
          document_type: 'INVOICE',
          _sum: { total_amount: 5000, received_amount: 5000, pending_amount: 0 }
        },
        // c-legacy: 8000 invoice with legacy direct payment (already in received_amount; unallocated = 0)
        {
          client_id: 'c-legacy',
          document_type: 'INVOICE',
          _sum: { total_amount: 8000, received_amount: 8000, pending_amount: 0 }
        }
      ];

      const paymentRows = [
        { client_id: 'c-advance', total_refunded: 0, unallocated_payments: 7500 },
        { client_id: 'c-partial', total_refunded: 0, unallocated_payments: 1000 },
        // Paid 8000 total (5000 allocated, 3000 unallocated), refunded 2000 -> net advance 1000
        { client_id: 'c-refund', total_refunded: 2000, unallocated_payments: 3000 },
        { client_id: 'c-legacy', total_refunded: 0, unallocated_payments: 0 }
      ];

      const res = assembleClientSummaries(clients, saleGroups, paymentRows);
      const byId = Object.fromEntries(res.map((c) => [c.id, c]));

      expect(byId['c-advance']).toEqual({
        id: 'c-advance',
        name: 'Advance Only',
        total_work_value: 0,
        total_received: 7500,
        total_refunded: 0,
        total_pending: 0,
        advance_balance: 7500
      });

      // work = 10000 - 1500 = 8500; received = 6000 + 1000 = 7000; net = 4000 - 1500 - 1000 = 1500
      expect(byId['c-partial']).toEqual({
        id: 'c-partial',
        name: 'Partly Allocated + Credit Note',
        total_work_value: 8500,
        total_received: 7000,
        total_refunded: 0,
        total_pending: 1500,
        advance_balance: 0
      });

      // work = 5000; received = 5000 + 3000 - 2000 = 6000; net = 0 - 3000 + 2000 = -1000 -> advance 1000
      expect(byId['c-refund']).toEqual({
        id: 'c-refund',
        name: 'Refunded Advance',
        total_work_value: 5000,
        total_received: 6000,
        total_refunded: 2000,
        total_pending: 0,
        advance_balance: 1000
      });

      expect(byId['c-legacy']).toEqual({
        id: 'c-legacy',
        name: 'Legacy Paid Direct',
        total_work_value: 8000,
        total_received: 8000,
        total_refunded: 0,
        total_pending: 0,
        advance_balance: 0
      });

      expect(byId['c-empty']).toEqual({
        id: 'c-empty',
        name: 'No Records',
        total_work_value: 0,
        total_received: 0,
        total_refunded: 0,
        total_pending: 0,
        advance_balance: 0
      });
    });

    test('handles deleted-invoice freed payment (unallocated) and refunded excess', () => {
      const clients = [{ id: 'c1', name: 'Deleted Invoice + Refund' }];
      const saleGroups = [
        { client_id: 'c1', document_type: 'INVOICE', _sum: { total_amount: 4000, received_amount: 0, pending_amount: 4000 } }
      ];
      // Payment of 3000 whose allocated sale was deleted -> 3000 unallocated; refunded 3000
      const paymentRows = [
        { client_id: 'c1', total_refunded: 3000, unallocated_payments: 3000 }
      ];

      const [c1] = assembleClientSummaries(clients, saleGroups, paymentRows);
      expect(c1).toEqual({
        id: 'c1',
        name: 'Deleted Invoice + Refund',
        total_work_value: 4000,
        total_received: 0,
        total_refunded: 3000,
        total_pending: 4000,
        advance_balance: 0
      });
    });
  });

  describe('assembleVendorSummaries', () => {
    test('treats both DEBIT_NOTE and CREDIT_NOTE as notes and computes vendor totals accurately', () => {
      const vendors = [
        { id: 'v-notes', name: 'Notes Vendor' },
        { id: 'v-advance', name: 'Advance Vendor' },
        { id: 'v-empty', name: 'Empty Vendor' }
      ];

      const purchaseGroups = [
        {
          vendor_id: 'v-notes',
          document_type: 'INVOICE',
          _sum: { total_amount: 20000, paid_amount: 12000, pending_amount: 8000 }
        },
        {
          vendor_id: 'v-notes',
          document_type: 'DEBIT_NOTE',
          _sum: { total_amount: 2000, paid_amount: 0, pending_amount: 0 }
        },
        {
          vendor_id: 'v-notes',
          document_type: 'CREDIT_NOTE',
          _sum: { total_amount: 1000, paid_amount: 0, pending_amount: 0 }
        }
      ];

      const paymentRows = [
        { vendor_id: 'v-notes', total_refunded: 500, unallocated_payments: 1500 },
        { vendor_id: 'v-advance', total_refunded: 0, unallocated_payments: 4200 }
      ];

      const res = assembleVendorSummaries(vendors, purchaseGroups, paymentRows);
      const byId = Object.fromEntries(res.map((v) => [v.id, v]));

      // purchased = 20000 - 2000 - 1000 = 17000
      // paid = 12000 + 1500 - 500 = 13000
      // net = 8000 - 3000 - 1500 + 500 = 4000
      expect(byId['v-notes']).toEqual({
        id: 'v-notes',
        name: 'Notes Vendor',
        total_purchased_amount: 17000,
        total_paid_amount: 13000,
        total_refunded: 500,
        total_pending: 4000,
        advance_balance: 0
      });

      expect(byId['v-advance']).toEqual({
        id: 'v-advance',
        name: 'Advance Vendor',
        total_purchased_amount: 0,
        total_paid_amount: 4200,
        total_refunded: 0,
        total_pending: 0,
        advance_balance: 4200
      });

      expect(byId['v-empty']).toEqual({
        id: 'v-empty',
        name: 'Empty Vendor',
        total_purchased_amount: 0,
        total_paid_amount: 0,
        total_refunded: 0,
        total_pending: 0,
        advance_balance: 0
      });
    });
  });

  describe('company isolation and query shape', () => {
    test('getClientListWithSummaries scopes client, sale.groupBy, and parameterized payment SQL strictly to companyId', async () => {
      const db = {
        client: {
          findMany: jest.fn().mockResolvedValue([
            { id: 'c-a', company_id: 'company-a', name: 'Company A Client', is_active: true }
          ])
        },
        sale: {
          groupBy: jest.fn().mockResolvedValue([
            { client_id: 'c-a', document_type: 'INVOICE', _sum: { total_amount: 5000, received_amount: 2000, pending_amount: 3000 } }
          ])
        },
        $queryRaw: jest.fn().mockResolvedValue([
          { client_id: 'c-a', total_refunded: 0, unallocated_payments: 500 }
        ])
      };

      const rows = await getClientListWithSummaries(db, 'company-a');

      expect(db.client.findMany).toHaveBeenCalledWith({
        where: { company_id: 'company-a', is_active: true },
        orderBy: { created_at: 'desc' }
      });
      expect(db.sale.groupBy).toHaveBeenCalledWith({
        by: ['client_id', 'document_type'],
        where: {
          company_id: 'company-a',
          is_active: true,
          client: { is: { company_id: 'company-a', is_active: true } }
        },
        _sum: {
          total_amount: true,
          received_amount: true,
          pending_amount: true
        }
      });
      expect(db.$queryRaw).toHaveBeenCalledTimes(1);
      const sqlArg = db.$queryRaw.mock.calls[0][0];
      expect(sqlArg.values).toEqual(['company-a', 'company-a']);
      expect(sqlArg.strings.join('?')).toContain('c.company_id =');
      expect(sqlArg.strings.join('?')).toContain('s.is_active = true');
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({
        id: 'c-a',
        total_work_value: 5000,
        total_received: 2500,
        total_pending: 2500,
        advance_balance: 0
      });
    });

    test('getClientListWithSummaries short-circuits without running groupBy or SQL when company has no active clients', async () => {
      const db = {
        client: { findMany: jest.fn().mockResolvedValue([]) },
        sale: { groupBy: jest.fn() },
        $queryRaw: jest.fn()
      };

      const rows = await getClientListWithSummaries(db, 'company-empty');
      expect(rows).toEqual([]);
      expect(db.sale.groupBy).not.toHaveBeenCalled();
      expect(db.$queryRaw).not.toHaveBeenCalled();
    });

    test('getVendorListWithSummaries scopes vendor, purchase.groupBy, and parameterized payment SQL strictly to companyId', async () => {
      const db = {
        vendor: {
          findMany: jest.fn().mockResolvedValue([
            { id: 'v-b', company_id: 'company-b', name: 'Company B Vendor', is_active: true }
          ])
        },
        purchase: {
          groupBy: jest.fn().mockResolvedValue([
            { vendor_id: 'v-b', document_type: 'INVOICE', _sum: { total_amount: 9000, paid_amount: 3000, pending_amount: 6000 } }
          ])
        },
        $queryRaw: jest.fn().mockResolvedValue([
          { vendor_id: 'v-b', total_refunded: 1000, unallocated_payments: 0 }
        ])
      };

      const rows = await getVendorListWithSummaries(db, 'company-b');

      expect(db.vendor.findMany).toHaveBeenCalledWith({
        where: { company_id: 'company-b', is_active: true },
        orderBy: { created_at: 'desc' }
      });
      expect(db.purchase.groupBy).toHaveBeenCalledWith({
        by: ['vendor_id', 'document_type'],
        where: {
          company_id: 'company-b',
          is_active: true,
          vendor: { is: { company_id: 'company-b', is_active: true } }
        },
        _sum: {
          total_amount: true,
          paid_amount: true,
          pending_amount: true
        }
      });
      const sqlArg = db.$queryRaw.mock.calls[0][0];
      expect(sqlArg.values).toEqual(['company-b', 'company-b']);
      expect(sqlArg.strings.join('?')).toContain('v.company_id =');
      expect(sqlArg.strings.join('?')).toContain('pur.is_active = true');
      expect(rows[0]).toMatchObject({
        id: 'v-b',
        total_purchased_amount: 9000,
        total_paid_amount: 2000,
        total_refunded: 1000,
        total_pending: 7000,
        advance_balance: 0
      });
    });
  });
});
