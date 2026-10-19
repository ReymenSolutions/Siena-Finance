import type { SqlDriver } from './driver';

/**
 * Versioned, append-only migrations. Never edit a shipped migration; add a new one.
 *
 * Tenancy rules encoded in the schema (see docs/adr/0001-multi-user-readiness.md):
 *  - every ledger table has `workspace_id NOT NULL`;
 *  - every ledger table exposes UNIQUE (workspace_id, id);
 *  - every reference between ledger rows is a composite foreign key on
 *    (workspace_id, <ref>_id), so a row can never point into another workspace.
 */
const SYNC_COLUMNS = `
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  deleted_at TEXT,
  origin_device_id TEXT`;

export interface Migration {
  readonly version: number;
  readonly name: string;
  readonly sql: string;
  /**
   * Rebuilds a table other tables reference: foreign keys are turned off for it
   * (they cannot change inside a transaction) and every reference is checked
   * before committing, as sqlite.org prescribes for schema changes.
   */
  readonly foreignKeysOff?: boolean;
}

const brokenReferences = (rows: readonly unknown[]): Error =>
  new Error(`La actualización de la base dejaría ${rows.length} referencia(s) rotas; no se aplicó`);

export const MIGRATIONS: readonly Migration[] = [
  {
    version: 1,
    name: 'identity_and_ledger',
    sql: `
CREATE TABLE users (
  id TEXT PRIMARY KEY,
  display_name TEXT NOT NULL,
  identity_kind TEXT NOT NULL CHECK (identity_kind IN ('LOCAL', 'LINKED')),
  ${SYNC_COLUMNS}
);

CREATE TABLE workspaces (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('PERSONAL', 'SHARED')),
  name TEXT NOT NULL,
  base_currency TEXT NOT NULL,
  created_by TEXT NOT NULL,
  ${SYNC_COLUMNS}
);

CREATE TABLE workspace_members (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces (id),
  user_id TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('OWNER', 'EDITOR', 'VIEWER')),
  status TEXT NOT NULL CHECK (status IN ('ACTIVE', 'REVOKED')),
  ${SYNC_COLUMNS},
  UNIQUE (workspace_id, user_id)
);
CREATE INDEX workspace_members_user ON workspace_members (user_id);

CREATE TABLE accounts (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces (id),
  created_by TEXT NOT NULL,
  name TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('CASH','DEBIT','BANK','SAVINGS','CREDIT_CARD','BROKERAGE','INVESTMENT','DIGITAL_WALLET','OTHER')),
  currency TEXT NOT NULL,
  opening_balance_minor INTEGER NOT NULL,
  archived_at TEXT,
  ${SYNC_COLUMNS},
  UNIQUE (workspace_id, id)
);

CREATE TABLE categories (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces (id),
  created_by TEXT NOT NULL,
  name TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('EXPENSE', 'INCOME')),
  parent_id TEXT,
  ${SYNC_COLUMNS},
  UNIQUE (workspace_id, id),
  FOREIGN KEY (workspace_id, parent_id) REFERENCES categories (workspace_id, id)
);

CREATE TABLE transactions (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces (id),
  created_by TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('EXPENSE','INCOME','TRANSFER','REFUND','ADJUSTMENT')),
  amount_minor INTEGER NOT NULL CHECK (amount_minor > 0),
  currency TEXT NOT NULL,
  account_id TEXT NOT NULL,
  destination_account_id TEXT,
  category_id TEXT,
  adjustment_direction TEXT CHECK (adjustment_direction IN ('INCREASE', 'DECREASE')),
  merchant_name TEXT,
  note TEXT,
  occurred_at TEXT NOT NULL,
  source TEXT NOT NULL,
  ${SYNC_COLUMNS},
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
`,
  },
  {
    version: 2,
    name: 'alpha_0_1_ledger_budgets_recurring_investments',
    sql: `
ALTER TABLE accounts ADD COLUMN include_in_liquidity INTEGER NOT NULL DEFAULT 0;
UPDATE accounts SET include_in_liquidity = CASE WHEN type IN ('CASH','DEBIT','BANK','DIGITAL_WALLET') THEN 1 ELSE 0 END;
ALTER TABLE accounts ADD COLUMN institution TEXT;
ALTER TABLE accounts ADD COLUMN last4 TEXT CHECK (last4 IS NULL OR (length(last4) = 4 AND last4 NOT GLOB '*[^0-9]*'));
ALTER TABLE accounts ADD COLUMN credit_limit_minor INTEGER;
ALTER TABLE accounts ADD COLUMN statement_day INTEGER CHECK (statement_day BETWEEN 1 AND 31);
ALTER TABLE accounts ADD COLUMN payment_due_day INTEGER CHECK (payment_due_day BETWEEN 1 AND 31);
ALTER TABLE accounts ADD COLUMN notes TEXT;

ALTER TABLE categories ADD COLUMN icon TEXT NOT NULL DEFAULT '•';
ALTER TABLE categories ADD COLUMN color TEXT NOT NULL DEFAULT '#ADB5BD';
ALTER TABLE categories ADD COLUMN sort_order INTEGER NOT NULL DEFAULT 0;

CREATE TABLE tags (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces (id),
  created_by TEXT NOT NULL,
  name TEXT NOT NULL,
  color TEXT,
  ${SYNC_COLUMNS},
  UNIQUE (workspace_id, id)
);

CREATE TABLE recurring_rules (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces (id),
  created_by TEXT NOT NULL,
  name TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('EXPENSE','INCOME','TRANSFER')),
  amount_minor INTEGER NOT NULL CHECK (amount_minor > 0),
  currency TEXT NOT NULL,
  account_id TEXT NOT NULL,
  destination_account_id TEXT,
  category_id TEXT,
  merchant_name TEXT,
  frequency TEXT NOT NULL CHECK (frequency IN ('DAILY','WEEKLY','MONTHLY','YEARLY','SEMI_MONTHLY')),
  interval INTEGER NOT NULL DEFAULT 1 CHECK (interval >= 1),
  start_on TEXT NOT NULL,
  end_on TEXT,
  day_of_month TEXT,
  is_subscription INTEGER NOT NULL DEFAULT 0,
  is_active INTEGER NOT NULL DEFAULT 1,
  ${SYNC_COLUMNS},
  UNIQUE (workspace_id, id),
  FOREIGN KEY (workspace_id, account_id) REFERENCES accounts (workspace_id, id),
  FOREIGN KEY (workspace_id, destination_account_id) REFERENCES accounts (workspace_id, id),
  FOREIGN KEY (workspace_id, category_id) REFERENCES categories (workspace_id, id)
);

-- Rebuild transactions to add columns that need composite foreign keys.
CREATE TABLE transactions_v2 (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces (id),
  created_by TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('EXPENSE','INCOME','TRANSFER','REFUND','ADJUSTMENT')),
  amount_minor INTEGER NOT NULL CHECK (amount_minor > 0),
  currency TEXT NOT NULL,
  account_id TEXT NOT NULL,
  destination_account_id TEXT,
  destination_amount_minor INTEGER CHECK (destination_amount_minor IS NULL OR destination_amount_minor > 0),
  category_id TEXT,
  adjustment_direction TEXT CHECK (adjustment_direction IN ('INCREASE', 'DECREASE')),
  merchant_name TEXT,
  note TEXT,
  occurred_at TEXT NOT NULL,
  occurred_on TEXT NOT NULL,
  source TEXT NOT NULL,
  exchange_rate TEXT,
  base_amount_minor INTEGER,
  recurring_rule_id TEXT,
  recurrence_on TEXT,
  ${SYNC_COLUMNS},
  UNIQUE (workspace_id, id),
  FOREIGN KEY (workspace_id, account_id) REFERENCES accounts (workspace_id, id),
  FOREIGN KEY (workspace_id, destination_account_id) REFERENCES accounts (workspace_id, id),
  FOREIGN KEY (workspace_id, category_id) REFERENCES categories (workspace_id, id),
  FOREIGN KEY (workspace_id, recurring_rule_id) REFERENCES recurring_rules (workspace_id, id),
  CHECK ((type = 'TRANSFER') = (destination_account_id IS NOT NULL)),
  CHECK (destination_account_id IS NULL OR destination_account_id <> account_id),
  CHECK ((type = 'ADJUSTMENT') = (adjustment_direction IS NOT NULL))
);
INSERT INTO transactions_v2 (
  id, workspace_id, created_by, type, amount_minor, currency, account_id, destination_account_id, destination_amount_minor,
  category_id, adjustment_direction, merchant_name, note, occurred_at, occurred_on, source, exchange_rate, base_amount_minor,
  recurring_rule_id, recurrence_on, created_at, updated_at, version, deleted_at, origin_device_id
)
SELECT
  id, workspace_id, created_by, type, amount_minor, currency, account_id, destination_account_id,
  CASE WHEN type = 'TRANSFER' THEN amount_minor END,
  category_id, adjustment_direction, merchant_name, note, occurred_at, substr(occurred_at, 1, 10), source, NULL, NULL,
  NULL, NULL, created_at, updated_at, version, deleted_at, origin_device_id
FROM transactions;
DROP TABLE transactions;
ALTER TABLE transactions_v2 RENAME TO transactions;
CREATE INDEX transactions_workspace_on ON transactions (workspace_id, occurred_on);
CREATE INDEX transactions_workspace_account ON transactions (workspace_id, account_id);
CREATE INDEX transactions_workspace_destination ON transactions (workspace_id, destination_account_id);
CREATE UNIQUE INDEX transactions_recurrence ON transactions (workspace_id, recurring_rule_id, recurrence_on)
  WHERE recurring_rule_id IS NOT NULL AND deleted_at IS NULL;

CREATE TABLE transaction_tags (
  workspace_id TEXT NOT NULL,
  transaction_id TEXT NOT NULL,
  tag_id TEXT NOT NULL,
  PRIMARY KEY (transaction_id, tag_id),
  FOREIGN KEY (workspace_id, transaction_id) REFERENCES transactions (workspace_id, id) ON DELETE CASCADE,
  FOREIGN KEY (workspace_id, tag_id) REFERENCES tags (workspace_id, id)
);
CREATE INDEX transaction_tags_workspace ON transaction_tags (workspace_id, tag_id);

CREATE TABLE budgets (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces (id),
  created_by TEXT NOT NULL,
  name TEXT NOT NULL,
  scope TEXT NOT NULL CHECK (scope IN ('GLOBAL', 'CATEGORIES')),
  -- JSON arrays; category ids are validated by BudgetService within the workspace.
  category_ids TEXT NOT NULL DEFAULT '[]',
  amount_minor INTEGER NOT NULL CHECK (amount_minor > 0),
  period TEXT NOT NULL CHECK (period IN ('WEEKLY','BIWEEKLY','MONTHLY','QUARTERLY','CUSTOM')),
  custom_start TEXT,
  custom_end TEXT,
  alert_thresholds TEXT NOT NULL DEFAULT '[50,75,90,100]',
  ${SYNC_COLUMNS},
  UNIQUE (workspace_id, id)
);

CREATE TABLE exchange_rates (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces (id),
  created_by TEXT NOT NULL,
  currency TEXT NOT NULL,
  rate TEXT NOT NULL,
  effective_on TEXT NOT NULL,
  source TEXT NOT NULL,
  ${SYNC_COLUMNS},
  UNIQUE (workspace_id, id)
);

CREATE TABLE assets (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces (id),
  created_by TEXT NOT NULL,
  symbol TEXT NOT NULL,
  name TEXT NOT NULL,
  asset_type TEXT NOT NULL CHECK (asset_type IN ('STOCK','ETF','CRYPTO','FUND','BOND','OTHER')),
  currency TEXT NOT NULL,
  exchange TEXT,
  isin TEXT,
  is_favorite INTEGER NOT NULL DEFAULT 0,
  ${SYNC_COLUMNS},
  UNIQUE (workspace_id, id)
);
CREATE UNIQUE INDEX assets_symbol ON assets (workspace_id, symbol) WHERE deleted_at IS NULL;

CREATE TABLE investment_transactions (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces (id),
  created_by TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('BUY','SELL','DIVIDEND','FEE','STOCK_SPLIT','REVERSE_SPLIT')),
  account_id TEXT NOT NULL,
  asset_id TEXT,
  -- Fixed-point decimals (8 places) stored as text to avoid float precision loss in JS drivers.
  quantity TEXT,
  unit_price TEXT,
  gross_amount_minor INTEGER NOT NULL CHECK (gross_amount_minor >= 0),
  fees_minor INTEGER NOT NULL DEFAULT 0 CHECK (fees_minor >= 0),
  split_numerator INTEGER,
  split_denominator INTEGER,
  currency TEXT NOT NULL,
  occurred_at TEXT NOT NULL,
  occurred_on TEXT NOT NULL,
  note TEXT,
  source TEXT NOT NULL,
  exchange_rate TEXT,
  base_amount_minor INTEGER,
  ${SYNC_COLUMNS},
  UNIQUE (workspace_id, id),
  FOREIGN KEY (workspace_id, account_id) REFERENCES accounts (workspace_id, id),
  FOREIGN KEY (workspace_id, asset_id) REFERENCES assets (workspace_id, id),
  CHECK (type NOT IN ('BUY','SELL') OR (quantity IS NOT NULL AND unit_price IS NOT NULL AND asset_id IS NOT NULL)),
  CHECK (type NOT IN ('STOCK_SPLIT','REVERSE_SPLIT') OR (split_numerator > 0 AND split_denominator > 0))
);
CREATE INDEX investment_transactions_workspace ON investment_transactions (workspace_id, occurred_on);

CREATE TABLE price_snapshots (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces (id),
  created_by TEXT NOT NULL,
  asset_id TEXT NOT NULL,
  unit_price TEXT NOT NULL,
  currency TEXT NOT NULL,
  as_of TEXT NOT NULL,
  source TEXT NOT NULL,
  ${SYNC_COLUMNS},
  UNIQUE (workspace_id, id),
  FOREIGN KEY (workspace_id, asset_id) REFERENCES assets (workspace_id, id)
);

CREATE TABLE workspace_settings (
  workspace_id TEXT PRIMARY KEY REFERENCES workspaces (id),
  protected_reserve_minor INTEGER NOT NULL DEFAULT 0,
  default_account_id TEXT,
  ${SYNC_COLUMNS},
  FOREIGN KEY (workspace_id, default_account_id) REFERENCES accounts (workspace_id, id)
);

CREATE TABLE audit_events (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces (id),
  actor_user_id TEXT NOT NULL,
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  principal_kind TEXT NOT NULL,
  at TEXT NOT NULL
);
CREATE INDEX audit_events_workspace ON audit_events (workspace_id, at);
`,
  },
  {
    version: 3,
    name: 'notifications',
    sql: `
-- Notification center (budget alerts first; reusable by any module). One row
-- per recipient; read state is per recipient. The unique dedupe key is what
-- guarantees an event (e.g. "budget X, period P, 75%") is notified only once.
CREATE TABLE notifications (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces (id),
  created_by TEXT NOT NULL,
  recipient_user_id TEXT NOT NULL,
  type TEXT NOT NULL,
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  read_at TEXT,
  related_entity_type TEXT,
  related_entity_id TEXT,
  metadata TEXT NOT NULL DEFAULT '{}',
  dedupe_key TEXT,
  ${SYNC_COLUMNS},
  UNIQUE (workspace_id, id),
  FOREIGN KEY (workspace_id, recipient_user_id) REFERENCES workspace_members (workspace_id, user_id) DEFERRABLE INITIALLY DEFERRED
);
CREATE UNIQUE INDEX notifications_dedupe ON notifications (workspace_id, recipient_user_id, dedupe_key) WHERE dedupe_key IS NOT NULL;
CREATE INDEX notifications_inbox ON notifications (workspace_id, recipient_user_id, read_at, created_at);
`,
  },
  {
    version: 4,
    name: 'shortcut_imports',
    sql: `
-- iOS Shortcuts / Apple Pay imports. transactions is unchanged: provenance,
-- review state and optional location live beside it, 1:1. No card data.
CREATE TABLE shortcut_integrations (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces (id),
  created_by TEXT NOT NULL,
  name TEXT NOT NULL,
  account_id TEXT NOT NULL,
  save_location INTEGER NOT NULL DEFAULT 0 CHECK (save_location IN (0, 1)),
  notify INTEGER NOT NULL DEFAULT 1 CHECK (notify IN (0, 1)),
  relay_url TEXT,
  remote_integration_id TEXT,
  token_preview TEXT CHECK (token_preview IS NULL OR length(token_preview) <= 8),
  connected_at TEXT NOT NULL,
  disconnected_at TEXT,
  last_event_at TEXT,
  last_test_at TEXT,
  ${SYNC_COLUMNS},
  UNIQUE (workspace_id, id),
  FOREIGN KEY (workspace_id, account_id) REFERENCES accounts (workspace_id, id)
);

CREATE TABLE transaction_imports (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces (id),
  created_by TEXT NOT NULL,
  transaction_id TEXT NOT NULL,
  -- Provenance only (no FK): the record outlives a removed integration.
  integration_id TEXT NOT NULL,
  external_event_id TEXT NOT NULL CHECK (length(external_event_id) BETWEEN 8 AND 100),
  import_status TEXT NOT NULL CHECK (import_status IN ('AUTO_CONFIRMED', 'NEEDS_REVIEW')),
  reviewed_at TEXT,
  payment_method TEXT NOT NULL CHECK (payment_method IN ('APPLE_PAY', 'MANUAL')),
  raw_merchant TEXT CHECK (raw_merchant IS NULL OR length(raw_merchant) <= 120),
  suggested_category_id TEXT,
  category_confidence REAL CHECK (category_confidence IS NULL OR category_confidence BETWEEN 0 AND 1),
  latitude REAL CHECK (latitude IS NULL OR latitude BETWEEN -90 AND 90),
  longitude REAL CHECK (longitude IS NULL OR longitude BETWEEN -180 AND 180),
  location_accuracy REAL,
  formatted_address TEXT,
  received_at TEXT NOT NULL,
  ${SYNC_COLUMNS},
  UNIQUE (workspace_id, id),
  UNIQUE (workspace_id, integration_id, external_event_id),
  FOREIGN KEY (workspace_id, transaction_id) REFERENCES transactions (workspace_id, id)
);
CREATE INDEX transaction_imports_review ON transaction_imports (workspace_id, import_status, reviewed_at);

CREATE TABLE merchant_rules (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces (id),
  created_by TEXT NOT NULL,
  pattern TEXT NOT NULL CHECK (length(pattern) BETWEEN 1 AND 120),
  normalized_merchant TEXT NOT NULL,
  category_id TEXT,
  source TEXT NOT NULL CHECK (source IN ('USER', 'SYSTEM')),
  hits INTEGER NOT NULL DEFAULT 0,
  ${SYNC_COLUMNS},
  UNIQUE (workspace_id, id),
  UNIQUE (workspace_id, pattern),
  FOREIGN KEY (workspace_id, category_id) REFERENCES categories (workspace_id, id)
);
`,
  },
  {
    version: 5,
    name: 'account_purposes',
    sql: `
-- Alpha 0.3: «Me deben», «Debo» and «Metas» are accounts with a purpose, so
-- lending, repaying and saving are ordinary transfers in the same ledger.
ALTER TABLE accounts ADD COLUMN purpose TEXT CHECK (purpose IS NULL OR purpose IN ('RECEIVABLE', 'LOAN', 'GOAL'));
ALTER TABLE accounts ADD COLUMN target_minor INTEGER CHECK (target_minor IS NULL OR target_minor > 0);
ALTER TABLE accounts ADD COLUMN due_on TEXT;
ALTER TABLE accounts ADD COLUMN installment_minor INTEGER CHECK (installment_minor IS NULL OR installment_minor > 0);
`,
  },
  {
    version: 6,
    name: 'recurring_auto_post',
    sql: `
-- Payroll deductions and direct debits: occurrences recorded by themselves when due.
ALTER TABLE recurring_rules ADD COLUMN auto_post INTEGER NOT NULL DEFAULT 0 CHECK (auto_post IN (0, 1));
ALTER TABLE recurring_rules ADD COLUMN auto_post_since TEXT;
`,
  },
  {
    version: 7,
    name: 'loan_interest',
    sql: `
-- Loans with an interest rate: each payment first adds the interest accrued since the last movement.
ALTER TABLE accounts ADD COLUMN interest_rate_bps INTEGER CHECK (interest_rate_bps IS NULL OR interest_rate_bps BETWEEN 0 AND 20000);
ALTER TABLE accounts ADD COLUMN interest_vat INTEGER NOT NULL DEFAULT 0 CHECK (interest_vat IN (0, 1));
`,
  },
  {
    version: 8,
    name: 'loan_interest_vat_rate',
    sql: `
-- IVA charged on the real interest only: an effective share (1044 = 10.44%). NULL: 16%.
ALTER TABLE accounts ADD COLUMN interest_vat_bps INTEGER CHECK (interest_vat_bps IS NULL OR interest_vat_bps BETWEEN 0 AND 1600);
`,
  },
  {
    version: 9,
    name: 'account_yield',
    // SQLite cannot change a CHECK in place: the table is rebuilt (sqlite.org/lang_altertable.html,
    // «other kinds of table schema changes»). Other tables reference accounts, so foreign keys are
    // off while it runs and checked before committing.
    foreignKeysOff: true,
    sql: `
-- New type HIGH_YIELD (SOFIPOs, Nu…) and yield by tiers: [{"upToMinor":"2500000","rateBps":1300}, …].
CREATE TABLE accounts_v9 (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces (id),
  created_by TEXT NOT NULL,
  name TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('CASH','DEBIT','BANK','SAVINGS','HIGH_YIELD','CREDIT_CARD','BROKERAGE','INVESTMENT','DIGITAL_WALLET','OTHER')),
  currency TEXT NOT NULL,
  opening_balance_minor INTEGER NOT NULL,
  archived_at TEXT,
  ${SYNC_COLUMNS},
  include_in_liquidity INTEGER NOT NULL DEFAULT 0,
  institution TEXT,
  last4 TEXT CHECK (last4 IS NULL OR (length(last4) = 4 AND last4 NOT GLOB '*[^0-9]*')),
  credit_limit_minor INTEGER,
  statement_day INTEGER CHECK (statement_day BETWEEN 1 AND 31),
  payment_due_day INTEGER CHECK (payment_due_day BETWEEN 1 AND 31),
  notes TEXT,
  purpose TEXT CHECK (purpose IS NULL OR purpose IN ('RECEIVABLE', 'LOAN', 'GOAL')),
  target_minor INTEGER CHECK (target_minor IS NULL OR target_minor > 0),
  due_on TEXT,
  installment_minor INTEGER CHECK (installment_minor IS NULL OR installment_minor > 0),
  interest_rate_bps INTEGER CHECK (interest_rate_bps IS NULL OR interest_rate_bps BETWEEN 0 AND 20000),
  interest_vat INTEGER NOT NULL DEFAULT 0 CHECK (interest_vat IN (0, 1)),
  interest_vat_bps INTEGER CHECK (interest_vat_bps IS NULL OR interest_vat_bps BETWEEN 0 AND 1600),
  yield_tiers TEXT,
  yield_rates_on TEXT,
  UNIQUE (workspace_id, id)
);
INSERT INTO accounts_v9 (
  id, workspace_id, created_by, name, type, currency, opening_balance_minor, archived_at,
  created_at, updated_at, version, deleted_at, origin_device_id,
  include_in_liquidity, institution, last4, credit_limit_minor, statement_day, payment_due_day, notes,
  purpose, target_minor, due_on, installment_minor, interest_rate_bps, interest_vat, interest_vat_bps
)
SELECT
  id, workspace_id, created_by, name, type, currency, opening_balance_minor, archived_at,
  created_at, updated_at, version, deleted_at, origin_device_id,
  include_in_liquidity, institution, last4, credit_limit_minor, statement_day, payment_due_day, notes,
  purpose, target_minor, due_on, installment_minor, interest_rate_bps, interest_vat, interest_vat_bps
FROM accounts;
DROP TABLE accounts;
ALTER TABLE accounts_v9 RENAME TO accounts;
`,
  },
  {
    version: 10,
    name: 'shortcut_cards',
    sql: `
-- Apple Pay: the Wallet card name (e.g. «Nu Mastercard Gold», never a number) picks the account.
ALTER TABLE shortcut_integrations ADD COLUMN card_accounts TEXT NOT NULL DEFAULT '[]';
ALTER TABLE transaction_imports ADD COLUMN card_name TEXT;
`,
  },
  {
    version: 11,
    name: 'budget_plan',
    sql: `
-- «Recomendar presupuesto»: {"mode":"FULL","savingsBps":1000,"excluded":["loan:…"]} (synced with the account).
ALTER TABLE workspace_settings ADD COLUMN budget_plan TEXT NOT NULL DEFAULT '{}';
`,
  },
  {
    version: 12,
    name: 'goal_accounts',
    sql: `
-- Goals: accounts whose balance counts toward them (["<account id>", …]).
ALTER TABLE accounts ADD COLUMN goal_account_ids TEXT NOT NULL DEFAULT '[]';
`,
  },
  {
    version: 13,
    name: 'lend_interest',
    sql: `
-- Loans to people (Me deben): interest per period (BIWEEKLY / MONTHLY), from a start date, charged as periods pass.
ALTER TABLE accounts ADD COLUMN lend_rate_bps INTEGER CHECK (lend_rate_bps IS NULL OR lend_rate_bps BETWEEN 0 AND 5000);
ALTER TABLE accounts ADD COLUMN lend_period TEXT CHECK (lend_period IS NULL OR lend_period IN ('BIWEEKLY', 'MONTHLY'));
ALTER TABLE accounts ADD COLUMN lend_start_on TEXT;
ALTER TABLE accounts ADD COLUMN lend_periods_charged INTEGER NOT NULL DEFAULT 0;
ALTER TABLE accounts ADD COLUMN lend_interest_minor INTEGER NOT NULL DEFAULT 0;
`,
  },
  {
    version: 14,
    name: 'siena_agent_foundation',
    sql: `
CREATE TABLE investment_strategies (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces (id), created_by TEXT NOT NULL,
  account_id TEXT, asset_id TEXT NOT NULL,
  strategy TEXT NOT NULL CHECK (strategy IN ('LONG_TERM','SWING','POSITION_TRADE','CORE','DIVIDEND','SPECULATIVE','WATCHLIST')),
  time_horizon TEXT NOT NULL, target_return TEXT,
  max_position_size_bps INTEGER NOT NULL CHECK (max_position_size_bps BETWEEN 1 AND 10000),
  risk_level TEXT NOT NULL CHECK (risk_level IN ('LOW','MODERATE','HIGH','VERY_HIGH')),
  ${SYNC_COLUMNS},
  UNIQUE (workspace_id, id),
  FOREIGN KEY (workspace_id, account_id) REFERENCES accounts (workspace_id, id),
  FOREIGN KEY (workspace_id, asset_id) REFERENCES assets (workspace_id, id),
  CHECK (account_id IS NOT NULL OR strategy = 'WATCHLIST')
);
CREATE UNIQUE INDEX investment_strategies_position ON investment_strategies (workspace_id, IFNULL(account_id, ''), asset_id) WHERE deleted_at IS NULL;
CREATE TABLE investment_theses (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces (id), created_by TEXT NOT NULL,
  strategy_id TEXT NOT NULL, account_id TEXT, asset_id TEXT NOT NULL,
  entry_price TEXT, initial_position_size_minor TEXT, currency TEXT NOT NULL,
  investment_reasons TEXT NOT NULL, bull_case TEXT NOT NULL, base_case TEXT NOT NULL, bear_case TEXT NOT NULL,
  risks TEXT NOT NULL, invalidation_conditions TEXT NOT NULL, target_prices TEXT NOT NULL,
  review_events TEXT NOT NULL, notes TEXT,
  status TEXT NOT NULL CHECK (status IN ('THESIS_STRONGER','THESIS_UNCHANGED','THESIS_WEAKENING','THESIS_INVALIDATED')),
  ${SYNC_COLUMNS},
  UNIQUE (workspace_id, id),
  FOREIGN KEY (workspace_id, strategy_id) REFERENCES investment_strategies (workspace_id, id),
  FOREIGN KEY (workspace_id, account_id) REFERENCES accounts (workspace_id, id),
  FOREIGN KEY (workspace_id, asset_id) REFERENCES assets (workspace_id, id)
);
CREATE INDEX investment_theses_asset ON investment_theses (workspace_id, asset_id, status);
`,
  },
  {
    version: 15,
    name: 'asset_listing_identity',
    sql: `
ALTER TABLE assets ADD COLUMN identity TEXT;
-- Keep existing IDs, legacy null identities and all ledger references intact.
DROP INDEX assets_symbol;
CREATE UNIQUE INDEX assets_listing ON assets (workspace_id, symbol, IFNULL(exchange, ''), currency) WHERE deleted_at IS NULL;
`,
  },
  {
    version: 16,
    name: 'portfolio_risk_policy',
    sql: `
ALTER TABLE investment_strategies ADD COLUMN target_allocation_bps INTEGER;
ALTER TABLE exchange_rates ADD COLUMN base_currency TEXT;
CREATE TABLE investment_risk_policies (
  id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL REFERENCES workspaces(id), created_by TEXT NOT NULL,
  account_ids TEXT NOT NULL, base_currency TEXT NOT NULL,
  max_single_position_bps INTEGER NOT NULL CHECK(max_single_position_bps BETWEEN 0 AND 10000),
  max_sector_exposure_bps INTEGER NOT NULL CHECK(max_sector_exposure_bps BETWEEN 0 AND 10000),
  max_high_risk_exposure_bps INTEGER NOT NULL CHECK(max_high_risk_exposure_bps BETWEEN 0 AND 10000),
  reserve TEXT NOT NULL, risk_tolerance TEXT NOT NULL, origin TEXT NOT NULL,
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL, version INTEGER NOT NULL DEFAULT 1,
  deleted_at TEXT, origin_device_id TEXT,
  UNIQUE(workspace_id, id)
);
CREATE INDEX investment_risk_policies_scope ON investment_risk_policies(workspace_id, base_currency, updated_at);
`,
  },

  { version: 17, name: 'investment_thesis_history', sql: `
ALTER TABLE investment_theses ADD COLUMN thesis_details TEXT;
ALTER TABLE investment_strategies ADD COLUMN effective_thesis_id TEXT;
CREATE TABLE investment_thesis_revisions (
 id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL REFERENCES workspaces(id), thesis_id TEXT NOT NULL,
 revision_number INTEGER NOT NULL CHECK(revision_number > 0), body TEXT NOT NULL,
 created_by TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
 version INTEGER NOT NULL DEFAULT 1, deleted_at TEXT, origin_device_id TEXT,
 UNIQUE(workspace_id, thesis_id, revision_number),
 FOREIGN KEY(workspace_id, thesis_id) REFERENCES investment_theses(workspace_id, id)
);
CREATE INDEX investment_thesis_revisions_timeline ON investment_thesis_revisions(workspace_id, thesis_id, created_at);
CREATE TRIGGER investment_thesis_revisions_no_update BEFORE UPDATE ON investment_thesis_revisions BEGIN SELECT RAISE(ABORT, 'immutable thesis revision'); END;
` },

  { version:18,name:'saved_opportunities',sql:`
CREATE TABLE saved_opportunities (
 id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL, asset_id TEXT NOT NULL, category TEXT NOT NULL,
 state TEXT NOT NULL CHECK(state IN ('SAVED','WATCHING','DISMISSED','SNOOZED','IRRELEVANT')), body TEXT NOT NULL,
 created_at TEXT NOT NULL, updated_at TEXT NOT NULL, deleted_at TEXT,
 UNIQUE(workspace_id,id), FOREIGN KEY(workspace_id,asset_id) REFERENCES assets(workspace_id,id)
);
CREATE UNIQUE INDEX saved_opportunities_active ON saved_opportunities(workspace_id,asset_id,category) WHERE deleted_at IS NULL;
CREATE INDEX saved_opportunities_visibility ON saved_opportunities(workspace_id,state,updated_at);
` },
  {version:19,name:'monitoring',sql:`
CREATE TABLE monitoring_rules(id TEXT PRIMARY KEY,workspace_id TEXT NOT NULL REFERENCES workspaces(id),version INTEGER NOT NULL,body TEXT NOT NULL,updated_at TEXT NOT NULL,deleted_at TEXT);
CREATE INDEX monitoring_rules_workspace ON monitoring_rules(workspace_id,deleted_at,updated_at);
`},
  {
    version: 20,
    name: 'quick_accounts',
    sql: `
-- Where «Gasto rápido» and «Ingreso rápido» go: {"expenseAccountId":"…","incomeAccountId":"…"} (synced with the account).
ALTER TABLE workspace_settings ADD COLUMN quick_accounts TEXT NOT NULL DEFAULT '{}';
`,
  },
  {
    version: 21,
    name: 'contingency_plans',
    sql: `
-- «Plan de imprevistos»: [{"id":…,"adjustments":[{"budgetId":…,"start":…,"end":…,"cutMinor":"…"}]}] (synced with the account).
ALTER TABLE workspace_settings ADD COLUMN contingency_plans TEXT NOT NULL DEFAULT '[]';
`,
  },
  {
    version: 22,
    name: 'watchlist',
    sql: `
-- «Acciones a monitorear»: [{"id":…,"symbol":…,"buyBelow":…,"sellAbove":…}] (synced with the account).
ALTER TABLE workspace_settings ADD COLUMN watchlist TEXT NOT NULL DEFAULT '[]';
`,
  },
  {
    version: 23,
    name: 'budget-start-and-close',
    sql: `
-- A budget can start on a given day (a new one starts at zero) and be finished (history), instead of only deleted.
ALTER TABLE budgets ADD COLUMN starts_on TEXT;
ALTER TABLE budgets ADD COLUMN closed_on TEXT;
`,
  },
  {
    version: 24,
    name: 'card-installments',
    sql: `
-- Monthly payment of a purchase «a meses» on a credit card: how many payments it has (null: an ordinary recurring).
ALTER TABLE recurring_rules ADD COLUMN installment_months INTEGER;
`,
  },
  {
    version: 25,
    name: 'shortcut-auto-register',
    sql: `
-- «Registro automático» of Apple Pay purchases: register every one by itself instead of asking to review the unsure ones.
ALTER TABLE shortcut_integrations ADD COLUMN auto_register INTEGER NOT NULL DEFAULT 0 CHECK (auto_register IN (0, 1));
`,
  },
  {
    version: 26,
    name: 'budget-recurring',
    sql: `
-- «Convertir en recurrente»: the budget repeats by itself (null: saved before this, calendar periods repeat and custom ranges do not).
ALTER TABLE budgets ADD COLUMN recurring INTEGER;
`,
  },
  {
    version: 27,
    name: 'installment-total',
    sql: `
-- FIN-004: principal of a purchase «a meses», so the last payment carries the rounding remainder (null: saved before this).
ALTER TABLE recurring_rules ADD COLUMN installment_total_minor INTEGER;
`,
  },
];

