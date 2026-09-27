-- Alpha 0.3: «Me deben» (RECEIVABLE), «Debo» (LOAN) and «Metas» (GOAL) are
-- accounts with a purpose, so lending, repaying and saving are ordinary
-- transfers in the same ledger and inherit its RLS and composite keys.

BEGIN;

ALTER TABLE accounts ADD COLUMN purpose text CHECK (purpose IS NULL OR purpose IN ('RECEIVABLE', 'LOAN', 'GOAL'));
ALTER TABLE accounts ADD COLUMN target_minor bigint CHECK (target_minor IS NULL OR target_minor > 0);
ALTER TABLE accounts ADD COLUMN due_on date;
ALTER TABLE accounts ADD COLUMN installment_minor bigint CHECK (installment_minor IS NULL OR installment_minor > 0);
-- Debts and goals are never everyday liquidity.
ALTER TABLE accounts ADD CONSTRAINT accounts_purpose_not_liquid CHECK (purpose IS NULL OR NOT include_in_liquidity);

COMMIT;
