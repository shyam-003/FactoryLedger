-- Standalone Employee Accounts (Khata / Passbook) tables, isolated from company ledger/payroll
CREATE TABLE IF NOT EXISTS "EmployeeAccount" (
  "id" TEXT NOT NULL,
  "company_id" TEXT NOT NULL,
  "employee_id" TEXT,
  "name" TEXT NOT NULL,
  "phone" TEXT,
  "status" TEXT NOT NULL DEFAULT 'ACTIVE',
  "opening_balance" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "notes" TEXT,
  "is_active" BOOLEAN NOT NULL DEFAULT true,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "EmployeeAccount_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "EmployeeAccountEntry" (
  "id" TEXT NOT NULL,
  "company_id" TEXT NOT NULL,
  "account_id" TEXT NOT NULL,
  "date" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "entry_type" TEXT NOT NULL,
  "mode" TEXT,
  "description" TEXT NOT NULL,
  "project" TEXT,
  "amount" DOUBLE PRECISION NOT NULL,
  "remarks" TEXT,
  "is_active" BOOLEAN NOT NULL DEFAULT true,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "EmployeeAccountEntry_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "EmployeeAccount_company_id_is_active_idx" ON "EmployeeAccount"("company_id", "is_active");
CREATE INDEX IF NOT EXISTS "EmployeeAccount_company_id_employee_id_idx" ON "EmployeeAccount"("company_id", "employee_id");

CREATE INDEX IF NOT EXISTS "EmployeeAccountEntry_company_id_account_id_date_idx" ON "EmployeeAccountEntry"("company_id", "account_id", "date");
CREATE INDEX IF NOT EXISTS "EmployeeAccountEntry_company_id_date_idx" ON "EmployeeAccountEntry"("company_id", "date");
CREATE INDEX IF NOT EXISTS "EmployeeAccountEntry_company_id_project_idx" ON "EmployeeAccountEntry"("company_id", "project");

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'EmployeeAccount_company_id_fkey'
  ) THEN
    ALTER TABLE "EmployeeAccount"
      ADD CONSTRAINT "EmployeeAccount_company_id_fkey"
      FOREIGN KEY ("company_id") REFERENCES "Company"("id")
      ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'EmployeeAccount_employee_id_fkey'
  ) THEN
    ALTER TABLE "EmployeeAccount"
      ADD CONSTRAINT "EmployeeAccount_employee_id_fkey"
      FOREIGN KEY ("employee_id") REFERENCES "Employee"("id")
      ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'EmployeeAccountEntry_company_id_fkey'
  ) THEN
    ALTER TABLE "EmployeeAccountEntry"
      ADD CONSTRAINT "EmployeeAccountEntry_company_id_fkey"
      FOREIGN KEY ("company_id") REFERENCES "Company"("id")
      ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'EmployeeAccountEntry_account_id_fkey'
  ) THEN
    ALTER TABLE "EmployeeAccountEntry"
      ADD CONSTRAINT "EmployeeAccountEntry_account_id_fkey"
      FOREIGN KEY ("account_id") REFERENCES "EmployeeAccount"("id")
      ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;
