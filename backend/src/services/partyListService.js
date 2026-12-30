const { round2 } = require('../utils/amount');
const { paginateArray } = require('../utils/pagination');

const DEFAULT_PARTY_PAGE_SIZE = 30;

function matchesBalanceFilter(party, balanceFilter = 'all') {
  const pending = Number(party?.total_pending || 0);
  const advance = Number(party?.advance_balance || 0);

  if (balanceFilter === 'pending') return pending > 0.001;
  if (balanceFilter === 'advance') return advance > 0.001;
  if (balanceFilter === 'settled') return pending <= 0.001 && advance <= 0.001;
  return true;
}

function getPartyCounts(parties = []) {
  let pending = 0;
  let advance = 0;
  let settled = 0;

  for (const party of parties) {
    if (matchesBalanceFilter(party, 'pending')) pending++;
    if (matchesBalanceFilter(party, 'advance')) advance++;
    if (matchesBalanceFilter(party, 'settled')) settled++;
  }

  return {
    all: parties.length,
    pending,
    advance,
    settled
  };
}

function filterAndSortParties(
  parties = [],
  { search = '', balanceFilter = 'all', sortBy = 'default' } = {}
) {
  const q = typeof search === 'string' ? search.trim().toLowerCase() : '';
  const normalizedFilter = typeof balanceFilter === 'string' ? balanceFilter.trim().toLowerCase() : 'all';
  const normalizedSort = typeof sortBy === 'string' ? sortBy.trim().toLowerCase() : 'default';

  const filtered = parties.filter((party) => {
    if (!matchesBalanceFilter(party, normalizedFilter)) return false;
    if (!q) return true;
    return (
      (party.name && party.name.toLowerCase().includes(q)) ||
      (party.company_name && party.company_name.toLowerCase().includes(q)) ||
      (party.gst_number && party.gst_number.toLowerCase().includes(q)) ||
      (party.phone && String(party.phone).toLowerCase().includes(q))
    );
  });

  if (normalizedSort === 'pending_desc') {
    return [...filtered].sort((a, b) => (b.total_pending || 0) - (a.total_pending || 0));
  }
  if (normalizedSort === 'name_asc') {
    return [...filtered].sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')));
  }
  return filtered;
}

function buildPaginatedPartyResponse(
  allParties = [],
  {
    listKey,
    workField,
    workTotalKey,
    paidField,
    search = '',
    balanceFilter = 'all',
    sortBy = 'default',
    pagination = null,
    all = false
  }
) {
  const counts = getPartyCounts(allParties);
  const filtered = filterAndSortParties(allParties, { search, balanceFilter, sortBy });

  let totalWork = 0;
  let totalPaid = 0;
  let totalPending = 0;
  let totalAdvance = 0;

  for (const party of filtered) {
    totalWork = round2(totalWork + Number(party[workField] || 0));
    totalPaid = round2(totalPaid + Number(party[paidField] || 0));
    totalPending = round2(totalPending + Number(party.total_pending || 0));
    totalAdvance = round2(totalAdvance + Number(party.advance_balance || 0));
  }

  const totals = {
    [workTotalKey]: totalWork,
    paid: totalPaid,
    pending: totalPending,
    advance: totalAdvance
  };

  if (all || !pagination) {
    const totalCount = filtered.length;
    return {
      [listKey]: filtered,
      counts,
      totals,
      pagination: {
        page: 1,
        pageSize: Math.max(totalCount, 1),
        totalCount,
        totalPages: 1,
        hasPrevPage: false,
        hasNextPage: false
      }
    };
  }

  const { items, pagination: pageMeta } = paginateArray(filtered, pagination);

  return {
    [listKey]: items,
    counts,
    totals,
    pagination: pageMeta
  };
}

module.exports = {
  DEFAULT_PARTY_PAGE_SIZE,
  matchesBalanceFilter,
  getPartyCounts,
  filterAndSortParties,
  buildPaginatedPartyResponse
};
