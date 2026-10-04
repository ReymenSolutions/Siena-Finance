-- Goals: accounts whose balance counts toward them (e.g. the Nu account
-- where the emergency fund sits).

BEGIN;

ALTER TABLE accounts ADD COLUMN goal_account_ids jsonb NOT NULL DEFAULT '[]'::jsonb;

COMMIT;