export function migrate(db: SqlDriver, migrations: readonly Migration[] = MIGRATIONS): number[] {
  db.exec('CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at TEXT NOT NULL)');
  const applied = new Set(db.all('SELECT version FROM schema_migrations').map((r) => Number(r.version)));
  const ran: number[] = [];
  for (const m of [...migrations].sort((a, b) => a.version - b.version)) {
    if (applied.has(m.version)) continue;
    const fkWasOn = m.foreignKeysOff ? Number(Object.values(db.get('PRAGMA foreign_keys') ?? {})[0] ?? 0) === 1 : false;
    if (m.foreignKeysOff) db.exec('PRAGMA foreign_keys = OFF');
    try {
      db.transaction(() => {
        db.exec(m.sql);
        if (m.foreignKeysOff) {
          const broken = db.all('PRAGMA foreign_key_check');
          if (broken.length > 0) throw brokenReferences(broken);
        }
        db.run('INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)', [
          m.version,
          m.name,
          new Date().toISOString(),
        ]);
      });
    } finally {
      if (fkWasOn) db.exec('PRAGMA foreign_keys = ON');
    }
    ran.push(m.version);
  }
  return ran;
}

/** Async variant of the driver, used where synchronous calls are costly (expo-sqlite on web). */
export interface AsyncSqlDriver {
  exec(sql: string): Promise<void>;
  all(sql: string): Promise<Record<string, unknown>[]>;
  run(sql: string, params: readonly (string | number)[]): Promise<void>;
}

