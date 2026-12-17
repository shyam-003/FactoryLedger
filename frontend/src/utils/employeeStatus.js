/**
 * Shared timezone-safe employee status & timeline helpers.
 * DB dates (effectiveDate, joining_date, attendance.date) are stored at UTC midnight,
 * so we compare pure 'YYYY-MM-DD' day keys everywhere to avoid local-timezone off-by-one bugs.
 */

export function toUtcDayKey(dateInput) {
  if (!dateInput) return null;
  if (typeof dateInput === 'string') {
    const trimmed = dateInput.trim();
    if (/^\d{4}-\d{2}-\d{2}/.test(trimmed)) {
      return trimmed.slice(0, 10);
    }
  }
  const d = dateInput instanceof Date ? dateInput : new Date(dateInput);
  if (Number.isNaN(d.getTime())) return null;
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
}

export function toLocalDayKey(dateObj) {
  if (!dateObj) return null;
  if (typeof dateObj === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(dateObj.trim())) {
    return dateObj.trim();
  }
  const d = dateObj instanceof Date ? dateObj : new Date(dateObj);
  if (Number.isNaN(d.getTime())) return null;
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function dayKeyToLocalDate(dayKey) {
  if (!dayKey) return null;
  const [y, m, d] = dayKey.split('-').map(Number);
  return new Date(y, m - 1, d);
}

export function getEffectiveStatusAtDate(statusHistory, targetDateOrKey) {
  if (!Array.isArray(statusHistory) || statusHistory.length === 0) return 'ACTIVE';
  const targetKey = typeof targetDateOrKey === 'string'
    ? toUtcDayKey(targetDateOrKey)
    : toLocalDayKey(targetDateOrKey || new Date());
  if (!targetKey) return 'ACTIVE';

  const valid = [];
  for (const h of statusHistory) {
    const eventKey = toUtcDayKey(h.effectiveDate);
    if (!eventKey) continue;
    if (eventKey <= targetKey) {
      valid.push({
        status: h.status,
        dayKey: eventKey,
        createdAt: h.created_at ? new Date(h.created_at).getTime() : 0
      });
    }
  }

  if (valid.length === 0) return 'ACTIVE';

  valid.sort((a, b) => {
    if (a.dayKey !== b.dayKey) return b.dayKey.localeCompare(a.dayKey);
    return b.createdAt - a.createdAt;
  });

  return valid[0].status;
}

export function isEmployeeVisibleInMonth(emp, monthDate) {
  const year = monthDate.getFullYear();
  const month = monthDate.getMonth();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const monthPrefix = `${year}-${String(month + 1).padStart(2, '0')}-`;
  const monthEndKey = `${monthPrefix}${String(daysInMonth).padStart(2, '0')}`;
  const joinKey = emp.joining_date ? toUtcDayKey(emp.joining_date) : null;

  // Do not show employee in any month strictly before their joining month
  if (joinKey && joinKey > monthEndKey) {
    return false;
  }

  const history = emp.status_history || [];

  const terminatedInThisMonth = history.some((h) => {
    if ((h.status || '').toUpperCase() !== 'TERMINATED') return false;
    const key = toUtcDayKey(h.effectiveDate);
    return Boolean(key && key.startsWith(monthPrefix));
  });
  if (terminatedInThisMonth) return true;

  for (let d = 1; d <= daysInMonth; d++) {
    const dayKey = `${monthPrefix}${String(d).padStart(2, '0')}`;
    if (joinKey && dayKey < joinKey) continue;
    if (getEffectiveStatusAtDate(history, dayKey) !== 'TERMINATED') {
      return true;
    }
  }
  return false;
}

function diffDaysInclusive(startKey, endKey) {
  const start = dayKeyToLocalDate(startKey);
  const end = dayKeyToLocalDate(endKey);
  if (!start || !end) return 0;
  const ms = end.getTime() - start.getTime();
  return Math.max(0, Math.round(ms / (1000 * 60 * 60 * 24)));
}

/**
 * Enriches status_history events with human-friendly labels ("Joined Company",
 * "Went on Leave", "Rejoined", "Terminated") and stint duration for closed ranges.
 * Input can be in any order; output is returned newest-first (DESC) for timeline display.
 */
export function buildTimelineDisplayEvents(statusHistory) {
  if (!Array.isArray(statusHistory) || statusHistory.length === 0) return [];

  const asc = [...statusHistory]
    .map(ev => ({
      ...ev,
      dayKey: toUtcDayKey(ev.effectiveDate)
    }))
    .filter(ev => Boolean(ev.dayKey))
    .sort((a, b) => {
      if (a.dayKey !== b.dayKey) return a.dayKey.localeCompare(b.dayKey);
      return new Date(a.created_at || 0) - new Date(b.created_at || 0);
    });

  const enrichedAsc = asc.map((ev, idx) => {
    const prev = idx > 0 ? asc[idx - 1] : null;
    const next = idx < asc.length - 1 ? asc[idx + 1] : null;
    const isInitial = idx === 0;

    let actionLabel = 'Status Updated';
    if (isInitial && ev.status === 'ACTIVE') {
      actionLabel = 'Joined Company';
    } else if (ev.status === 'ACTIVE' && prev?.status === 'ON_LEAVE') {
      actionLabel = 'Returned from Leave';
    } else if (ev.status === 'ACTIVE' && prev?.status === 'TERMINATED') {
      actionLabel = 'Rejoined Company';
    } else if (ev.status === 'ACTIVE') {
      actionLabel = 'Marked Active';
    } else if (ev.status === 'ON_LEAVE') {
      actionLabel = 'Went on Leave';
    } else if (ev.status === 'TERMINATED') {
      actionLabel = 'Terminated';
    }

    let durationDays = null;
    let endDayKey = null;
    if (next && (ev.status === 'ON_LEAVE' || ev.status === 'ACTIVE')) {
      durationDays = diffDaysInclusive(ev.dayKey, next.dayKey);
      const endDate = dayKeyToLocalDate(next.dayKey);
      if (endDate) {
        endDate.setDate(endDate.getDate() - 1);
        endDayKey = toLocalDayKey(endDate);
      }
    }

    return {
      ...ev,
      isInitial,
      actionLabel,
      durationDays,
      endDayKey
    };
  });

  return enrichedAsc.reverse();
}

export function getSuggestedNextStatus(currentStatus) {
  const s = (currentStatus || 'ACTIVE').toUpperCase();
  if (s === 'ACTIVE') return 'ON_LEAVE';
  return 'ACTIVE';
}
