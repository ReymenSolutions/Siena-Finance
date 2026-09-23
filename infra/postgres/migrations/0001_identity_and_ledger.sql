-- Siena Server — migration 0001: identity + workspace-scoped ledger.
--
-- Mirrors packages/storage-sqlite/src/migrations.ts. Tenancy is enforced in
-- three independent layers (docs/adr/0001-multi-user-readiness.md):
--   1. Application: authorize() -> AccessContext -> workspace-bound repositories.
--   2. Referential: composite (workspace_id, id) foreign keys.
--   3. Row-Level Security: the API connects as role `siena_app`, which only sees
--      rows of the workspace set in `siena.workspace_id` for the transaction.

BEGIN;

CREATE TABLE users (
  id               uuid PRIMARY KEY,
  display_name     text NOT NULL,
  identity_kind    text NOT NULL CHECK (identity_kind IN ('LOCAL', 'LINKED')),
  created_at       timestamptz NOT NULL,
  updated_at       timestamptz NOT NULL,
  version          integer NOT NULL DEFAULT 1,
  deleted_at       timestamptz,
  origin_device_id uuid
);

CREATE TABLE workspaces (
  id               uuid PRIMARY KEY,
  kind             text NOT NULL CHECK (kind IN ('PERSONAL', 'SHARED')),
  name             text NOT NULL,
  base_currency    char(3) NOT NULL,
  created_by       uuid NOT NULL REFERENCES users (id),
  created_at       timestamptz NOT NULL,
  updated_at       timestamptz NOT NULL,
  version          integer NOT NULL DEFAULT 1,
  deleted_at       timestamptz,
  origin_device_id uuid
);

CREATE TABLE workspace_members (
  id               uuid PRIMARY KEY,
  workspace_id     uuid NOT NULL REFERENCES workspaces (id),
  user_id          uuid NOT NULL REFERENCES users (id),
  role             text NOT NULL CHECK (role IN ('OWNER', 'EDITOR', 'VIEWER')),
  status           text NOT NULL CHECK (status IN ('ACTIVE', 'REVOKED')),
  created_at       timestamptz NOT NULL,
  updated_at       timestamptz NOT NULL,
  version          integer NOT NULL DEFAULT 1,
  deleted_at       timestamptz,
  origin_device_id uuid,
  UNIQUE (workspace_id, user_id)
);
CREATE INDEX workspace_members_user ON workspace_members (user_id);

CREATE TABLE api_tokens (
  id            uuid PRIMARY KEY,
  user_id       uuid NOT NULL REFERENCES users (id),
  workspace_id  uuid NOT NULL REFERENCES workspaces (id),
  name          text NOT NULL,
  scopes        text[] NOT NULL,
  token_hash    text NOT NULL UNIQUE,
  created_at    timestamptz NOT NULL,
  last_used_at  timestamptz,
  expires_at    timestamptz,
  revoked_at    timestamptz,
  FOREIGN KEY (workspace_id, user_id) REFERENCES workspace_members (workspace_id, user_id)
);

CREATE TABLE accounts (
  id                    uuid PRIMARY KEY,
  workspace_id          uuid NOT NULL REFERENCES workspaces (id),
  created_by            uuid NOT NULL REFERENCES users (id),
  name                  text NOT NULL,
  type                  text NOT NULL CHECK (type IN ('CASH','DEBIT','BANK','SAVINGS','CREDIT_CARD','BROKERAGE','INVESTMENT','DIGITAL_WALLET','OTHER')),
  currency              char(3) NOT NULL,
  opening_balance_minor bigint NOT NULL,
  archived_at           timestamptz,
  created_at            timestamptz NOT NULL,
  updated_at            timestamptz NOT NULL,
  version               integer NOT NULL DEFAULT 1,
  deleted_at            timestamptz,
  origin_device_id      uuid,
  UNIQUE (workspace_id, id)
);

