-- Composite index to speed up paginated passbook queries, sorting, and prefix balance sums
CREATE INDEX IF NOT EXISTS "EmployeeAccountEntry_company_id_account_id_is_active_date_created_at_idx"
  ON "EmployeeAccountEntry"("company_id", "account_id", "is_active", "date", "created_at");
