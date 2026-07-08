const buildDateRange = (filterType, start, end) => {
  let startDate = null;
  let endDate = null;
  const now = new Date();

  // If start is one of the quick filter words
  const quickFilters = ['all', 'today', 'week', 'month', 'quarter', 'year'];
  if (quickFilters.includes(start)) {
    filterType = start;
  } else if (start && end) {
    filterType = 'custom';
  } else if (!filterType) {
    filterType = 'all';
  }

  if (filterType === 'today') {
    startDate = new Date();
    startDate.setHours(0, 0, 0, 0);
    endDate = new Date();
    endDate.setHours(23, 59, 59, 999);
  } else if (filterType === 'week') {
    const day = now.getDay();
    const diff = now.getDate() - day + (day === 0 ? -6 : 1); // adjust when day is sunday
    startDate = new Date();
    startDate.setDate(diff);
    startDate.setHours(0, 0, 0, 0);
    endDate = new Date();
    endDate.setHours(23, 59, 59, 999);
  } else if (filterType === 'month') {
    startDate = new Date(now.getFullYear(), now.getMonth(), 1);
    endDate = new Date(now.getFullYear(), now.getMonth() + 1, 0);
    endDate.setHours(23, 59, 59, 999);
  } else if (filterType === 'quarter') {
    const quarter = Math.floor(now.getMonth() / 3);
    startDate = new Date(now.getFullYear(), quarter * 3, 1);
    endDate = new Date(now.getFullYear(), quarter * 3 + 3, 0);
    endDate.setHours(23, 59, 59, 999);
  } else if (filterType === 'year') {
    startDate = new Date(now.getFullYear(), 0, 1);
    endDate = new Date(now.getFullYear(), 11, 31);
    endDate.setHours(23, 59, 59, 999);
  } else if (filterType === 'custom') {
    if (start) {
      if (typeof start === 'string' && start.includes('-')) {
        const [year, month, day] = start.split('-').map(Number);
        startDate = new Date(year, month - 1, day, 0, 0, 0, 0);
      } else {
        startDate = new Date(start);
        startDate.setHours(0, 0, 0, 0);
      }
    }
    if (end) {
      if (typeof end === 'string' && end.includes('-')) {
        const [year, month, day] = end.split('-').map(Number);
        endDate = new Date(year, month - 1, day, 23, 59, 59, 999);
      } else {
        endDate = new Date(end);
        endDate.setHours(23, 59, 59, 999);
      }
    }
  }

  return { startDate, endDate };
};

const applyDateFilter = (query, startDate, endDate, field = 'date') => {
  if (startDate || endDate) {
    query.where = query.where || {};
    query.where[field] = {};
    if (startDate) query.where[field].gte = startDate;
    if (endDate) query.where[field].lte = endDate;
  }
  return query;
};

module.exports = {
  buildDateRange,
  applyDateFilter
};
