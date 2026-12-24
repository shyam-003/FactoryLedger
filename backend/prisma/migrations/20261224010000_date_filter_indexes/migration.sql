-- Add missing company_id + date (and is_active where queried) indexes for time-frame filters
CREATE INDEX IF NOT EXISTS "Sale_company_id_is_active_date_idx"
  ON "Sale"("company_id", "is_active", "date");

CREATE INDEX IF NOT EXISTS "Payment_company_id_payment_date_idx"
  ON "Payment"("company_id", "payment_date");

CREATE INDEX IF NOT EXISTS "Payment_client_id_payment_date_idx"
  ON "Payment"("client_id", "payment_date");

CREATE INDEX IF NOT EXISTS "Purchase_company_id_is_active_date_idx"
  ON "Purchase"("company_id", "is_active", "date");

CREATE INDEX IF NOT EXISTS "VendorPayment_company_id_payment_date_idx"
  ON "VendorPayment"("company_id", "payment_date");

CREATE INDEX IF NOT EXISTS "VendorPayment_vendor_id_payment_date_idx"
  ON "VendorPayment"("vendor_id", "payment_date");

CREATE INDEX IF NOT EXISTS "Attendance_company_id_date_idx"
  ON "Attendance"("company_id", "date");

CREATE INDEX IF NOT EXISTS "SalaryPayment_company_id_payment_date_idx"
  ON "SalaryPayment"("company_id", "payment_date");

CREATE INDEX IF NOT EXISTS "Expense_company_id_is_active_date_idx"
  ON "Expense"("company_id", "is_active", "date");

CREATE INDEX IF NOT EXISTS "LedgerEntry_company_id_is_active_transaction_date_idx"
  ON "LedgerEntry"("company_id", "is_active", "transaction_date");

CREATE INDEX IF NOT EXISTS "BankTransaction_company_id_is_active_transaction_date_idx"
  ON "BankTransaction"("company_id", "is_active", "transaction_date");

CREATE INDEX IF NOT EXISTS "EmployeeAccountEntry_company_id_is_active_date_idx"
  ON "EmployeeAccountEntry"("company_id", "is_active", "date");
