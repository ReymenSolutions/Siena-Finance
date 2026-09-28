-- SOFIPOs and digital banks: a new account type and yield by balance tiers
-- ([{"upToMinor": "2500000", "rateBps": 1300}, {"upToMinor": null, "rateBps": 680}]).

BEGIN;

ALTER TABLE accounts DROP CONSTRAINT IF EXISTS accounts_type_check;
ALTER TABLE accounts ADD CONSTRAINT accounts_type_check
  CHECK (type IN ('CASH','DEBIT','BANK','SAVINGS','HIGH_YIELD','CREDIT_CARD','BROKERAGE','INVESTMENT','DIGITAL_WALLET','OTHER'));
ALTER TABLE accounts ADD COLUMN yield_tiers jsonb CHECK (yield_tiers IS NULL OR jsonb_typeof(yield_tiers) = 'array');
ALTER TABLE accounts ADD COLUMN yield_rates_on date;

COMMIT;
