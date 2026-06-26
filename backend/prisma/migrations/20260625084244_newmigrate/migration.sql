-- Convert Sale.status from enum to TEXT while preserving existing values

ALTER TABLE "Sale"
ALTER COLUMN "status" TYPE TEXT
USING status::TEXT;

-- Remove the enum type after the conversion
DROP TYPE IF EXISTS "SaleStatus";