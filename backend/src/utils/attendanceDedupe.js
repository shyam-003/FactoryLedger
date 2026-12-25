const { toUtcDateOnly } = require('./employeeStatus');

function normalizeNotes(notes) {
  return String(notes ?? '').trim();
}

function normalizeOvertime(hours) {
  const num = Number(hours ?? 0);
  if (!Number.isFinite(num)) return 0;
  return Math.round(num * 100) / 100;
}

function getRowSignature(row) {
  return `${String(row.status || '').trim().toUpperCase()}|${normalizeOvertime(row.overtime_hours)}|${normalizeNotes(row.notes)}`;
}

/**
 * Classifies duplicate attendance rows sharing the same (company_id, employee_id, payrollDayKey)
 * into:
 * - exactCopyIdsToDelete: duplicate IDs that are exact copies of an earlier kept row
 * - conflicts: groups where rows on the same employee-day have differing status, overtime_hours, or notes
 *
 * Uses toUtcDateOnly so the calendar day matches payrollService.js exactly.
 */
function classifyAttendanceDuplicates(rows = []) {
  const groups = new Map();

  for (const row of rows) {
    const norm = toUtcDateOnly(row.date);
    if (!norm) continue;
    const key = `${row.company_id}::${row.employee_id}::${norm.dayKey}`;
    if (!groups.has(key)) {
      groups.set(key, {
        company_id: row.company_id,
        employee_id: row.employee_id,
        dayKey: norm.dayKey,
        rows: []
      });
    }
    groups.get(key).rows.push(row);
  }

  const exactCopyIdsToDelete = [];
  const conflicts = [];

  for (const group of groups.values()) {
    if (group.rows.length <= 1) continue;

    // Deterministic order: earliest created_at, then id
    const sorted = [...group.rows].sort((a, b) => {
      const tA = a.created_at ? new Date(a.created_at).getTime() : 0;
      const tB = b.created_at ? new Date(b.created_at).getTime() : 0;
      if (tA !== tB) return tA - tB;
      return String(a.id || '').localeCompare(String(b.id || ''));
    });

    const seenBySig = new Map();
    const uniqueVariants = [];

    for (const row of sorted) {
      const sig = getRowSignature(row);
      if (seenBySig.has(sig)) {
        exactCopyIdsToDelete.push(row.id);
      } else {
        seenBySig.set(sig, row);
        uniqueVariants.push(row);
      }
    }

    if (uniqueVariants.length > 1) {
      const distinctStatuses = new Set(uniqueVariants.map((r) => String(r.status || '').trim().toUpperCase()));
      const distinctOvertime = new Set(uniqueVariants.map((r) => normalizeOvertime(r.overtime_hours)));
      const distinctNotes = new Set(uniqueVariants.map((r) => normalizeNotes(r.notes)));
      const conflictFields = [];
      if (distinctStatuses.size > 1) conflictFields.push('status');
      if (distinctOvertime.size > 1) conflictFields.push('overtime_hours');
      if (distinctNotes.size > 1) conflictFields.push('notes');

      conflicts.push({
        company_id: group.company_id,
        employee_id: group.employee_id,
        dayKey: group.dayKey,
        conflictFields,
        rows: uniqueVariants
      });
    }
  }

  return {
    exactCopyIdsToDelete,
    conflicts
  };
}

module.exports = {
  classifyAttendanceDuplicates,
  getRowSignature
};
