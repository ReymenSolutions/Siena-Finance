import { ChatStore } from './agent/chat-store';
import { AdvancedStore } from './agent/advanced-store';
import { LogStore, classifyAuditAction } from './logs';
import { MonitoringStore } from './agent/monitoring-store';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';

/**
 * The relay's own tiny database. It never holds a ledger: only devices and
 * integrations (secrets hashed), the minimal pending events until the phone
 * downloads them, the event ids already seen (replay protection) and an audit
 * trail without payloads or secrets.
 */
const SCHEMA = `
-- People with an account on this server. Passwords: scrypt hashes only.
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  -- Login name: an email address (lower case). The owner migrated from the single-password setup may have «admin».
  email TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'MEMBER' CHECK (role IN ('ADMIN', 'MEMBER')),
  -- Vault space of the user's personal data: '' for the owner from before accounts, the user id otherwise.
  personal_space TEXT NOT NULL UNIQUE,
  -- 1 for the owner migrated from the single-password setup (keeps the browser's existing local data).
  legacy INTEGER NOT NULL DEFAULT 0,
  failed_logins INTEGER NOT NULL DEFAULT 0,
  locked_until TEXT,
  -- Two-step verification (TOTP): secret encrypted with the server key; recovery codes hashed.
  totp_secret TEXT,
  totp_enabled_at TEXT,
  totp_last_step INTEGER,
  recovery_codes TEXT,
  password_changed_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  last_login_at TEXT,
  disabled_at TEXT,
  -- Siena+ (phase 1: given by an admin). plan_until: last day (YYYY-MM-DD), null = no end.
  plan TEXT NOT NULL DEFAULT 'FREE' CHECK (plan IN ('FREE', 'PLUS')),
  plan_until TEXT,
  -- AI uses a month set by an admin for this account (null: the plan's).
  ai_quota INTEGER,
  -- When the person saw (or skipped) the guided tour «Conoce Siena»; null: not yet, on any device.
  tour_done_at TEXT,
  -- An admin blocked this account's use of the AI (an entitlement override, whatever the plan).
  ai_blocked INTEGER NOT NULL DEFAULT 0,
  -- The person's choice: send to the AI what its features need («IA en la nube»), on all their devices.
  ai_cloud INTEGER NOT NULL DEFAULT 1,
  -- How the account was created: null (invited or before), 'GROUP' (a group link), 'OPEN' (open sign-up).
  joined_via TEXT,
  stripe_customer_id TEXT
);
-- Single-use links: password reset and invitations. Only hashes are stored.
CREATE TABLE IF NOT EXISTS user_tokens (
  token_hash TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('RESET', 'INVITE')),
  user_id TEXT REFERENCES users (id),
  email TEXT,
  role TEXT CHECK (role IS NULL OR role IN ('ADMIN', 'MEMBER')),
  created_by TEXT,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  used_at TEXT
);
CREATE INDEX IF NOT EXISTS user_tokens_user ON user_tokens (user_id, kind);
CREATE TABLE IF NOT EXISTS devices (
  id TEXT PRIMARY KEY,
  -- Owner of the device or browser session; NULL for guests of a shared space and for setups without accounts.
  user_id TEXT REFERENCES users (id),
  name TEXT NOT NULL,
  secret_hash TEXT NOT NULL,
  push_token TEXT,
  -- 1: push notifications without amounts or merchants (they show on the lock screen).
  push_discreet INTEGER NOT NULL DEFAULT 1,
  -- Set for devices that joined through an invitation: they only reach that shared space.
  space_id TEXT,
  -- 'app' (paired phone, secret in its keychain) or 'web' (browser session, secret in an HttpOnly cookie).
  kind TEXT NOT NULL DEFAULT 'app' CHECK (kind IN ('app', 'web')),
  label TEXT,
  expires_at TEXT,
  rotated_at TEXT,
  -- The previous secret stays valid a few seconds after a rotation (requests already in flight).
  prev_secret_hash TEXT,
  prev_valid_until TEXT,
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
  revoked_at TEXT,
  -- Why the last call was refused (no amounts or merchants), to diagnose a Shortcut from the app.
  last_error TEXT,
  last_error_at TEXT
);
CREATE TABLE IF NOT EXISTS inbox (
  id TEXT PRIMARY KEY,
  integration_id TEXT NOT NULL REFERENCES integrations (id),
  event_id TEXT NOT NULL,
  payload TEXT NOT NULL,
  received_at TEXT NOT NULL,
  leased_by TEXT,
  leased_until TEXT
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
-- space_id '' is the owner's personal space; others are shared spaces.
CREATE TABLE IF NOT EXISTS vaults (
  space_id TEXT NOT NULL,
  version INTEGER NOT NULL,
  device_id TEXT NOT NULL,
  device_name TEXT NOT NULL,
  size INTEGER NOT NULL,
  envelope TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (space_id, version)
);
-- Shared spaces: which devices may read/write each one. Names stay on the phones.
CREATE TABLE IF NOT EXISTS spaces (
  id TEXT PRIMARY KEY,
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS space_members (
  space_id TEXT NOT NULL REFERENCES spaces (id),
  device_id TEXT NOT NULL REFERENCES devices (id),
  role TEXT NOT NULL DEFAULT 'EDITOR' CHECK (role IN ('EDITOR', 'VIEWER')),
  joined_at TEXT NOT NULL,
  PRIMARY KEY (space_id, device_id)
);
CREATE TABLE IF NOT EXISTS space_invites (
  code_hash TEXT PRIMARY KEY,
  space_id TEXT NOT NULL REFERENCES spaces (id),
  created_by TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'EDITOR' CHECK (role IN ('EDITOR', 'VIEWER')),
  expires_at TEXT NOT NULL,
  used_at TEXT
);
-- Passkeys (Face ID, Touch ID, Windows Hello…): sign in with the device's
-- authenticator. Only the public key is stored; the private key never leaves the device.
CREATE TABLE IF NOT EXISTS user_passkeys (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users (id),
  public_key TEXT NOT NULL,
  counter INTEGER NOT NULL DEFAULT 0,
  transports TEXT,
  name TEXT NOT NULL,
  created_at TEXT NOT NULL,
  last_used_at TEXT
);
CREATE INDEX IF NOT EXISTS user_passkeys_user ON user_passkeys (user_id);
-- Account sync (docs/adr/0003): each person's personal data, one row per record,
-- tied to the account (never to an id sent by the app). body: the row's JSON,
-- encrypted with the server key when there is one ('v1.' prefix).
CREATE TABLE IF NOT EXISTS account_rows (
  user_id TEXT NOT NULL,
  tbl TEXT NOT NULL,
  row_id TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted INTEGER NOT NULL DEFAULT 0,
  seq INTEGER NOT NULL,
  body TEXT NOT NULL,
  PRIMARY KEY (user_id, tbl, row_id)
);
CREATE INDEX IF NOT EXISTS account_rows_seq ON account_rows (user_id, seq);
-- Last sequence given per account (a pull asks «everything after N»).
CREATE TABLE IF NOT EXISTS account_seq (
  user_id TEXT PRIMARY KEY,
  seq INTEGER NOT NULL
);
-- «Solicitar acceso» from the sign-in page: someone without an account asks; an
-- admin approves (an invitation is created) or rejects. One pending per email.
CREATE TABLE IF NOT EXISTS access_requests (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL,
  name TEXT NOT NULL,
  message TEXT,
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'APPROVED', 'REJECTED')),
  created_at TEXT NOT NULL,
  decided_at TEXT,
  decided_by TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS access_requests_pending ON access_requests (email) WHERE status = 'PENDING';
-- AI uses per account and month (the server's month): only counts, never what was asked.
CREATE TABLE IF NOT EXISTS ai_usage (
  user_id TEXT NOT NULL REFERENCES users (id),
  month TEXT NOT NULL,
  units INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, month)
);
-- Tokens the AI really spent per month and model (counts only, never what was asked): the admin's cost estimate.
CREATE TABLE IF NOT EXISTS ai_tokens (
  month TEXT NOT NULL,
  model TEXT NOT NULL,
  input_tokens INTEGER NOT NULL DEFAULT 0,
  output_tokens INTEGER NOT NULL DEFAULT 0,
  calls INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (month, model)
);
-- Siena+ promo codes an admin hands out: each gives days of Siena+, a limited number of times.
CREATE TABLE IF NOT EXISTS promo_codes (
  code TEXT PRIMARY KEY,
  days INTEGER NOT NULL CHECK (days > 0),
  max_uses INTEGER CHECK (max_uses IS NULL OR max_uses > 0),
  uses INTEGER NOT NULL DEFAULT 0,
  expires_on TEXT,
  note TEXT,
  created_by TEXT,
  created_at TEXT NOT NULL,
  disabled_at TEXT
);
-- Who used which code (once per account).
CREATE TABLE IF NOT EXISTS promo_redemptions (
  code TEXT NOT NULL REFERENCES promo_codes (code),
  user_id TEXT NOT NULL REFERENCES users (id),
  at TEXT NOT NULL,
  PRIMARY KEY (code, user_id)
);
-- Siena+ periods (billing, src/billing.ts): who gave them (an admin, a promo code, later the App
-- Store or a card payment), from when and until when. The plan of an account is derived from these.
CREATE TABLE IF NOT EXISTS subscriptions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users (id),
  plan TEXT NOT NULL CHECK (plan IN ('PLUS')),
  source TEXT NOT NULL CHECK (source IN ('ADMIN', 'PROMO', 'APP_STORE', 'STRIPE', 'MERCADO_PAGO')),
  status TEXT NOT NULL CHECK (status IN ('ACTIVE', 'CANCELED')),
  -- Days (YYYY-MM-DD) in the server's calendar; ends_on null: no end.
  starts_on TEXT NOT NULL,
  ends_on TEXT,
  -- The promo code, or the store's transaction id.
  external_ref TEXT,
  created_by TEXT,
  created_at TEXT NOT NULL,
  canceled_at TEXT
);
CREATE INDEX IF NOT EXISTS subscriptions_user ON subscriptions (user_id, status);
-- Mercado Pago payments already turned into Siena+ days (src/mp-payments.ts): one row per payment id, so a
-- notification that arrives twice (they do) grants once.
CREATE TABLE IF NOT EXISTS mp_payments (
  payment_id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  interval TEXT NOT NULL,
  at TEXT NOT NULL
);
-- Card payments (src/payments.ts). Every Stripe event is handled once (its id is kept), and each Stripe
-- subscription remembers the time of the newest event applied, so a late old event cannot undo a newer one.
CREATE TABLE IF NOT EXISTS stripe_events (
  id TEXT PRIMARY KEY,
  type TEXT NOT NULL,
  at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS stripe_subscriptions (
  sub_id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  last_event INTEGER NOT NULL,
  -- MONTH or YEAR, and what its last invoice charged (centavos): for the sales dashboard's recurring revenue.
  term TEXT,
  last_amount INTEGER
);
-- Every charge that gave Siena+ (src/sales.ts reads it): the money, not the days. One row per Stripe invoice,
-- Stripe one-time checkout or Mercado Pago payment; a refund marks its row instead of deleting it.
CREATE TABLE IF NOT EXISTS sales (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  provider TEXT NOT NULL CHECK (provider IN ('STRIPE', 'MERCADO_PAGO')),
  mode TEXT NOT NULL CHECK (mode IN ('SUBSCRIPTION', 'ONE_TIME')),
  term TEXT NOT NULL CHECK (term IN ('MONTH', 'YEAR', 'LIFETIME')),
  -- MXN centavos.
  amount INTEGER NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('PAID', 'REFUNDED')),
  -- The provider's payment (Stripe payment_intent / invoice, Mercado Pago payment id): how a refund finds its sale.
  ref TEXT,
  at TEXT NOT NULL,
  refunded_at TEXT
);
CREATE INDEX IF NOT EXISTS sales_at ON sales (at);
CREATE INDEX IF NOT EXISTS sales_ref ON sales (ref);
-- Group invitation links: one link for many people (a Facebook group), with a cap and an end date.
-- The token is kept so the admin can copy the link again; it only creates accounts within its cap.
CREATE TABLE IF NOT EXISTS group_invites (
  token TEXT PRIMARY KEY,
  note TEXT,
  max_uses INTEGER NOT NULL,
  uses INTEGER NOT NULL DEFAULT 0,
  ai_quota INTEGER,
  expires_at TEXT NOT NULL,
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  disabled_at TEXT
);
-- Sign-ups waiting for their email to be confirmed (group link or open sign-up). Only hashes.
CREATE TABLE IF NOT EXISTS pending_signups (
  token_hash TEXT PRIMARY KEY,
  email TEXT NOT NULL,
  name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  source TEXT NOT NULL CHECK (source IN ('GROUP', 'OPEN')),
  group_token TEXT,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  used_at TEXT
);
-- «Enviar comentario»: bugs and suggestions from inside the app, with an optional screenshot.
CREATE TABLE IF NOT EXISTS feedback (
  id TEXT PRIMARY KEY,
  user_id TEXT,
  kind TEXT NOT NULL CHECK (kind IN ('BUG', 'IDEA', 'OTHER')),
  message TEXT NOT NULL,
  screen TEXT,
  app_version TEXT,
  platform TEXT,
  image TEXT,
  image_type TEXT,
  status TEXT NOT NULL DEFAULT 'NEW' CHECK (status IN ('NEW', 'READ', 'DONE')),
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS feedback_created ON feedback (created_at);
CREATE TABLE IF NOT EXISTS agent_runs (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  body TEXT NOT NULL,
  UNIQUE (user_id, id)
);
CREATE INDEX IF NOT EXISTS agent_runs_owner_date ON agent_runs (user_id, created_at);
CREATE TABLE IF NOT EXISTS agent_proposals (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  run_id TEXT NOT NULL,
  idempotency_key TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','ACCEPTED','REJECTED','EXPIRED','SUPERSEDED')),
  created_at TEXT NOT NULL, expires_at TEXT NOT NULL, decision_at TEXT,
  body TEXT NOT NULL,
  FOREIGN KEY (user_id, run_id) REFERENCES agent_runs (user_id, id),
  UNIQUE (user_id, idempotency_key)
);
CREATE INDEX IF NOT EXISTS agent_proposals_owner_status ON agent_proposals (user_id, status, created_at);
CREATE INDEX IF NOT EXISTS agent_proposals_expiry ON agent_proposals (user_id, expires_at);
CREATE TABLE IF NOT EXISTS server_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS audit (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at TEXT NOT NULL,
  action TEXT NOT NULL,
  device_id TEXT,
  integration_id TEXT,
  user_id TEXT
);
`;

