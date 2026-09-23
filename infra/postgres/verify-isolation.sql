-- Smoke test for RLS + composite FKs. Run against a scratch database after
-- applying migrations:  psql -v ON_ERROR_STOP=1 -f verify-isolation.sql
\set ON_ERROR_STOP 1
BEGIN;
INSERT INTO users VALUES
  ('00000000-0000-7000-8000-00000000000a', 'Ana', 'LOCAL', now(), now(), 1, NULL, NULL),
  ('00000000-0000-7000-8000-00000000000b', 'Beto', 'LOCAL', now(), now(), 1, NULL, NULL);
INSERT INTO workspaces VALUES
  ('00000000-0000-7000-8000-0000000000aa', 'PERSONAL', 'Ana', 'MXN', '00000000-0000-7000-8000-00000000000a', now(), now(), 1, NULL, NULL),
  ('00000000-0000-7000-8000-0000000000bb', 'PERSONAL', 'Beto', 'MXN', '00000000-0000-7000-8000-00000000000b', now(), now(), 1, NULL, NULL);

SET LOCAL ROLE siena_app;

SELECT set_config('siena.workspace_id', '00000000-0000-7000-8000-0000000000aa', true);
INSERT INTO accounts (id, workspace_id, created_by, name, type, currency, opening_balance_minor, created_at, updated_at)
VALUES ('00000000-0000-7000-8000-000000000a01', '00000000-0000-7000-8000-0000000000aa', '00000000-0000-7000-8000-00000000000a', 'BBVA', 'DEBIT', 'MXN', 0, now(), now());
DO $$ BEGIN ASSERT (SELECT count(*) FROM accounts) = 1, 'owner sees own account'; END $$;

SELECT set_config('siena.workspace_id', '00000000-0000-7000-8000-0000000000bb', true);
DO $$ BEGIN ASSERT (SELECT count(*) FROM accounts) = 0, 'other workspace sees nothing'; END $$;
DO $$ BEGIN
  UPDATE accounts SET name = 'hijacked';
  ASSERT NOT FOUND, 'cannot update rows of another workspace';
END $$;
DO $$ BEGIN
  INSERT INTO accounts (id, workspace_id, created_by, name, type, currency, opening_balance_minor, created_at, updated_at)
  VALUES ('00000000-0000-7000-8000-000000000a02', '00000000-0000-7000-8000-0000000000aa', '00000000-0000-7000-8000-00000000000b', 'x', 'CASH', 'MXN', 0, now(), now());
  RAISE EXCEPTION 'insert into foreign workspace should fail';
EXCEPTION WHEN insufficient_privilege THEN NULL;
END $$;

SELECT set_config('siena.workspace_id', '', true);
DO $$ BEGIN ASSERT (SELECT count(*) FROM accounts) = 0, 'no workspace set -> no rows'; END $$;

RESET ROLE;
DO $$ BEGIN
  INSERT INTO transactions (id, workspace_id, created_by, type, amount_minor, currency, account_id, occurred_at, source, created_at, updated_at)
  VALUES ('00000000-0000-7000-8000-000000000b01', '00000000-0000-7000-8000-0000000000bb', '00000000-0000-7000-8000-00000000000b', 'EXPENSE', 100, 'MXN', '00000000-0000-7000-8000-000000000a01', now(), 'MANUAL', now(), now());
  RAISE EXCEPTION 'cross-workspace reference should fail';
EXCEPTION WHEN foreign_key_violation OR insufficient_privilege THEN NULL;
END $$;

\echo 'isolation checks passed'
ROLLBACK;
