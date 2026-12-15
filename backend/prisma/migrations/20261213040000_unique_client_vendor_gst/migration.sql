-- Enforce unique GST number per company among active clients and active vendors
CREATE UNIQUE INDEX IF NOT EXISTS "Client_company_id_gst_number_active_key"
  ON "Client" ("company_id", UPPER(BTRIM("gst_number")))
  WHERE "is_active" = true AND "gst_number" IS NOT NULL AND BTRIM("gst_number") <> '';

CREATE UNIQUE INDEX IF NOT EXISTS "Vendor_company_id_gst_number_active_key"
  ON "Vendor" ("company_id", UPPER(BTRIM("gst_number")))
  WHERE "is_active" = true AND "gst_number" IS NOT NULL AND BTRIM("gst_number") <> '';
