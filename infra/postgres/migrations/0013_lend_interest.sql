-- Loans to people (Me deben): interest per period, from a start date, charged as periods pass.

BEGIN;

ALTER TABLE accounts ADD COLUMN lend_rate_bps integer CHECK (lend_rate_bps IS NULL OR lend_rate_bps BETWEEN 0 AND 5000);
ALTER TABLE accounts ADD COLUMN lend_period text CHECK (lend_period IS NULL OR lend_period IN ('BIWEEKLY', 'MONTHLY'));
ALTER TABLE accounts ADD COLUMN lend_start_on date;
ALTER TABLE accounts ADD COLUMN lend_periods_charged integer NOT NULL DEFAULT 0;
ALTER TABLE accounts ADD COLUMN lend_interest_minor bigint NOT NULL DEFAULT 0;

COMMIT;
