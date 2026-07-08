-- AlterTable: Payment becomes customer-level; legacy sale_id kept nullable
ALTER TABLE "Payment" ALTER COLUMN "sale_id" DROP NOT NULL;
ALTER TABLE "Payment" ADD COLUMN "client_id" TEXT,
ADD COLUMN "company_id" TEXT,
ADD COLUMN "reference_number" TEXT;

-- CreateTable
CREATE TABLE "PaymentAllocation" (
    "id" TEXT NOT NULL,
    "payment_id" TEXT NOT NULL,
    "sale_id" TEXT NOT NULL,
    "allocated_amount" DOUBLE PRECISION NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PaymentAllocation_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "PaymentAllocation_payment_id_idx" ON "PaymentAllocation"("payment_id");
CREATE INDEX "PaymentAllocation_sale_id_idx" ON "PaymentAllocation"("sale_id");

ALTER TABLE "Payment" ADD CONSTRAINT "Payment_client_id_fkey" FOREIGN KEY ("client_id") REFERENCES "Client"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PaymentAllocation" ADD CONSTRAINT "PaymentAllocation_payment_id_fkey" FOREIGN KEY ("payment_id") REFERENCES "Payment"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PaymentAllocation" ADD CONSTRAINT "PaymentAllocation_sale_id_fkey" FOREIGN KEY ("sale_id") REFERENCES "Sale"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Backfill: one full allocation per legacy sale-linked payment
INSERT INTO "PaymentAllocation" ("id", "payment_id", "sale_id", "allocated_amount", "created_at")
SELECT gen_random_uuid(), p."id", p."sale_id", p."amount", p."created_at"
FROM "Payment" p
WHERE p."sale_id" IS NOT NULL;

-- Backfill: derive client/company on legacy payments from their sale
UPDATE "Payment" p
SET "client_id" = s."client_id", "company_id" = s."company_id"
FROM "Sale" s
WHERE p."sale_id" = s."id";
