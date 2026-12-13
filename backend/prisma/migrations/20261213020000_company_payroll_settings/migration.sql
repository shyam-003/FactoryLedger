-- Add company-level payroll calculation settings to Company
ALTER TABLE "Company"
  ADD COLUMN IF NOT EXISTS "payroll_monthly_day_basis" TEXT NOT NULL DEFAULT 'ACTUAL_DAYS',
  ADD COLUMN IF NOT EXISTS "payroll_monthly_calc_mode" TEXT NOT NULL DEFAULT 'WORKED_DAYS',
  ADD COLUMN IF NOT EXISTS "payroll_paid_leaves_per_month" DOUBLE PRECISION NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "payroll_shift_hours" DOUBLE PRECISION NOT NULL DEFAULT 8,
  ADD COLUMN IF NOT EXISTS "payroll_ot_rate_type" TEXT NOT NULL DEFAULT 'PERCENTAGE',
  ADD COLUMN IF NOT EXISTS "payroll_ot_rate_value" DOUBLE PRECISION NOT NULL DEFAULT 100;
