-- Monthly payment of a purchase «a meses» on a credit card: how many payments it has (null: an ordinary recurring).

BEGIN;

ALTER TABLE recurring_rules ADD COLUMN installment_months integer;

COMMIT;
