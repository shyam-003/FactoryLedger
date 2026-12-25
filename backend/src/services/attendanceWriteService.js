const crypto = require('crypto');
const { formatDateOnlyYmd } = require('../utils/dateFilter');

const CHUNK_SIZE = 1000;

function serializeAttendance(row) {
  if (!row) return row;
  return {
    ...row,
    date: formatDateOnlyYmd(row.date)
  };
}

function normalizeOptionalNotes(notes) {
  if (notes === null || notes === undefined) return null;
  const trimmed = String(notes).trim();
  return trimmed === '' ? null : trimmed;
}

/**
 * Deduplicates incoming rows by (company_id, employee_id, dateYmd), keeping the last entry
 * so a single PostgreSQL INSERT ... ON CONFLICT DO UPDATE never affects the same row twice.
 */
function deduplicateBatchRows(rows = []) {
  const byKey = new Map();
  for (const row of rows) {
    const dateYmd = formatDateOnlyYmd(row.dateYmd || row.date);
    if (!dateYmd) continue;
    const key = `${row.companyId}::${row.employeeId}::${dateYmd}`;
    byKey.set(key, {
      ...row,
      dateYmd
    });
  }
  return Array.from(byKey.values());
}

/**
 * Atomic single-row insert-or-update using PostgreSQL ON CONFLICT (company_id, employee_id, date).
 * Preserves existing overtime_hours and notes on conflict unless explicitly provided.
 */
async function upsertAttendanceRow(
  db,
  {
    companyId,
    employeeId,
    dateYmd,
    status,
    overtimeHours = 0,
    hasExplicitOvertime = false,
    notes = null,
    hasExplicitNotes = false
  }
) {
  const id = crypto.randomUUID();
  const normalizedDate = formatDateOnlyYmd(dateYmd);
  const insertOvertime = Number.isFinite(Number(overtimeHours)) ? Number(overtimeHours) : 0;
  const insertNotes = hasExplicitNotes ? normalizeOptionalNotes(notes) : null;

  const rows = await db.$queryRawUnsafe(
    `INSERT INTO "Attendance" (
       id, company_id, employee_id, date, status, overtime_hours, notes, created_at
     )
     VALUES ($1, $2, $3, $4::date, $5, $6::double precision, $7, CURRENT_TIMESTAMP)
     ON CONFLICT ("company_id", "employee_id", "date")
     DO UPDATE SET
       status = EXCLUDED.status,
       overtime_hours = CASE WHEN $8::boolean THEN EXCLUDED.overtime_hours ELSE "Attendance".overtime_hours END,
       notes = CASE WHEN $9::boolean THEN EXCLUDED.notes ELSE "Attendance".notes END
     RETURNING id, company_id, employee_id, date, status, overtime_hours, notes, created_at`,
    id,
    companyId,
    employeeId,
    normalizedDate,
    status,
    insertOvertime,
    insertNotes,
    Boolean(hasExplicitOvertime),
    Boolean(hasExplicitNotes)
  );

  return serializeAttendance(rows[0] || null);
}

/**
 * Atomic batch insert-or-update using PostgreSQL UNNEST + ON CONFLICT DO UPDATE.
 * Groups rows by (hasExplicitOvertime, hasExplicitNotes) so each bucket updates only
 * explicitly provided optional columns and preserves existing notes/overtime otherwise.
 */
