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
}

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
];

export function migrate(db: SqlDriver, migrations: readonly Migration[] = MIGRATIONS): number[] {
  db.exec('CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at TEXT NOT NULL)');
  const applied = new Set(db.all('SELECT version FROM schema_migrations').map((r) => Number(r.version)));
  const ran: number[] = [];
  for (const m of [...migrations].sort((a, b) => a.version - b.version)) {
    if (applied.has(m.version)) continue;
    db.transaction(() => {
      db.exec(m.sql);
      db.run('INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)', [
        m.version,
        m.name,
        new Date().toISOString(),
      ]);
    });
    ran.push(m.version);
  }
  return ran;
}
