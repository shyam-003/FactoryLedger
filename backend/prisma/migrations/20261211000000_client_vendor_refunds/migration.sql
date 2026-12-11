-- Add transaction_type column ("PAYMENT" | "REFUND") to Payment and VendorPayment
ALTER TABLE "Payment" ADD COLUMN IF NOT EXISTS "transaction_type" TEXT NOT NULL DEFAULT 'PAYMENT';
ALTER TABLE "VendorPayment" ADD COLUMN IF NOT EXISTS "transaction_type" TEXT NOT NULL DEFAULT 'PAYMENT';
