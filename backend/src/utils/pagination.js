function parsePositiveInteger(value) {
  if (typeof value === 'number') {
    return Number.isSafeInteger(value) && value > 0 ? value : null;
  }
  if (typeof value !== 'string' || !/^\d+$/.test(value)) return null;
  const number = Number(value);
  return Number.isSafeInteger(number) && number > 0 ? number : null;
}

/**
 * Parses opt-in pagination query parameters (`page`, `pageSize`).
 * Returns `{ pagination: null }` when neither parameter is provided so legacy
 * full-list and print/export callers continue receiving unpaginated responses.
 */
function parseOptionalPagination(
  { page, pageSize } = {},
  { defaultPageSize = 50, maxPageSize = 200 } = {}
) {
  if (page === undefined && pageSize === undefined) {
    return { pagination: null };
  }

  const requestedPage = parsePositiveInteger(page ?? '1');
  const requestedPageSize = parsePositiveInteger(pageSize ?? String(defaultPageSize));
  if (requestedPage === null || requestedPageSize === null) {
    return { error: 'page and pageSize must be positive integers' };
  }

  return {
    pagination: {
      page: requestedPage,
      pageSize: Math.min(requestedPageSize, maxPageSize)
    }
  };
}

/**
 * Slices an ordered array for a requested page, clamping out-of-range page numbers
 * to `[1, totalPages]` and returning standard pagination metadata.
 */
function paginateArray(items = [], { page = 1, pageSize = 50 } = {}) {
  const totalCount = items.length;
  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
  const effectivePage = Math.min(Math.max(1, page), totalPages);
  const skip = (effectivePage - 1) * pageSize;
  const pageItems = totalCount === 0 ? [] : items.slice(skip, skip + pageSize);

  return {
    items: pageItems,
    skip,
    pagination: {
      page: effectivePage,
      pageSize,
      totalCount,
      totalPages,
      hasPrevPage: effectivePage > 1,
      hasNextPage: effectivePage < totalPages
    }
  };
}

module.exports = {
  parsePositiveInteger,
  parseOptionalPagination,
  paginateArray
};
