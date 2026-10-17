-- «Convertir en recurrente»: the budget repeats by itself (null: saved before this, calendar periods repeat and custom ranges do not).

BEGIN;

ALTER TABLE budgets ADD COLUMN recurring boolean;

COMMIT;