async function upsertAttendanceBatch(db, rawRows = []) {
  const deduped = deduplicateBatchRows(rawRows);
  if (deduped.length === 0) return [];

  const buckets = new Map();
  for (const row of deduped) {
    const updateOt = Boolean(row.hasExplicitOvertime);
    const updateNotes = Boolean(row.hasExplicitNotes);
    const bucketKey = `${updateOt ? '1' : '0'}:${updateNotes ? '1' : '0'}`;
    if (!buckets.has(bucketKey)) {
      buckets.set(bucketKey, { updateOt, updateNotes, rows: [] });
    }
    buckets.get(bucketKey).rows.push(row);
  }

  const saved = [];
  for (const bucket of buckets.values()) {
    const setClauses = ['status = EXCLUDED.status'];
    if (bucket.updateOt) setClauses.push('overtime_hours = EXCLUDED.overtime_hours');
    if (bucket.updateNotes) setClauses.push('notes = EXCLUDED.notes');

    for (let i = 0; i < bucket.rows.length; i += CHUNK_SIZE) {
      const chunk = bucket.rows.slice(i, i + CHUNK_SIZE);
      const ids = chunk.map(() => crypto.randomUUID());
      const companyIds = chunk.map((r) => r.companyId);
      const employeeIds = chunk.map((r) => r.employeeId);
      const dates = chunk.map((r) => r.dateYmd);
      const statuses = chunk.map((r) => r.status);
      const overtimes = chunk.map((r) => (Number.isFinite(Number(r.overtimeHours)) ? Number(r.overtimeHours) : 0));
      const notesList = chunk.map((r) => (bucket.updateNotes ? normalizeOptionalNotes(r.notes) : null));

      const returned = await db.$queryRawUnsafe(
        `INSERT INTO "Attendance" (
           id, company_id, employee_id, date, status, overtime_hours, notes, created_at
         )
         SELECT
           u.id,
           u.company_id,
           u.employee_id,
           u.date,
           u.status,
           u.overtime_hours,
           u.notes,
           CURRENT_TIMESTAMP
         FROM UNNEST(
           $1::text[],
           $2::text[],
           $3::text[],
           $4::date[],
           $5::text[],
           $6::double precision[],
           $7::text[]
         ) AS u(id, company_id, employee_id, date, status, overtime_hours, notes)
         ON CONFLICT ("company_id", "employee_id", "date")
         DO UPDATE SET ${setClauses.join(', ')}
         RETURNING id, company_id, employee_id, date, status, overtime_hours, notes, created_at`,
        ids,
        companyIds,
        employeeIds,
        dates,
        statuses,
        overtimes,
        notesList
      );

      for (const r of returned) {
        saved.push(serializeAttendance(r));
      }
    }
  }

  return saved;
}

/**
 * Atomic batch insert with Skip Existing semantics: ON CONFLICT DO NOTHING.
 * Returns the exact number of newly created rows.
 */
async function insertAttendanceSkipExisting(db, rawRows = []) {
  const deduped = deduplicateBatchRows(rawRows);
  if (deduped.length === 0) return 0;

  let insertedCount = 0;
  for (let i = 0; i < deduped.length; i += CHUNK_SIZE) {
    const chunk = deduped.slice(i, i + CHUNK_SIZE);
    const ids = chunk.map(() => crypto.randomUUID());
    const companyIds = chunk.map((r) => r.companyId);
    const employeeIds = chunk.map((r) => r.employeeId);
    const dates = chunk.map((r) => r.dateYmd);
    const statuses = chunk.map((r) => r.status);
    const overtimes = chunk.map((r) => (Number.isFinite(Number(r.overtimeHours)) ? Number(r.overtimeHours) : 0));
    const notesList = chunk.map((r) => normalizeOptionalNotes(r.notes));

    const count = await db.$executeRawUnsafe(
      `INSERT INTO "Attendance" (
         id, company_id, employee_id, date, status, overtime_hours, notes, created_at
       )
       SELECT
         u.id,
         u.company_id,
         u.employee_id,
         u.date,
         u.status,
         u.overtime_hours,
         u.notes,
         CURRENT_TIMESTAMP
       FROM UNNEST(
         $1::text[],
         $2::text[],
         $3::text[],
         $4::date[],
         $5::text[],
         $6::double precision[],
         $7::text[]
       ) AS u(id, company_id, employee_id, date, status, overtime_hours, notes)
       ON CONFLICT ("company_id", "employee_id", "date") DO NOTHING`,
      ids,
      companyIds,
      employeeIds,
      dates,
      statuses,
      overtimes,
      notesList
    );

    insertedCount += Number(count || 0);
  }

  return insertedCount;
}

/**
 * Atomic delete of specific (employee_id, date) pairs within a company (used by CLEAR in bulk-range).
 */
async function deleteAttendanceTargets(db, companyId, targets = []) {
  if (!targets.length) return 0;

  let deletedCount = 0;
  for (let i = 0; i < targets.length; i += CHUNK_SIZE) {
    const chunk = targets.slice(i, i + CHUNK_SIZE);
    const employeeIds = chunk.map((t) => t.employee_id);
    const dates = chunk.map((t) => formatDateOnlyYmd(t.date));

    const count = await db.$executeRawUnsafe(
      `DELETE FROM "Attendance" a
       USING UNNEST($2::text[], $3::date[]) AS t(employee_id, date)
       WHERE a.company_id = $1
         AND a.employee_id = t.employee_id
         AND a.date = t.date`,
      companyId,
      employeeIds,
      dates
    );

    deletedCount += Number(count || 0);
  }

  return deletedCount;
}

module.exports = {
  serializeAttendance,
  normalizeOptionalNotes,
  deduplicateBatchRows,
  upsertAttendanceRow,
  upsertAttendanceBatch,
  insertAttendanceSkipExisting,
  deleteAttendanceTargets
};
