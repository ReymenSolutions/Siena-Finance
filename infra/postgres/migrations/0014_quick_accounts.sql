-- Where «Gasto rápido» and «Ingreso rápido» go: {"expenseAccountId": "...", "incomeAccountId": "..."}.

BEGIN;

ALTER TABLE workspace_settings ADD COLUMN quick_accounts jsonb NOT NULL DEFAULT '{}'::jsonb;

COMMIT;
