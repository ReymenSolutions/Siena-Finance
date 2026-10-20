import { AsyncLocalStorage } from 'node:async_hooks';
import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';

/**
 * Siena's operational logs (errors, API, AI agent, automation, security) and the audit trail, kept in the relay's
 * SQLite database. They are NOT business data: transactions, investments, theses, analyses and everything the person
 * saved live elsewhere and are never touched by the retention below. See docs/logging.md.
 */
export const LOG_CATEGORIES = ['APPLICATION', 'API', 'AI_AGENT', 'AUTOMATION', 'SECURITY', 'AUDIT'] as const;
export type LogCategory = (typeof LOG_CATEGORIES)[number];
export const LOG_SEVERITIES = ['DEBUG', 'INFO', 'WARN', 'ERROR', 'FATAL'] as const;
export type LogSeverity = (typeof LOG_SEVERITIES)[number];

export const CATEGORY_LABELS: Readonly<Record<LogCategory, string>> = {
  APPLICATION: 'Aplicación',
  API: 'API',
  AI_AGENT: 'Agente IA',
  AUTOMATION: 'Automatizaciones',
  SECURITY: 'Seguridad',
  AUDIT: 'Auditoría',
};

/** Days to keep each category; null = never deleted by the automatic maintenance. */
export type Retention = Readonly<Record<LogCategory, number | null>>;
/**
 * OPS-006: the audit trail expires after a year, as the privacy notice says (legal holds keep what must be kept, and
 * `GET /logs/export` is how an administrator keeps a copy first). It is fixed: it cannot be shortened or lengthened.
 */
export const AUDIT_MIN_PURGE_DAYS = 365;
export const DEFAULT_RETENTION: Retention = { APPLICATION: 30, API: 30, AI_AGENT: 60, AUTOMATION: 60, SECURITY: 180, AUDIT: AUDIT_MIN_PURGE_DAYS };

const SEVERITY_RANK: Record<LogSeverity, number> = { DEBUG: 0, INFO: 1, WARN: 2, ERROR: 3, FATAL: 4 };
const PROTECTED: readonly LogCategory[] = ['SECURITY', 'AUDIT'];

// ---------------------------------------------------------------------------------------------------------------
// Privacy and safety of what is written.

const SENSITIVE_KEY = /pass(word|wd)?|secret|token|authorization|cookie|api[-_]?key|apikey|session|bearer|credential|private|signature|\bpin\b|otp|totp|cvv|cvc|card|clabe|iban|seed|jwt|code$/i;
const TOKENISH = /\b(?:sst|sdk|sws|inv|spr|sui|pkc|ssu|sgi)_[A-Za-z0-9_-]{16,}|sk-[A-Za-z0-9_-]{16,}|(?:age|AGE-SECRET-KEY)-?[A-Za-z0-9]{20,}|\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{5,}|Bearer\s+[A-Za-z0-9._~+/-]{12,}|\b[A-Fa-f0-9]{40,}\b/g;
const EMAIL = /\b([A-Za-z0-9._%+-])[A-Za-z0-9._%+-]*@([A-Za-z0-9.-]+\.[A-Za-z]{2,})\b/g;
const CARD = /\b(?:\d[ -]?){13,19}\b/g;

const luhn = (digits: string): boolean => {
  let sum = 0;
  let alt = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let n = Number(digits[i]);
    if (alt) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    sum += n;
    alt = !alt;
  }
  return sum % 10 === 0;
};

/** One line of safe text: no control characters (no forged log lines), no secrets, no full card numbers, capped. */
export function sanitizeText(value: unknown, max = 500): string {
  let text = typeof value === 'string' ? value : value instanceof Error ? value.message : String(value);
  text = text
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, ' ')
    .replace(TOKENISH, '[secreto]')
    .replace(EMAIL, '$1***@$2')
    .replace(CARD, (m) => {
      const digits = m.replace(/\D/g, '');
      return digits.length >= 13 && luhn(digits) ? `****${digits.slice(-4)}` : m;
    });
  return text.length > max ? `${text.slice(0, max)}…` : text;
}

