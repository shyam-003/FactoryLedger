const {
  DEFAULT_PARTY_PAGE_SIZE,
  getPartyCounts,
  filterAndSortParties,
  buildPaginatedPartyResponse
} = require('./partyListService');

describe('partyListService', () => {
  test('defaults party page size to 30', () => {
    expect(DEFAULT_PARTY_PAGE_SIZE).toBe(30);
  });

  test('paginates 65 clients as 30, 30, and 5 while preserving global counts and filtered totals', () => {
    const clients = Array.from({ length: 65 }, (_, i) => ({
      id: `c-${i + 1}`,
      name: `Client ${String(i + 1).padStart(2, '0')}`,
      company_name: i % 2 === 0 ? 'Alpha Industries' : 'Beta Works',
      gst_number: `27AAAAA${String(1000 + i)}A1Z5`,
      phone: `980000${String(i).padStart(4, '0')}`,
      total_work_value: 1000,
      total_received: i < 40 ? 400 : 1000,
      total_pending: i < 40 ? 600 : 0,
      advance_balance: i >= 60 ? 250 : 0
    }));

    const page1 = buildPaginatedPartyResponse(clients, {
      listKey: 'clients',
      workField: 'total_work_value',
      workTotalKey: 'work',
      paidField: 'total_received',
      pagination: { page: 1, pageSize: DEFAULT_PARTY_PAGE_SIZE }
    });

    expect(page1.clients).toHaveLength(30);
    expect(page1.counts).toEqual({ all: 65, pending: 40, advance: 5, settled: 20 });
    expect(page1.totals).toEqual({ work: 65000, paid: 41000, pending: 24000, advance: 1250 });
    expect(page1.pagination).toEqual({
      page: 1,
      pageSize: 30,
      totalCount: 65,
      totalPages: 3,
      hasPrevPage: false,
      hasNextPage: true
    });

    const page3 = buildPaginatedPartyResponse(clients, {
      listKey: 'clients',
      workField: 'total_work_value',
      workTotalKey: 'work',
      paidField: 'total_received',
      pagination: { page: 3, pageSize: DEFAULT_PARTY_PAGE_SIZE }
    });
    expect(page3.clients).toHaveLength(5);
    expect(page3.pagination.hasPrevPage).toBe(true);
    expect(page3.pagination.hasNextPage).toBe(false);
  });

  test('applies balanceFilter, search, and sortBy across all vendors before paginating and supports all=true for print/export', () => {
    const vendors = [
      { id: 'v1', name: 'Zebra Steel', company_name: 'Zebra Co', gst_number: '27ZEBRA', phone: '111', total_purchased_amount: 5000, total_paid_amount: 1000, total_pending: 4000, advance_balance: 0 },
      { id: 'v2', name: 'Apex Alloys', company_name: 'Apex Co', gst_number: '27APEX', phone: '222', total_purchased_amount: 8000, total_paid_amount: 2000, total_pending: 6000, advance_balance: 0 },
      { id: 'v3', name: 'Settled Supplier', company_name: 'Apex Steel', gst_number: '27SETT', phone: '333', total_purchased_amount: 3000, total_paid_amount: 3000, total_pending: 0, advance_balance: 0 }
    ];

    expect(getPartyCounts(vendors)).toEqual({ all: 3, pending: 2, advance: 0, settled: 1 });
    expect(filterAndSortParties(vendors, { balanceFilter: 'pending', sortBy: 'name_asc' }).map((v) => v.id)).toEqual([
      'v2',
      'v1'
    ]);

    const filteredPage = buildPaginatedPartyResponse(vendors, {
      listKey: 'vendors',
      workField: 'total_purchased_amount',
      workTotalKey: 'purchased',
      paidField: 'total_paid_amount',
      balanceFilter: 'pending',
      sortBy: 'pending_desc',
      pagination: { page: 1, pageSize: 1 }
    });

    expect(filteredPage.vendors.map((v) => v.id)).toEqual(['v2']);
    expect(filteredPage.counts).toEqual({ all: 3, pending: 2, advance: 0, settled: 1 });
    expect(filteredPage.totals).toEqual({ purchased: 13000, paid: 3000, pending: 10000, advance: 0 });
    expect(filteredPage.pagination).toEqual({
      page: 1,
      pageSize: 1,
      totalCount: 2,
      totalPages: 2,
      hasPrevPage: false,
      hasNextPage: true
    });

    const exportAll = buildPaginatedPartyResponse(vendors, {
      listKey: 'vendors',
      workField: 'total_purchased_amount',
      workTotalKey: 'purchased',
      paidField: 'total_paid_amount',
      search: 'apex',
      all: true
    });
    expect(exportAll.vendors.map((v) => v.id)).toEqual(['v2', 'v3']);
    expect(exportAll.pagination.totalPages).toBe(1);
    expect(exportAll.pagination.totalCount).toBe(2);
  });
});
