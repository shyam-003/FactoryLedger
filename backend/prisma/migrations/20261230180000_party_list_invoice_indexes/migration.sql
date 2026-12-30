-- Add additive indexes for per-client and per-vendor active invoice aggregation
CREATE INDEX IF NOT EXISTS "Sale_client_id_is_active_idx"
  ON "Sale"("client_id", "is_active");

CREATE INDEX IF NOT EXISTS "Purchase_vendor_id_is_active_idx"
  ON "Purchase"("vendor_id", "is_active");
