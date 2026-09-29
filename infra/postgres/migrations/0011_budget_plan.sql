-- «Recomendar presupuesto»: mode, savings share and commitments left out,
-- per workspace (synced with the account).

BEGIN;

ALTER TABLE workspace_settings ADD COLUMN budget_plan jsonb NOT NULL DEFAULT '{}'::jsonb;

COMMIT;
