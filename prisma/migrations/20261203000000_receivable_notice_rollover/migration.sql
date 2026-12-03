BEGIN;

ALTER TABLE "receivable_accounts"
  ADD COLUMN "noticeStartDate" DATE NOT NULL DEFAULT DATE '2026-11-01';

-- Recover November for existing schedules. New accounts start in their creation month in Mexico.
ALTER TABLE "receivable_accounts"
  ALTER COLUMN "noticeStartDate" SET DEFAULT (date_trunc('month', CURRENT_TIMESTAMP AT TIME ZONE 'America/Mexico_City')::date);

ALTER TABLE "incomes" ADD COLUMN "receivableChargeDate" DATE;

COMMIT;
