-- Siena Server — migration 0002: mirrors SQLite migration 2 (Alpha 0.1 ledger,
-- budgets, recurring rules, exchange rates, investments, settings, audit).
-- Every new ledger table gets composite (workspace_id, id) references and the
-- same workspace_isolation RLS policy as 0001.

BEGIN;

ALTER TABLE accounts
  ADD COLUMN include_in_liquidity boolean NOT NULL DEFAULT false,
  ADD COLUMN institution text,
  ADD COLUMN last4 char(4) CHECK (last4 ~ '^[0-9]{4}$'),
  ADD COLUMN credit_limit_minor bigint,
  ADD COLUMN statement_day smallint CHECK (statement_day BETWEEN 1 AND 31),
  ADD COLUMN payment_due_day smallint CHECK (payment_due_day BETWEEN 1 AND 31),
  ADD COLUMN notes text;
UPDATE accounts SET include_in_liquidity = type IN ('CASH', 'DEBIT', 'BANK', 'DIGITAL_WALLET');

ALTER TABLE categories
  ADD COLUMN icon text NOT NULL DEFAULT '•',
  ADD COLUMN color char(7) NOT NULL DEFAULT '#ADB5BD',
  ADD COLUMN sort_order integer NOT NULL DEFAULT 0;

CREATE TABLE tags (
  id uuid PRIMARY KEY,
  workspace_id uuid NOT NULL REFERENCES workspaces (id),
  created_by uuid NOT NULL REFERENCES users (id),
  name text NOT NULL,
  color text,
  created_at timestamptz NOT NULL, updated_at timestamptz NOT NULL, version integer NOT NULL DEFAULT 1,
  deleted_at timestamptz, origin_device_id uuid,
  UNIQUE (workspace_id, id)
);

CREATE TABLE recurring_rules (
  id uuid PRIMARY KEY,
  workspace_id uuid NOT NULL REFERENCES workspaces (id),
  created_by uuid NOT NULL REFERENCES users (id),
  name text NOT NULL,
  type text NOT NULL CHECK (type IN ('EXPENSE', 'INCOME', 'TRANSFER')),
  amount_minor bigint NOT NULL CHECK (amount_minor > 0),
  currency char(3) NOT NULL,
  account_id uuid NOT NULL,
  destination_account_id uuid,
  category_id uuid,
  merchant_name text,
  frequency text NOT NULL CHECK (frequency IN ('DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY', 'SEMI_MONTHLY')),
  interval integer NOT NULL DEFAULT 1 CHECK (interval >= 1),
  start_on date NOT NULL,
  end_on date,
  day_of_month text,
  is_subscription boolean NOT NULL DEFAULT false,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL, updated_at timestamptz NOT NULL, version integer NOT NULL DEFAULT 1,
  deleted_at timestamptz, origin_device_id uuid,
  UNIQUE (workspace_id, id),
  FOREIGN KEY (workspace_id, account_id) REFERENCES accounts (workspace_id, id),
  FOREIGN KEY (workspace_id, destination_account_id) REFERENCES accounts (workspace_id, id),
  FOREIGN KEY (workspace_id, category_id) REFERENCES categories (workspace_id, id)
);

ALTER TABLE transactions
  ADD COLUMN destination_amount_minor bigint CHECK (destination_amount_minor IS NULL OR destination_amount_minor > 0),
  ADD COLUMN occurred_on date,
  ADD COLUMN exchange_rate numeric(20, 8),
  ADD COLUMN base_amount_minor bigint,
  ADD COLUMN recurring_rule_id uuid,
  ADD COLUMN recurrence_on date,
  ADD FOREIGN KEY (workspace_id, recurring_rule_id) REFERENCES recurring_rules (workspace_id, id);