/**
 * Same semantics as `migrate`, over an async connection. Each migration runs
 * in its own transaction.
 */
export async function migrateAsync(db: AsyncSqlDriver, migrations: readonly Migration[] = MIGRATIONS): Promise<number[]> {
  await db.exec('CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at TEXT NOT NULL)');
  const applied = new Set((await db.all('SELECT version FROM schema_migrations')).map((r) => Number(r.version)));
  const ran: number[] = [];
  for (const m of [...migrations].sort((a, b) => a.version - b.version)) {
    if (applied.has(m.version)) continue;
    const fkWasOn = m.foreignKeysOff ? Number(Object.values((await db.all('PRAGMA foreign_keys'))[0] ?? {})[0] ?? 0) === 1 : false;
    if (m.foreignKeysOff) await db.exec('PRAGMA foreign_keys = OFF');
    await db.exec('BEGIN');
    try {
      await db.exec(m.sql);
      if (m.foreignKeysOff) {
        const broken = await db.all('PRAGMA foreign_key_check');
        if (broken.length > 0) throw brokenReferences(broken);
      }
      await db.run('INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)', [m.version, m.name, new Date().toISOString()]);
      await db.exec('COMMIT');
    } catch (error) {
      await db.exec('ROLLBACK');
      throw error;
    } finally {
      if (fkWasOn) await db.exec('PRAGMA foreign_keys = ON');
    }
    ran.push(m.version);
  }
  return ran;
}
