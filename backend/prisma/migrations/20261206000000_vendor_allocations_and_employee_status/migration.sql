-- AlterTable: Employee (add status)
ALTER TABLE "Employee"
ADD COLUMN IF NOT EXISTS "status" TEXT NOT NULL DEFAULT 'ACTIVE';

-- CreateTable: EmployeeStatusHistory
CREATE TABLE IF NOT EXISTS "EmployeeStatusHistory" (
    "id" TEXT NOT NULL,
    "employee_id" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "effectiveDate" TIMESTAMP(3) NOT NULL,
    "reason" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EmployeeStatusHistory_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX IF NOT EXISTS "EmployeeStatusHistory_employee_id_idx"
ON "EmployeeStatusHistory"("employee_id");

-- AddForeignKey: EmployeeStatusHistory -> Employee
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'EmployeeStatusHistory_employee_id_fkey'
  ) THEN
    ALTER TABLE "EmployeeStatusHistory"
    ADD CONSTRAINT "EmployeeStatusHistory_employee_id_fkey"
    FOREIGN KEY ("employee_id") REFERENCES "Employee"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

-- AlterTable: VendorPayment (vendor-level payments with nullable legacy purchase_id)
ALTER TABLE "VendorPayment" ALTER COLUMN "purchase_id" DROP NOT NULL;
ALTER TABLE "VendorPayment"
ADD COLUMN IF NOT EXISTS "vendor_id" TEXT,
ADD COLUMN IF NOT EXISTS "company_id" TEXT,
ADD COLUMN IF NOT EXISTS "reference_number" TEXT;

-- AddForeignKey: VendorPayment -> Vendor
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'VendorPayment_vendor_id_fkey'
  ) THEN
    ALTER TABLE "VendorPayment"
    ADD CONSTRAINT "VendorPayment_vendor_id_fkey"
    FOREIGN KEY ("vendor_id") REFERENCES "Vendor"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

-- CreateTable: VendorPaymentAllocation
CREATE TABLE IF NOT EXISTS "VendorPaymentAllocation" (
    "id" TEXT NOT NULL,
    "payment_id" TEXT NOT NULL,
    "purchase_id" TEXT NOT NULL,
    "allocated_amount" DOUBLE PRECISION NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "VendorPaymentAllocation_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX IF NOT EXISTS "VendorPaymentAllocation_payment_id_idx"
ON "VendorPaymentAllocation"("payment_id");

CREATE INDEX IF NOT EXISTS "VendorPaymentAllocation_purchase_id_idx"
ON "VendorPaymentAllocation"("purchase_id");

-- AddForeignKey: VendorPaymentAllocation -> VendorPayment
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'VendorPaymentAllocation_payment_id_fkey'
  ) THEN
    ALTER TABLE "VendorPaymentAllocation"
    ADD CONSTRAINT "VendorPaymentAllocation_payment_id_fkey"
    FOREIGN KEY ("payment_id") REFERENCES "VendorPayment"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

-- AddForeignKey: VendorPaymentAllocation -> Purchase
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'VendorPaymentAllocation_purchase_id_fkey'
  ) THEN
    ALTER TABLE "VendorPaymentAllocation"
    ADD CONSTRAINT "VendorPaymentAllocation_purchase_id_fkey"
    FOREIGN KEY ("purchase_id") REFERENCES "Purchase"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

