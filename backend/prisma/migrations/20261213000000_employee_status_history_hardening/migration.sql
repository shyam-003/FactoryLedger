-- 1. Normalize existing EmployeeStatusHistory.effectiveDate values to UTC midnight
UPDATE "EmployeeStatusHistory"
SET "effectiveDate" = date_trunc('day', "effectiveDate" AT TIME ZONE 'UTC') AT TIME ZONE 'UTC';

-- 2. Deduplicate any same-day status events per employee (keep the newest created_at, then highest id)
DELETE FROM "EmployeeStatusHistory" a
USING "EmployeeStatusHistory" b
WHERE a."employee_id" = b."employee_id"
  AND a."effectiveDate" = b."effectiveDate"
  AND (
    a."created_at" < b."created_at"
    OR (a."created_at" = b."created_at" AND a."id" < b."id")
  );

-- 3. Backfill an initial ACTIVE ("Joined Company") row for any employee missing status history
INSERT INTO "EmployeeStatusHistory" ("id", "employee_id", "status", "effectiveDate", "reason", "created_at")
SELECT
  gen_random_uuid()::text,
  e."id",
  'ACTIVE',
  date_trunc('day', COALESCE(e."joining_date", e."created_at") AT TIME ZONE 'UTC') AT TIME ZONE 'UTC',
  'Joined Company',
  COALESCE(e."created_at", NOW())
FROM "Employee" e
WHERE NOT EXISTS (
  SELECT 1 FROM "EmployeeStatusHistory" h WHERE h."employee_id" = e."id"
);

-- 4. Enforce one status event per employee per calendar day (also serves as composite index)
CREATE UNIQUE INDEX IF NOT EXISTS "EmployeeStatusHistory_employee_id_effectiveDate_key"
ON "EmployeeStatusHistory"("employee_id", "effectiveDate");
