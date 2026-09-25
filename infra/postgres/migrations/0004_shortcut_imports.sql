-- iOS Shortcuts / Apple Pay imports (docs/apple-pay-shortcuts.md).
-- transactions is unchanged: provenance, review state and optional location
-- live beside it, 1:1. No card data is ever stored (no PAN, CVV, expiry,
-- Apple Pay tokens or cryptograms): there are simply no columns for it.

BEGIN;

ALTER TABLE notifications DROP CONSTRAINT notifications_type_check;
ALTER TABLE notifications ADD CONSTRAINT notifications_type_check CHECK (type IN (
  'BUDGET_THRESHOLD', 'BUDGET_EXCEEDED', 'RECURRING_DUE', 'PAYMENT_OVERDUE', 'SAVINGS_GOAL',
  'LARGE_TRANSACTION', 'TRANSACTION_IMPORTED', 'INVESTMENT', 'NET_WORTH', 'REMINDER', 'SYSTEM'));

CREATE TABLE shortcut_integrations (
  id uuid PRIMARY KEY,
  workspace_id uuid NOT NULL REFERENCES workspaces (id),
  created_by uuid NOT NULL REFERENCES users (id),
  name text NOT NULL CHECK (length(name) BETWEEN 1 AND 60),
  account_id uuid NOT NULL,
  save_location boolean NOT NULL DEFAULT false,
  notify boolean NOT NULL DEFAULT true,
  relay_url text,
  remote_integration_id text,
  token_preview text CHECK (token_preview IS NULL OR length(token_preview) <= 8),
  connected_at timestamptz NOT NULL,
  disconnected_at timestamptz,
  last_event_at timestamptz,
  last_test_at timestamptz,
  created_at timestamptz NOT NULL, updated_at timestamptz NOT NULL, version integer NOT NULL DEFAULT 1,
  deleted_at timestamptz, origin_device_id uuid,
  UNIQUE (workspace_id, id),
  FOREIGN KEY (workspace_id, account_id) REFERENCES accounts (workspace_id, id)
);

CREATE TABLE transaction_imports (
  id uuid PRIMARY KEY,
  workspace_id uuid NOT NULL REFERENCES workspaces (id),
  created_by uuid NOT NULL REFERENCES users (id),
  transaction_id uuid NOT NULL,
  integration_id uuid NOT NULL,
  external_event_id text NOT NULL CHECK (external_event_id ~ '^[A-Za-z0-9._:-]{8,100}$'),
  import_status text NOT NULL CHECK (import_status IN ('AUTO_CONFIRMED', 'NEEDS_REVIEW')),
  reviewed_at timestamptz,
  payment_method text NOT NULL CHECK (payment_method IN ('APPLE_PAY', 'MANUAL')),
  raw_merchant text CHECK (length(raw_merchant) <= 120),
  suggested_category_id uuid,
  category_confidence numeric(4, 3) CHECK (category_confidence BETWEEN 0 AND 1),
  latitude double precision CHECK (latitude BETWEEN -90 AND 90),
  longitude double precision CHECK (longitude BETWEEN -180 AND 180),
  location_accuracy double precision CHECK (location_accuracy >= 0),
  formatted_address text CHECK (length(formatted_address) <= 200),
  received_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL, updated_at timestamptz NOT NULL, version integer NOT NULL DEFAULT 1,
  deleted_at timestamptz, origin_device_id uuid,
  UNIQUE (workspace_id, id),
  -- Idempotency: a Shortcut event is imported once per integration.
  UNIQUE (workspace_id, integration_id, external_event_id),
  FOREIGN KEY (workspace_id, transaction_id) REFERENCES transactions (workspace_id, id)
);
CREATE INDEX transaction_imports_review ON transaction_imports (workspace_id, import_status, reviewed_at);

CREATE TABLE merchant_rules (
  id uuid PRIMARY KEY,
  workspace_id uuid NOT NULL REFERENCES workspaces (id),
  created_by uuid NOT NULL REFERENCES users (id),
  pattern text NOT NULL CHECK (length(pattern) BETWEEN 1 AND 120),
  normalized_merchant text NOT NULL,
  category_id uuid,
  source text NOT NULL CHECK (source IN ('USER', 'SYSTEM')),
  hits integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL, updated_at timestamptz NOT NULL, version integer NOT NULL DEFAULT 1,
  deleted_at timestamptz, origin_device_id uuid,
  UNIQUE (workspace_id, id),
  UNIQUE (workspace_id, pattern),
  FOREIGN KEY (workspace_id, category_id) REFERENCES categories (workspace_id, id)
);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['shortcut_integrations', 'transaction_imports', 'merchant_rules'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format(
      'CREATE POLICY workspace_isolation ON %I
         USING (workspace_id = siena_current_workspace())
         WITH CHECK (workspace_id = siena_current_workspace())', t);
  END LOOP;
END $$;

GRANT SELECT, INSERT, UPDATE ON shortcut_integrations, transaction_imports, merchant_rules TO siena_app;

COMMIT;