export interface DeviceRow {
  id: string;
  user_id: string | null;
  name: string;
  secret_hash: string;
  push_token: string | null;
  push_discreet: number;
  space_id: string | null;
  kind: 'app' | 'web';
  label: string | null;
  created_at: string;
  last_seen_at: string | null;
  expires_at: string | null;
  rotated_at: string | null;
  prev_secret_hash: string | null;
  prev_valid_until: string | null;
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
  last_error: string | null;
  last_error_at: string | null;
}

/** How long a comment's screenshot is kept: after resolving it, and in any case. */
export const FEEDBACK_IMAGE_DONE_DAYS = 7;
export const FEEDBACK_IMAGE_MAX_DAYS = 90;

export type RelayAuditAction = 'ADVANCED_NAV_CAPTURE'|'ADVANCED_EXECUTION_LINK_CONFIRMED'|'ADVANCED_DAILY_NAV_OPT_IN'|'CHAT_ACTION_ACCEPTED'|'CHAT_ACTION_REJECTED'|'CHAT_CONVERSATION_DELETED'| 'MONITORING_RULE_COMMITTED'|'MONITORING_TRIGGERED'|'MONITORING_RESOLVED'|'MONITORING_TRIGGERED_AGAIN'|'MONITORING_DEDUPED'|'MONITORING_SUPPRESSED'|'MONITORING_DELIVERY_ATTEMPT'|'MONITORING_USER_ACTION'|'MONITORING_EXPLICIT_INTERPRETATION' | 'THESIS_REVISION_CONFIRMED' | 'THESIS_SUGGESTION_DECIDED' | 'THESIS_ASSOCIATED'
  | 'DEVICE_PAIRED'
  | 'SHORTCUT_CONNECTED'
  | 'SHORTCUT_TOKEN_CREATED'
  | 'SHORTCUT_TOKEN_REVOKED'
  | 'SHORTCUT_TRANSACTION_RECEIVED'
  | 'SHORTCUT_TRANSACTION_DUPLICATE'
  | 'SHORTCUT_TRANSACTION_REJECTED'
  | 'VAULT_UPLOADED'
  | 'SPACE_CREATED'
  | 'SPACE_INVITE_CREATED'
  | 'SPACE_JOINED'
  | 'SPACE_MEMBER_REMOVED'
  | 'SPACE_ROLE_CHANGED'
  | 'LOGIN_SUCCEEDED'
  | 'LOGIN_FAILED'
  | 'LOGIN_LOCKED'
  | 'LOGOUT'
  | 'DEVICE_REVOKED'
  | 'DEVICE_SECRET_ROTATED'
  | 'VAULT_DELETED'
  | 'SPACE_DELETED'
  | 'USER_CREATED'
  | 'USER_INVITED'
  | 'USER_DISABLED'
  | 'USER_ENABLED'
  | 'USER_EMAIL_CHANGED'
  | 'USER_PLAN_CHANGED'
  | 'AI_QUOTAS_CHANGED'
  | 'AI_PAUSED'
  | 'AI_RESUMED'
  | 'PROMO_CREATED'
  | 'PROMO_DISABLED'
  | 'PROMO_REDEEMED'
  | 'GROUP_INVITE_CREATED'
  | 'GROUP_INVITE_DISABLED'
  | 'SIGNUP_STARTED'
  | 'SIGNUP_COMPLETED'
  | 'SIGNUP_SETTINGS_CHANGED'
  | 'FEEDBACK_RECEIVED'
  | 'SUBSCRIPTION_GRANTED'
  | 'SUBSCRIPTION_CANCELED'
  | 'USER_AI_BLOCKED'
  | 'USER_AI_UNBLOCKED'
  | 'USER_DELETED'
  | 'USER_ROLE_CHANGED'
  | 'USER_NAME_CHANGED'
  | 'MAIL_SENT'
  | 'MAIL_FAILED'
  | 'PASSWORD_CHANGED'
  | 'PASSWORD_RESET_REQUESTED'
  | 'PASSWORD_RESET'
  | 'TOTP_ENABLED'
  | 'TOTP_DISABLED'
  | 'ACCOUNT_LOCKED'
  | 'PASSKEY_ADDED'
  | 'PASSKEY_REMOVED'
  | 'ACCESS_REQUESTED'
  | 'ACCESS_APPROVED'
  | 'ACCESS_REJECTED'
  | 'LOGS_MAINTENANCE_RUN'
  | 'LOGS_RETENTION_CHANGED'
  | 'LOGS_HOLD_CREATED'
  | 'LOGS_HOLD_RELEASED'
  | 'LOGS_EXPORTED';

export interface AccessRequestRow {
  id: string;
  email: string;
  name: string;
  message: string | null;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  created_at: string;
  decided_at: string | null;
  decided_by: string | null;
}

export type UserRole = 'ADMIN' | 'MEMBER';

export interface UserRow {
  id: string;
  email: string;
  name: string;
  password_hash: string;
  role: UserRole;
  personal_space: string;
  legacy: number;
  failed_logins: number;
  locked_until: string | null;
  totp_secret: string | null;
  totp_enabled_at: string | null;
  totp_last_step: number | null;
  recovery_codes: string | null;
  password_changed_at: string;
  created_at: string;
  last_login_at: string | null;
  disabled_at: string | null;
  plan: 'FREE' | 'PLUS';
  plan_until: string | null;
  ai_quota: number | null;
  tour_done_at: string | null;
  ai_blocked: number;
  ai_cloud: number;
  joined_via: 'GROUP' | 'OPEN' | null;
  /** The customer in Stripe (cus_…), set when the person first pays. */
  stripe_customer_id: string | null;
}

export interface GroupInviteRow {
  token: string;
  note: string | null;
  max_uses: number;
  uses: number;
  ai_quota: number | null;
  expires_at: string;
  created_by: string;
  created_at: string;
  disabled_at: string | null;
}

export interface PendingSignupRow {
  token_hash: string;
  email: string;
  name: string;
  password_hash: string;
  source: 'GROUP' | 'OPEN';
  group_token: string | null;
  created_at: string;
  expires_at: string;
  used_at: string | null;
}

export interface FeedbackRow {
  id: string;
  user_id: string | null;
  kind: 'BUG' | 'IDEA' | 'OTHER';
  message: string;
  screen: string | null;
  app_version: string | null;
  platform: string | null;
  image: string | null;
  image_type: string | null;
  status: 'NEW' | 'READ' | 'DONE';
  created_at: string;
}

export interface SubscriptionRow {
  id: string;
  user_id: string;
  plan: 'PLUS';
  source: 'ADMIN' | 'PROMO' | 'APP_STORE' | 'STRIPE' | 'MERCADO_PAGO';
  status: 'ACTIVE' | 'CANCELED';
  starts_on: string;
  ends_on: string | null;
  external_ref: string | null;
  created_by: string | null;
  created_at: string;
  canceled_at: string | null;
}

export interface SaleRow {
  id: string;
  user_id: string;
  provider: 'STRIPE' | 'MERCADO_PAGO';
  mode: 'SUBSCRIPTION' | 'ONE_TIME';
  term: 'MONTH' | 'YEAR' | 'LIFETIME';
  amount: number;
  status: 'PAID' | 'REFUNDED';
  ref: string | null;
  at: string;
  refunded_at: string | null;
}

export interface PromoCodeRow {
  code: string;
  days: number;
  max_uses: number | null;
  uses: number;
  expires_on: string | null;
  note: string | null;
  created_by: string | null;
  created_at: string;
  disabled_at: string | null;
}

export interface UserTokenRow {
  token_hash: string;
  kind: 'RESET' | 'INVITE';
  user_id: string | null;
  email: string | null;
  role: UserRole | null;
  created_by: string | null;
  created_at: string;
  expires_at: string;
  used_at: string | null;
}

export type SpaceRole = 'EDITOR' | 'VIEWER';

export interface PasskeyRow {
  id: string;
  user_id: string;
  public_key: string;
  counter: number;
  transports: string | null;
  name: string;
  created_at: string;
  last_used_at: string | null;
}

export interface VaultRow {
  version: number;
  device_name: string;
  size: number;
  created_at: string;
  envelope?: string;
}

export class RelayStore {
  private readonly db: DatabaseSync;
  readonly monitoring: MonitoringStore;
  readonly chat: ChatStore;
  readonly advanced: AdvancedStore;
  /** Operational logs and the audit trail (see logs.ts). */
  readonly logs: LogStore;

  constructor(path = ':memory:') {
    this.db = new DatabaseSync(path);
    this.db.exec('PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL;');
    this.migrate();
    this.db.exec(SCHEMA);
    this.migrateSubscriptions();
    this.migrateSubscriptionSources();
    this.monitoring = new MonitoringStore(this.db);
    this.chat = new ChatStore(this.db);
    this.advanced = new AdvancedStore(this.db);
    this.logs = new LogStore(this.db);
  }

