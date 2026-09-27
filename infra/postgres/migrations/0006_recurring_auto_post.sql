-- Payroll deductions and direct debits (e.g. a car loan paid from each quincena):
-- occurrences on or after auto_post_since are recorded by themselves when due.

BEGIN;

ALTER TABLE recurring_rules ADD COLUMN auto_post boolean NOT NULL DEFAULT false;
ALTER TABLE recurring_rules ADD COLUMN auto_post_since date;

COMMIT;
