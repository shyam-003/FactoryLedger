const {
  parsePositiveInteger,
  parseOptionalPagination,
  paginateArray
} = require('./pagination');

describe('pagination utils', () => {
  test('parsePositiveInteger accepts positive integer strings and safe positive integers only', () => {
    expect(parsePositiveInteger('1')).toBe(1);
    expect(parsePositiveInteger('30')).toBe(30);
    expect(parsePositiveInteger(50)).toBe(50);

    for (const invalid of ['0', '-1', '2.5', '3abc', '', '9007199254740992', 0, -5, 1.5, null, undefined, ['1']]) {
      expect(parsePositiveInteger(invalid)).toBeNull();
    }
  });

  test('parseOptionalPagination opts in only when page or pageSize is supplied and respects defaults/caps', () => {
    expect(parseOptionalPagination({})).toEqual({ pagination: null });
    expect(parseOptionalPagination({ page: '2' }, { defaultPageSize: 30 })).toEqual({
      pagination: { page: 2, pageSize: 30 }
    });
    expect(parseOptionalPagination({ pageSize: '500' }, { defaultPageSize: 30, maxPageSize: 200 })).toEqual({
      pagination: { page: 1, pageSize: 200 }
    });
    expect(parseOptionalPagination({ page: '0' })).toEqual({
      error: 'page and pageSize must be positive integers'
    });
    expect(parseOptionalPagination({ pageSize: '-10' })).toEqual({
      error: 'page and pageSize must be positive integers'
    });
  });

  test('paginateArray slices items accurately and clamps out-of-range pages', () => {
    const rows = Array.from({ length: 65 }, (_, i) => ({ id: i + 1 }));

    const p1 = paginateArray(rows, { page: 1, pageSize: 30 });
    expect(p1.items).toHaveLength(30);
    expect(p1.items[0].id).toBe(1);
    expect(p1.items[29].id).toBe(30);
    expect(p1.skip).toBe(0);
    expect(p1.pagination).toEqual({
      page: 1,
      pageSize: 30,
      totalCount: 65,
      totalPages: 3,
      hasPrevPage: false,
      hasNextPage: true
    });

    const p3 = paginateArray(rows, { page: 99, pageSize: 30 });
    expect(p3.items).toHaveLength(5);
    expect(p3.items[0].id).toBe(61);
    expect(p3.skip).toBe(60);
    expect(p3.pagination).toEqual({
      page: 3,
      pageSize: 30,
      totalCount: 65,
      totalPages: 3,
      hasPrevPage: true,
      hasNextPage: false
    });

    const empty = paginateArray([], { page: 4, pageSize: 30 });
    expect(empty.items).toEqual([]);
    expect(empty.pagination).toEqual({
      page: 1,
      pageSize: 30,
      totalCount: 0,
      totalPages: 1,
      hasPrevPage: false,
      hasNextPage: false
    });
  });
});
