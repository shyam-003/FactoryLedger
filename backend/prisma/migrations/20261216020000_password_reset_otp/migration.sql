-- Password reset via Email OTP + password_changed_at for JWT invalidation
ALTER TABLE "User"
  ADD COLUMN IF NOT EXISTS "password_changed_at" TIMESTAMP(3);

CREATE TABLE IF NOT EXISTS "PasswordResetOtp" (
  "id" TEXT NOT NULL,
  "email" TEXT NOT NULL,
  "otp_hash" TEXT NOT NULL,
  "otp_expires" TIMESTAMP(3) NOT NULL,
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "last_sent_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "PasswordResetOtp_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "PasswordResetOtp_email_key" ON "PasswordResetOtp"("email");
CREATE INDEX IF NOT EXISTS "PasswordResetOtp_otp_expires_idx" ON "PasswordResetOtp"("otp_expires");
