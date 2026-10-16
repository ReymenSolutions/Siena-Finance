-- A budget can start on a given day (a new one starts at zero) and be finished (kept as history).

BEGIN;

ALTER TABLE budgets ADD COLUMN starts_on date;
ALTER TABLE budgets ADD COLUMN closed_on date;

COMMIT;