UPDATE transactions SET occurred_on = occurred_at::date, destination_amount_minor = CASE WHEN type = 'TRANSFER' THEN amount_minor END;
ALTER TABLE transactions ALTER COLUMN occurred_on SET NOT NULL;
DROP INDEX transactions_workspace_occurred;
CREATE INDEX transactions_workspace_on ON transactions (workspace_id, occurred_on);
CREATE UNIQUE INDEX transactions_recurrence ON transactions (workspace_id, recurring_rule_id, recurrence_on)
  WHERE recurring_rule_id IS NOT NULL AND deleted_at IS NULL;

CREATE TABLE transaction_tags (
  workspace_id uuid NOT NULL,
  transaction_id uuid NOT NULL,
  tag_id uuid NOT NULL,
  PRIMARY KEY (transaction_id, tag_id),
  FOREIGN KEY (workspace_id, transaction_id) REFERENCES transactions (workspace_id, id) ON DELETE CASCADE,
  FOREIGN KEY (workspace_id, tag_id) REFERENCES tags (workspace_id, id)
);

CREATE TABLE budgets (
  id uuid PRIMARY KEY,
  workspace_id uuid NOT NULL REFERENCES workspaces (id),
  created_by uuid NOT NULL REFERENCES users (id),
  name text NOT NULL,
  scope text NOT NULL CHECK (scope IN ('GLOBAL', 'CATEGORIES')),
  category_ids uuid[] NOT NULL DEFAULT '{}',
  amount_minor bigint NOT NULL CHECK (amount_minor > 0),
  period text NOT NULL CHECK (period IN ('WEEKLY', 'BIWEEKLY', 'MONTHLY', 'QUARTERLY', 'CUSTOM')),
  custom_start date,
  custom_end date,
  alert_thresholds smallint[] NOT NULL DEFAULT '{50,75,90,100}',
  created_at timestamptz NOT NULL, updated_at timestamptz NOT NULL, version integer NOT NULL DEFAULT 1,
  deleted_at timestamptz, origin_device_id uuid,
  UNIQUE (workspace_id, id)
);

CREATE TABLE exchange_rates (
  id uuid PRIMARY KEY,
  workspace_id uuid NOT NULL REFERENCES workspaces (id),
  created_by uuid NOT NULL REFERENCES users (id),
  currency char(3) NOT NULL,
  rate numeric(20, 8) NOT NULL CHECK (rate > 0),
  effective_on date NOT NULL,
  source text NOT NULL,
  created_at timestamptz NOT NULL, updated_at timestamptz NOT NULL, version integer NOT NULL DEFAULT 1,
  deleted_at timestamptz, origin_device_id uuid,
  UNIQUE (workspace_id, id)
);

CREATE TABLE assets (
  id uuid PRIMARY KEY,
  workspace_id uuid NOT NULL REFERENCES workspaces (id),
  created_by uuid NOT NULL REFERENCES users (id),
  symbol text NOT NULL,
  name text NOT NULL,
  asset_type text NOT NULL CHECK (asset_type IN ('STOCK', 'ETF', 'CRYPTO', 'FUND', 'BOND', 'OTHER')),
  currency char(3) NOT NULL,
  exchange text,
  isin text,
  is_favorite boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL, updated_at timestamptz NOT NULL, version integer NOT NULL DEFAULT 1,
  deleted_at timestamptz, origin_device_id uuid,
  UNIQUE (workspace_id, id)
);
CREATE UNIQUE INDEX assets_symbol ON assets (workspace_id, symbol) WHERE deleted_at IS NULL;

