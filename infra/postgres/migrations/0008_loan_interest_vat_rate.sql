-- Banks charge IVA on the real interest (interest minus inflation), so the IVA
-- is often a smaller share of the interest than 16%: store the effective share.

BEGIN;

ALTER TABLE accounts ADD COLUMN interest_vat_bps integer CHECK (interest_vat_bps IS NULL OR interest_vat_bps BETWEEN 0 AND 1600);

COMMIT;
