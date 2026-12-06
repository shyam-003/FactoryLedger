-- AlterTable: Company
ALTER TABLE "Company"
ADD COLUMN IF NOT EXISTS "opening_bank_balance" DOUBLE PRECISION NOT NULL DEFAULT 0;

-- AlterTable: SalaryPayment
ALTER TABLE "SalaryPayment"
ADD COLUMN IF NOT EXISTS "payment_method" TEXT DEFAULT 'BANK';

-- CreateTable: BankTransaction
CREATE TABLE IF NOT EXISTS "BankTransaction" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "transaction_type" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "amount" DOUBLE PRECISION NOT NULL,
    "payment_method" TEXT,
    "reference_number" TEXT,
    "description" TEXT NOT NULL,
    "transaction_date" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "notes" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BankTransaction_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX IF NOT EXISTS "BankTransaction_company_id_transaction_date_idx" ON "BankTransaction"("company_id", "transaction_date");

-- AddForeignKey
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'BankTransaction_company_id_fkey'
  ) THEN
    ALTER TABLE "BankTransaction"
    ADD CONSTRAINT "BankTransaction_company_id_fkey"
    FOREIGN KEY ("company_id") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;