CREATE TABLE investment_transactions (
  id uuid PRIMARY KEY,
  workspace_id uuid NOT NULL REFERENCES workspaces (id),
  created_by uuid NOT NULL REFERENCES users (id),
  type text NOT NULL CHECK (type IN ('BUY', 'SELL', 'DIVIDEND', 'FEE', 'STOCK_SPLIT', 'REVERSE_SPLIT')),
  account_id uuid NOT NULL,
  asset_id uuid,
  quantity numeric(28, 8),
  unit_price numeric(28, 8),
  gross_amount_minor bigint NOT NULL CHECK (gross_amount_minor >= 0),
  fees_minor bigint NOT NULL DEFAULT 0 CHECK (fees_minor >= 0),
  split_numerator integer,
  split_denominator integer,
  currency char(3) NOT NULL,
  occurred_at timestamptz NOT NULL,
  occurred_on date NOT NULL,
  note text,
  source text NOT NULL,
  exchange_rate numeric(20, 8),
  base_amount_minor bigint,
  created_at timestamptz NOT NULL, updated_at timestamptz NOT NULL, version integer NOT NULL DEFAULT 1,
  deleted_at timestamptz, origin_device_id uuid,
  UNIQUE (workspace_id, id),
  FOREIGN KEY (workspace_id, account_id) REFERENCES accounts (workspace_id, id),
  FOREIGN KEY (workspace_id, asset_id) REFERENCES assets (workspace_id, id),
  CHECK (type NOT IN ('BUY', 'SELL') OR (quantity > 0 AND unit_price > 0 AND asset_id IS NOT NULL)),
  CHECK (type NOT IN ('STOCK_SPLIT', 'REVERSE_SPLIT') OR (split_numerator > 0 AND split_denominator > 0))
);
CREATE INDEX investment_transactions_workspace ON investment_transactions (workspace_id, occurred_on);

CREATE TABLE price_snapshots (
  id uuid PRIMARY KEY,
  workspace_id uuid NOT NULL REFERENCES workspaces (id),
  created_by uuid NOT NULL REFERENCES users (id),
  asset_id uuid NOT NULL,
  unit_price numeric(28, 8) NOT NULL CHECK (unit_price > 0),
  currency char(3) NOT NULL,
  as_of timestamptz NOT NULL,
  source text NOT NULL,
  created_at timestamptz NOT NULL, updated_at timestamptz NOT NULL, version integer NOT NULL DEFAULT 1,
  deleted_at timestamptz, origin_device_id uuid,
  UNIQUE (workspace_id, id),
  FOREIGN KEY (workspace_id, asset_id) REFERENCES assets (workspace_id, id)
);

CREATE TABLE workspace_settings (
  workspace_id uuid PRIMARY KEY REFERENCES workspaces (id),
  protected_reserve_minor bigint NOT NULL DEFAULT 0,
  default_account_id uuid,
  created_at timestamptz NOT NULL, updated_at timestamptz NOT NULL, version integer NOT NULL DEFAULT 1,
  deleted_at timestamptz, origin_device_id uuid,
  FOREIGN KEY (workspace_id, default_account_id) REFERENCES accounts (workspace_id, id)
);

CREATE TABLE audit_events (
  id uuid PRIMARY KEY,
  workspace_id uuid NOT NULL REFERENCES workspaces (id),
  actor_user_id uuid NOT NULL REFERENCES users (id),
  action text NOT NULL,
  entity_type text NOT NULL,
  entity_id uuid NOT NULL,
  principal_kind text NOT NULL,
  at timestamptz NOT NULL
);
CREATE INDEX audit_events_workspace ON audit_events (workspace_id, at);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['tags', 'recurring_rules', 'transaction_tags', 'budgets', 'exchange_rates', 'assets',
                           'investment_transactions', 'price_snapshots', 'workspace_settings', 'audit_events'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format(
      'CREATE POLICY workspace_isolation ON %I
         USING (workspace_id = siena_current_workspace())
         WITH CHECK (workspace_id = siena_current_workspace())', t);
  END LOOP;
END $$;

GRANT SELECT, INSERT, UPDATE ON tags, recurring_rules, budgets, exchange_rates, assets,
  investment_transactions, price_snapshots, workspace_settings TO siena_app;
GRANT SELECT, INSERT, DELETE ON transaction_tags TO siena_app;
-- The audit trail is append-only for the application role.
GRANT SELECT, INSERT ON audit_events TO siena_app;

COMMIT;
