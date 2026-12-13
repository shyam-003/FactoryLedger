-- Add optional GST number to Client and Vendor
ALTER TABLE "Client"
  ADD COLUMN IF NOT EXISTS "gst_number" TEXT;

ALTER TABLE "Vendor"
  ADD COLUMN IF NOT EXISTS "gst_number" TEXT;
