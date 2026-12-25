-- Track idempotent bulk import runs per (company_id, account_id, import_id)
CREATE TABLE "AccountImportRun" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "account_id" TEXT NOT NULL,
    "import_id" TEXT NOT NULL,
    "imported_count" INTEGER NOT NULL,
    "total_credit" DOUBLE PRECISION NOT NULL,
    "total_debit" DOUBLE PRECISION NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AccountImportRun_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "AccountImportRun_company_id_account_id_import_id_key"
  ON "AccountImportRun"("company_id", "account_id", "import_id");

CREATE INDEX "AccountImportRun_company_id_account_id_created_at_idx"
  ON "AccountImportRun"("company_id", "account_id", "created_at");

ALTER TABLE "AccountImportRun"
  ADD CONSTRAINT "AccountImportRun_company_id_fkey"
  FOREIGN KEY ("company_id") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "AccountImportRun"
  ADD CONSTRAINT "AccountImportRun_account_id_fkey"
  FOREIGN KEY ("account_id") REFERENCES "EmployeeAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE;