CREATE TABLE categories (
  id               uuid PRIMARY KEY,
  workspace_id     uuid NOT NULL REFERENCES workspaces (id),
  created_by       uuid NOT NULL REFERENCES users (id),
  name             text NOT NULL,
  kind             text NOT NULL CHECK (kind IN ('EXPENSE', 'INCOME')),
  parent_id        uuid,
  created_at       timestamptz NOT NULL,
  updated_at       timestamptz NOT NULL,
  version          integer NOT NULL DEFAULT 1,
  deleted_at       timestamptz,
  origin_device_id uuid,
  UNIQUE (workspace_id, id),
  FOREIGN KEY (workspace_id, parent_id) REFERENCES categories (workspace_id, id)
);

CREATE TABLE transactions (
  id                     uuid PRIMARY KEY,
  workspace_id           uuid NOT NULL REFERENCES workspaces (id),
  created_by             uuid NOT NULL REFERENCES users (id),
  type                   text NOT NULL CHECK (type IN ('EXPENSE','INCOME','TRANSFER','REFUND','ADJUSTMENT')),
  amount_minor           bigint NOT NULL CHECK (amount_minor > 0),
  currency               char(3) NOT NULL,
  account_id             uuid NOT NULL,
  destination_account_id uuid,
  category_id            uuid,
  adjustment_direction   text CHECK (adjustment_direction IN ('INCREASE', 'DECREASE')),
  merchant_name          text,
  note                   text,
  occurred_at            timestamptz NOT NULL,
  source                 text NOT NULL,
  created_at             timestamptz NOT NULL,
  updated_at             timestamptz NOT NULL,
  version                integer NOT NULL DEFAULT 1,
  deleted_at             timestamptz,
  origin_device_id       uuid,
  UNIQUE (workspace_id, id),
  FOREIGN KEY (workspace_id, account_id) REFERENCES accounts (workspace_id, id),
  FOREIGN KEY (workspace_id, destination_account_id) REFERENCES accounts (workspace_id, id),
  FOREIGN KEY (workspace_id, category_id) REFERENCES categories (workspace_id, id),
  CHECK ((type = 'TRANSFER') = (destination_account_id IS NOT NULL)),
  CHECK (destination_account_id IS NULL OR destination_account_id <> account_id),
  CHECK ((type = 'ADJUSTMENT') = (adjustment_direction IS NOT NULL))
);
CREATE INDEX transactions_workspace_occurred ON transactions (workspace_id, occurred_at);
CREATE INDEX transactions_workspace_account ON transactions (workspace_id, account_id);
CREATE INDEX transactions_workspace_destination ON transactions (workspace_id, destination_account_id);

-- Row-Level Security ---------------------------------------------------------
-- The API sets the workspace per transaction, only after authorize() succeeded:
--   BEGIN; SELECT set_config('siena.workspace_id', $1, true); ...; COMMIT;
-- Without it, current_setting(..., true) is NULL and no ledger row is visible.

CREATE FUNCTION siena_current_workspace() RETURNS uuid
  LANGUAGE sql STABLE
  AS $$ SELECT nullif(current_setting('siena.workspace_id', true), '')::uuid $$;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['accounts', 'categories', 'transactions'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format(
      'CREATE POLICY workspace_isolation ON %I
         USING (workspace_id = siena_current_workspace())
         WITH CHECK (workspace_id = siena_current_workspace())', t);
  END LOOP;
END $$;

-- Least-privilege runtime role (no BYPASSRLS, no DDL, no hard deletes on ledger).
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'siena_app') THEN
    CREATE ROLE siena_app NOLOGIN NOBYPASSRLS;
  END IF;
END $$;
GRANT SELECT, INSERT, UPDATE ON accounts, categories, transactions TO siena_app;
GRANT SELECT, INSERT, UPDATE ON users, workspaces, workspace_members, api_tokens TO siena_app;
GRANT EXECUTE ON FUNCTION siena_current_workspace() TO siena_app;

COMMIT;
