import { DatabaseSync } from 'node:sqlite';

/**
 * The relay's own tiny database. It never holds a ledger: only devices and
 * integrations (secrets hashed), the minimal pending events until the phone
 * downloads them, the event ids already seen (replay protection) and an audit
 * trail without payloads or secrets.
 */
const SCHEMA = `
CREATE TABLE IF NOT EXISTS devices (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  secret_hash TEXT NOT NULL,
  push_token TEXT,
  created_at TEXT NOT NULL,
  last_seen_at TEXT,
  revoked_at TEXT
);
CREATE TABLE IF NOT EXISTS integrations (
  id TEXT PRIMARY KEY,
  device_id TEXT NOT NULL REFERENCES devices (id),
  name TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  save_location INTEGER NOT NULL DEFAULT 0,
  notify INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  last_used_at TEXT,
  revoked_at TEXT
);
CREATE TABLE IF NOT EXISTS inbox (
  id TEXT PRIMARY KEY,
  integration_id TEXT NOT NULL REFERENCES integrations (id),
  event_id TEXT NOT NULL,
  payload TEXT NOT NULL,
  received_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS inbox_integration ON inbox (integration_id, received_at);
CREATE TABLE IF NOT EXISTS seen_events (
  integration_id TEXT NOT NULL,
  event_id TEXT NOT NULL,
  inbox_id TEXT NOT NULL,
  seen_at TEXT NOT NULL,
  PRIMARY KEY (integration_id, event_id)
);
-- Alpha 0.5: end-to-end encrypted workspace copies (the server cannot read them).
CREATE TABLE IF NOT EXISTS vault (
  version INTEGER PRIMARY KEY,
  device_id TEXT NOT NULL,
  device_name TEXT NOT NULL,
  size INTEGER NOT NULL,
  envelope TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS audit (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at TEXT NOT NULL,
  action TEXT NOT NULL,
  device_id TEXT,
  integration_id TEXT
);
`;

export interface DeviceRow {
  id: string;
  name: string;
  secret_hash: string;
  push_token: string | null;
  revoked_at: string | null;
}

export interface IntegrationRow {
  id: string;
  device_id: string;
  name: string;
  token_hash: string;
  save_location: number;
  notify: number;
  created_at: string;
  last_used_at: string | null;
  revoked_at: string | null;
}

export type RelayAuditAction =
  | 'DEVICE_PAIRED'
  | 'SHORTCUT_CONNECTED'
  | 'SHORTCUT_TOKEN_CREATED'
  | 'SHORTCUT_TOKEN_REVOKED'
  | 'SHORTCUT_TRANSACTION_RECEIVED'
  | 'SHORTCUT_TRANSACTION_DUPLICATE'
  | 'SHORTCUT_TRANSACTION_REJECTED'
  | 'VAULT_UPLOADED';

export interface VaultRow {
  version: number;
  device_name: string;
  size: number;
  created_at: string;
  envelope?: string;
}

export class RelayStore {
  private readonly db: DatabaseSync;

  constructor(path = ':memory:') {
    this.db = new DatabaseSync(path);
    this.db.exec('PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL;');
    this.db.exec(SCHEMA);
  }

  close(): void {
    this.db.close();
  }

  audit(action: RelayAuditAction, at: string, ids: { deviceId?: string | null; integrationId?: string | null } = {}): void {
    this.db.prepare('INSERT INTO audit (at, action, device_id, integration_id) VALUES (?, ?, ?, ?)').run(at, action, ids.deviceId ?? null, ids.integrationId ?? null);
  }

  auditTrail(): { action: string; device_id: string | null; integration_id: string | null }[] {
    return this.db.prepare('SELECT action, device_id, integration_id FROM audit ORDER BY id').all() as never;
  }

  insertDevice(d: { id: string; name: string; secretHash: string; at: string }): void {
    this.db.prepare('INSERT INTO devices (id, name, secret_hash, created_at) VALUES (?, ?, ?, ?)').run(d.id, d.name, d.secretHash, d.at);
  }

  device(id: string): DeviceRow | undefined {
    return this.db.prepare('SELECT id, name, secret_hash, push_token, revoked_at FROM devices WHERE id = ?').get(id) as DeviceRow | undefined;
  }

  touchDevice(id: string, at: string): void {
    this.db.prepare('UPDATE devices SET last_seen_at = ? WHERE id = ?').run(at, id);
  }

  setPushToken(id: string, token: string | null): void {
    this.db.prepare('UPDATE devices SET push_token = ? WHERE id = ?').run(token, id);
  }

