-- CreateTable: EmployeeSalaryHistory
CREATE TABLE IF NOT EXISTS "EmployeeSalaryHistory" (
    "id" TEXT NOT NULL,
    "employee_id" TEXT NOT NULL,
    "salary_type" TEXT NOT NULL,
    "base_salary" DOUBLE PRECISION NOT NULL,
    "effective_date" TIMESTAMP(3) NOT NULL,
    "reason" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EmployeeSalaryHistory_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX IF NOT EXISTS "EmployeeSalaryHistory_employee_id_idx"
ON "EmployeeSalaryHistory"("employee_id");

CREATE UNIQUE INDEX IF NOT EXISTS "EmployeeSalaryHistory_employee_id_effective_date_key"
ON "EmployeeSalaryHistory"("employee_id", "effective_date");

-- AddForeignKey
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'EmployeeSalaryHistory_employee_id_fkey'
  ) THEN
    ALTER TABLE "EmployeeSalaryHistory"
    ADD CONSTRAINT "EmployeeSalaryHistory_employee_id_fkey"
    FOREIGN KEY ("employee_id") REFERENCES "Employee"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

-- Backfill an initial salary history row for every existing employee missing one
INSERT INTO "EmployeeSalaryHistory" ("id", "employee_id", "salary_type", "base_salary", "effective_date", "reason", "created_at")
SELECT
  gen_random_uuid()::text,
  e."id",
  COALESCE(NULLIF(TRIM(e."salary_type"), ''), 'MONTHLY'),
  COALESCE(e."base_salary", 0),
  date_trunc('day', COALESCE(e."joining_date", e."created_at") AT TIME ZONE 'UTC') AT TIME ZONE 'UTC',
  'Initial Salary',
  COALESCE(e."created_at", NOW())
FROM "Employee" e
WHERE NOT EXISTS (
  SELECT 1 FROM "EmployeeSalaryHistory" h WHERE h."employee_id" = e."id"
);
