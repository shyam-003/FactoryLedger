-- Normalize Attendance.date to PostgreSQL DATE (preserving the exact UTC calendar date used by payroll),
-- merge exact-copy duplicates, fail safely if conflicting duplicates exist for review,
-- and enforce UNIQUE (company_id, employee_id, date).

-- 1. Merge exact-copy duplicate attendance rows (same company, employee, payroll calendar day,
--    status, overtime_hours, and trimmed notes), keeping the earliest record.
DELETE FROM "Attendance"
WHERE id IN (
  SELECT id
  FROM (
    SELECT
      id,
      ROW_NUMBER() OVER (
        PARTITION BY
          company_id,
          employee_id,
          ("date"::date),
          status,
          COALESCE(overtime_hours, 0),
          COALESCE(BTRIM(notes), '')
        ORDER BY created_at ASC, id ASC
      ) AS rn
    FROM "Attendance"
  ) ranked
  WHERE ranked.rn > 1
);

-- 2. Flag any remaining conflicting duplicates (different status, overtime_hours, or notes on the same day)
--    for manual review instead of silently discarding data.
DO $$
DECLARE
  conflict_count INTEGER;
  conflict_sample TEXT;
BEGIN
  SELECT COUNT(*)
  INTO conflict_count
  FROM (
    SELECT company_id, employee_id, ("date"::date) AS day_key
    FROM "Attendance"
    GROUP BY company_id, employee_id, ("date"::date)
    HAVING COUNT(*) > 1
  ) conflicts;

  IF conflict_count > 0 THEN
    SELECT STRING_AGG(
      format('(company=%s, employee=%s, date=%s, rows=%s)', company_id, employee_id, day_key, cnt),
      ', '
    )
    INTO conflict_sample
    FROM (
      SELECT company_id, employee_id, ("date"::date) AS day_key, COUNT(*) AS cnt
      FROM "Attendance"
      GROUP BY company_id, employee_id, ("date"::date)
      HAVING COUNT(*) > 1
      ORDER BY day_key DESC
      LIMIT 10
    ) sample;

    RAISE EXCEPTION
      'Cannot add unique attendance constraint: found % conflicting duplicate employee-day group(s) with differing status, overtime_hours, or notes. Review and resolve before migrating: %',
      conflict_count,
      conflict_sample;
  END IF;
END $$;

-- 3. Convert Attendance.date to PostgreSQL DATE preserving the exact calendar day used by payroll.
ALTER TABLE "Attendance"
  ALTER COLUMN "date" TYPE DATE USING ("date"::date);

-- 4. Enforce one attendance record per employee per day per company.
CREATE UNIQUE INDEX "Attendance_company_id_employee_id_date_key"
  ON "Attendance"("company_id", "employee_id", "date");