  insertIntegration(i: { id: string; deviceId: string; name: string; tokenHash: string; saveLocation: boolean; notify: boolean; at: string }): void {
    this.db
      .prepare('INSERT INTO integrations (id, device_id, name, token_hash, save_location, notify, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(i.id, i.deviceId, i.name, i.tokenHash, i.saveLocation ? 1 : 0, i.notify ? 1 : 0, i.at);
  }

  /** Only the owning device ever sees an integration. */
  integrationOf(deviceId: string, id: string): IntegrationRow | undefined {
    return this.db.prepare('SELECT * FROM integrations WHERE id = ? AND device_id = ?').get(id, deviceId) as IntegrationRow | undefined;
  }

  integrationByTokenHash(hash: string): IntegrationRow | undefined {
    return this.db.prepare('SELECT * FROM integrations WHERE token_hash = ?').get(hash) as IntegrationRow | undefined;
  }

  updateIntegration(id: string, patch: { tokenHash?: string; saveLocation?: boolean; notify?: boolean; revokedAt?: string; lastUsedAt?: string }): void {
    const sets: string[] = [];
    const params: (string | number)[] = [];
    const set = (column: string, value: string | number) => {
      sets.push(`${column} = ?`);
      params.push(value);
    };
    if (patch.tokenHash !== undefined) set('token_hash', patch.tokenHash);
    if (patch.saveLocation !== undefined) set('save_location', patch.saveLocation ? 1 : 0);
    if (patch.notify !== undefined) set('notify', patch.notify ? 1 : 0);
    if (patch.revokedAt !== undefined) set('revoked_at', patch.revokedAt);
    if (patch.lastUsedAt !== undefined) set('last_used_at', patch.lastUsedAt);
    if (sets.length === 0) return;
    this.db.prepare(`UPDATE integrations SET ${sets.join(', ')} WHERE id = ?`).run(...params, id);
  }

  /** Records the event id and queues the event, atomically. Returns the inbox id, or the earlier one for a replay. */
  enqueueOnce(e: { inboxId: string; integrationId: string; eventId: string; payload: string; at: string }): { duplicate: boolean; inboxId: string } {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const seen = this.db.prepare('SELECT inbox_id FROM seen_events WHERE integration_id = ? AND event_id = ?').get(e.integrationId, e.eventId) as { inbox_id: string } | undefined;
      if (seen) {
        this.db.exec('COMMIT');
        return { duplicate: true, inboxId: seen.inbox_id };
      }
      this.db.prepare('INSERT INTO seen_events (integration_id, event_id, inbox_id, seen_at) VALUES (?, ?, ?, ?)').run(e.integrationId, e.eventId, e.inboxId, e.at);
      this.db.prepare('INSERT INTO inbox (id, integration_id, event_id, payload, received_at) VALUES (?, ?, ?, ?, ?)').run(e.inboxId, e.integrationId, e.eventId, e.payload, e.at);
      this.db.exec('COMMIT');
      return { duplicate: false, inboxId: e.inboxId };
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }

  inboxFor(deviceId: string, limit = 100): { id: string; integration_id: string; event_id: string; payload: string; received_at: string }[] {
    return this.db
      .prepare(
        `SELECT i.id, i.integration_id, i.event_id, i.payload, i.received_at FROM inbox i
         JOIN integrations g ON g.id = i.integration_id WHERE g.device_id = ? ORDER BY i.received_at, i.rowid LIMIT ?`,
      )
      .all(deviceId, limit) as never;
  }

  /** Deletes delivered events; only the owner's. Returns how many were removed. */
  ack(deviceId: string, ids: readonly string[]): number {
    let removed = 0;
    const stmt = this.db.prepare('DELETE FROM inbox WHERE id = ? AND integration_id IN (SELECT id FROM integrations WHERE device_id = ?)');
    for (const id of ids) removed += Number(stmt.run(id, deviceId).changes);
    return removed;
  }

  /** Latest encrypted copy (metadata only unless `withEnvelope`). */
  vaultLatest(withEnvelope = false): VaultRow | undefined {
    return this.db.prepare(`SELECT version, device_name, size, created_at${withEnvelope ? ', envelope' : ''} FROM vault ORDER BY version DESC LIMIT 1`).get() as VaultRow | undefined;
  }

  vaultHistory(limit = 10): VaultRow[] {
    return this.db.prepare('SELECT version, device_name, size, created_at FROM vault ORDER BY version DESC LIMIT ?').all(limit) as unknown as VaultRow[];
  }

  vaultVersion(version: number): VaultRow | undefined {
    return this.db.prepare('SELECT version, device_name, size, created_at, envelope FROM vault WHERE version = ?').get(version) as VaultRow | undefined;
  }

  /**
   * Stores a new version only if `baseVersion` is still the latest (optimistic
   * concurrency: two phones never overwrite each other's merge). Keeps `keep`.
   */
  vaultPut(v: { baseVersion: number | null; deviceId: string; deviceName: string; envelope: string; at: string }, keep = 10): { ok: true; version: number } | { ok: false; latest: number } {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const latest = (this.db.prepare('SELECT MAX(version) AS v FROM vault').get() as { v: number | null }).v;
      if ((latest ?? null) !== v.baseVersion) {
        this.db.exec('ROLLBACK');
        return { ok: false, latest: latest ?? 0 };
      }
      const version = (latest ?? 0) + 1;
      this.db.prepare('INSERT INTO vault (version, device_id, device_name, size, envelope, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(version, v.deviceId, v.deviceName, v.envelope.length, v.envelope, v.at);
      this.db.prepare('DELETE FROM vault WHERE version <= ?').run(version - keep);
      this.db.exec('COMMIT');
      return { ok: true, version };
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }

  /** Retention: undelivered events and replay memory live 30 days at most. */
  purge(before: string): void {
    this.db.prepare('DELETE FROM inbox WHERE received_at < ?').run(before);
    this.db.prepare('DELETE FROM seen_events WHERE seen_at < ?').run(before);
  }
}
