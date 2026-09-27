-- Loans with an interest rate (e.g. a car loan at 15.49% + IVA): each payment
-- first adds the interest accrued since the last movement, so the balance
-- follows the bank's.

BEGIN;

ALTER TABLE accounts ADD COLUMN interest_rate_bps integer CHECK (interest_rate_bps IS NULL OR interest_rate_bps BETWEEN 0 AND 20000);
ALTER TABLE accounts ADD COLUMN interest_vat boolean NOT NULL DEFAULT false;

COMMIT;
