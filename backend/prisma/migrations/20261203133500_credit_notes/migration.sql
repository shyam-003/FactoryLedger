-- Add document_type column ("INVOICE" | "CREDIT_NOTE") to Sale and Purchase
ALTER TABLE "Sale" ADD COLUMN IF NOT EXISTS "document_type" TEXT NOT NULL DEFAULT 'INVOICE';
ALTER TABLE "Purchase" ADD COLUMN IF NOT EXISTS "document_type" TEXT NOT NULL DEFAULT 'INVOICE';