/** Recursively redacts what is logged: sensitive keys are replaced, strings sanitised, size and depth capped. */
export function redact(value: unknown, depth = 0): unknown {
  if (value === null || value === undefined) return value ?? null;
  if (typeof value === 'string') return sanitizeText(value);
  if (typeof value === 'number' || typeof value === 'boolean') return value;
  if (typeof value === 'bigint') return value.toString();
  if (depth >= 4) return '[…]';
  if (Array.isArray(value)) return value.slice(0, 20).map((v) => redact(v, depth + 1));
  if (value instanceof Error) return { name: value.name, message: sanitizeText(value.message) };
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, v] of Object.entries(value as Record<string, unknown>).slice(0, 40)) {
      const safeKey = sanitizeText(key, 60);
      out[safeKey] = SENSITIVE_KEY.test(key) ? '[oculto]' : redact(v, depth + 1);
    }
    return out;
  }
  return '[?]';
}

/** Where an Error happened, without the machine's paths: the first frames, sanitised. */
export function stackSummary(error: unknown): string | undefined {
  if (!(error instanceof Error) || !error.stack) return undefined;
  return sanitizeText(
    error.stack
      .split('\n')
      .slice(0, 6)
      .map((l) => l.trim().replace(/\(?(?:file:\/\/)?\/[^\s)]*\/(apps|packages|node_modules)\//g, '($1/'))
      .join(' | '),
    900,
  );
}

// ---------------------------------------------------------------------------------------------------------------
// Request context (request id, correlation id, who) carried through the whole request.

export interface RequestContext {
  requestId: string;
  correlationId: string;
  userRef?: string | undefined;
}
export const requestContext = new AsyncLocalStorage<RequestContext>();
const ID = /^[A-Za-z0-9_-]{8,64}$/;
export const newRequestContext = (incoming?: { requestId?: string | undefined; correlationId?: string | undefined }): RequestContext => {
  const requestId = incoming?.requestId && ID.test(incoming.requestId) ? incoming.requestId : randomUUID();
  return { requestId, correlationId: incoming?.correlationId && ID.test(incoming.correlationId) ? incoming.correlationId : requestId };
};

// ---------------------------------------------------------------------------------------------------------------
// Storage.

const SQL = `
CREATE TABLE IF NOT EXISTS log_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ts TEXT NOT NULL,
  category TEXT NOT NULL CHECK (category IN ('APPLICATION','API','AI_AGENT','AUTOMATION','SECURITY','AUDIT')),
  severity TEXT NOT NULL CHECK (severity IN ('DEBUG','INFO','WARN','ERROR','FATAL')),
  event TEXT NOT NULL,
  message TEXT NOT NULL,
  context TEXT,
  request_id TEXT,
  correlation_id TEXT,
  user_ref TEXT,
  status INTEGER,
  duration_ms INTEGER
);
CREATE INDEX IF NOT EXISTS log_events_ts ON log_events (ts);
CREATE INDEX IF NOT EXISTS log_events_category_ts ON log_events (category, ts);
CREATE INDEX IF NOT EXISTS log_events_severity_ts ON log_events (severity, ts);
CREATE INDEX IF NOT EXISTS log_events_request ON log_events (request_id) WHERE request_id IS NOT NULL;
CREATE TABLE IF NOT EXISTS log_maintenance_runs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  started_at TEXT NOT NULL,
  finished_at TEXT,
  trigger TEXT NOT NULL CHECK (trigger IN ('SCHEDULED','MANUAL')),
  dry_run INTEGER NOT NULL,
  result TEXT NOT NULL CHECK (result IN ('RUNNING','OK','ERROR','SKIPPED')),
  deleted TEXT NOT NULL DEFAULT '{}',
  error TEXT,
  actor_ref TEXT
);
CREATE TABLE IF NOT EXISTS log_holds (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  category TEXT,
  from_ts TEXT NOT NULL,
  to_ts TEXT NOT NULL,
  reason TEXT NOT NULL,
  created_at TEXT NOT NULL,
  created_by TEXT,
  released_at TEXT
);
CREATE TABLE IF NOT EXISTS log_guard (id INTEGER PRIMARY KEY CHECK (id = 1), allow_delete INTEGER NOT NULL DEFAULT 0);
INSERT OR IGNORE INTO log_guard (id, allow_delete) VALUES (1, 0);
CREATE TABLE IF NOT EXISTS log_lock (name TEXT PRIMARY KEY, owner TEXT NOT NULL, until TEXT NOT NULL);
-- A log line is never edited, and security/audit lines are never deleted unless the maintenance (or an authorized
-- purge) raises the guard inside its own transaction.
CREATE TRIGGER IF NOT EXISTS log_events_immutable BEFORE UPDATE ON log_events
BEGIN SELECT RAISE(ABORT, 'log_events es de solo escritura'); END;
CREATE TRIGGER IF NOT EXISTS log_events_protected_delete BEFORE DELETE ON log_events
WHEN OLD.category IN ('SECURITY','AUDIT') AND (SELECT allow_delete FROM log_guard WHERE id = 1) = 0
BEGIN SELECT RAISE(ABORT, 'registro de seguridad o auditoría protegido'); END;
`;

export interface LogInput {
  category: LogCategory;
  severity: LogSeverity;
  /** Short machine name: «http.unhandled», «stripe.webhook», «auth.login_failed». */
  event: string;
  message: string;
  context?: Record<string, unknown> | undefined;
  status?: number | undefined;
  durationMs?: number | undefined;
  /** The account the event is about; stored only as a pseudonym. */
  userId?: string | null | undefined;
}

export interface LogRow {
  id: number;
  ts: string;
  category: LogCategory;
  severity: LogSeverity;
  event: string;
  message: string;
  context: unknown;
  requestId: string | null;
  correlationId: string | null;
  userRef: string | null;
  status: number | null;
  durationMs: number | null;
}

export interface LogQuery {
  category?: LogCategory | undefined;
  /** At least this severe. */
  minSeverity?: LogSeverity | undefined;
  since?: string | undefined;
  until?: string | undefined;
  q?: string | undefined;
  requestId?: string | undefined;
  /** Rows older than this id (paging). */
  beforeId?: number | undefined;
  limit?: number | undefined;
}

export interface MaintenanceResult {
  runId: number;
  dryRun: boolean;
  result: 'OK' | 'ERROR' | 'SKIPPED';
  /** Rows removed (or that would be removed in a dry run), per category. */
  deleted: Partial<Record<LogCategory, number>>;
  /** Rows kept only because of a legal hold. */
  held: number;
  error?: string;
  startedAt: string;
  finishedAt: string;
}

const MAINTENANCE_LOCK = 'logs.maintenance';
const BATCH = 1000;
const MAX_BATCHES_PER_CATEGORY = 100;
const LOCK_MS = 10 * 60_000;
const PENDING_MAX = 500;

export class LogStore {
  private readonly pending: Parameters<LogStore['insert']>[0][] = [];
  private salt: string | null = null;
  /** Called with each line worth the process output (WARN and above): the server sets it so docker logs keep a copy. */
  mirror: ((line: string) => void) | null = null;

  constructor(
    private readonly db: DatabaseSync,
    private now: () => Date = () => new Date(),
  ) {
    db.exec(SQL);
  }

  /** Tests and the relay's own clock: every timestamp comes from here. */
  setClock(now: () => Date): void {
    this.now = now;
  }

  // -- Writing ------------------------------------------------------------------------------------------------

  /** Pseudonym of an account: stable for the same account, meaningless without this server's salt. */
  userRef(userId: string): string {
    this.salt ??= this.setting('logs.salt') ?? this.newSalt();
    return createHmac('sha256', this.salt).update(userId).digest('hex').slice(0, 16);
  }

  private newSalt(): string {
    const salt = randomBytes(32).toString('hex');
    this.db.prepare('INSERT OR IGNORE INTO server_settings (key, value, updated_at) VALUES (?, ?, ?)').run('logs.salt', salt, this.now().toISOString());
    return this.setting('logs.salt') ?? salt;
  }

  private setting(key: string): string | null {
    return (this.db.prepare('SELECT value FROM server_settings WHERE key = ?').get(key) as { value: string } | undefined)?.value ?? null;
  }

  private putSetting(key: string, value: string): void {
    this.db.prepare('INSERT INTO server_settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at').run(key, value, this.now().toISOString());
  }

  /**
   * Records one event. Never throws: logging must not break what it observes. When the database is busy or
   * failing the event waits in a small in-memory buffer and is written with the next one; WARN and above are also
   * printed as a JSON line so a copy survives in the container's own logs.
   */
  record(input: LogInput): void {
    const ctx = requestContext.getStore();
    const row = {
      ts: this.now().toISOString(),
      category: input.category,
      severity: input.severity,
      event: sanitizeText(input.event, 80),
      message: sanitizeText(input.message, 400),
      context: input.context ? JSON.stringify(redact(input.context)).slice(0, 4000) : null,
      requestId: ctx?.requestId ?? null,
      correlationId: ctx?.correlationId ?? null,
      userRef: input.userId ? this.userRef(input.userId) : (ctx?.userRef ?? null),
      status: input.status ?? null,
      durationMs: input.durationMs !== undefined ? Math.max(0, Math.round(input.durationMs)) : null,
    };
    if (SEVERITY_RANK[input.severity] >= SEVERITY_RANK.WARN && this.mirror) {
      try {
        this.mirror(JSON.stringify({ level: input.severity, cat: input.category, event: row.event, msg: row.message, req: row.requestId, status: row.status }));
      } catch {
        // The copy is a courtesy.
      }
    }
    this.pending.push(row);
    this.flush();
  }

  /** Writes what is waiting; what cannot be written stays (up to a limit) for the next attempt. */
  flush(): void {
    while (this.pending.length > 0) {
      try {
        this.insert(this.pending[0]!);
        this.pending.shift();
      } catch {
        if (this.pending.length > PENDING_MAX) this.pending.splice(0, this.pending.length - PENDING_MAX);
        return;
      }
    }
  }

  get waiting(): number {
    return this.pending.length;
  }

  private insert(r: { ts: string; category: LogCategory; severity: LogSeverity; event: string; message: string; context: string | null; requestId: string | null; correlationId: string | null; userRef: string | null; status: number | null; durationMs: number | null }): void {
    this.db
      .prepare('INSERT INTO log_events (ts, category, severity, event, message, context, request_id, correlation_id, user_ref, status, duration_ms) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(r.ts, r.category, r.severity, r.event, r.message, r.context, r.requestId, r.correlationId, r.userRef, r.status, r.durationMs);
  }

  // -- Reading (administrators only: the routes check) ------------------------------------------------------------

  query(q: LogQuery): LogRow[] {
    const where: string[] = [];
    const args: (string | number)[] = [];
    if (q.category) {
      where.push('category = ?');
      args.push(q.category);
    }
    if (q.minSeverity) {
      const allowed = LOG_SEVERITIES.filter((s) => SEVERITY_RANK[s] >= SEVERITY_RANK[q.minSeverity!]);
      where.push(`severity IN (${allowed.map(() => '?').join(',')})`);
      args.push(...allowed);
    }
    if (q.since) {
      where.push('ts >= ?');
      args.push(q.since);
    }
    if (q.until) {
      where.push('ts <= ?');
      args.push(q.until);
    }
    if (q.requestId) {
      where.push('request_id = ?');
      args.push(q.requestId);
    }
    if (q.beforeId) {
      where.push('id < ?');
      args.push(q.beforeId);
    }
    if (q.q) {
      const like = `%${q.q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
      where.push("(message LIKE ? ESCAPE '\\' OR event LIKE ? ESCAPE '\\' OR context LIKE ? ESCAPE '\\' OR request_id LIKE ? ESCAPE '\\')");
      args.push(like, like, like, like);
    }
    const limit = Math.min(Math.max(q.limit ?? 50, 1), 200);
    const rows = this.db.prepare(`SELECT * FROM log_events ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY id DESC LIMIT ?`).all(...args, limit) as Record<string, unknown>[];
    return rows.map((r) => ({
      id: Number(r.id),
      ts: String(r.ts),
      category: r.category as LogCategory,
      severity: r.severity as LogSeverity,
      event: String(r.event),
      message: String(r.message),
      context: r.context ? (JSON.parse(String(r.context)) as unknown) : null,
      requestId: (r.request_id as string | null) ?? null,
      correlationId: (r.correlation_id as string | null) ?? null,
      userRef: (r.user_ref as string | null) ?? null,
      status: r.status === null ? null : Number(r.status),
      durationMs: r.duration_ms === null ? null : Number(r.duration_ms),
    }));
  }

  /** Counts, approximate size per category and the state of the maintenance. */
  stats(): {
    total: number;
    waiting: number;
    databaseBytes: number | null;
    categories: { category: LogCategory; count: number; errors24h: number; oldest: string | null; newest: string | null; approxBytes: number; retentionDays: number | null }[];
    retention: Retention;
    holds: { id: number; category: LogCategory | null; from: string; to: string; reason: string }[];
    lastRun: ReturnType<LogStore['runs']>[number] | null;
    nextRunAt: string | null;
    /** Audit lines that will expire within 30 days and are not held: export them first if you want a copy. */
    auditExpiringSoon: number;
  } {
    const day = new Date(this.now().getTime() - 86_400_000).toISOString();
    const retention = this.retention();
    const categories = LOG_CATEGORIES.map((category) => {
      const r = this.db
        .prepare("SELECT count(*) AS n, min(ts) AS oldest, max(ts) AS newest, COALESCE(sum(length(message) + COALESCE(length(context), 0) + length(event) + 120), 0) AS bytes, COALESCE(sum(CASE WHEN severity IN ('WARN','ERROR','FATAL') AND ts >= ? THEN 1 ELSE 0 END), 0) AS errs FROM log_events WHERE category = ?")
        .get(day, category) as { n: number; oldest: string | null; newest: string | null; bytes: number; errs: number };
      return { category, count: Number(r.n), errors24h: Number(r.errs), oldest: r.oldest, newest: r.newest, approxBytes: Number(r.bytes), retentionDays: retention[category] };
    });
    let databaseBytes: number | null = null;
    try {
      const pages = this.db.prepare('PRAGMA page_count').get() as { page_count: number };
      const size = this.db.prepare('PRAGMA page_size').get() as { page_size: number };
      databaseBytes = Number(pages.page_count) * Number(size.page_size);
    } catch {
      databaseBytes = null;
    }
    const holds = (this.db.prepare('SELECT id, category, from_ts, to_ts, reason FROM log_holds WHERE released_at IS NULL ORDER BY id').all() as { id: number; category: LogCategory | null; from_ts: string; to_ts: string; reason: string }[]).map((h) => ({ id: Number(h.id), category: h.category, from: h.from_ts, to: h.to_ts, reason: h.reason }));
    const soonCutoff = new Date(this.now().getTime() - (AUDIT_MIN_PURGE_DAYS - 30) * 86_400_000).toISOString();
    const auditExpiringSoon = Number((this.db.prepare(`SELECT count(*) AS n FROM log_events WHERE category = 'AUDIT' AND ts < ? AND ${this.heldSql}`).get(soonCutoff) as { n: number }).n);
    return { auditExpiringSoon, total: categories.reduce((s, c) => s + c.count, 0), waiting: this.pending.length, databaseBytes, categories, retention, holds, lastRun: this.runs(1)[0] ?? null, nextRunAt: this.setting('logs.next_run') };
  }

  runs(limit = 20): { id: number; startedAt: string; finishedAt: string | null; trigger: string; dryRun: boolean; result: string; deleted: Record<string, number>; error: string | null }[] {
    return (this.db.prepare('SELECT * FROM log_maintenance_runs ORDER BY id DESC LIMIT ?').all(Math.min(limit, 100)) as Record<string, unknown>[]).map((r) => ({
      id: Number(r.id),
      startedAt: String(r.started_at),
      finishedAt: (r.finished_at as string | null) ?? null,
      trigger: String(r.trigger),
      dryRun: Number(r.dry_run) === 1,
      result: String(r.result),
      deleted: JSON.parse(String(r.deleted)) as Record<string, number>,
      error: (r.error as string | null) ?? null,
    }));
  }

  // -- Retention policy ---------------------------------------------------------------------------------------------

  retention(): Retention {
    const raw = this.setting('logs.retention');
    let saved: Partial<Record<LogCategory, number | null>> = {};
    try {
      saved = raw ? (JSON.parse(raw) as typeof saved) : {};
    } catch {
      saved = {};
    }
    const out: Record<LogCategory, number | null> = { ...DEFAULT_RETENTION }; // AUDIT stays at its fixed year
    for (const c of LOG_CATEGORIES) {
      const v = saved[c];
      if (c !== 'AUDIT' && typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= 3650) out[c] = v;
    }
    return out;
  }

  /** The audit trail has no automatic expiry: only the other categories can be changed. */
  setRetention(category: LogCategory, days: number): void {
    if (category === 'AUDIT') throw new Error('La auditoría vence a los 365 días y no se cambia; para conservar un periodo usa una retención legal');
    if (!Number.isInteger(days) || days < 1 || days > 3650) throw new Error('Los días deben estar entre 1 y 3650');
    this.putSetting('logs.retention', JSON.stringify({ ...this.retention(), [category]: days }));
  }

  addHold(input: { category: LogCategory | null; from: string; to: string; reason: string; actorRef?: string | null }): number {
    const reason = sanitizeText(input.reason, 200);
    if (!reason.trim()) throw new Error('Escribe el motivo de la retención legal');
    if (Number.isNaN(Date.parse(input.from)) || Number.isNaN(Date.parse(input.to)) || input.from > input.to) throw new Error('Rango de fechas inválido');
    const r = this.db.prepare('INSERT INTO log_holds (category, from_ts, to_ts, reason, created_at, created_by) VALUES (?, ?, ?, ?, ?, ?)').run(input.category, input.from, input.to, reason, this.now().toISOString(), input.actorRef ?? null);
    return Number(r.lastInsertRowid);
  }

  releaseHold(id: number): boolean {
    return Number(this.db.prepare('UPDATE log_holds SET released_at = ? WHERE id = ? AND released_at IS NULL').run(this.now().toISOString(), id).changes) > 0;
  }

  // -- Maintenance ----------------------------------------------------------------------------------------------------

  private acquire(owner: string): boolean {
    const at = this.now().toISOString();
    const until = new Date(this.now().getTime() + LOCK_MS).toISOString();
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const row = this.db.prepare('SELECT owner, until FROM log_lock WHERE name = ?').get(MAINTENANCE_LOCK) as { owner: string; until: string } | undefined;
      if (row && row.until > at) {
        this.db.exec('ROLLBACK');
        return false;
      }
      this.db.prepare('INSERT INTO log_lock (name, owner, until) VALUES (?, ?, ?) ON CONFLICT (name) DO UPDATE SET owner = excluded.owner, until = excluded.until').run(MAINTENANCE_LOCK, owner, until);
      this.db.exec('COMMIT');
      return true;
    } catch (e) {
      this.db.exec('ROLLBACK');
      throw e;
    }
  }

  private release(owner: string): void {
    this.db.prepare('DELETE FROM log_lock WHERE name = ? AND owner = ?').run(MAINTENANCE_LOCK, owner);
  }

  private heldSql = `NOT EXISTS (SELECT 1 FROM log_holds h WHERE h.released_at IS NULL AND (h.category IS NULL OR h.category = log_events.category) AND log_events.ts >= h.from_ts AND log_events.ts <= h.to_ts)`;

  private countExpired(category: LogCategory, cutoff: string): { expired: number; held: number } {
    const expired = Number((this.db.prepare(`SELECT count(*) AS n FROM log_events WHERE category = ? AND ts < ? AND ${this.heldSql}`).get(category, cutoff) as { n: number }).n);
    const all = Number((this.db.prepare('SELECT count(*) AS n FROM log_events WHERE category = ? AND ts < ?').get(category, cutoff) as { n: number }).n);
    return { expired, held: all - expired };
  }

  /** One bounded batch inside its own transaction; the guard is raised and lowered in that same transaction. */
  private deleteBatch(category: LogCategory, cutoff: string): number {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const protectedCategory = PROTECTED.includes(category);
      if (protectedCategory) this.db.prepare('UPDATE log_guard SET allow_delete = 1 WHERE id = 1').run();
      const r = this.db.prepare(`DELETE FROM log_events WHERE id IN (SELECT id FROM log_events WHERE category = ? AND ts < ? AND ${this.heldSql} ORDER BY id LIMIT ?)`).run(category, cutoff, BATCH);
      if (protectedCategory) this.db.prepare('UPDATE log_guard SET allow_delete = 0 WHERE id = 1').run();
      this.db.exec('COMMIT');
      return Number(r.changes);
    } catch (e) {
      this.db.exec('ROLLBACK');
      throw e;
    }
  }

  /**
   * Applies the retention: removes what expired in bounded batches (no giant DELETE), skipping legal holds and
   * never touching the audit trail. Idempotent (a second run finds nothing), guarded by a lock so two runs never
   * overlap, and recorded either way. `dryRun` only counts.
   */
  runMaintenance(options: { dryRun: boolean; trigger: 'SCHEDULED' | 'MANUAL'; actorRef?: string | null; owner?: string }): MaintenanceResult {
    const owner = options.owner ?? randomUUID();
    const startedAt = this.now().toISOString();
    const runId = Number(this.db.prepare("INSERT INTO log_maintenance_runs (started_at, trigger, dry_run, result, actor_ref) VALUES (?, ?, ?, 'RUNNING', ?)").run(startedAt, options.trigger, options.dryRun ? 1 : 0, options.actorRef ?? null).lastInsertRowid);
    const finish = (result: 'OK' | 'ERROR' | 'SKIPPED', deleted: MaintenanceResult['deleted'], held: number, error?: string): MaintenanceResult => {
      const finishedAt = this.now().toISOString();
      this.db.prepare('UPDATE log_maintenance_runs SET finished_at = ?, result = ?, deleted = ?, error = ? WHERE id = ?').run(finishedAt, result, JSON.stringify(deleted), error ?? null, runId);
      return { runId, dryRun: options.dryRun, result, deleted, held, ...(error ? { error } : {}), startedAt, finishedAt };
    };
    if (!this.acquire(owner)) return finish('SKIPPED', {}, 0, 'Otra limpieza está en curso');
    const deleted: MaintenanceResult['deleted'] = {};
    let held = 0;
    try {
      const retention = this.retention();
      for (const category of LOG_CATEGORIES) {
        const days = retention[category];
        if (days === null) continue;
        const cutoff = new Date(this.now().getTime() - days * 86_400_000).toISOString();
        const counts = this.countExpired(category, cutoff);
        held += counts.held;
        if (options.dryRun) {
          if (counts.expired > 0) deleted[category] = counts.expired;
          continue;
        }
        let total = 0;
        for (let i = 0; i < MAX_BATCHES_PER_CATEGORY; i++) {
          const n = this.deleteBatch(category, cutoff);
          total += n;
          if (n < BATCH) break;
        }
        if (total > 0) deleted[category] = total;
      }
      if (!options.dryRun && (deleted.AUDIT ?? 0) > 0) {
        // The expiry of audit lines is itself audited (who ran it: the scheduler or an administrator).
        this.record({ category: 'AUDIT', severity: 'WARN', event: 'audit.expired', message: `Venció la auditoría de más de ${AUDIT_MIN_PURGE_DAYS} días: ${deleted.AUDIT} registros`, context: { deleted: deleted.AUDIT, trigger: options.trigger, actor: options.actorRef ?? null } });
      }
      if (!options.dryRun) {
        try {
          this.db.exec('PRAGMA wal_checkpoint(PASSIVE)');
        } catch {
          // A checkpoint is housekeeping.
        }
        if (options.trigger === 'SCHEDULED') this.putSetting('logs.next_run', new Date(this.now().getTime() + 6 * 3_600_000).toISOString());
      }
      return finish('OK', deleted, held);
    } catch (e) {
      // Nothing is half-deleted: each batch is its own transaction. The run is recorded and the next one retries.
      this.db.prepare('UPDATE log_guard SET allow_delete = 0 WHERE id = 1').run();
      return finish('ERROR', deleted, held, sanitizeText(e));
    } finally {
      this.release(owner);
    }
  }

  /**
   * Exports rows of a category (the audit trail before an authorized purge), oldest first. OPS-004: `after` is a
   * stable cursor (the last id already received), and `hasMore` says whether a page is the whole story.
   */
  export(category: LogCategory, options: { until?: string; limit?: number; after?: number } = {}): { events: LogRow[]; hasMore: boolean; nextAfter: number | null } {
    const limit = Math.min(options.limit ?? 5000, 20_000);
    const rows = this.db
      .prepare(`SELECT id FROM log_events WHERE category = ? AND id > ? ${options.until ? 'AND ts <= ?' : ''} ORDER BY id ASC LIMIT ?`)
      .all(...(options.until ? [category, options.after ?? 0, options.until, limit + 1] : [category, options.after ?? 0, limit + 1])) as { id: number }[];
    const page = rows.slice(0, limit);
    return { events: page.length === 0 ? [] : this.rowsByIds(page.map((r) => Number(r.id))), hasMore: rows.length > limit, nextAfter: page.length === 0 ? null : Number(page[page.length - 1]!.id) };
  }

  private rowsByIds(ids: number[]): LogRow[] {
    const out: LogRow[] = [];
    for (let i = 0; i < ids.length; i += 200) {
      const chunk = ids.slice(i, i + 200);
      const rows = this.db.prepare(`SELECT * FROM log_events WHERE id IN (${chunk.map(() => '?').join(',')}) ORDER BY id`).all(...chunk) as Record<string, unknown>[];
      for (const r of rows) {
        out.push({ id: Number(r.id), ts: String(r.ts), category: r.category as LogCategory, severity: r.severity as LogSeverity, event: String(r.event), message: String(r.message), context: r.context ? (JSON.parse(String(r.context)) as unknown) : null, requestId: (r.request_id as string | null) ?? null, correlationId: (r.correlation_id as string | null) ?? null, userRef: (r.user_ref as string | null) ?? null, status: r.status === null ? null : Number(r.status), durationMs: r.duration_ms === null ? null : Number(r.duration_ms) });
      }
    }
    return out;
  }

  /**
   * Authorized purge of the audit trail: only lines older than a year, never held ones, and the purge itself is
   * written to the audit trail. The caller checks the administrator and the typed confirmation.
   */
  purgeAudit(options: { olderThanDays: number; actorRef: string | null }): number {
    if (!Number.isInteger(options.olderThanDays) || options.olderThanDays < AUDIT_MIN_PURGE_DAYS) throw new Error(`Solo se puede eliminar auditoría con más de ${AUDIT_MIN_PURGE_DAYS} días`);
    const cutoff = new Date(this.now().getTime() - options.olderThanDays * 86_400_000).toISOString();
    let total = 0;
    for (let i = 0; i < MAX_BATCHES_PER_CATEGORY; i++) {
      const n = this.deleteBatch('AUDIT', cutoff);
      total += n;
      if (n < BATCH) break;
    }
    this.record({ category: 'AUDIT', severity: 'WARN', event: 'audit.purged', message: `Se eliminaron ${total} registros de auditoría anteriores a ${cutoff.slice(0, 10)}`, context: { deleted: total, cutoff, actor: options.actorRef } });
    return total;
  }
}

/**
 * The relay's older `audit` table keeps feeding its own features (security notices, mail counters); every entry is
 * also written here, in the right category, so the administrator sees one timeline.
 */
export function classifyAuditAction(action: string): { category: LogCategory; severity: LogSeverity } {
  if (/^(LOGIN_|LOGOUT|DEVICE_|PASSKEY_|PASSWORD_|TOTP_|ACCOUNT_LOCKED|SHORTCUT_TOKEN_|ACCESS_|VAULT_)/.test(action)) {
    return { category: 'SECURITY', severity: /FAILED|LOCKED|REJECTED|REVOKED/.test(action) ? 'WARN' : 'INFO' };
  }
  if (/^MAIL_/.test(action)) return { category: 'AUTOMATION', severity: action === 'MAIL_FAILED' ? 'ERROR' : 'INFO' };
  if (/^SHORTCUT_TRANSACTION_/.test(action)) return { category: 'AUTOMATION', severity: action.endsWith('REJECTED') ? 'WARN' : 'INFO' };
  if (/^MONITORING_(DELIVERY_ATTEMPT|DEDUPED|SUPPRESSED|TRIGGERED|TRIGGERED_AGAIN|RESOLVED)$/.test(action)) return { category: 'AUTOMATION', severity: 'INFO' };
  return { category: 'AUDIT', severity: 'INFO' };
}

// ---------------------------------------------------------------------------------------------------------------
// A process-wide handle so low-level modules (payments, mail, market…) can log without being passed a logger.

let active: LogStore | null = null;
export const setActiveLogs = (store: LogStore | null): void => {
  active = store;
};
/** Never throws; without a store (tests, scripts) it does nothing. */
export const opLog = (input: LogInput): void => {
  try {
    active?.record(input);
  } catch {
    // Logging never breaks the caller.
  }
};