  /** Relay databases created before shared spaces. */
  private migrate(): void {
    const columns = (table: string) => (this.db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).map((c) => c.name);
    if (columns('devices').length > 0 && !columns('devices').includes('space_id')) this.db.exec('ALTER TABLE devices ADD COLUMN space_id TEXT');
    if (columns('devices').length > 0 && !columns('devices').includes('kind')) {
      this.db.exec(`ALTER TABLE devices ADD COLUMN kind TEXT NOT NULL DEFAULT 'app' CHECK (kind IN ('app', 'web'));
        ALTER TABLE devices ADD COLUMN label TEXT; ALTER TABLE devices ADD COLUMN expires_at TEXT; ALTER TABLE devices ADD COLUMN rotated_at TEXT;
        ALTER TABLE devices ADD COLUMN prev_secret_hash TEXT; ALTER TABLE devices ADD COLUMN prev_valid_until TEXT;`);
    }
    if (columns('devices').length > 0 && !columns('devices').includes('user_id')) this.db.exec('ALTER TABLE devices ADD COLUMN user_id TEXT REFERENCES users (id)');
    if (columns('audit').length > 0 && !columns('audit').includes('user_id')) this.db.exec('ALTER TABLE audit ADD COLUMN user_id TEXT');
    // Purchases are leased to the device downloading them, so two open devices never both record one.
    if (columns('inbox').length > 0 && !columns('inbox').includes('leased_until')) this.db.exec('ALTER TABLE inbox ADD COLUMN leased_by TEXT; ALTER TABLE inbox ADD COLUMN leased_until TEXT;');
    if (columns('users').length > 0 && !columns('users').includes('plan')) {
      this.db.exec("ALTER TABLE users ADD COLUMN plan TEXT NOT NULL DEFAULT 'FREE' CHECK (plan IN ('FREE', 'PLUS')); ALTER TABLE users ADD COLUMN plan_until TEXT; ALTER TABLE users ADD COLUMN ai_quota INTEGER;");
    }
    if (columns('integrations').length > 0 && !columns('integrations').includes('last_error')) this.db.exec('ALTER TABLE integrations ADD COLUMN last_error TEXT; ALTER TABLE integrations ADD COLUMN last_error_at TEXT;');
    if (columns('users').length > 0 && !columns('users').includes('ai_blocked')) this.db.exec('ALTER TABLE users ADD COLUMN ai_blocked INTEGER NOT NULL DEFAULT 0');
    if (columns('users').length > 0 && !columns('users').includes('ai_cloud')) this.db.exec('ALTER TABLE users ADD COLUMN ai_cloud INTEGER NOT NULL DEFAULT 1');
    if (columns('users').length > 0 && !columns('users').includes('joined_via')) this.db.exec('ALTER TABLE users ADD COLUMN joined_via TEXT');
    if (columns('stripe_subscriptions').length > 0 && !columns('stripe_subscriptions').includes('term')) this.db.exec('ALTER TABLE stripe_subscriptions ADD COLUMN term TEXT');
    if (columns('stripe_subscriptions').length > 0 && !columns('stripe_subscriptions').includes('last_amount')) this.db.exec('ALTER TABLE stripe_subscriptions ADD COLUMN last_amount INTEGER');
    if (columns('users').length > 0 && !columns('users').includes('stripe_customer_id')) this.db.exec('ALTER TABLE users ADD COLUMN stripe_customer_id TEXT');
    // Accounts from before the tour already know Siena: only new ones get it.
    if (columns('users').length > 0 && !columns('users').includes('tour_done_at')) this.db.exec("ALTER TABLE users ADD COLUMN tour_done_at TEXT; UPDATE users SET tour_done_at = created_at;");
    if (columns('devices').length > 0 && !columns('devices').includes('push_discreet')) this.db.exec('ALTER TABLE devices ADD COLUMN push_discreet INTEGER NOT NULL DEFAULT 1');
    if (columns('space_members').length > 0 && !columns('space_members').includes('role')) {
      this.db.exec("ALTER TABLE space_members ADD COLUMN role TEXT NOT NULL DEFAULT 'EDITOR' CHECK (role IN ('EDITOR', 'VIEWER'))");
      this.db.exec("ALTER TABLE space_invites ADD COLUMN role TEXT NOT NULL DEFAULT 'EDITOR' CHECK (role IN ('EDITOR', 'VIEWER'))");
    }
    if (columns('vault').length > 0) {
      this.db.exec(SCHEMA);
      this.db.exec(`INSERT OR IGNORE INTO vaults (space_id, version, device_id, device_name, size, envelope, created_at)
        SELECT '', version, device_id, device_name, size, envelope, created_at FROM vault; DROP TABLE vault;`);
    }
  }

