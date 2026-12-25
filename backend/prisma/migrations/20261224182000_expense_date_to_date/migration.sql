-- Convert Expense.date from TIMESTAMP(3) (stored as UTC wall-clock) to PostgreSQL DATE
-- using its India (Asia/Kolkata) calendar date. Keep created_at and updated_at as timestamps.
ALTER TABLE "Expense"
  ALTER COLUMN "date" TYPE DATE
  USING (("date" AT TIME ZONE 'UTC') AT TIME ZONE 'Asia/Kolkata')::date,
  ALTER COLUMN "date" SET DEFAULT (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Kolkata')::date;
