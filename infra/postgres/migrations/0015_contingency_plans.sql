-- «Plan de imprevistos»: budgets trimmed over the next periods, as a JSON list.

BEGIN;

ALTER TABLE workspace_settings ADD COLUMN contingency_plans jsonb NOT NULL DEFAULT '[]'::jsonb;

COMMIT;