  /** Siena+ given before subscriptions existed (users.plan / plan_until) becomes a subscription, once. */
  /**
   * Servers from before Mercado Pago: the table's CHECK only knew four sources, and SQLite cannot change a
   * CHECK in place, so the table is rebuilt once, inside a transaction, keeping every row.
   */
  private migrateSubscriptionSources(): void {
    const row = this.db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'subscriptions'").get() as { sql: string } | undefined;
    if (!row || row.sql.includes('MERCADO_PAGO')) return;
    this.db.exec('BEGIN IMMEDIATE');
    try {
      this.db.exec('ALTER TABLE subscriptions RENAME TO subscriptions_old');
      this.db.exec(row.sql.replace("'STRIPE')", "'STRIPE', 'MERCADO_PAGO')"));
      this.db.exec('INSERT INTO subscriptions SELECT * FROM subscriptions_old');
      this.db.exec('DROP TABLE subscriptions_old');
      this.db.exec('CREATE INDEX IF NOT EXISTS subscriptions_user ON subscriptions (user_id, status)');
      this.db.exec('COMMIT');
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }

  private migrateSubscriptions(): void {
    if (this.setting('migration.subscriptions') === '1') return;
    const at = new Date().toISOString();
    const plus = this.db.prepare("SELECT id, plan_until, created_at FROM users WHERE plan = 'PLUS'").all() as { id: string; plan_until: string | null; created_at: string }[];
    for (const u of plus) {
      const promo = this.db.prepare('SELECT code FROM promo_redemptions WHERE user_id = ? ORDER BY at DESC LIMIT 1').get(u.id) as { code: string } | undefined;
      this.insertSubscription({
        id: `sub-migrated-${u.id}`,
        userId: u.id,
        source: promo ? 'PROMO' : 'ADMIN',
        startsOn: u.created_at.slice(0, 10),
        endsOn: u.plan_until,
        externalRef: promo?.code ?? null,
        createdBy: null,
        at,
      });
    }
    this.setSetting('migration.subscriptions', '1', at);
  }

  insertSubscription(s: { id: string; userId: string; source: SubscriptionRow['source']; startsOn: string; endsOn: string | null; externalRef: string | null; createdBy: string | null; at: string }): void {
    this.db
      .prepare("INSERT OR IGNORE INTO subscriptions (id, user_id, plan, source, status, starts_on, ends_on, external_ref, created_by, created_at) VALUES (?, ?, 'PLUS', ?, 'ACTIVE', ?, ?, ?, ?, ?)")
      .run(s.id, s.userId, s.source, s.startsOn, s.endsOn, s.externalRef, s.createdBy, s.at);
  }

  subscriptionsOf(userId: string): SubscriptionRow[] {
    return this.db.prepare('SELECT * FROM subscriptions WHERE user_id = ? ORDER BY starts_on, created_at, rowid').all(userId) as unknown as SubscriptionRow[];
  }

  /** Every Siena+ period of everyone, canceled ones too (the sales dashboard counts cancellations from them). */
  allSubscriptions(): SubscriptionRow[] {
    return this.db.prepare('SELECT * FROM subscriptions ORDER BY starts_on, created_at, rowid').all() as unknown as SubscriptionRow[];
  }

  /** Active subscriptions of everyone (the admin's list). */
  activeSubscriptions(): SubscriptionRow[] {
    return this.db.prepare("SELECT * FROM subscriptions WHERE status = 'ACTIVE' ORDER BY starts_on, created_at, rowid").all() as unknown as SubscriptionRow[];
  }

  // --- Sales ledger (the money behind the days).

  /** True when it was new; a repeated notice (the same payment) is not counted twice. */
  recordSale(r: { id: string; userId: string; provider: SaleRow['provider']; mode: SaleRow['mode']; term: SaleRow['term']; amount: number; ref: string | null; at: string }): boolean {
    return (
      Number(
        this.db
          .prepare("INSERT OR IGNORE INTO sales (id, user_id, provider, mode, term, amount, status, ref, at) VALUES (?, ?, ?, ?, ?, ?, 'PAID', ?, ?)")
          .run(r.id, r.userId, r.provider, r.mode, r.term, r.amount, r.ref, r.at).changes,
      ) > 0
    );
  }

  deleteSale(id: string): void {
    this.db.prepare('DELETE FROM sales WHERE id = ?').run(id);
  }

  /** A sale found by what the provider calls it (a refund names the payment, not our id). */
  saleByRef(ref: string): SaleRow | undefined {
    return this.db.prepare("SELECT * FROM sales WHERE ref = ? AND status = 'PAID' ORDER BY at DESC LIMIT 1").get(ref) as SaleRow | undefined;
  }

  markSaleRefunded(id: string, at: string): boolean {
    return Number(this.db.prepare("UPDATE sales SET status = 'REFUNDED', refunded_at = ? WHERE id = ? AND status = 'PAID'").run(at, id).changes) > 0;
  }

  /** Sales made (or refunded) since a moment, oldest first: the dashboard works on them in memory. */
  salesSince(since: string): SaleRow[] {
    return this.db.prepare('SELECT * FROM sales WHERE at >= ? OR refunded_at >= ? ORDER BY at').all(since, since) as unknown as SaleRow[];
  }

  recentSales(limit: number): SaleRow[] {
    return this.db.prepare('SELECT * FROM sales ORDER BY at DESC LIMIT ?').all(limit) as unknown as SaleRow[];
  }

  /** When each paying person first paid (refunded or not): «new customers». */
  firstSales(): Map<string, string> {
    const rows = this.db.prepare('SELECT user_id, MIN(at) AS at FROM sales GROUP BY user_id').all() as { user_id: string; at: string }[];
    return new Map(rows.map((r) => [r.user_id, r.at]));
  }

  /** Recurring subscriptions running now with what they pay each period (monthly recurring revenue). */
  activeStripeTerms(today: string): { sub_id: string; user_id: string; term: string | null; last_amount: number | null }[] {
    return this.db
      .prepare(
        `SELECT ss.sub_id, ss.user_id, ss.term, ss.last_amount FROM stripe_subscriptions ss
         JOIN subscriptions s ON s.source = 'STRIPE' AND s.external_ref = ss.sub_id AND s.status = 'ACTIVE' AND (s.ends_on IS NULL OR s.ends_on >= ?)`,
      )
      .all(today) as unknown as { sub_id: string; user_id: string; term: string | null; last_amount: number | null }[];
  }

  /** What a subscription's invoice charged, remembered on it. */
  setStripeSubscriptionAmount(subId: string, amount: number, term: string | null): void {
    this.db.prepare('UPDATE stripe_subscriptions SET last_amount = ?, term = COALESCE(?, term) WHERE sub_id = ?').run(amount, term, subId);
  }

  stripeSubscriptionInfo(subId: string): { user_id: string; term: string | null } | undefined {
    return this.db.prepare('SELECT user_id, term FROM stripe_subscriptions WHERE sub_id = ?').get(subId) as { user_id: string; term: string | null } | undefined;
  }

  /** Takes back the days a one-time payment gave (a refund), found by the reference its subscription row carries. */
  cancelSubscriptionByRef(source: SubscriptionRow['source'], ref: string, at: string): string | undefined {
    const row = this.db.prepare("SELECT id, user_id FROM subscriptions WHERE source = ? AND external_ref = ? AND status = 'ACTIVE'").get(source, ref) as { id: string; user_id: string } | undefined;
    if (!row) return undefined;
    this.db.prepare("UPDATE subscriptions SET status = 'CANCELED', canceled_at = ? WHERE id = ?").run(at, row.id);
    return row.user_id;
  }

  // --- Mercado Pago.

  /** True the first time a payment id is seen (and records it); false for a repeat. */
  claimMpPayment(paymentId: string, userId: string, interval: string, at: string): boolean {
    return Number(this.db.prepare('INSERT OR IGNORE INTO mp_payments (payment_id, user_id, interval, at) VALUES (?, ?, ?, ?)').run(paymentId, userId, interval, at).changes) > 0;
  }

  releaseMpPayment(paymentId: string): void {
    this.db.prepare('DELETE FROM mp_payments WHERE payment_id = ?').run(paymentId);
  }

  /** A refunded or charged-back payment takes back the days it gave. Returns the owner, or undefined when nothing was given. */
  cancelMpPayment(paymentId: string, at: string): string | undefined {
    const row = this.db.prepare("SELECT id, user_id FROM subscriptions WHERE source = 'MERCADO_PAGO' AND external_ref = ? AND status = 'ACTIVE'").get(paymentId) as { id: string; user_id: string } | undefined;
    if (!row) return undefined;
    this.db.prepare("UPDATE subscriptions SET status = 'CANCELED', canceled_at = ? WHERE id = ?").run(at, row.id);
    return row.user_id;
  }

  // --- Card payments (Stripe).

  /** True the first time an event id is seen (and records it); false for a repeat. */
  claimStripeEvent(id: string, type: string, at: string): boolean {
    return Number(this.db.prepare('INSERT OR IGNORE INTO stripe_events (id, type, at) VALUES (?, ?, ?)').run(id, type, at).changes) > 0;
  }

  /** Forgets an event that failed halfway, so Stripe's retry is processed instead of skipped. */
  releaseStripeEvent(id: string): void {
    this.db.prepare('DELETE FROM stripe_events WHERE id = ?').run(id);
  }

  userByStripeCustomer(customerId: string): UserRow | undefined {
    return this.db.prepare('SELECT * FROM users WHERE stripe_customer_id = ?').get(customerId) as UserRow | undefined;
  }

  /** The Stripe subscription row of an account that is still running, if any. */
  activeStripeSubscription(userId: string, today: string): SubscriptionRow | undefined {
    return this.db
      .prepare("SELECT * FROM subscriptions WHERE user_id = ? AND source = 'STRIPE' AND external_ref LIKE 'sub!_%' ESCAPE '!' AND status = 'ACTIVE' AND (ends_on IS NULL OR ends_on >= ?) ORDER BY created_at DESC LIMIT 1")
      .get(userId, today) as SubscriptionRow | undefined;
  }

  /**
   * Siena+ for a Stripe subscription: created on the first payment, and its end moved on each renewal.
   * Events older than one already applied are ignored. Returns false when ignored.
   */
  applyStripeSubscription(s: { subId: string; userId: string; endsOn: string; eventCreated: number; at: string; term?: 'MONTH' | 'YEAR' | null }): boolean {
    const seen = this.db.prepare('SELECT last_event FROM stripe_subscriptions WHERE sub_id = ?').get(s.subId) as { last_event: number } | undefined;
    if (seen && s.eventCreated < seen.last_event) return false;
    this.db.exec('BEGIN IMMEDIATE');
    try {
      this.db
        .prepare('INSERT INTO stripe_subscriptions (sub_id, user_id, last_event, term) VALUES (?, ?, ?, ?) ON CONFLICT (sub_id) DO UPDATE SET last_event = excluded.last_event, term = COALESCE(excluded.term, stripe_subscriptions.term)')
        .run(s.subId, s.userId, s.eventCreated, s.term ?? null);
      const row = this.db.prepare("SELECT id FROM subscriptions WHERE source = 'STRIPE' AND external_ref = ?").get(s.subId) as { id: string } | undefined;
      if (row) {
        this.db.prepare("UPDATE subscriptions SET status = 'ACTIVE', ends_on = ?, canceled_at = NULL WHERE id = ?").run(s.endsOn, row.id);
      } else {
        this.db
          .prepare("INSERT INTO subscriptions (id, user_id, plan, source, status, starts_on, ends_on, external_ref, created_by, created_at) VALUES (?, ?, 'PLUS', 'STRIPE', 'ACTIVE', ?, ?, ?, NULL, ?)")
          .run(randomUUID(), s.userId, s.at.slice(0, 10), s.endsOn, s.subId, s.at);
      }
      this.db.exec('COMMIT');
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
    return true;
  }

  /** The Stripe subscription ended (canceled, unpaid, refunded): Siena+ stops now. */
  endStripeSubscription(subId: string, eventCreated: number, at: string): boolean {
    const seen = this.db.prepare('SELECT last_event FROM stripe_subscriptions WHERE sub_id = ?').get(subId) as { last_event: number } | undefined;
    if (seen && eventCreated < seen.last_event) return false;
    if (seen) this.db.prepare('UPDATE stripe_subscriptions SET last_event = ? WHERE sub_id = ?').run(eventCreated, subId);
    this.db.prepare("UPDATE subscriptions SET status = 'CANCELED', canceled_at = ? WHERE source = 'STRIPE' AND external_ref = ? AND status = 'ACTIVE'").run(at, subId);
    return true;
  }

  /** Ends them now (an admin takes Siena+ away, or replaces what they gave). Only the given sources when listed. */
  cancelSubscriptions(userId: string, at: string, sources?: readonly SubscriptionRow['source'][]): void {
    const filter = sources ? ` AND source IN (${sources.map(() => '?').join(', ')})` : '';
    this.db.prepare(`UPDATE subscriptions SET status = 'CANCELED', canceled_at = ? WHERE user_id = ? AND status = 'ACTIVE'${filter}`).run(at, userId, ...(sources ?? []));
  }

  // --- Group invitation links.

  insertGroupInvite(g: { token: string; note: string | null; maxUses: number; aiQuota: number | null; expiresAt: string; createdBy: string; at: string }): void {
    this.db
      .prepare('INSERT INTO group_invites (token, note, max_uses, ai_quota, expires_at, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(g.token, g.note, g.maxUses, g.aiQuota, g.expiresAt, g.createdBy, g.at);
  }

  groupInvite(token: string): GroupInviteRow | undefined {
    return this.db.prepare('SELECT * FROM group_invites WHERE token = ?').get(token) as GroupInviteRow | undefined;
  }

  groupInvites(): GroupInviteRow[] {
    return this.db.prepare('SELECT * FROM group_invites ORDER BY created_at DESC').all() as unknown as GroupInviteRow[];
  }

  disableGroupInvite(token: string, at: string): boolean {
    return Number(this.db.prepare('UPDATE group_invites SET disabled_at = ? WHERE token = ? AND disabled_at IS NULL').run(at, token).changes) > 0;
  }

  /** Takes one place of the link; false when it is full, ended or disabled meanwhile. */
  useGroupInvite(token: string, at: string): boolean {
    return Number(this.db.prepare('UPDATE group_invites SET uses = uses + 1 WHERE token = ? AND disabled_at IS NULL AND expires_at > ? AND uses < max_uses').run(token, at).changes) > 0;
  }

  // --- Sign-ups waiting for the email to be confirmed.

  insertPendingSignup(p: { tokenHash: string; email: string; name: string; passwordHash: string; source: 'GROUP' | 'OPEN'; groupToken: string | null; at: string; expiresAt: string }): void {
    // A new attempt with the same email replaces the previous one (only the last link works).
    this.db.prepare('DELETE FROM pending_signups WHERE email = ? AND used_at IS NULL').run(p.email);
    this.db
      .prepare('INSERT INTO pending_signups (token_hash, email, name, password_hash, source, group_token, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run(p.tokenHash, p.email, p.name, p.passwordHash, p.source, p.groupToken, p.at, p.expiresAt);
  }

  pendingSignup(tokenHash: string, at: string): PendingSignupRow | undefined {
    return this.db.prepare('SELECT * FROM pending_signups WHERE token_hash = ? AND used_at IS NULL AND expires_at > ?').get(tokenHash, at) as PendingSignupRow | undefined;
  }

  usePendingSignup(tokenHash: string, at: string): boolean {
    return Number(this.db.prepare('UPDATE pending_signups SET used_at = ? WHERE token_hash = ? AND used_at IS NULL').run(at, tokenHash).changes) > 0;
  }

  // --- Feedback.

  insertFeedback(f: { id: string; userId: string | null; kind: FeedbackRow['kind']; message: string; screen: string | null; appVersion: string | null; platform: string | null; image: string | null; imageType: string | null; at: string }): void {
    this.db
      .prepare('INSERT INTO feedback (id, user_id, kind, message, screen, app_version, platform, image, image_type, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(f.id, f.userId, f.kind, f.message, f.screen, f.appVersion, f.platform, f.image, f.imageType, f.at);
  }

  /** For the admin's «Estado del servidor». */
  serverStats(since: { day: string; week: string }): {
    users: number;
    newUsersWeek: number;
    mailsToday: number;
    mailFailuresToday: number;
    dbBytes: number;
    feedbackImageBytes: number;
    feedbackImages: number;
  } {
    const n = (sql: string, ...args: string[]) => Number((this.db.prepare(sql).get(...args) as { n: number | null }).n ?? 0);
    return {
      users: n('SELECT count(*) AS n FROM users'),
      newUsersWeek: n('SELECT count(*) AS n FROM users WHERE created_at >= ?', since.week),
      mailsToday: n("SELECT count(*) AS n FROM audit WHERE action = 'MAIL_SENT' AND at >= ?", since.day),
      mailFailuresToday: n("SELECT count(*) AS n FROM audit WHERE action = 'MAIL_FAILED' AND at >= ?", since.day),
      dbBytes: n('SELECT page_count * page_size AS n FROM pragma_page_count(), pragma_page_size()'),
      feedbackImageBytes: n('SELECT sum(length(image)) AS n FROM feedback WHERE image IS NOT NULL'),
      feedbackImages: n('SELECT count(*) AS n FROM feedback WHERE image IS NOT NULL'),
    };
  }

  /** Newest first, without the screenshots (they are fetched one by one). */
  feedbackList(limit = 200): (Omit<FeedbackRow, 'image'> & { has_image: number })[] {
    return this.db
      .prepare('SELECT id, user_id, kind, message, screen, app_version, platform, image_type, status, created_at, image IS NOT NULL AS has_image FROM feedback ORDER BY created_at DESC LIMIT ?')
      .all(limit) as unknown as (Omit<FeedbackRow, 'image'> & { has_image: number })[];
  }

  feedbackItem(id: string): FeedbackRow | undefined {
    return this.db.prepare('SELECT * FROM feedback WHERE id = ?').get(id) as FeedbackRow | undefined;
  }

  setFeedbackStatus(id: string, status: FeedbackRow['status']): boolean {
    return Number(this.db.prepare('UPDATE feedback SET status = ? WHERE id = ?').run(status, id).changes) > 0;
  }

  deleteFeedback(id: string): boolean {
    return Number(this.db.prepare('DELETE FROM feedback WHERE id = ?').run(id).changes) > 0;
  }

  insertPromoCode(row: { code: string; days: number; maxUses: number | null; expiresOn: string | null; note: string | null; createdBy: string; at: string }): void {
    this.db
      .prepare('INSERT INTO promo_codes (code, days, max_uses, expires_on, note, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(row.code, row.days, row.maxUses, row.expiresOn, row.note, row.createdBy, row.at);
  }

  promoCode(code: string): PromoCodeRow | undefined {
    return this.db.prepare('SELECT * FROM promo_codes WHERE code = ?').get(code) as PromoCodeRow | undefined;
  }

  promoCodes(): PromoCodeRow[] {
    return this.db.prepare('SELECT * FROM promo_codes ORDER BY created_at DESC').all() as unknown as PromoCodeRow[];
  }

  disablePromoCode(code: string, at: string): void {
    this.db.prepare('UPDATE promo_codes SET disabled_at = ? WHERE code = ? AND disabled_at IS NULL').run(at, code);
  }

  /** Runs `fn` as one unit: if it throws, none of its writes stay (AUTH-001). Not reentrant. */
  atomic<T>(fn: () => T): T {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const result = fn();
      this.db.exec('COMMIT');
      return result;
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }

  /** Records a use (once per account); false if this account already used it or no uses are left. */
  redeemPromoCode(code: string, userId: string, at: string): boolean {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const row = this.promoCode(code);
      const used = this.db.prepare('SELECT 1 FROM promo_redemptions WHERE code = ? AND user_id = ?').get(code, userId);
      if (!row || used || (row.max_uses !== null && row.uses >= row.max_uses)) {
        this.db.exec('ROLLBACK');
        return false;
      }
      this.db.prepare('INSERT INTO promo_redemptions (code, user_id, at) VALUES (?, ?, ?)').run(code, userId, at);
      this.db.prepare('UPDATE promo_codes SET uses = uses + 1 WHERE code = ?').run(code);
      this.db.exec('COMMIT');
      return true;
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }

  /** AI uses of an account in a month. */
  aiUsage(userId: string, month: string): number {
    return Number((this.db.prepare('SELECT units FROM ai_usage WHERE user_id = ? AND month = ?').get(userId, month) as { units: number } | undefined)?.units ?? 0);
  }

  addAiUsage(userId: string, month: string, units: number): void {
    this.db.prepare('INSERT INTO ai_usage (user_id, month, units) VALUES (?, ?, ?) ON CONFLICT (user_id, month) DO UPDATE SET units = units + excluded.units').run(userId, month, units);
  }

  addAiTokens(month: string, model: string, input: number, output: number): void {
    this.db.prepare('INSERT INTO ai_tokens (month, model, input_tokens, output_tokens, calls) VALUES (?, ?, ?, ?, 1) ON CONFLICT (month, model) DO UPDATE SET input_tokens = input_tokens + excluded.input_tokens, output_tokens = output_tokens + excluded.output_tokens, calls = calls + 1').run(month, model, input, output);
  }

  aiTokens(month: string): { model: string; input: number; output: number; calls: number }[] {
    const rows = this.db.prepare('SELECT model, input_tokens, output_tokens, calls FROM ai_tokens WHERE month = ?').all(month) as { model: string; input_tokens: number; output_tokens: number; calls: number }[];
    return rows.map((r) => ({ model: r.model, input: Number(r.input_tokens), output: Number(r.output_tokens), calls: Number(r.calls) }));
  }

  /** Everyone's uses in a month (the admin's list of users). */
  aiUsageByUser(month: string): Map<string, number> {
    const rows = this.db.prepare('SELECT user_id, units FROM ai_usage WHERE month = ?').all(month) as { user_id: string; units: number }[];
    return new Map(rows.map((r) => [r.user_id, Number(r.units)]));
  }

  setting(key: string): string | null {
    return (this.db.prepare('SELECT value FROM server_settings WHERE key = ?').get(key) as { value: string } | undefined)?.value ?? null;
  }

  /** Scout rolling counters: atomic, persistent, failed dispatches count; no pricing inference. */
  reserveScoutBudget(owner:string,kind:'screen'|'ai'|'fmp',at:number,count=1):boolean {
    const limit=kind==='screen'?10:kind==='ai'?2:20;
    if(!Number.isInteger(count)||count<1||count>limit||!Number.isFinite(at))return false;
    const key=`scout.budget.${owner}.${kind}`;
    this.db.exec('BEGIN IMMEDIATE');
    try {const raw:unknown=JSON.parse(this.setting(key)??'[]');if(!Array.isArray(raw)||raw.some(n=>typeof n!=='number'||!Number.isFinite(n)))throw new Error('Invalid budget');const times=(raw as number[]).filter(n=>n>at-86400000);const allowed=!times.some(n=>n>at)&&times.length+count<=limit;if(allowed){times.push(...Array.from({length:count},()=>at));this.setSetting(key,JSON.stringify(times),new Date(at).toISOString());}this.db.exec('COMMIT');return allowed;}catch{this.db.exec('ROLLBACK');return false;}
  }

  /** Reserve before dispatch, including failed requests. Shared by processes/restarts using this DB.
   * A rolling 24h cap avoids guessing the upstream quota reset timezone.
   */
  reserveMarketCall(key: string, limit: number, at: number): boolean {
    if (!key.startsWith('market.fmp.basic.') || !Number.isInteger(limit) || limit < 1 || limit > 250 || !Number.isFinite(at)) return false;
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const raw: unknown = JSON.parse(this.setting(key) ?? '[]');
      if (!Array.isArray(raw) || raw.some((n: unknown) => typeof n !== 'number' || !Number.isFinite(n))) throw new Error('Invalid market quota');
      const times = (raw as number[]).filter((n) => n > at - 86_400_000);
      // Clock rollback also fails closed, rather than resetting quota early.
      const allowed = !times.some((n) => n > at) && times.length < limit;
      if (allowed) { times.push(at); this.setSetting(key, JSON.stringify(times), new Date(at).toISOString()); }
      this.db.exec('COMMIT');
      return allowed;
    } catch {
      this.db.exec('ROLLBACK');
      return false;
    }
  }

  setSetting(key: string, value: string | null, at: string): void {
    if (value === null) this.db.prepare('DELETE FROM server_settings WHERE key = ?').run(key);
    else this.db.prepare('INSERT INTO server_settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at').run(key, value, at);
  }

  close(): void {
    this.db.close();
  }

  /**
   * OPS-005: `actorId` (who did it), `targetId` (who it was done to) and `detail` (a minimal, non-sensitive diff: only
   * short strings, numbers and booleans) go to the log timeline as pseudonyms/values next to the request id. The
   * `audit` table itself keeps its columns.
   */
  audit(action: RelayAuditAction, at: string, ids: { deviceId?: string | null; integrationId?: string | null; userId?: string | null; actorId?: string | null; targetId?: string | null; detail?: Record<string, string | number | boolean | null> } = {}): void {
    // The user is the device's owner unless given (a failed login names the account it targeted).
    const userId = ids.userId ?? (ids.deviceId ? (this.device(ids.deviceId)?.user_id ?? null) : null);
    this.db.prepare('INSERT INTO audit (at, action, device_id, integration_id, user_id) VALUES (?, ?, ?, ?, ?)').run(at, action, ids.deviceId ?? null, ids.integrationId ?? null, userId);
    // The same entry in the new log timeline (never the person's id: a pseudonym).
    this.logs.record({ ...classifyAuditAction(action), event: `audit.${action.toLowerCase()}`, message: action, userId, context: { deviceId: ids.deviceId ?? null, integrationId: ids.integrationId ?? null, ...(ids.actorId ? { actor: this.logs.userRef(ids.actorId) } : {}), ...(ids.targetId ? { target: this.logs.userRef(ids.targetId) } : {}), ...(ids.detail ? { detail: ids.detail } : {}) } });
  }

  auditTrail(): { action: string; device_id: string | null; integration_id: string | null }[] {
    return this.db.prepare('SELECT action, device_id, integration_id FROM audit ORDER BY id').all() as never;
  }

  insertDevice(d: { id: string; name: string; secretHash: string; at: string; spaceId?: string; kind?: 'app' | 'web'; label?: string; expiresAt?: string; userId?: string | null }): void {
    this.db
      .prepare('INSERT INTO devices (id, user_id, name, secret_hash, space_id, kind, label, expires_at, rotated_at, last_seen_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(d.id, d.userId ?? null, d.name, d.secretHash, d.spaceId ?? null, d.kind ?? 'app', d.label ?? null, d.expiresAt ?? null, d.at, d.at, d.at);
  }

  /** New secret; the old one keeps working until `prevValidUntil` (requests already in flight). */
  rotateDeviceSecret(id: string, newHash: string, prevValidUntil: string, at: string): void {
    this.db.prepare('UPDATE devices SET prev_secret_hash = secret_hash, prev_valid_until = ?, secret_hash = ?, rotated_at = ? WHERE id = ?').run(prevValidUntil, newHash, at, id);
  }

  revokeDevice(id: string, at: string): boolean {
    return Number(this.db.prepare('UPDATE devices SET revoked_at = ?, push_token = NULL WHERE id = ? AND revoked_at IS NULL').run(at, id).changes) > 0;
  }

  /** A user's own devices and browser sessions (not guests of shared spaces). `null`: the setup without accounts. */
  devicesOf(userId: string | null): DeviceRow[] {
    return this.db
      .prepare('SELECT * FROM devices WHERE space_id IS NULL AND revoked_at IS NULL AND user_id IS ? ORDER BY COALESCE(last_seen_at, created_at) DESC')
      .all(userId) as unknown as DeviceRow[];
  }

  /** Closes every session and phone of a user (password reset, account disabled). Returns how many. */
  revokeUserDevices(userId: string, at: string, exceptDeviceId: string | null = null): number {
    return Number(
      this.db.prepare('UPDATE devices SET revoked_at = ?, push_token = NULL WHERE user_id = ? AND revoked_at IS NULL AND id IS NOT ?').run(at, userId, exceptDeviceId).changes,
    );
  }

  // --- Users.

  userCount(): number {
    return (this.db.prepare('SELECT COUNT(*) AS n FROM users').get() as { n: number }).n;
  }

  insertUser(u: { id: string; email: string; name: string; passwordHash: string; role: UserRole; personalSpace: string; legacy?: boolean; at: string }): void {
    this.db
      .prepare('INSERT INTO users (id, email, name, password_hash, role, personal_space, legacy, password_changed_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(u.id, u.email, u.name, u.passwordHash, u.role, u.personalSpace, u.legacy ? 1 : 0, u.at, u.at);
  }

  user(id: string): UserRow | undefined {
    return this.db.prepare('SELECT * FROM users WHERE id = ?').get(id) as UserRow | undefined;
  }

  userByEmail(email: string): UserRow | undefined {
    return this.db.prepare('SELECT * FROM users WHERE email = ?').get(email) as UserRow | undefined;
  }

  users(): UserRow[] {
    return this.db.prepare('SELECT * FROM users ORDER BY created_at').all() as unknown as UserRow[];
  }

  /** The owner from before accounts: devices without a user (paired with the code) belong to them. */
  legacyOwner(): UserRow | undefined {
    return this.db.prepare("SELECT * FROM users WHERE personal_space = '' LIMIT 1").get() as UserRow | undefined;
  }

  /** Existing phones and browser sessions of the single-owner setup become the owner's. */
  adoptLegacyDevices(userId: string): void {
    this.db.prepare('UPDATE devices SET user_id = ? WHERE user_id IS NULL AND space_id IS NULL').run(userId);
    this.db.prepare('UPDATE audit SET user_id = ? WHERE user_id IS NULL').run(userId);
  }

  updateUser(
    id: string,
    patch: Partial<{
      email: string;
      name: string;
      passwordHash: string;
      passwordChangedAt: string;
      role: UserRole;
      failedLogins: number;
      lockedUntil: string | null;
      totpSecret: string | null;
      totpEnabledAt: string | null;
      totpLastStep: number | null;
      recoveryCodes: string | null;
      lastLoginAt: string;
      disabledAt: string | null;
      plan: 'FREE' | 'PLUS';
      planUntil: string | null;
      aiQuota: number | null;
      tourDoneAt: string | null;
      aiBlocked: boolean;
      aiCloud: boolean;
      joinedVia: 'GROUP' | 'OPEN' | null;
      stripeCustomerId: string | null;
    }>,
  ): void {
    const map: Record<string, string> = {
      email: 'email',
      name: 'name',
      passwordHash: 'password_hash',
      passwordChangedAt: 'password_changed_at',
      role: 'role',
      failedLogins: 'failed_logins',
      lockedUntil: 'locked_until',
      totpSecret: 'totp_secret',
      totpEnabledAt: 'totp_enabled_at',
      totpLastStep: 'totp_last_step',
      recoveryCodes: 'recovery_codes',
      lastLoginAt: 'last_login_at',
      disabledAt: 'disabled_at',
      plan: 'plan',
      planUntil: 'plan_until',
      aiQuota: 'ai_quota',
      tourDoneAt: 'tour_done_at',
      aiBlocked: 'ai_blocked',
      aiCloud: 'ai_cloud',
      joinedVia: 'joined_via',
      stripeCustomerId: 'stripe_customer_id',
    };
    const entries = Object.entries(patch).filter(([, v]) => v !== undefined);
    if (entries.length === 0) return;
    this.db.prepare(`UPDATE users SET ${entries.map(([k]) => `${map[k]} = ?`).join(', ')} WHERE id = ?`).run(...entries.map(([, v]) => (typeof v === 'boolean' ? Number(v) : (v as string | number | null))), id);
  }

  /** Counts a wrong password; returns the new count. */
  recordLoginFailure(id: string): number {
    this.db.prepare('UPDATE users SET failed_logins = failed_logins + 1 WHERE id = ?').run(id);
    return this.user(id)?.failed_logins ?? 0;
  }

  /** Deletes an account: its sessions, phones, links and its personal encrypted copy. Shared spaces it created go too. */
  deleteUser(id: string, at: string): void {
    const user = this.user(id);
    if (!user) return;
    this.eraseUserData(id, at);
    this.db.exec('BEGIN IMMEDIATE');
    try {
      this.db.prepare('DELETE FROM user_tokens WHERE user_id = ?').run(id);
      this.db.prepare('DELETE FROM user_passkeys WHERE user_id = ?').run(id);
      this.db.prepare('DELETE FROM ai_usage WHERE user_id = ?').run(id);
      this.db.prepare('DELETE FROM promo_redemptions WHERE user_id = ?').run(id);
      // OPS-007: the person's own comments (text and capture) go with the account, as the privacy notice says.
      this.db.prepare('DELETE FROM feedback WHERE user_id = ?').run(id);
      this.db.prepare('DELETE FROM subscriptions WHERE user_id = ?').run(id);
      this.db.prepare('DELETE FROM stripe_subscriptions WHERE user_id = ?').run(id);
      this.db.prepare('UPDATE devices SET user_id = NULL WHERE user_id = ?').run(id);
      this.db.prepare('UPDATE audit SET user_id = NULL WHERE user_id = ?').run(id);
      this.db.prepare('DELETE FROM users WHERE id = ?').run(id);
      this.db.exec('COMMIT');
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }

  insertUserToken(t: { tokenHash: string; kind: 'RESET' | 'INVITE'; userId?: string | null; email?: string | null; role?: UserRole | null; createdBy?: string | null; at: string; expiresAt: string }): void {
    // A new link replaces the pending ones of the same kind (only the latest works).
    if (t.userId) this.db.prepare('UPDATE user_tokens SET used_at = ? WHERE user_id = ? AND kind = ? AND used_at IS NULL').run(t.at, t.userId, t.kind);
    if (t.kind === 'INVITE' && t.email) this.db.prepare("UPDATE user_tokens SET used_at = ? WHERE email = ? AND kind = 'INVITE' AND used_at IS NULL").run(t.at, t.email);
    this.db
      .prepare('INSERT INTO user_tokens (token_hash, kind, user_id, email, role, created_by, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run(t.tokenHash, t.kind, t.userId ?? null, t.email ?? null, t.role ?? null, t.createdBy ?? null, t.at, t.expiresAt);
  }

  /** A valid (unused, unexpired) link, without consuming it. */
  userToken(tokenHash: string, kind: 'RESET' | 'INVITE', at: string): UserTokenRow | undefined {
    const row = this.db.prepare('SELECT * FROM user_tokens WHERE token_hash = ? AND kind = ?').get(tokenHash, kind) as UserTokenRow | undefined;
    return row && !row.used_at && row.expires_at > at ? row : undefined;
  }

  /** Consumes a link atomically; false when it was already used or expired. */
  useUserToken(tokenHash: string, at: string): boolean {
    return Number(this.db.prepare('UPDATE user_tokens SET used_at = ? WHERE token_hash = ? AND used_at IS NULL AND expires_at > ?').run(at, tokenHash, at).changes) > 0;
  }

  pendingInvites(at: string): UserTokenRow[] {
    return this.db.prepare("SELECT * FROM user_tokens WHERE kind = 'INVITE' AND used_at IS NULL AND expires_at > ? ORDER BY created_at DESC").all(at) as unknown as UserTokenRow[];
  }

  /** Saves a request (a repeated one from the same email refreshes it). False when too many are pending. */
  upsertAccessRequest(r: { id: string; email: string; name: string; message: string | null; at: string }, maxPending: number): boolean {
    const existing = this.db.prepare("SELECT id FROM access_requests WHERE email = ? AND status = 'PENDING'").get(r.email) as { id: string } | undefined;
    if (existing) {
      this.db.prepare('UPDATE access_requests SET name = ?, message = ?, created_at = ? WHERE id = ?').run(r.name, r.message, r.at, existing.id);
      return true;
    }
    const pending = Number((this.db.prepare("SELECT count(*) AS n FROM access_requests WHERE status = 'PENDING'").get() as { n: number }).n);
    if (pending >= maxPending) return false;
    this.db.prepare('INSERT INTO access_requests (id, email, name, message, created_at) VALUES (?, ?, ?, ?, ?)').run(r.id, r.email, r.name, r.message, r.at);
    return true;
  }

  pendingAccessRequests(since: string): AccessRequestRow[] {
    return this.db.prepare("SELECT * FROM access_requests WHERE status = 'PENDING' AND created_at > ? ORDER BY created_at DESC").all(since) as unknown as AccessRequestRow[];
  }

  accessRequest(id: string): AccessRequestRow | undefined {
    return this.db.prepare('SELECT * FROM access_requests WHERE id = ?').get(id) as AccessRequestRow | undefined;
  }

  /** Approves or rejects a pending request once; false when it was no longer pending. */
  decideAccessRequest(id: string, status: 'APPROVED' | 'REJECTED', by: string, at: string): boolean {
    return Number(this.db.prepare("UPDATE access_requests SET status = ?, decided_at = ?, decided_by = ? WHERE id = ? AND status = 'PENDING'").run(status, at, by, id).changes) > 0;
  }

  cancelInvite(email: string, at: string): boolean {
    return Number(this.db.prepare("UPDATE user_tokens SET used_at = ? WHERE kind = 'INVITE' AND email = ? AND used_at IS NULL").run(at, email).changes) > 0;
  }

  /**
   * «Delete all my data» for one user (`null`: the setup without accounts):
   * their personal encrypted copies, every shared space they created (with
   * its invitations and guest devices), their Shortcut integrations and
   * pending purchases, and every session. The audit trail stays (it holds no
   * financial data) as a record of the erasure.
   */
  // --- Passkeys.

  insertPasskey(p: { id: string; userId: string; publicKey: string; counter: number; transports: string[] | null; name: string; at: string }): void {
    this.db
      .prepare('INSERT INTO user_passkeys (id, user_id, public_key, counter, transports, name, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(p.id, p.userId, p.publicKey, p.counter, p.transports ? JSON.stringify(p.transports) : null, p.name, p.at);
  }

  passkey(id: string): PasskeyRow | undefined {
    return this.db.prepare('SELECT * FROM user_passkeys WHERE id = ?').get(id) as PasskeyRow | undefined;
  }

  passkeysOf(userId: string): PasskeyRow[] {
    return this.db.prepare('SELECT * FROM user_passkeys WHERE user_id = ? ORDER BY created_at').all(userId) as unknown as PasskeyRow[];
  }

  passkeyUsed(id: string, counter: number, at: string): void {
    this.db.prepare('UPDATE user_passkeys SET counter = ?, last_used_at = ? WHERE id = ?').run(counter, at, id);
  }

  /** Only the owner's own passkey: false when it is not theirs (or does not exist). */
  deletePasskey(userId: string, id: string): boolean {
    return Number(this.db.prepare('DELETE FROM user_passkeys WHERE id = ? AND user_id = ?').run(id, userId).changes) > 0;
  }

  // --- Account sync: rows of each person's personal data.

  /**
   * Stores rows for one account, «latest change wins» per row: a row older
   * than the stored one is kept out (keptNewer), an identical date is left as
   * is (unchanged). Every stored row gets the account's next sequence number.
   */
  accountRowsPut(
    userId: string,
    rows: readonly { tbl: string; rowId: string; updatedAt: string; deleted: boolean; body: string }[],
    thesisGuard?: () => void,
    afterThesisWrite?: () => void,
  ): { accepted: number; unchanged: number; keptNewer: number; cursor: number } {
    const nested = this.chat.inTransaction || this.db.isTransaction === true;
    this.db.exec(nested ? 'SAVEPOINT account_rows' : 'BEGIN IMMEDIATE');
    try {
      thesisGuard?.();
      let seq = (this.db.prepare('SELECT seq FROM account_seq WHERE user_id = ?').get(userId) as { seq: number } | undefined)?.seq ?? 0;
      const current = this.db.prepare('SELECT updated_at FROM account_rows WHERE user_id = ? AND tbl = ? AND row_id = ?');
      const upsert = this.db.prepare(
        `INSERT INTO account_rows (user_id, tbl, row_id, updated_at, deleted, seq, body) VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (user_id, tbl, row_id) DO UPDATE SET updated_at = excluded.updated_at, deleted = excluded.deleted, seq = excluded.seq, body = excluded.body`,
      );
      let accepted = 0;
      let unchanged = 0;
      let keptNewer = 0;
      for (const r of rows) {
        const here = current.get(userId, r.tbl, r.rowId) as { updated_at: string } | undefined;
        if (!thesisGuard && here && here.updated_at > r.updatedAt) {
          keptNewer++;
          continue;
        }
        if (!thesisGuard && here && here.updated_at === r.updatedAt) {
          unchanged++;
          continue;
        }
        seq += 1;
        upsert.run(userId, r.tbl, r.rowId, r.updatedAt, r.deleted ? 1 : 0, seq, r.body);
        accepted++;
      }
      this.db.prepare('INSERT INTO account_seq (user_id, seq) VALUES (?, ?) ON CONFLICT (user_id) DO UPDATE SET seq = excluded.seq').run(userId, seq);
      afterThesisWrite?.();
      const relevant=rows.filter(r=>['accounts','assets','transactions','investmentTransactions','priceSnapshots','exchangeRates','investmentStrategies','investmentTheses','investmentRiskPolicies','savedOpportunities'].includes(r.tbl));
      if(relevant.length){const at=relevant.map(r=>r.updatedAt).sort().at(-1)!;const due=new Date(Date.parse(at)+2500).toISOString();this.db.prepare('UPDATE monitoring_jobs SET next_due_at=MIN(next_due_at,?) WHERE owner=?').run(due,userId);}

      this.db.exec(nested ? 'RELEASE account_rows' : 'COMMIT');
      return { accepted, unchanged, keptNewer, cursor: seq };
    } catch (error) {
      this.db.exec(nested ? 'ROLLBACK TO account_rows; RELEASE account_rows' : 'ROLLBACK');
      throw error;
    }
  }

  /** Rows of one account stored after `since` (its sequence), oldest first. */
  accountRowsSince(userId: string, since: number, limit: number): { tbl: string; row_id: string; updated_at: string; deleted: number; seq: number; body: string }[] {
    return this.db
      .prepare('SELECT tbl, row_id, updated_at, deleted, seq, body FROM account_rows WHERE user_id = ? AND seq > ? ORDER BY seq LIMIT ?')
      .all(userId, since, limit) as { tbl: string; row_id: string; updated_at: string; deleted: number; seq: number; body: string }[];
  }

  accountRowsForTable(userId:string,table:string):{body:string;deleted:number}[]{
    return this.db.prepare('SELECT body, deleted FROM account_rows WHERE user_id = ? AND tbl = ? ORDER BY seq').all(userId,table) as {body:string;deleted:number}[];
  }

  /** How much one account has stored (to tell a new device and to verify a migration). */
  accountRowsStatus(userId: string): { rows: number; cursor: number; tables: Record<string, number> } {
    const tables = Object.fromEntries(
      (this.db.prepare('SELECT tbl, COUNT(*) AS n FROM account_rows WHERE user_id = ? GROUP BY tbl').all(userId) as { tbl: string; n: number }[]).map((r) => [r.tbl, Number(r.n)]),
    );
    const cursor = (this.db.prepare('SELECT seq FROM account_seq WHERE user_id = ?').get(userId) as { seq: number } | undefined)?.seq ?? 0;
    return { rows: Object.values(tables).reduce((a, b) => a + b, 0), cursor, tables };
  }

  /** Ids of the rows one account has (to verify that a migration arrived complete). */
  accountRowIds(userId: string): Set<string> {
    return new Set((this.db.prepare('SELECT tbl, row_id FROM account_rows WHERE user_id = ?').all(userId) as { tbl: string; row_id: string }[]).map((r) => `${r.tbl}:${r.row_id}`));
  }

  eraseUserData(userId: string | null, at: string): { vaults: number; spaces: number; devices: number; rows: number } {
    const personal = userId === null ? '' : (this.user(userId)?.personal_space ?? null);
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const owned = (this.db.prepare('SELECT s.id FROM spaces s JOIN devices d ON d.id = s.created_by WHERE d.space_id IS NULL AND d.user_id IS ?').all(userId) as { id: string }[]).map((r) => r.id);
      let vaults = personal === null ? 0 : Number(this.db.prepare('DELETE FROM vaults WHERE space_id = ?').run(personal).changes);
      for (const id of owned) {
        vaults += Number(this.db.prepare('DELETE FROM vaults WHERE space_id = ?').run(id).changes);
        this.db.prepare('DELETE FROM space_invites WHERE space_id = ?').run(id);
        this.db.prepare('DELETE FROM space_members WHERE space_id = ?').run(id);
        this.db.prepare('UPDATE devices SET revoked_at = COALESCE(revoked_at, ?), push_token = NULL WHERE space_id = ?').run(at, id);
        this.db.prepare('DELETE FROM spaces WHERE id = ?').run(id);
      }
      const mine = 'SELECT id FROM devices WHERE space_id IS NULL AND user_id IS ?';
      this.db.prepare(`DELETE FROM inbox WHERE integration_id IN (SELECT id FROM integrations WHERE device_id IN (${mine}))`).run(userId);
      this.db.prepare(`UPDATE integrations SET revoked_at = COALESCE(revoked_at, ?) WHERE device_id IN (${mine})`).run(at, userId);
      const devices = Number(this.db.prepare('UPDATE devices SET revoked_at = ?, push_token = NULL WHERE space_id IS NULL AND user_id IS ? AND revoked_at IS NULL').run(at, userId).changes);
      // The account's synced data (its personal records on the server).
      if(userId){this.monitoring.erase(userId);this.chat.erase(userId);this.advanced.erase(userId);}
      const rows = userId === null ? 0 : Number(this.db.prepare('DELETE FROM account_rows WHERE user_id = ?').run(userId).changes);
      if (userId !== null) this.db.prepare('DELETE FROM account_seq WHERE user_id = ?').run(userId);
      if (userId !== null) {
        this.db.prepare('DELETE FROM agent_proposals WHERE user_id = ?').run(userId);
        this.db.prepare('DELETE FROM agent_runs WHERE user_id = ?').run(userId);
        this.db.prepare('DELETE FROM server_settings WHERE substr(key,1,?) = ?').run(`thesis.decision.${userId}.`.length, `thesis.decision.${userId}.`);
        for(const prefix of [`scout.budget.${userId}.`,`scout.request.${userId}.`,`scout.cache.${userId}.`,`scout.inference.${userId}.`])this.db.prepare('DELETE FROM server_settings WHERE substr(key,1,?)=?').run(prefix.length,prefix);
      }
      this.db.exec('COMMIT');
      return { vaults, spaces: owned.length, devices, rows };
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }

  /** Internal server evidence only; public routes never accept these payloads from clients. */
  accountRow(userId: string, table: string, id: string): { body: string; deleted: number } | undefined {
    return this.db.prepare('SELECT body, deleted FROM account_rows WHERE user_id = ? AND tbl = ? AND row_id = ?').get(userId, table, id) as { body: string; deleted: number } | undefined;
  }

  /** Consistent bounded current ledger; cursor is not a historical reconstruction API. */
  accountPortfolioSnapshot(userId: string): { cursor: number; rows: { tbl: string; row_id: string; body: string; deleted: number }[] } {
    this.db.exec('BEGIN');
    try {
      const cursor = Number((this.db.prepare('SELECT MAX(seq) AS cursor FROM account_rows WHERE user_id = ?').get(userId) as { cursor: number | null }).cursor ?? 0);
      const rows = this.db.prepare("SELECT tbl, row_id, body, deleted FROM account_rows WHERE user_id = ? AND tbl IN ('accounts','assets','transactions','investmentTransactions','priceSnapshots','exchangeRates','investmentStrategies','investmentTheses','investmentRiskPolicies','profile') ORDER BY seq LIMIT 10001").all(userId) as { tbl: string; row_id: string; body: string; deleted: number }[];
      if (rows.length > 10000) throw new Error('Portfolio ledger exceeds bounded snapshot; no truncated analytics');
      this.db.exec('COMMIT'); return { cursor, rows };
    } catch (error) { this.db.exec('ROLLBACK'); throw error; }
  }
  accountLedgerCursor(userId: string): number {
    return Number((this.db.prepare('SELECT MAX(seq) AS cursor FROM account_rows WHERE user_id = ?').get(userId) as { cursor: number | null }).cursor ?? 0);
  }

  accountAssets(userId: string): { row_id: string; body: string }[] {
    return this.db.prepare("SELECT row_id, body FROM account_rows WHERE user_id = ? AND tbl = 'assets'").all(userId) as { row_id: string; body: string }[];
  }

  insertAgentRun(userId: string, id: string, at: string, body: string): void {
    this.db.prepare('INSERT INTO agent_runs (id, user_id, created_at, body) VALUES (?, ?, ?, ?)').run(id, userId, at, body);
  }
  /** Bounded personal reference reads; owner is supplied by authenticated relay context. */
  accountResearchRows(userId: string, table: 'investmentStrategies' | 'investmentTheses'): { row_id: string; body: string }[] {
    return this.db.prepare('SELECT row_id, body FROM account_rows WHERE user_id = ? AND tbl = ? AND deleted = 0 ORDER BY seq DESC LIMIT 501').all(userId, table) as { row_id: string; body: string }[];
  }
  agentRecentRuns(userId: string): { body: string }[] {
    return this.db.prepare('SELECT body FROM agent_runs WHERE user_id = ? ORDER BY created_at DESC, id DESC LIMIT 100').all(userId) as { body: string }[];
  }
  agentRowsForScout(userId:string,_assetIds:readonly string[],_thematicIds:readonly string[]):{body:string}[]{
    const rows=this.db.prepare('SELECT body FROM agent_runs WHERE user_id=? ORDER BY created_at DESC,id DESC LIMIT 5001').all(userId) as {body:string}[];
    if(rows.length>5000)throw new Error('Scout evidence lookup bound exceeded; narrow/paginate history');return rows;
  }
  claimScoutAction(key:string,value:string,at:string):boolean {
    return Number(this.db.prepare('INSERT OR IGNORE INTO server_settings(key,value,updated_at) VALUES(?,?,?)').run(key,value,at).changes)===1;
  }
  claimScoutInference(key:string,at:string):boolean {
    // SQLite serializes claims across processes; crash/failure does not repeat a fresh inference.
    const cutoff=new Date(Date.parse(at)-15*60000).toISOString();
    return Number(this.db.prepare(`INSERT INTO server_settings(key,value,updated_at) VALUES(?,'claimed',?)
      ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at WHERE server_settings.updated_at<?`).run(key,at,cutoff).changes)===1;
  }
  agentRun(userId: string, id: string): { body: string } | undefined {
    return this.db.prepare('SELECT body FROM agent_runs WHERE user_id = ? AND id = ?').get(userId, id) as { body: string } | undefined;
  }
  insertAgentProposal(userId: string, id: string, runId: string, key: string, at: string, expires: string, body: string): void {
    this.db.prepare('INSERT INTO agent_proposals (id, user_id, run_id, idempotency_key, created_at, expires_at, body) VALUES (?, ?, ?, ?, ?, ?, ?)').run(id, userId, runId, key, at, expires, body);
  }
  agentProposal(userId: string, id: string): { body: string } | undefined {
    return this.db.prepare('SELECT body FROM agent_proposals WHERE user_id = ? AND id = ?').get(userId, id) as { body: string } | undefined;
  }
  agentProposalByKey(userId: string, key: string): { body: string } | undefined {
    return this.db.prepare('SELECT body FROM agent_proposals WHERE user_id = ? AND idempotency_key = ?').get(userId, key) as { body: string } | undefined;
  }
  agentProposals(userId: string): { body: string }[] {
    return this.db.prepare('SELECT body FROM agent_proposals WHERE user_id = ? ORDER BY created_at DESC, id DESC LIMIT 50').all(userId) as { body: string }[];
  }
  decideAgentProposal(userId: string, id: string, status: 'ACCEPTED' | 'REJECTED', at: string, body: string): boolean {
    return Number(this.db.prepare("UPDATE agent_proposals SET status = ?, decision_at = ?, body = ? WHERE user_id = ? AND id = ? AND status = 'PENDING'").run(status, at, body, userId, id).changes) === 1;
  }

  /** Security-relevant events after `afterId` (no payloads, no secrets). */
  securityEvents(
    userId: string | null,
    afterId: number,
    actions: readonly string[],
    limit = 50,
  ): { id: number; at: string; action: string; device_id: string | null; device_name: string | null; device_label: string | null }[] {
    return this.db
      .prepare(
        `SELECT a.id, a.at, a.action, a.device_id, d.name AS device_name, d.label AS device_label FROM audit a LEFT JOIN devices d ON d.id = a.device_id
         WHERE a.id > ? AND a.user_id IS ? AND a.action IN (${actions.map(() => '?').join(', ')}) ORDER BY a.id LIMIT ?`,
      )
      .all(afterId, userId, ...actions, limit) as never;
  }

  lastAuditId(): number {
    return (this.db.prepare('SELECT COALESCE(MAX(id), 0) AS id FROM audit').get() as { id: number }).id;
  }

  device(id: string): DeviceRow | undefined {
    return this.db.prepare('SELECT * FROM devices WHERE id = ?').get(id) as DeviceRow | undefined;
  }

  /** When each user last used Siena: the latest activity of any of their sessions (web or app). */
  lastSeenByUser(): Map<string, string> {
    const rows = this.db
      .prepare('SELECT user_id, MAX(last_seen_at) AS seen FROM devices WHERE user_id IS NOT NULL AND space_id IS NULL AND last_seen_at IS NOT NULL GROUP BY user_id')
      .all() as { user_id: string; seen: string }[];
    return new Map(rows.map((r) => [r.user_id, r.seen]));
  }

  touchDevice(id: string, at: string): void {
    this.db.prepare('UPDATE devices SET last_seen_at = ? WHERE id = ?').run(at, id);
  }

  setPushToken(id: string, token: string | null, discreet?: boolean): void {
    this.db.prepare('UPDATE devices SET push_token = ?, push_discreet = COALESCE(?, push_discreet) WHERE id = ?').run(token, discreet === undefined ? null : discreet ? 1 : 0, id);
  }

  insertIntegration(i: { id: string; deviceId: string; name: string; tokenHash: string; saveLocation: boolean; notify: boolean; at: string }): void {
    this.db
      .prepare('INSERT INTO integrations (id, device_id, name, token_hash, save_location, notify, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(i.id, i.deviceId, i.name, i.tokenHash, i.saveLocation ? 1 : 0, i.notify ? 1 : 0, i.at);
  }

  /**
   * The devices whose Apple Pay integrations a device may manage and download:
   * with an account, every session and phone of that person (so signing out,
   * an expired session or another device never strands purchases); a guest of
   * a shared space or the setup without accounts, only itself.
   */
  private ownerDevices(d: Pick<DeviceRow, 'id' | 'user_id' | 'space_id'>): { sql: string; params: string[] } {
    if (d.user_id && !d.space_id) return { sql: 'SELECT id FROM devices WHERE user_id = ? AND space_id IS NULL', params: [d.user_id] };
    return { sql: 'SELECT ?', params: [d.id] };
  }

  /** Only its owner (the account, or the device without one) ever sees an integration. */
  integrationOf(d: Pick<DeviceRow, 'id' | 'user_id' | 'space_id'>, id: string): IntegrationRow | undefined {
    const own = this.ownerDevices(d);
    return this.db.prepare(`SELECT * FROM integrations WHERE id = ? AND device_id IN (${own.sql})`).get(id, ...own.params) as IntegrationRow | undefined;
  }

  integrationByTokenHash(hash: string): IntegrationRow | undefined {
    return this.db.prepare('SELECT * FROM integrations WHERE token_hash = ?').get(hash) as IntegrationRow | undefined;
  }

  updateIntegration(id: string, patch: { tokenHash?: string; saveLocation?: boolean; notify?: boolean; revokedAt?: string; lastUsedAt?: string; lastError?: { message: string; at: string } | null }): void {
    const sets: string[] = [];
    const params: (string | number | null)[] = [];
    const set = (column: string, value: string | number) => {
      sets.push(`${column} = ?`);
      params.push(value);
    };
    if (patch.tokenHash !== undefined) set('token_hash', patch.tokenHash);
    if (patch.saveLocation !== undefined) set('save_location', patch.saveLocation ? 1 : 0);
    if (patch.notify !== undefined) set('notify', patch.notify ? 1 : 0);
    if (patch.revokedAt !== undefined) set('revoked_at', patch.revokedAt);
    if (patch.lastUsedAt !== undefined) set('last_used_at', patch.lastUsedAt);
    if (patch.lastError !== undefined) {
      sets.push('last_error = ?', 'last_error_at = ?');
      params.push(...(patch.lastError ? [patch.lastError.message, patch.lastError.at] : [null, null]));
    }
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

  /**
   * Pending purchases of the owner's integrations, leased to this device for
   * `leaseMs`: another device of the same account does not get them meanwhile
   * (both would record the same purchase before syncing). An unacknowledged
   * lease expires and the purchase is offered again.
   */
  inboxFor(
    d: Pick<DeviceRow, 'id' | 'user_id' | 'space_id'>,
    at: Date,
    { limit = 100, leaseMs = 120_000 } = {},
  ): { id: string; integration_id: string; event_id: string; payload: string; received_at: string }[] {
    const own = this.ownerDevices(d);
    const now = at.toISOString();
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const rows = this.db
        .prepare(
          `SELECT i.id, i.integration_id, i.event_id, i.payload, i.received_at FROM inbox i
           JOIN integrations g ON g.id = i.integration_id
           WHERE g.device_id IN (${own.sql}) AND (i.leased_until IS NULL OR i.leased_until < ? OR i.leased_by = ?)
           ORDER BY i.received_at, i.rowid LIMIT ?`,
        )
        .all(...own.params, now, d.id, limit) as { id: string; integration_id: string; event_id: string; payload: string; received_at: string }[];
      const lease = this.db.prepare('UPDATE inbox SET leased_by = ?, leased_until = ? WHERE id = ?');
      const until = new Date(at.getTime() + leaseMs).toISOString();
      for (const r of rows) lease.run(d.id, until, r.id);
      this.db.exec('COMMIT');
      return rows;
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }

  /** Deletes delivered events; only the owner's. Returns how many were removed. */
  ack(d: Pick<DeviceRow, 'id' | 'user_id' | 'space_id'>, ids: readonly string[]): number {
    const own = this.ownerDevices(d);
    let removed = 0;
    const stmt = this.db.prepare(`DELETE FROM inbox WHERE id = ? AND integration_id IN (SELECT id FROM integrations WHERE device_id IN (${own.sql}))`);
    for (const id of ids) removed += Number(stmt.run(id, ...own.params).changes);
    return removed;
  }

  /** Latest encrypted copy of a space (metadata only unless `withEnvelope`). */
  vaultLatest(space: string, withEnvelope = false): VaultRow | undefined {
    return this.db
      .prepare(`SELECT version, device_name, size, created_at${withEnvelope ? ', envelope' : ''} FROM vaults WHERE space_id = ? ORDER BY version DESC LIMIT 1`)
      .get(space) as VaultRow | undefined;
  }

  vaultHistory(space: string, limit = 10): VaultRow[] {
    return this.db.prepare('SELECT version, device_name, size, created_at FROM vaults WHERE space_id = ? ORDER BY version DESC LIMIT ?').all(space, limit) as unknown as VaultRow[];
  }

  vaultVersion(space: string, version: number): VaultRow | undefined {
    return this.db.prepare('SELECT version, device_name, size, created_at, envelope FROM vaults WHERE space_id = ? AND version = ?').get(space, version) as VaultRow | undefined;
  }

  /**
   * Stores a new version only if `baseVersion` is still the latest (optimistic
   * concurrency: two phones never overwrite each other's merge). Keeps `keep`.
   */
  vaultPut(
    space: string,
    v: { baseVersion: number | null; deviceId: string; deviceName: string; envelope: string; at: string },
    keep = 10,
  ): { ok: true; version: number } | { ok: false; latest: number } {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const latest = (this.db.prepare('SELECT MAX(version) AS v FROM vaults WHERE space_id = ?').get(space) as { v: number | null }).v;
      if ((latest ?? null) !== v.baseVersion) {
        this.db.exec('ROLLBACK');
        return { ok: false, latest: latest ?? 0 };
      }
      const version = (latest ?? 0) + 1;
      this.db
        .prepare('INSERT INTO vaults (space_id, version, device_id, device_name, size, envelope, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .run(space, version, v.deviceId, v.deviceName, v.envelope.length, v.envelope, v.at);
      this.db.prepare('DELETE FROM vaults WHERE space_id = ? AND version <= ?').run(space, version - keep);
      this.db.exec('COMMIT');
      return { ok: true, version };
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }

  createSpace(id: string, deviceId: string, at: string): void {
    this.db.prepare('INSERT INTO spaces (id, created_by, created_at) VALUES (?, ?, ?)').run(id, deviceId, at);
    this.db.prepare('INSERT INTO space_members (space_id, device_id, joined_at) VALUES (?, ?, ?)').run(id, deviceId, at);
  }

  space(id: string): { id: string; created_by: string } | undefined {
    return this.db.prepare('SELECT id, created_by FROM spaces WHERE id = ?').get(id) as { id: string; created_by: string } | undefined;
  }

  /** The device's role in the space, or null when it is not a member. */
  memberRole(spaceId: string, deviceId: string): SpaceRole | null {
    return (this.db.prepare('SELECT role FROM space_members WHERE space_id = ? AND device_id = ?').get(spaceId, deviceId) as { role: SpaceRole } | undefined)?.role ?? null;
  }

  setMemberRole(spaceId: string, deviceId: string, role: SpaceRole): boolean {
    return Number(this.db.prepare('UPDATE space_members SET role = ? WHERE space_id = ? AND device_id = ?').run(role, spaceId, deviceId).changes) > 0;
  }

  members(spaceId: string): { device_id: string; name: string; role: SpaceRole; joined_at: string; creator: number }[] {
    return this.db
      .prepare(
        `SELECT m.device_id, d.name, m.role, m.joined_at, (s.created_by = m.device_id) AS creator FROM space_members m
         JOIN devices d ON d.id = m.device_id JOIN spaces s ON s.id = m.space_id
         WHERE m.space_id = ? AND d.revoked_at IS NULL ORDER BY m.joined_at`,
      )
      .all(spaceId) as never;
  }

  addInvite(i: { codeHash: string; spaceId: string; deviceId: string; role: SpaceRole; expiresAt: string }): void {
    this.db.prepare('INSERT INTO space_invites (code_hash, space_id, created_by, role, expires_at) VALUES (?, ?, ?, ?, ?)').run(i.codeHash, i.spaceId, i.deviceId, i.role, i.expiresAt);
  }

  /** Consumes a valid invitation (single use, not expired). Returns its space. */
  useInvite(codeHash: string, at: string): { spaceId: string; role: SpaceRole } | null {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const row = this.db.prepare('SELECT space_id, role, expires_at, used_at FROM space_invites WHERE code_hash = ?').get(codeHash) as
        | { space_id: string; role: SpaceRole; expires_at: string; used_at: string | null }
        | undefined;
      if (!row || row.used_at || row.expires_at < at) {
        this.db.exec('ROLLBACK');
        return null;
      }
      this.db.prepare('UPDATE space_invites SET used_at = ? WHERE code_hash = ?').run(at, codeHash);
      this.db.exec('COMMIT');
      return { spaceId: row.space_id, role: row.role };
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }

  addMember(spaceId: string, deviceId: string, role: SpaceRole, at: string): void {
    this.db.prepare('INSERT OR IGNORE INTO space_members (space_id, device_id, role, joined_at) VALUES (?, ?, ?, ?)').run(spaceId, deviceId, role, at);
  }

  /** Removes a member; a device that only existed for this space is revoked too. */
  removeMember(spaceId: string, deviceId: string, at: string): boolean {
    const removed = Number(this.db.prepare('DELETE FROM space_members WHERE space_id = ? AND device_id = ?').run(spaceId, deviceId).changes) > 0;
    if (removed) this.db.prepare('UPDATE devices SET revoked_at = ? WHERE id = ? AND space_id = ?').run(at, deviceId, spaceId);
    return removed;
  }

  /** Retention: undelivered events and replay memory live 30 days at most. */
  /**
   * Retention: undelivered purchases 30 days; replay memory (event ids only)
   * 400 days, so a captured Shortcut request cannot be replayed later; audit
   * 1 year; expired sessions and idle devices are revoked.
   */
  purge(now: Date, idle: { webMs: number; appMs: number }): void {
    const ago = (ms: number) => new Date(now.getTime() - ms).toISOString();
    const at = now.toISOString();
    this.db.prepare('DELETE FROM inbox WHERE received_at < ?').run(ago(30 * 86_400_000));
    this.db.prepare('DELETE FROM seen_events WHERE seen_at < ?').run(ago(400 * 86_400_000));
    this.db.prepare('DELETE FROM audit WHERE at < ?').run(ago(365 * 86_400_000));
    this.db.prepare('DELETE FROM user_tokens WHERE expires_at < ?').run(ago(30 * 86_400_000));
    // Screenshots of comments weigh the most in the database: gone a week after the comment is
    // resolved, and from any comment after 90 days (the text stays).
    this.db
      .prepare("UPDATE feedback SET image = NULL, image_type = NULL WHERE image IS NOT NULL AND ((status = 'DONE' AND created_at < ?) OR created_at < ?)")
      .run(ago(FEEDBACK_IMAGE_DONE_DAYS * 86_400_000), ago(FEEDBACK_IMAGE_MAX_DAYS * 86_400_000));
    this.db
      .prepare(
        `UPDATE devices SET revoked_at = ?, push_token = NULL WHERE revoked_at IS NULL AND (
           (expires_at IS NOT NULL AND expires_at < ?)
           OR (kind = 'web' AND COALESCE(last_seen_at, created_at) < ?)
           OR (kind = 'app' AND COALESCE(last_seen_at, created_at) < ?))`,
      )
      .run(at, at, ago(idle.webMs), ago(idle.appMs));
  }
}
