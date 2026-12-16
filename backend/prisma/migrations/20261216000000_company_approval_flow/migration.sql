-- Company approval workflow & SUPER_ADMIN support (nullable User.company_id and Company.invite_code)
ALTER TABLE "Company"
  ALTER COLUMN "invite_code" DROP NOT NULL,
  ADD COLUMN IF NOT EXISTS "approval_status" TEXT NOT NULL DEFAULT 'APPROVED',
  ADD COLUMN IF NOT EXISTS "rejection_reason" TEXT,
  ADD COLUMN IF NOT EXISTS "reviewed_at" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "reviewed_by" TEXT;

CREATE INDEX IF NOT EXISTS "Company_approval_status_idx" ON "Company"("approval_status");

ALTER TABLE "User"
  ALTER COLUMN "company_id" DROP NOT NULL;
