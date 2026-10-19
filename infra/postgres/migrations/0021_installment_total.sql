-- FIN-004: principal of a purchase «a meses», so the last payment carries the rounding remainder (null: saved before this).

BEGIN;

ALTER TABLE recurring_rules ADD COLUMN installment_total_minor bigint;

COMMIT;
