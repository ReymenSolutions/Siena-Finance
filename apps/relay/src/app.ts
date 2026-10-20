import { AdvancedIntelligenceOrchestrator } from './agent/advanced-orchestrator';
import { enforceAgentAI } from './agent/ai-enforcement';
import { InvestmentChatOrchestrator } from './agent/chat-orchestrator';
import type { ChatOptions } from './agent/chat-orchestrator';
import { AgentModuleDisabledError, ChatActions } from './agent/chat-actions';
import { MonitoringOrchestrator } from './agent/monitoring-orchestrator';
import { monitoringCommitSchema,monitoringRuleSchema,ACCOUNT_SCOUT_CAPABILITY } from '@siena/domain';
import { OpportunityScoutOrchestrator,scoutActionSchema } from './agent/scout-orchestrator';
import { scoutRequestSchema, AgentProviderError, CHART_RANGES } from '@siena/domain';
import { ThematicOrchestrator, thematicRequestSchema } from './agent/thematic-orchestrator';
import { ThesisOrchestrator } from './agent/thesis-orchestrator';
import { decideThesisSuggestion, thesisDecisionSchema } from './agent/thesis-decision';
import { thesisReviewRequestSchema, investmentStrategyRowSchema } from '@siena/domain';
import { commitThesisRevision, thesisRelayCommitSchema } from './agent/thesis-commit';
import { inPersonalScope, PersonalAccountDataSource } from './agent/account-data-source';
import { PortfolioOrchestrator } from './agent/portfolio-orchestrator';
import { portfolioRequestSchema, portfolioProposalRequestSchema, portfolioRunSchema, selectionKey } from '@siena/domain';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { MarketDataProvider } from '@siena/domain';
import { ACCOUNT_INTELLIGENCE_CAPABILITY, ACCOUNT_THESIS_CAPABILITY, ACCOUNT_PORTFOLIO_CAPABILITY, ACCOUNT_IDENTITY_CAPABILITY, ACCOUNT_LEGACY_INTELLIGENCE_CAPABILITY, ACCOUNT_INTELLIGENCE_TABLES, ACCOUNT_TABLES, checkAccountRow, formatMoneyLabel, isDomainError, parseMoney, parseShortcutEvent, vaultEnvelopeSchema } from '@siena/domain';
import { z } from 'zod';
import type { AiEngine } from './ai';
import { describeAiFailure, estimateCostUsd } from './ai';
import { AUDIT_MIN_PURGE_DAYS, CATEGORY_LABELS, LOG_CATEGORIES, LOG_SEVERITIES, newRequestContext, requestContext, stackSummary } from './logs';
import { AI_COSTS, aiPaused, monthKey, quotas, resetsOn, setAiPaused, setQuotas, usageOf } from './ai-quota';
import { entitlementsOf, PLANS, publicSubscription } from './billing';
import { AiRefusal } from './ai';
import { createPromo, PromoError, publicPromo, redeemPromo } from './promo';
import { RateLimiter } from './rate-limit';
import { hashSecret, newId, newSecret, sameHash } from './security';
import { ACCESS_REQUEST_ANSWER, AccountError, AUTO_APPROVE, createAccounts, INVITES_BY_MAIL, parseCredentials, publicUser, SIGNUP_AI_QUOTA, SIGNUP_OPEN } from './account-routes';
import { renderMail } from './mail-template';
import { createPayments, PaymentError } from './payments';
import type { StripeClient, StripeConfig } from './stripe';
import { createMercadoPago } from './mp-payments';
import { salesDashboard } from './sales';
import type { MercadoPagoClient, MercadoPagoConfig } from './mercadopago';
import { openSecret, sealSecret } from './accounts';
import { generateAuthenticationOptions, generateRegistrationOptions, verifyAuthenticationResponse, verifyRegistrationResponse } from '@simplewebauthn/server';
import type { AuthenticationResponseJSON, RegistrationResponseJSON } from '@simplewebauthn/server';
import type { SendMail } from './mailer';
import { clearSessionCookie, describeUserAgent, readCookie, serializeSessionCookie, sessionCookieName, verifyPassword } from './web-auth';
import { FEEDBACK_IMAGE_DONE_DAYS, FEEDBACK_IMAGE_MAX_DAYS } from './store';
import type { DeviceRow, IntegrationRow, RelayStore, UserRow } from './store';
import { AgentEvidenceRepository } from './agent/repository';
import { SienaAgentOrchestrator } from './agent/research-orchestrator';
import type { ResearchOptions } from './agent/research-orchestrator';
import { researchRequestSchema } from '@siena/domain';
import { statfsSync } from 'node:fs';

export interface RelayOptions {
  readonly chat?: ChatOptions | null;
  readonly advanced?: ResearchOptions | null;
  /** Foundation read/decision APIs only; no AI generation or tools. Off by default. */
  readonly agentEnabled?: boolean;
  /** Explicit development/test evaluation only; absent in production. */
  readonly research?: ResearchOptions;
  readonly monitoring?: ResearchOptions | null;
  readonly scout?: ResearchOptions | null;
  readonly thesis?: ResearchOptions | null;
  readonly thesisBudget?: { inputTokenBudget: number; contextBudget: number; outputTokenBudget: number };
  readonly portfolio?: ResearchOptions;
  readonly store: RelayStore;
  /**
   * Legacy pairing for the owner from before accounts (''/absent: disabled).
   * Phones paired with it belong to that owner.
   */
  readonly pairingCode?: string;
  readonly now?: () => Date;
  /** Only for local development and tests: accept plain HTTP. */
  readonly allowHttp?: boolean;
  readonly maxAmount?: number;
  /** Remote push (Expo). Best effort; never blocks the response. */
  readonly sendPush?: (message: { to: string; title: string; body: string; data: Record<string, string> }) => Promise<void>;
  readonly limits?: Partial<typeof DEFAULT_LIMITS>;
  /** Market data (Alpha 0.4), for paired phones only. */
  readonly market?: MarketDataProvider;
  /**
   * scrypt hash of the single web password from before accounts. On a server
   * without users it becomes the first administrator's password (login name
   * `adminLogin`, «admin» by default); afterwards it is ignored.
   */
  readonly webPasswordHash?: string;
  readonly adminLogin?: string;
  /** Account emails (reset links, invitations, security notices). Without it, admins hand out links. */
  readonly sendMail?: SendMail | undefined;
  /** The folder of the database: «Estado del servidor» reads its free space. */
  readonly dataDir?: string;
  /** Card payments for Siena+ (Stripe). Without it the app offers promo codes only. */
  readonly stripe?: StripeConfig;
  /** Tests: a fake Stripe in place of the real one. */
  readonly stripeClient?: StripeClient;
  readonly stripeFetch?: typeof fetch;
  /** Siena+ paid once with Mercado Pago (card, OXXO, SPEI). Without it that option is not offered. */
  readonly mercadoPago?: MercadoPagoConfig;
  /** MXN price of paying once for Siena+ for life (both providers); not set: that option is not offered. */
  readonly lifetimePrice?: number;
  /** Tests: a fake Mercado Pago. */
  readonly mpClient?: MercadoPagoClient;
  readonly mpFetch?: typeof fetch;
  /** 32-byte key that encrypts two-step verification seeds. Without it, 2FA cannot be turned on. */
  readonly secretKey?: Buffer | null;
  /** Check new passwords against Have I Been Pwned (k-anonymity: the password never leaves the server). */
  readonly breachCheck?: boolean;
  /** `https://siena.tu-dominio`: browsers' Origin must match it for cookie-authenticated calls. */
  readonly publicOrigin?: string;
  /** Siena AI (Alpha 0.2), for paired phones only. */
  readonly ai?: AiEngine;
  /** Time zone of the monthly AI allowance («se reinicia el día 1»). Default America/Mexico_City. */
  readonly timeZone?: string;
}

export const DEFAULT_LIMITS = {
  /** Purchases per Shortcut token. */
  perTokenMinute: 30,
  perTokenDay: 500,
  /** Failed authentications per client IP. */
  failuresPerIpMinute: 20,
  /** Pairing attempts per client IP. */
  pairingPerIpHour: 10,
  /** Device calls (sync, settings). */
  perDeviceMinute: 120,
  /** Market data calls per device. */
  marketPerDeviceMinute: 30,
  /** AI calls per device. */
  aiPerDeviceMinute: 10,
  aiPerDeviceDay: 300,
  /** Encrypted sync uploads/downloads per device. */
  syncPerDeviceMinute: 20,
  /** Web login: wrong passwords per IP before a 15-minute lock. */
  loginFailuresPerIp: 5,
  /** Wrong passwords (all IPs) per hour before logins are slowed to one every 5 s. */
  loginFailuresGlobalHour: 30,
};

/** Web sessions: idle 7 days, at most 30 days, new token every 24 h. App devices: idle 180 days. */
export const SESSION_POLICY = {
  webIdleMs: 7 * 86_400_000,
  webMaxMs: 30 * 86_400_000,
  webRotateMs: 86_400_000,
  appIdleMs: 180 * 86_400_000,
  rotateGraceMs: 60_000,
  lockMs: 15 * 60_000,
};
const SECURITY_EVENTS = [
  'DEVICE_PAIRED',
  'PASSKEY_ADDED',
  'PASSKEY_REMOVED',
  'LOGIN_SUCCEEDED',
  'LOGIN_LOCKED',
  'ACCOUNT_LOCKED',
  'SHORTCUT_TOKEN_CREATED',
  'DEVICE_REVOKED',
  'DEVICE_SECRET_ROTATED',
  'PASSWORD_CHANGED',
  'PASSWORD_RESET',
  'TOTP_ENABLED',
  'TOTP_DISABLED',
  'ACCESS_REQUESTED',
  'FEEDBACK_RECEIVED',
  'SIGNUP_COMPLETED',
] as const;

const MAX_BODY = 4 * 1024;
const PREFIX = '/api/shortcuts/v1';
const MARKET = '/api/market/v1';
const AI = '/api/ai/v1';
function hasIdentity(row: unknown): boolean { return !!row && typeof row === 'object' && 'identity' in row && !!row.identity; }
const AGENT = '/api/agent/v1';
const DATA = '/api/data/v1';
const SYNC = '/api/sync/v1';
const AUTH = '/api/auth/v1';
const SHORTCUT_INSTALL_URL = 'shortcut_install_url';
const ICLOUD_SHORTCUT = /^https:\/\/www\.icloud\.com\/shortcuts\/[0-9a-f]{32}$/;
const eraseBody = z.object({ confirm: z.literal('ELIMINAR') });
const clientLogBody = z.object({
  kind: z.enum(['error', 'unhandledrejection', 'boundary', 'warning']),
  message: z.string().trim().min(1).max(500),
  stack: z.string().max(2000).optional(),
  route: z.string().max(120).optional(),
  version: z.string().max(40).optional(),
});
const VAULT_MAX = 25 * 1024 * 1024;
/** Account sync: one push carries at most this many rows and bytes; each row at most 64 KB. */
const DATA_MAX_BODY = 12 * 1024 * 1024;
const DATA_MAX_ROWS = 2000;
const DATA_ROW_MAX = 64 * 1024;
const DATA_PAGE = 1000;
const vaultBody = z.object({ baseVersion: z.number().int().min(1).nullable(), envelope: vaultEnvelopeSchema });
const joinBody = z.object({ code: z.string().regex(/^inv_[A-Za-z0-9_-]{43}$/), name: z.string().trim().min(1).max(60) });
const INVITE_TTL_MS = 7 * 86_400_000;
const roleBody = z.object({ role: z.enum(['EDITOR', 'VIEWER']) });
const inviteBody = z.object({ role: z.enum(['EDITOR', 'VIEWER']).default('EDITOR') });
const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
/** 2026-10-01 → «1 de octubre». */
const formatDayMonth = (date: string) => `${Number(date.slice(8, 10))} de ${MONTHS[Number(date.slice(5, 7)) - 1]}`;

/** Promo code errors become the API's answers. */
const promo = <T>(fn: () => T): T => {
  try {
    return fn();
  } catch (error) {
    if (error instanceof PromoError) throw new HttpError(error.status, error.code, error.message);
    throw error;
  }
};

// statement: a PDF of up to ~3.6 MB in base64 (the proxy in front accepts 5 MB for /api/ai/).
const AI_LIMITS = { parse: 16 * 1024, receipt: 4 * 1024 * 1024, ask: 32 * 1024, statement: 5 * 1024 * 1024 } as const;
const category = z.object({ id: z.string().max(64), name: z.string().max(60), kind: z.enum(['EXPENSE', 'INCOME']) });
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const currency3 = z.string().regex(/^[A-Z]{3}$/);
const parseBody = z.object({
  text: z.string().trim().min(1).max(1000),
  today: day,
  baseCurrency: currency3,
  categories: z.array(category).max(300),
  assets: z.array(z.object({ symbol: z.string().max(15), name: z.string().max(120) })).max(200).default([]),
});
const receiptBody = z.object({
  imageBase64: z.string().min(100).max(4_000_000).regex(/^[A-Za-z0-9+/=]+$/),
  mediaType: z.enum(['image/jpeg', 'image/png', 'image/webp']),
  today: day,
  baseCurrency: currency3,
  categories: z.array(category).max(300),
});
const statementBody = z.object({
  // A real PDF («%PDF-» is «JVBERi0» in base64), not just the declared type.
  pdfBase64: z.string().min(100).max(4_900_000).regex(/^JVBERi0[A-Za-z0-9+/=]+$/),
  today: day,
  accountKind: z.enum(['CREDIT_CARD', 'BANK']),
  currency: currency3,
});
// «Enviar comentario»: the text, where it happened and an optional screenshot (≤ ~3.6 MB).
const FEEDBACK_MAX = 5 * 1024 * 1024;
const feedbackBody = z.object({
  kind: z.enum(['BUG', 'IDEA', 'OTHER']),
  message: z.string().trim().min(3, 'Cuéntanos un poco más').max(2000),
  screen: z.string().trim().max(120).optional(),
  appVersion: z.string().trim().max(40).optional(),
  platform: z.string().trim().max(60).optional(),
  image: z
    .object({ type: z.enum(['image/jpeg', 'image/png']), data: z.string().min(100).max(4_900_000).regex(/^[A-Za-z0-9+/=]+$/) })
    .optional(),
});
const askBody = z.object({
  question: z.string().trim().min(1).max(500),
  context: z.record(z.string(), z.unknown()),
  history: z.array(z.object({ role: z.enum(['user', 'assistant']), content: z.string().max(4000) })).max(12).default([]),
});
const SYMBOLS = /^[A-Z0-9.\-^=]{1,15}(,[A-Z0-9.\-^=]{1,15}){0,49}$/;
const CURRENCIES = /^[A-Z]{3}(,[A-Z]{3}){0,9}$/;

/** Magic bytes of the image formats the AI accepts (the image is never stored). */
function matchesImageType(base64: string, mediaType: 'image/jpeg' | 'image/png' | 'image/webp'): boolean {
  const head = Buffer.from(base64.slice(0, 24), 'base64');
  if (mediaType === 'image/jpeg') return head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff;
  if (mediaType === 'image/png') return head.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  return head.subarray(0, 4).toString('latin1') === 'RIFF' && head.subarray(8, 12).toString('latin1') === 'WEBP';
}

/**
 * How the Shortcut's «amount» arrived, for the diagnosis («llegó vacío», «llegó el texto "Amount"»):
 * text without any digit is shown (it holds no amount); anything with digits only by its kind.
 */
export function describeAmountField(body: unknown): string {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return ' (el cuerpo no es JSON con campos)';
  const fields = Object.keys(body).slice(0, 12);
  if (!('amount' in body)) return ` (no llegó el campo «amount»; llegaron: ${fields.join(', ') || 'ninguno'})`;
  const amount = (body as Record<string, unknown>).amount;
  if (amount === null) return ' («amount» llegó nulo)';
  if (typeof amount === 'string') {
    if (amount.trim() === '') return ' («amount» llegó vacío: la variable del atajo no tenía valor)';
    if (!/\d/.test(amount)) return ` («amount» llegó como «${amount.slice(0, 30).replace(/[^\p{L}\p{N} $.,_-]/gu, '?')}»)`;
    return ' («amount» llegó como texto)';
  }
  if (typeof amount === 'number') return ' («amount» llegó como número)';
  return ` («amount» llegó como ${Array.isArray(amount) ? 'lista' : typeof amount === 'object' ? 'diccionario' : typeof amount})`;
}

class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

const deviceBody = z.object({ name: z.string().trim().min(1).max(60).default('iPhone') });
const integrationBody = z.object({
  name: z.string().trim().min(1).max(60).default('Apple Pay'),
  saveLocation: z.boolean().default(false),
  notify: z.boolean().default(true),
});
const integrationPatch = z.object({ saveLocation: z.boolean().optional(), notify: z.boolean().optional() });
const pushBody = z.object({ expoPushToken: z.string().regex(/^(Expo|Exponent)PushToken\[[A-Za-z0-9_-]{10,100}\]$/).nullable(), discreet: z.boolean().optional() });
const dataPushBody = z.object({
  capability: z.string().max(80).optional(),
  rows: z
    .array(
      z.object({
        table: z.enum(ACCOUNT_TABLES),
        id: z.string().min(1).max(64),
        updatedAt: z.string().min(10).max(40),
        deleted: z.boolean(),
        row: z.unknown(),
      }),
    )
    .max(DATA_MAX_ROWS),
});
const ackBody = z.object({ ids: z.array(z.string().uuid()).max(200) });

function parse<T extends z.ZodType>(schema: T, value: unknown): z.output<T> {
  const r = schema.safeParse(value);
  if (!r.success) throw new HttpError(400, 'invalid_payload', 'Datos inválidos');
  return r.data;
}

async function readJson(req: IncomingMessage, maxBody = MAX_BODY): Promise<unknown> {
  const type = req.headers['content-type'] ?? '';
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > maxBody) throw new HttpError(413, 'payload_too_large', 'Solicitud demasiado grande');
    chunks.push(chunk as Buffer);
  }
  if (size === 0) return {};
  if (!type.includes('application/json')) throw new HttpError(415, 'unsupported_media_type', 'Envía JSON (Content-Type: application/json)');
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new HttpError(400, 'invalid_json', 'JSON inválido');
  }
}

/** The body exactly as it arrived (a webhook's signature covers these very bytes). */
async function readRaw(req: IncomingMessage, maxBody: number): Promise<string> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > maxBody) throw new HttpError(413, 'payload_too_large', 'Solicitud demasiado grande');
    chunks.push(chunk as Buffer);
  }
  return Buffer.concat(chunks).toString('utf8');
}

function send(res: ServerResponse, status: number, body: unknown): void {
  const json = JSON.stringify(body);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    'content-length': Buffer.byteLength(json),
  });
  res.end(json);
}

/**
 * Siena relay for iOS Shortcuts (docs/apple-pay-shortcuts.md).
 *
 * Two kinds of credentials, never interchangeable:
 * - Shortcut token (`Authorization: Bearer sst_…`): may only POST purchases
 *   to /transactions for its own integration. Nothing else accepts it.
 * - Device secret (`Authorization: Device <id>.<sdk_…>`): the paired phone;
 *   manages its integrations and downloads its own inbox.
 * Both are stored hashed. Headers and bodies are never logged.
 */
export function createRelay(options: RelayOptions) {
  const store = options.store;
  const now = options.now ?? (() => new Date());
  const limits = { ...DEFAULT_LIMITS, ...options.limits };
  const limiter = new RateLimiter(() => now().getTime());
  let lastPurge = 0;

  const clientIp = (req: IncomingMessage) => String(req.headers['x-real-ip'] ?? req.socket.remoteAddress ?? 'unknown');
  const authFailed = (req: IncomingMessage): never => {
    if (!limiter.allow(`fail:${clientIp(req)}`, limits.failuresPerIpMinute, 60_000)) {
      throw new HttpError(429, 'rate_limited', 'Demasiados intentos. Espera un momento.');
    }
    throw new HttpError(401, 'unauthorized', 'Credenciales inválidas');
  };

  const secureCookies = !options.allowHttp;
  const cookieName = sessionCookieName(secureCookies);
  const timeZone = options.timeZone ?? 'America/Mexico_City';
  const locks = new Map<string, number>();

  // A server that had a single web password: its owner becomes the first administrator,
  // keeping their encrypted copy (personal space '') and their paired phones.
  if (store.userCount() === 0 && options.webPasswordHash) {
    const id = newId();
    const at = now().toISOString();
    store.insertUser({ id, email: (options.adminLogin ?? 'admin').trim().toLowerCase(), name: 'Administrador', passwordHash: options.webPasswordHash, role: 'ADMIN', personalSpace: '', legacy: true, at });
    store.adoptLegacyDevices(id);
    store.audit('USER_CREATED', at, { userId: id });
  }
  // Every email goes through here: the server's status counts what went out (and what failed) today.
  const sendMail: SendMail | undefined = options.sendMail
    ? async (mail) => {
        try {
          await options.sendMail!(mail);
          store.audit('MAIL_SENT', now().toISOString());
        } catch (error) {
          store.audit('MAIL_FAILED', now().toISOString());
          throw error;
        }
      }
    : undefined;
  const accounts = createAccounts({
    store,
    limiter,
    now,
    publicOrigin: options.publicOrigin,
    sendMail,
    secretKey: options.secretKey ?? null,
    breachCheck: !!options.breachCheck,
  });
  /** «Recibimos tu pago» for a one-time purchase (Mercado Pago or a card): `until` null is for life. */
  const paidMail = (user: UserRow, until: string | null, interval: 'monthly' | 'annual' | 'lifetime') => {
    if (!sendMail || !/@/.test(user.email)) return;
    const { text, html } = renderMail(
      {
        title: '¡Gracias por tu pago!',
        paragraphs: [
          until === null
            ? `Hola ${user.name}: recibimos tu pago único y Siena+ ya está activo en tu cuenta, de por vida.`
            : `Hola ${user.name}: recibimos tu pago de Siena+ (${interval === 'monthly' ? '1 mes' : '1 año'}) y ya está activo en tu cuenta hasta el ${until}.`,
          until === null ? 'No necesitas volver a pagar.' : 'Este pago no se renueva solo. Cuando quieras seguir, vuelve a pagar desde Siena+ en la app: el nuevo periodo se suma al tiempo que te quede.',
        ],
        button: { label: 'Abrir Siena', url: options.publicOrigin ?? '' },
      },
      options.publicOrigin,
    );
    void sendMail({ to: user.email, subject: 'Siena+: recibimos tu pago', text, html }).catch(() => undefined);
  };
  const mercadoPago = createMercadoPago({
    store,
    config: options.mercadoPago ?? null,
    origin: options.publicOrigin,
    now,
    ...(options.mpClient ? { client: options.mpClient } : {}),
    ...(options.mpFetch ? { fetchImpl: options.mpFetch } : {}),
    lifetimePrice: options.lifetimePrice ?? null,
    notify: paidMail,
  });
  const payments = createPayments({
    store,
    config: options.stripe ?? null,
    origin: options.publicOrigin,
    now,
    ...(options.stripeClient ? { client: options.stripeClient } : {}),
    ...(options.stripeFetch ? { fetchImpl: options.stripeFetch } : {}),
    lifetimePrice: options.lifetimePrice ?? null,
    notifyOnce: paidMail,
    // «Gracias por suscribirte» / «Tu Siena+ terminó»: best effort, never blocks the webhook.
    notify: (user, kind) => {
      if (!sendMail || !/@/.test(user.email)) return;
      const { text, html } = renderMail(
        kind === 'started'
          ? { title: '¡Gracias por suscribirte a Siena+!', paragraphs: [`Hola ${user.name}: tu pago se recibió y Siena+ ya está activo en tu cuenta.`, 'Puedes administrar tu suscripción, cambiar tu tarjeta o cancelarla cuando quieras desde Siena+ en la app.'], button: { label: 'Abrir Siena', url: options.publicOrigin ?? '' } }
          : { title: 'Tu Siena+ terminó', paragraphs: [`Hola ${user.name}: tu suscripción a Siena+ terminó. Tu cuenta sigue en el plan gratis, con todos tus datos.`, 'Si quieres volver, puedes suscribirte otra vez desde Siena+ en la app.'], button: { label: 'Abrir Siena', url: options.publicOrigin ?? '' } },
        options.publicOrigin,
      );
      void sendMail({ to: user.email, subject: kind === 'started' ? 'Siena+: tu suscripción está activa' : 'Siena+: tu suscripción terminó', text, html }).catch(() => undefined);
    },
  });

  // Account sync rows are encrypted at rest with the server key when there is one
  // (disks and backups of the server never hold them in clear). 'p.' marks rows
  // stored before a key was configured.
  const dataKey = options.secretKey ?? null;
  const sealRow = (json: string): string => (dataKey ? sealSecret(json, dataKey) : `p.${json}`);
  const openRow = (body: string): string => {
    if (body.startsWith('p.')) return body.slice(2);
    if (!dataKey) throw new HttpError(500, 'server_key_missing', 'Este servidor perdió la clave con la que cifró los datos (SIENA_SECRET_KEY)');
    return openSecret(body, dataKey);
  };

  // Passkeys: the relying party is this server's public address. Challenges live
  // a few minutes, in memory, and are used once.
  const rp = options.publicOrigin ? { origin: options.publicOrigin, id: new URL(options.publicOrigin).hostname } : null;
  // Passkey challenges waiting for an answer (single use, 5 min), bounded.
  const MAX_PENDING_CHALLENGES = 10_000;
  const challenges = new Map<string, { challenge: string; userId: string | null; expires: number }>();
  const PASSKEY_CHALLENGE_MS = 5 * 60_000;
  const takeChallenge = (key: string): { challenge: string; userId: string | null } | null => {
    const c = challenges.get(key);
    challenges.delete(key);
    for (const [k, v] of challenges) if (v.expires < now().getTime()) challenges.delete(k);
    return c && c.expires >= now().getTime() ? c : null;
  };

  const secretMatches = (device: DeviceRow, secret: string): boolean => {
    const h = hashSecret(secret);
    if (sameHash(device.secret_hash, h)) return true;
    return !!device.prev_secret_hash && !!device.prev_valid_until && device.prev_valid_until > now().toISOString() && sameHash(device.prev_secret_hash, h);
  };

  /** Cookie-authenticated calls must come from Siena's own pages (CSRF). */
  const checkCsrf = (req: IncomingMessage): void => {
    const site = req.headers['sec-fetch-site'];
    const origin = req.headers.origin;
    if (req.headers['x-siena-request'] !== '1') throw new HttpError(403, 'forbidden', 'Solicitud no permitida');
    if (site && site !== 'same-origin' && site !== 'none') throw new HttpError(403, 'forbidden', 'Solicitud no permitida');
    if (origin && options.publicOrigin && origin !== options.publicOrigin) throw new HttpError(403, 'forbidden', 'Solicitud no permitida');
  };

  const setSession = (res: ServerResponse, deviceId: string, secret: string, expiresAt: string) => {
    const maxAge = Math.max(0, Math.floor((Date.parse(expiresAt) - now().getTime()) / 1000));
    res.setHeader('set-cookie', serializeSessionCookie(`${deviceId}.${secret}`, { secure: secureCookies, maxAgeSeconds: maxAge }));
  };

  const newWebSession = (req: IncomingMessage, res: ServerResponse, name: string, at: string, userId: string | null) => {
    const id = newId();
    const secret = newSecret('sws');
    const expiresAt = new Date(now().getTime() + SESSION_POLICY.webMaxMs).toISOString();
    store.insertDevice({ id, name, secretHash: hashSecret(secret), at, kind: 'web', label: describeUserAgent(req.headers['user-agent']), expiresAt, userId });
    setSession(res, id, secret, expiresAt);
    return id;
  };

  /**
   * Paired phone (`Authorization: Device …`) or browser session (HttpOnly
   * cookie + CSRF checks). Expired, idle or revoked credentials never pass.
   */
  function authDevice(req: IncomingMessage, res: ServerResponse, { csrf = true } = {}): DeviceRow & { viaCookie: boolean } {
    let device: DeviceRow | undefined;
    let viaCookie = false;
    const header = req.headers.authorization;
    if (header) {
      const m = /^Device ([0-9a-f-]{36})\.(sdk_[A-Za-z0-9_-]{43})$/.exec(header);
      if (!m) return authFailed(req);
      device = store.device(m[1]!);
      if (!device || device.kind !== 'app' || !secretMatches(device, m[2]!)) return authFailed(req);
    } else {
      const m = /^([0-9a-f-]{36})\.(sws_[A-Za-z0-9_-]{43})$/.exec(readCookie(req, cookieName) ?? '');
      if (!m) return authFailed(req);
      device = store.device(m[1]!);
      if (!device || device.kind !== 'web' || !secretMatches(device, m[2]!)) return authFailed(req);
      if (csrf) checkCsrf(req);
      viaCookie = true;
    }
    const nowIso = now().toISOString();
    const lastSeen = Date.parse(device.last_seen_at ?? device.created_at);
    const idle = device.kind === 'web' ? SESSION_POLICY.webIdleMs : SESSION_POLICY.appIdleMs;
    const owner = device.user_id ? store.user(device.user_id) : undefined;
    if (device.revoked_at || (device.expires_at && device.expires_at <= nowIso) || now().getTime() - lastSeen > idle || (device.user_id && (!owner || owner.disabled_at))) {
      if (viaCookie) res.setHeader('set-cookie', clearSessionCookie(secureCookies));
      return authFailed(req);
    }
    if (!limiter.allow(`device:${device.id}`, limits.perDeviceMinute, 60_000)) throw new HttpError(429, 'rate_limited', 'Demasiadas solicitudes');
    store.touchDevice(device.id, nowIso);
    // Web sessions get a fresh token every day (the old one lingers a minute for requests in flight).
    if (viaCookie && now().getTime() - Date.parse(device.rotated_at ?? device.created_at) > SESSION_POLICY.webRotateMs) {
      const secret = newSecret('sws');
      store.rotateDeviceSecret(device.id, hashSecret(secret), new Date(now().getTime() + SESSION_POLICY.rotateGraceMs).toISOString(), nowIso);
      setSession(res, device.id, secret, device.expires_at ?? new Date(now().getTime() + SESSION_POLICY.webMaxMs).toISOString());
    }
    return { ...device, viaCookie };
  }

  function authShortcut(req: IncomingMessage): IntegrationRow {
    const m = /^Bearer (sst_[A-Za-z0-9_-]{43})$/.exec(req.headers.authorization ?? '');
    if (!m) return authFailed(req);
    const integration = store.integrationByTokenHash(hashSecret(m[1]!));
    if (!integration || integration.revoked_at) return authFailed(req);
    if (
      !limiter.allow(`token:${integration.id}:m`, limits.perTokenMinute, 60_000) ||
      !limiter.allow(`token:${integration.id}:d`, limits.perTokenDay, 86_400_000)
    ) {
      throw new HttpError(429, 'rate_limited', 'Demasiadas compras seguidas. Intenta en un minuto.');
    }
    return integration;
  }

  const ownIntegration = (device: Pick<DeviceRow, 'id' | 'user_id' | 'space_id'>, id: string) => {
    const i = store.integrationOf(device, id);
    if (!i || i.revoked_at) throw new HttpError(404, 'not_found', 'Integración no encontrada');
    return i;
  };

  const status = (i: IntegrationRow) => ({
    integrationId: i.id,
    name: i.name,
    saveLocation: i.save_location === 1,
    notify: i.notify === 1,
    createdAt: i.created_at,
    lastUsedAt: i.last_used_at,
    revoked: i.revoked_at !== null,
    lastError: i.last_error ? { message: i.last_error, at: i.last_error_at } : null,
  });

  async function route(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const url = new URL(req.url ?? '/', 'http://relay');
    const path = url.pathname;
    const method = req.method ?? 'GET';
    const at = now().toISOString();
    if (now().getTime() - lastPurge > 3_600_000) {
      store.purge(now(), { webMs: SESSION_POLICY.webIdleMs, appMs: SESSION_POLICY.appIdleMs });
      lastPurge = now().getTime();
    }

    if ((path === `${PREFIX}/health` || path === `${MARKET}/health` || path === `${AI}/health`) && method === 'GET') {
      return send(res, 200, { ok: true, market: !!options.market, ai: !!options.ai, shortcutInstallUrl: store.setting(SHORTCUT_INSTALL_URL) });
    }
    if (!options.allowHttp && req.headers['x-forwarded-proto'] !== 'https') throw new HttpError(403, 'https_required', 'Usa HTTPS');

    // --- Mercado Pago's webhook: its signature (over the payment id and request id) is the credential.
    if (path === `${AUTH}/billing/mercadopago/webhook` && method === 'POST') {
      try {
        const raw = await readRaw(req, 64 * 1024);
        const h = (name: string) => {
          const v = req.headers[name];
          return Array.isArray(v) ? v[0] : v;
        };
        await mercadoPago.webhook(raw, { signature: h('x-signature'), requestId: h('x-request-id') }, url.searchParams.get('data.id') ?? undefined);
        return send(res, 200, { received: true });
      } catch (error) {
        if (error instanceof PaymentError) throw new HttpError(error.status, error.code, error.message);
        throw error;
      }
    }
    // --- Stripe's webhook: no cookie, no Origin; its signature over the raw body is the credential.
    if (path === `${AUTH}/billing/webhook` && method === 'POST') {
      try {
        const raw = await readRaw(req, 256 * 1024);
        const header = req.headers['stripe-signature'];
        await payments.webhook(raw, Array.isArray(header) ? header[0] : header);
        return send(res, 200, { received: true });
      } catch (error) {
        if (error instanceof PaymentError) throw new HttpError(error.status, error.code, error.message);
        throw error;
      }
    }
    // --- Shortcut: the only endpoint a Shortcut token can use.
    if (path === `${PREFIX}/transactions` && method === 'POST') {
      const integration = authShortcut(req);
      const body = await readJson(req);
      // The installable Shortcut sends only amount and merchant: the relay names the event.
      if (body && typeof body === 'object' && !Array.isArray(body) && (body as Record<string, unknown>).eventId === undefined) (body as Record<string, unknown>).eventId = `srv-${newId()}`;
      let event;
      try {
        event = parseShortcutEvent(body, { now: now(), ...(options.maxAmount ? { maxAmount: options.maxAmount } : {}) });
      } catch (error) {
        store.audit('SHORTCUT_TRANSACTION_REJECTED', at, { deviceId: integration.device_id, integrationId: integration.id });
        const message = isDomainError(error) ? error.message : 'Datos inválidos';
        // What arrived, without amounts or merchants: enough to see a Shortcut variable that did not resolve.
        const reason = `${message}${describeAmountField(body)}`;
        store.updateIntegration(integration.id, { lastError: { message: reason, at } });
        console.warn(`Atajo «${integration.name}» rechazado: ${reason}`);
        store.logs.record({ category: 'AUTOMATION', severity: 'WARN', event: 'shortcut.rejected', message: `Atajo rechazado: ${reason}` });
        throw new HttpError(422, 'invalid_payload', message);
      }
      // Minimal, validated copy. Location only if this integration allows it.
      const payload = {
        eventId: event.eventId,
        amount: event.amount,
        currency: event.currency,
        merchant: event.merchant,
        ...(event.card ? { card: event.card } : {}),
        transactionDate: event.occurredAt,
        paymentMethod: event.paymentMethod,
        isTest: event.isTest,
        ...(integration.save_location === 1 && event.location ? { location: event.location } : {}),
      };
      const { duplicate } = store.enqueueOnce({ inboxId: newId(), integrationId: integration.id, eventId: event.eventId, payload: JSON.stringify(payload), at });
      store.updateIntegration(integration.id, { lastUsedAt: at, lastError: null });
      store.audit(duplicate ? 'SHORTCUT_TRANSACTION_DUPLICATE' : 'SHORTCUT_TRANSACTION_RECEIVED', at, { deviceId: integration.device_id, integrationId: integration.id });
      const label = labelFor(event.amount, event.currency);
      const message = event.isTest
        ? 'Prueba recibida. Abre Siena para confirmar que todo funciona.'
        : `Siena recibió ${label}${event.merchant ? ` · ${event.merchant}` : ''}`;
      if (!duplicate && !event.isTest && integration.notify === 1 && options.sendPush) {
        const device = store.device(integration.device_id);
        if (device?.push_token) {
          void options
            .sendPush({
              to: device.push_token,
              // Discreet (default): nothing financial on a possibly locked screen or in Apple's/Expo's push logs.
              ...(device.push_discreet === 1
                ? { title: 'Siena', body: 'Tienes un gasto nuevo para revisar.' }
                : { title: `Siena detectó un gasto de ${label}`, body: `${event.merchant ?? 'Comercio sin nombre'} · Toca para revisar` }),
              data: { url: `siena://review/event/${event.eventId}` },
            })
            .catch(() => undefined);
        }
      }
      return send(res, duplicate ? 200 : 202, { ok: true, status: duplicate ? 'duplicate' : 'received', eventId: event.eventId, message });
    }

    // --- Pairing (needs the server's pairing code once).
    if (path === `${PREFIX}/devices` && method === 'POST') {
      if (!limiter.allow(`pair:${clientIp(req)}`, limits.pairingPerIpHour, 3_600_000)) throw new HttpError(429, 'rate_limited', 'Demasiados intentos');
      const code = String(req.headers['x-siena-pairing-code'] ?? '');
      if (!options.pairingCode || !sameHash(hashSecret(code), hashSecret(options.pairingCode))) return authFailed(req);
      const { name } = parse(deviceBody, await readJson(req));
      // The code belongs to the owner from before accounts.
      const legacyOwner = store.legacyOwner()?.id ?? null;
      if (req.headers['x-siena-web'] === '1') {
        // A browser: the credential goes into an HttpOnly cookie, never to JavaScript.
        checkCsrf(req);
        const id = newWebSession(req, res, name, at, legacyOwner);
        store.audit('DEVICE_PAIRED', at, { deviceId: id });
        return send(res, 201, { deviceId: id, cookie: true });
      }
      const id = newId();
      const secret = newSecret('sdk');
      store.insertDevice({ id, name, secretHash: hashSecret(secret), at, userId: legacyOwner });
      store.audit('DEVICE_PAIRED', at, { deviceId: id });
      // The secret is shown once; the phone keeps it in its keychain.
      return send(res, 201, { deviceId: id, deviceSecret: secret });
    }

    // --- Joining a shared space with an invitation (no pairing code needed).
    // The new device can only ever reach that space.
    if (path === `${SYNC}/join` && method === 'POST') {
      if (!limiter.allow(`pair:${clientIp(req)}`, limits.pairingPerIpHour, 3_600_000)) throw new HttpError(429, 'rate_limited', 'Demasiados intentos');
      const body = joinBody.safeParse(await readJson(req).catch(() => null));
      if (!body.success) return authFailed(req);
      const invite = store.useInvite(hashSecret(body.data.code), at);
      if (!invite) return authFailed(req);
      const { spaceId, role } = invite;
      const id = newId();
      const secret = newSecret('sdk');
      store.insertDevice({ id, name: body.data.name, secretHash: hashSecret(secret), at, spaceId });
      store.addMember(spaceId, id, role, at);
      store.audit('SPACE_JOINED', at, { deviceId: id });
      return send(res, 201, { spaceId, role, deviceId: id, deviceSecret: secret });
    }

    // --- Sign-in with an account (browser → session cookie; phone → device secret).
    const loginGuard = (ip: string) => {
      if ((locks.get(ip) ?? 0) > now().getTime()) {
        res.setHeader('retry-after', String(Math.ceil(((locks.get(ip) ?? 0) - now().getTime()) / 1000)));
        throw new HttpError(429, 'rate_limited', 'Demasiados intentos. Intenta más tarde.');
      }
      // Many failures overall (a distributed attack): slow everyone down instead of locking people out.
      if ((locks.get('*') ?? 0) > now().getTime() && !limiter.allow('login:slow', 1, 5_000)) throw new HttpError(429, 'rate_limited', 'Demasiados intentos. Intenta en unos segundos.');
      if (!limiter.allow(`login:${ip}`, 10, 60_000)) throw new HttpError(429, 'rate_limited', 'Demasiados intentos. Intenta en unos segundos.');
    };
    const loginFailed = (ip: string) => {
      // The Nth failure from one address locks it (allow() refuses the call after `max`).
      if (!limiter.allow(`login-fail:${ip}`, limits.loginFailuresPerIp - 1, SESSION_POLICY.lockMs)) {
        locks.set(ip, now().getTime() + SESSION_POLICY.lockMs);
        store.audit('LOGIN_LOCKED', at);
      }
      if (!limiter.allow('login-fail:*', limits.loginFailuresGlobalHour, 3_600_000) && (locks.get('*') ?? 0) <= now().getTime()) {
        locks.set('*', now().getTime() + SESSION_POLICY.lockMs);
        store.audit('LOGIN_LOCKED', at);
      }
    };
    const signIn = async (body: unknown): Promise<UserRow | null> => {
      const ip = clientIp(req);
      loginGuard(ip);
      try {
        const r = await accounts.authenticate(parseCredentials(body), at);
        return 'needsCode' in r ? null : r;
      } catch (error) {
        if (error instanceof AccountError && error.status === 401) loginFailed(ip);
        throw error;
      }
    };
    if (path === `${AUTH}/login` && method === 'POST') {
      checkCsrf(req);
      const user = await signIn(await readJson(req));
      if (!user) return send(res, 200, { ok: false, twoFactor: true, message: 'Escribe el código de tu app de autenticación.' });
      const label = describeUserAgent(req.headers['user-agent']);
      const previous = store.devicesOf(user.id);
      // Always a brand-new session (no fixation): any cookie sent is ignored.
      const id = newWebSession(req, res, 'Web', at, user.id);
      store.audit('LOGIN_SUCCEEDED', at, { deviceId: id });
      accounts.noticeNewSession(user, label, previous);
      return send(res, 200, { ok: true, user: publicUser(user) });
    }
    // --- Passkey sign-in (Face ID, Touch ID, Windows Hello…), on the same sign-in page.
    // The authenticator proves the person (user verification required); the server checks
    // the signature with the stored public key. Failures get one generic answer.
    if (path === `${AUTH}/passkeys/login/options` && method === 'POST') {
      checkCsrf(req);
      if (!rp) throw new HttpError(503, 'passkeys_unavailable', 'Este servidor no tiene configurada su dirección pública (SIENA_PUBLIC_ORIGIN)');
      // Every visit to the sign-in page asks for these (Face ID autofill): not a sign-in
      // attempt, so its own limit; a locked address still gets nothing.
      const ip = clientIp(req);
      if ((locks.get(ip) ?? 0) > now().getTime() || !limiter.allow(`passkey-options:${ip}`, 30, 60_000)) {
        throw new HttpError(429, 'rate_limited', 'Demasiados intentos. Intenta en unos segundos.');
      }
      for (const [k, v] of challenges) if (v.expires < now().getTime()) challenges.delete(k);
      if (challenges.size >= MAX_PENDING_CHALLENGES) throw new HttpError(429, 'rate_limited', 'Demasiados intentos. Intenta en unos segundos.');
      const optionsJson = await generateAuthenticationOptions({ rpID: rp.id, userVerification: 'required', timeout: 120_000 });
      const handle = newSecret('pkc');
      challenges.set(handle, { challenge: optionsJson.challenge, userId: null, expires: now().getTime() + PASSKEY_CHALLENGE_MS });
      return send(res, 200, { handle, options: optionsJson });
    }
    if (path === `${AUTH}/passkeys/login/verify` && method === 'POST') {
      checkCsrf(req);
      if (!rp) throw new HttpError(503, 'passkeys_unavailable', 'Este servidor no tiene configurada su dirección pública (SIENA_PUBLIC_ORIGIN)');
      const ip = clientIp(req);
      loginGuard(ip);
      const body = parse(z.object({ handle: z.string().max(80), response: z.object({ id: z.string().max(512) }).passthrough() }), await readJson(req, 16 * 1024));
      const fail = (): never => {
        loginFailed(ip);
        throw new HttpError(401, 'passkey_failed', 'No pudimos verificar tu llave de acceso. Intenta de nuevo o entra con tu contraseña.');
      };
      const challenge = takeChallenge(body.handle);
      const cred = store.passkey(body.response.id);
      if (!challenge || !cred) return fail();
      const response = body.response as unknown as AuthenticationResponseJSON;
      // The passkey must belong to the account it claims (userHandle is the user id set at registration).
      const userHandle = response.response?.userHandle;
      if (userHandle && Buffer.from(userHandle, 'base64url').toString('utf8') !== cred.user_id) return fail();
      let verification: Awaited<ReturnType<typeof verifyAuthenticationResponse>>;
      try {
        verification = await verifyAuthenticationResponse({
          response,
          expectedChallenge: challenge.challenge,
          expectedOrigin: rp.origin,
          expectedRPID: rp.id,
          requireUserVerification: true,
          credential: { id: cred.id, publicKey: Buffer.from(cred.public_key, 'base64url'), counter: cred.counter, transports: cred.transports ? JSON.parse(cred.transports) : undefined },
        });
      } catch {
        return fail();
      }
      if (!verification.verified) return fail();
      const user = store.user(cred.user_id);
      if (!user || user.disabled_at) return fail();
      if (user.locked_until && user.locked_until > at) throw new HttpError(423, 'account_locked', 'Por seguridad, tu cuenta está bloqueada temporalmente. Intenta más tarde.');
      store.passkeyUsed(cred.id, verification.authenticationInfo.newCounter, at);
      const label = describeUserAgent(req.headers['user-agent']);
      const previous = store.devicesOf(user.id);
      const id = newWebSession(req, res, 'Web', at, user.id);
      store.audit('LOGIN_SUCCEEDED', at, { deviceId: id });
      accounts.noticeNewSession(user, label, previous);
      return send(res, 200, { ok: true, user: publicUser(user) });
    }
    // A phone signs in with its owner's account and gets its own device secret.
    if (path === `${AUTH}/devices/login` && method === 'POST') {
      const raw = await readJson(req);
      const user = await signIn(raw);
      if (!user) return send(res, 200, { ok: false, twoFactor: true, message: 'Escribe el código de tu app de autenticación.' });
      const { name } = parse(deviceBody, { name: (raw as { name?: unknown }).name });
      const previous = store.devicesOf(user.id);
      const id = newId();
      const secret = newSecret('sdk');
      store.insertDevice({ id, name, secretHash: hashSecret(secret), at, userId: user.id, label: name });
      store.audit('DEVICE_PAIRED', at, { deviceId: id });
      accounts.noticeNewSession(user, name, previous);
      return send(res, 201, { ok: true, deviceId: id, deviceSecret: secret, user: publicUser(user) });
    }
    // Forgotten password, reset links and invitations: no session needed, same answer for every email.
    if (path === `${AUTH}/password/forgot` && method === 'POST') {
      checkCsrf(req);
      accounts.forgot(await readJson(req), clientIp(req), at);
      return send(res, 200, { ok: true, message: 'Si hay una cuenta con ese correo, te enviamos un enlace para restablecer tu contraseña. Revisa tu bandeja (y el spam).' });
    }
    if (path === `${AUTH}/password/reset/check` && method === 'POST') {
      checkCsrf(req);
      if (!limiter.allow(`link:${clientIp(req)}`, 30, 3_600_000)) throw new HttpError(429, 'rate_limited', 'Demasiados intentos');
      return send(res, 200, { ok: true, ...accounts.checkReset(await readJson(req), at) });
    }
    if (path === `${AUTH}/password/reset` && method === 'POST') {
      checkCsrf(req);
      if (!limiter.allow(`link:${clientIp(req)}`, 30, 3_600_000)) throw new HttpError(429, 'rate_limited', 'Demasiados intentos');
      await accounts.reset(await readJson(req), at);
      return send(res, 200, { ok: true, message: 'Listo. Ya puedes entrar con tu nueva contraseña.' });
    }
    if (path === `${AUTH}/access-requests` && method === 'POST') {
      checkCsrf(req);
      const auto = accounts.requestAccess(await readJson(req), clientIp(req), at);
      return send(res, 200, { ok: true, auto, message: auto ? 'Listo. Revisa tu correo: te enviamos una invitación para crear tu cuenta.' : ACCESS_REQUEST_ANSWER });
    }
    // --- Sign-up without an admin: a group link (#join=…) or open sign-up, confirmed by email.
    if (path === `${AUTH}/signup-status` && method === 'GET') return send(res, 200, { open: accounts.openSignup().open });
    if (path === `${AUTH}/join/check` && method === 'POST') {
      checkCsrf(req);
      if (!limiter.allow(`link:${clientIp(req)}`, 30, 3_600_000)) throw new HttpError(429, 'rate_limited', 'Demasiados intentos');
      return send(res, 200, { ok: true, ...accounts.checkGroup(await readJson(req), at) });
    }
    if (path === `${AUTH}/signup` && method === 'POST') {
      checkCsrf(req);
      const r = await accounts.signup(await readJson(req), clientIp(req), at);
      if (r.verify) return send(res, 202, { ok: true, verify: true, email: r.email, message: 'Te enviamos un correo para confirmar tu cuenta.' });
      const id = newWebSession(req, res, 'Web', at, r.user.id);
      store.audit('LOGIN_SUCCEEDED', at, { deviceId: id });
      return send(res, 201, { ok: true, user: publicUser(r.user) });
    }
    if (path === `${AUTH}/signup/verify` && method === 'POST') {
      checkCsrf(req);
      if (!limiter.allow(`link:${clientIp(req)}`, 30, 3_600_000)) throw new HttpError(429, 'rate_limited', 'Demasiados intentos');
      const user = accounts.verifySignup(await readJson(req), at);
      const id = newWebSession(req, res, 'Web', at, user.id);
      store.audit('LOGIN_SUCCEEDED', at, { deviceId: id });
      return send(res, 201, { ok: true, user: publicUser(user) });
    }
    if (path === `${AUTH}/invites/check` && method === 'POST') {
      checkCsrf(req);
      if (!limiter.allow(`link:${clientIp(req)}`, 30, 3_600_000)) throw new HttpError(429, 'rate_limited', 'Demasiados intentos');
      return send(res, 200, { ok: true, ...accounts.checkInvite(await readJson(req), at) });
    }
    if (path === `${AUTH}/invites/accept` && method === 'POST') {
      checkCsrf(req);
      if (!limiter.allow(`link:${clientIp(req)}`, 30, 3_600_000)) throw new HttpError(429, 'rate_limited', 'Demasiados intentos');
      const user = await accounts.acceptInvite(await readJson(req), at);
      const id = newWebSession(req, res, 'Web', at, user.id);
      store.audit('LOGIN_SUCCEEDED', at, { deviceId: id });
      return send(res, 201, { ok: true, user: publicUser(user) });
    }

    // Used by nginx (auth_request) before serving the web app: no body, no CSRF header.
    if (path === `${AUTH}/check` && method === 'GET') {
      // nginx only understands 2xx/401/403 here; a guessed cookie is 256 random bits, so no lockout needed.
      const cookie = readCookie(req, cookieName);
      try {
        if (!cookie) throw new HttpError(401, 'unauthorized', 'Inicia sesión');
        authDevice(req, res, { csrf: false });
      } catch (error) {
        if (!(error instanceof HttpError) || error.status === 429) throw error;
        res.writeHead(401, { 'cache-control': 'no-store' });
        res.end();
        return;
      }
      res.writeHead(204, { 'cache-control': 'no-store' });
      res.end();
      return;
    }

    // A server without accounts (the owner's alone): a browser that is not paired is not «signed out»,
    // it simply keeps its data on the device. Servers with accounts keep answering 401 (sign in).
    if (path === `${AUTH}/me` && method === 'GET' && store.userCount() === 0 && !req.headers.authorization && !readCookie(req, cookieName)) {
      return send(res, 200, { user: null, accounts: false, twoFactorAvailable: !!options.secretKey, mail: !!options.sendMail });
    }

    // --- Everything else is for paired phones and signed-in browsers only.
    const device = authDevice(req, res);

    if (path === `${AUTH}/logout` && method === 'POST') {
      store.revokeDevice(device.id, at);
      store.audit('LOGOUT', at, { deviceId: device.id });
      res.setHeader('set-cookie', clearSessionCookie(secureCookies));
      return send(res, 200, { ok: true });
    }
    // Invited devices reach nothing but their shared space.
    if (device.space_id && !path.startsWith(`${SYNC}/spaces/${device.space_id}/`)) throw new HttpError(403, 'forbidden', 'Este dispositivo solo tiene acceso a su espacio compartido');

    // --- The signed-in account.
    const me = device.user_id ? store.user(device.user_id) : undefined;
    {
      const ctx = requestContext.getStore();
      if (ctx && me) ctx.userRef = store.logs.userRef(me.id);
    }
    if (path.startsWith(`${AGENT}/`)) {
      if (!options.agentEnabled) throw new HttpError(503, 'agent_disabled', 'Siena Agent está deshabilitado en este servidor');
      if (!me || device.space_id) throw new HttpError(403, 'forbidden', 'Agent requiere una cuenta personal');
      if (!limiter.allow(`agent:${me.id}`, 30, 60_000)) throw new HttpError(429, 'rate_limited', 'Demasiadas consultas');
      const evidence = new AgentEvidenceRepository(store, me.id, { seal: sealRow, open: openRow });
      if(path.startsWith(`${AGENT}/advanced/`)&&method==='POST'){
        if(!options.advanced)throw new HttpError(503, 'agent_module_disabled', 'Advanced no habilitado');
        const agent=new AdvancedIntelligenceOrchestrator(store,me.id,{seal:sealRow,open:openRow},enforceAgentAI(options.advanced,store,me.id),now),raw=await readJson(req),selection=portfolioRequestSchema.shape.selection;
        try{
          if(path.endsWith('/run'))return send(res,200,await agent.run(raw));
          if(path.endsWith('/history')){const b=parse(z.object({selection,filters:z.object({before:z.string().datetime().optional(),beforeId:z.string().max(100).optional(),model:z.string().max(120).optional(),prompt:z.string().max(100).optional(),kind:z.string().max(100).optional(),from:z.string().datetime().optional(),to:z.string().datetime().optional(),asset:z.string().max(100).optional(),action:z.string().max(40).optional(),strategy:z.string().max(40).optional(),outcome:z.string().max(100).optional(),status:z.string().max(40).optional()}).strict().optional()}).strict(),raw);return send(res,200,agent.history(b.selection,b.filters));}
          if(path.endsWith('/read')){const b=parse(z.object({selection,runId:z.string().max(100)}).strict(),raw);return send(res,200,{run:agent.read(b.runId,b.selection)});}
          if(path.endsWith('/models')){const b=parse(z.object({selection,filters:z.object({before:z.string().datetime().optional(),beforeId:z.string().max(100).optional()}).strict().optional()}).strict(),raw);return send(res,200,agent.models(b.selection,b.filters));}
          if(path.endsWith('/explain')){const b=parse(z.object({selection,runId:z.string().max(100)}).strict(),raw);return send(res,200,await agent.explain(b.runId,b.selection));}
          if(path.endsWith('/link')){const b=parse(z.object({selection,proposalId:z.string().max(100),transactionId:z.string().max(100),quantity:z.string().max(32),expectedVersion:z.number().int().positive(),event:z.enum(['LINK','UNLINK']),previousEventId:z.string().max(100).nullable(),confirmed:z.boolean(),confirmationId:z.string().uuid().optional()}).strict(),raw);return send(res,200,{event:agent.link(b.selection,b.proposalId,b.transactionId,b.quantity,b.expectedVersion,b.event,b.previousEventId,b.confirmed,b.confirmationId)});}
          if(path.endsWith('/daily')){const b=parse(z.object({selection,enabled:z.boolean(),confirmed:z.literal(true)}).strict(),raw);new PersonalAccountDataSource(store,me.id,openRow).validateSelection(b.selection);store.advanced.setDaily(me.id,b.selection,b.enabled,now().toISOString(),{seal:sealRow,open:openRow});store.audit('ADVANCED_DAILY_NAV_OPT_IN',at,{userId:me.id});return send(res,200,{enabled:b.enabled});}
        }catch(e){if(isDomainError(e))throw new HttpError(e.code==='CONFLICT'?409:e.code==='FORBIDDEN'?403:e.code==='NOT_FOUND'?404:400,e.code.toLowerCase(),e.message);if(e instanceof z.ZodError)throw new HttpError(400,'invalid','Invalid Advanced contract');if(e instanceof AgentProviderError)throw new HttpError(400,e.code.toLowerCase(),e.message);throw e;}
        throw new HttpError(404,'not_found','Unknown Advanced route');
      }
      if(path.startsWith(`${AGENT}/chat/`)&&method==='POST'){
        if(!options.chat)throw new HttpError(503, 'agent_module_disabled', 'Chat no habilitado');
        const chatModules={monitoring:!!options.monitoring,portfolio:!!options.portfolio,scout:!!options.scout,thesis:!!options.thesis,research:!!options.research},config={...options.chat,domain:enforceAgentAI(options.chat.domain,store,me.id)},cipher={seal:sealRow,open:openRow},agent=new InvestmentChatOrchestrator(store,me.id,cipher,config,now,chatModules);
        const chatId=z.string().min(1).max(100),version=z.number().int().positive();
        try {
          const raw=await readJson(req,24*1024);
          if(path.endsWith('/open'))return send(res,200,{conversation:agent.open(raw)});
          if(path.endsWith('/list')){parse(z.object({}).strict(),raw);store.chat.prune(me.id,at,config.retentionDays);return send(res,200,{conversations:store.chat.list(me.id,cipher)});}
          if(path.endsWith('/read')){const b=parse(z.object({conversationId:chatId}).strict(),raw);return send(res,200,agent.read(b.conversationId));}
          if(path.endsWith('/delete')){const b=parse(z.object({conversationId:chatId,expectedVersion:version}).strict(),raw);agent.read(b.conversationId);store.chat.delete(me.id,b.conversationId,b.expectedVersion,cipher);store.audit('CHAT_CONVERSATION_DELETED',at,{userId:me.id});return send(res,200,{deleted:true});}
          if(path.endsWith('/cancel')){const b=parse(z.object({conversationId:chatId,turnId:chatId}).strict(),raw);agent.cancel(b.conversationId,b.turnId);return send(res,200,{cancelled:true});}
          if(path.endsWith('/prepare')){const b=parse(z.object({conversationId:chatId,expectedVersion:version,action:z.unknown()}).strict(),raw);return send(res,200,{action:new ChatActions(store,me.id,cipher,config.domain,now,chatModules).prepare(b.conversationId,b.expectedVersion,b.action)});}
          if(path.endsWith('/confirm')){const b=parse(z.object({actionId:chatId,previewHash:z.string().length(64),decision:z.enum(['ACCEPTED','REJECTED'])}).strict(),raw);return send(res,200,{action:new ChatActions(store,me.id,cipher,config.domain,now,chatModules).decide(b.actionId,b.previewHash,b.decision)});}
          if(path.endsWith('/turn')){
            const b=parse(z.object({conversationId:chatId,expectedVersion:version,turnId:chatId,text:z.string().min(1).max(4000)}).strict(),raw),controller=new AbortController(),abort=()=>{if(!res.writableEnded)controller.abort();};req.once('aborted',abort);res.once('close',abort);
            const stream=req.headers.accept==='text/event-stream';if(stream){agent.read(b.conversationId);res.writeHead(200,{'content-type':'text/event-stream','cache-control':'no-store','x-accel-buffering':'no'});}
            try{const result=await agent.turn(b.conversationId,b.expectedVersion,b.turnId,b.text,controller.signal,p=>{if(stream&&!res.destroyed)res.write(`event: progress\ndata: ${JSON.stringify(p)}\n\n`);});if(stream){if(!res.destroyed)res.end(`event: final\ndata: ${JSON.stringify(result)}\n\n`);return;}return send(res,200,result);}
            catch(e){if(stream){if(!res.destroyed)res.end('event: error\ndata: {"error":"turn_failed"}\n\n');return;}throw e;}finally{req.off('aborted',abort);res.off('close',abort);}
          }
        }catch(e){if(e instanceof AgentModuleDisabledError)throw new HttpError(503,'agent_module_disabled',e.message);if(isDomainError(e))throw new HttpError(e.code==='CONFLICT'?409:e.code==='FORBIDDEN'?403:e.code==='NOT_FOUND'?404:400,e.code.toLowerCase(),e.message);if(e instanceof AgentProviderError)throw new HttpError(400,e.code.toLowerCase(),e.message);if(e instanceof z.ZodError)throw new HttpError(400,'invalid','Contrato chat inválido');throw e;}
        throw new HttpError(404,'not_found','Ruta chat desconocida');
      }
      if(path.startsWith(`${AGENT}/monitoring/`)&&method==='POST'){
        if(!options.monitoring)throw new HttpError(503, 'agent_module_disabled', 'Monitoring no habilitado');
        const config=enforceAgentAI(options.monitoring, store, me.id);
        const agent=new MonitoringOrchestrator(store,me.id,{seal:sealRow,open:openRow},config,now,options.timeZone);
        try {
          if(path.endsWith('/rules')){parse(z.object({}).strict(),await readJson(req));return send(res,200,{rules:agent.list(),preferences:store.monitoring.preferences(me.id)});}
          if(path.endsWith('/commit'))return send(res,200,{rule:agent.commit(parse(monitoringCommitSchema,await readJson(req)))});
          if(path.endsWith('/check')){const b=parse(z.object({ruleId:z.string().max(64),mode:z.enum(['MANUAL_REFRESH','APP_FOREGROUND_CHECK']),fetchMarket:z.boolean().default(false)}).strict(),await readJson(req));return send(res,200,await agent.check(b.ruleId,b.mode,b.fetchMarket));}
          if(path.endsWith('/history')){const b=parse(z.object({before:z.string().datetime().optional(),beforeId:z.string().max(64).optional()}).strict(),await readJson(req));return send(res,200,{events:store.monitoring.history(me.id,{seal:sealRow,open:openRow},b.before,b.beforeId)});}
          if(path.endsWith('/event')){const b=parse(z.object({eventId:z.string().max(64)}).strict(),await readJson(req));return send(res,200,store.monitoring.event(me.id,b.eventId,{seal:sealRow,open:openRow}));}
          if(path.endsWith('/action')){const b=parse(z.object({eventId:z.string().max(64),action:z.enum(['SEEN','ACKNOWLEDGED','DISMISSED','RESOLVED']),expectedVersion:z.number().int().positive()}).strict(),await readJson(req));const state=store.monitoring.action(me.id,b.eventId,b.action,b.expectedVersion,now().toISOString(),{seal:sealRow,open:openRow});store.audit('MONITORING_USER_ACTION',now().toISOString(),{userId:me.id});return send(res,200,{userState:state});}
          if(path.endsWith('/preferences')){const b=parse(z.object({mutedAssets:z.array(z.string().max(64)).max(100),push:z.boolean()}).strict(),await readJson(req));const rules=agent.list().map(r=>r.rule);if(b.mutedAssets.some(id=>!rules.some(r=>r.assetId===id)))throw new HttpError(400,'invalid','Unknown monitored asset');store.monitoring.setPreferences(me.id,b);return send(res,200,{preferences:b});}
          if(path.endsWith('/explain')){if(!limiter.allow(`monitoring-ai:${me.id}`,2,86400000))throw new HttpError(429,'rate_limited','Límite de interpretación');const b=parse(z.object({eventId:z.string().max(64)}).strict(),await readJson(req));return send(res,200,{run:await agent.explain(store.monitoring.event(me.id,b.eventId,{seal:sealRow,open:openRow}).event)});}
        }catch(e){if(isDomainError(e))throw new HttpError(e.code==='CONFLICT'?409:e.code==='FORBIDDEN'?403:e.code==='NOT_FOUND'?404:400,e.code.toLowerCase(),e.message);throw e;}
        throw new HttpError(404,'not_found','Ruta Monitoring desconocida');
      }
      if(path.startsWith(`${AGENT}/opportunities/`)&&method==='POST'){
        if(!options.scout)throw new HttpError(503, 'agent_module_disabled', 'Scout no habilitado');
        const config=enforceAgentAI(options.scout, store, me.id);
        const scout=new OpportunityScoutOrchestrator(store,me.id,{seal:sealRow,open:openRow},config,now);
        const controller=new AbortController();const aborted=()=>controller.abort(),closed=()=>{if(!res.writableEnded)controller.abort();};req.once('aborted',aborted);res.once('close',closed);
        try {
          if(path.endsWith('/preview'))return send(res,200,{report:(await scout.preview(parse(scoutRequestSchema,await readJson(req)))).report});
          if(path.endsWith('/screen')||path.endsWith('/analyze')||path.endsWith('/enrich'))return send(res,200,{report:await scout.action(parse(scoutActionSchema,await readJson(req)),path.endsWith('/screen')?'screen':path.endsWith('/enrich')?'enrich':'analyze',controller.signal)});
          if(path.endsWith('/history')){const input=parse(z.object({request:scoutRequestSchema,runId:z.string().max(64)}).strict(),await readJson(req));return send(res,200,{run:scout.read(input.runId,input.request)});}
          if(path.endsWith('/handoff')){const input=parse(z.object({request:scoutRequestSchema,runId:z.string().max(64),opportunityId:z.string().max(64),accountId:z.string().max(64)}).strict(),await readJson(req));return send(res,200,await scout.handoff(input));}
        }catch(e){if(isDomainError(e))throw new HttpError(e.code==='CONFLICT'?409:e.code==='FORBIDDEN'?403:e.code==='NOT_FOUND'?404:400,e.code.toLowerCase(),e.message);if(e instanceof AgentProviderError)throw new HttpError(e.code==='RATE_LIMITED'?429:400,e.code.toLowerCase(),e.message);throw e;}finally{req.off('aborted',aborted);res.off('close',closed);}
      }
      if ((path === `${AGENT}/thematic/preview` || path === `${AGENT}/thematic/analyze`) && method === 'POST') {
        if (!options.thesis) throw new HttpError(503, 'agent_module_disabled', 'Research temático no habilitado');
        const input=parse(thematicRequestSchema,await readJson(req)), useAI=path.endsWith('/analyze');
        if(useAI&&!limiter.allow(`thematic-ai:${me.id}`,3,60000))throw new HttpError(429,'rate_limited','Demasiados análisis');
        const config=enforceAgentAI(options.thesis, store, me.id);
        const controller=new AbortController(),abort=()=>{if(!res.writableEnded)controller.abort();};res.once('close',abort);
        try{return send(res,200,{report:await new ThematicOrchestrator(store,me.id,{seal:sealRow,open:openRow},config,now,options.thesisBudget).analyze(input,useAI,controller.signal)});}
        catch(e){if(isDomainError(e))throw new HttpError(e.code==='FORBIDDEN'?403:e.code==='NOT_FOUND'?404:400,e.code,e.message);throw e;}
        finally{res.off('close',abort);}
      }
      if (path.startsWith(`${AGENT}/thesis/`) && path !== `${AGENT}/thesis/commit` && method === 'POST') {
        if (!options.thesis) throw new HttpError(503, 'agent_module_disabled', 'Thesis no habilitado');
        const config=enforceAgentAI(options.thesis, store, me.id);
        const agent=new ThesisOrchestrator(store,me.id,{seal:sealRow,open:openRow},config,now,options.thesisBudget);
        const controller=new AbortController(); const abort=()=>{if(!res.writableEnded)controller.abort();}; res.once('close',abort);
        try {
          if(path.endsWith('/read')) {const input=parse(z.object({selection:portfolioRequestSchema.shape.selection,thesisId:z.string()}).strict(),await readJson(req));return send(res,200,agent.read(input.selection,input.thesisId));}
          if(path.endsWith('/review')) {const input=parse(thesisReviewRequestSchema,await readJson(req));if(input.useAI&&!limiter.allow(`thesis-ai:${me.id}`,3,60000))throw new HttpError(429,'rate_limited','Demasiados análisis');return send(res,200,{run:await agent.review(input,controller.signal)});}
          if(path.endsWith('/decision')) return send(res,200,decideThesisSuggestion(store,me.id,{seal:sealRow,open:openRow},agent,parse(thesisDecisionSchema,await readJson(req)),at));
          if(path.endsWith('/associate')) {
            const input=parse(z.object({selection:portfolioRequestSchema.shape.selection,strategyId:z.string(),thesisId:z.string().nullable(),expectedThesisId:z.string().nullable()}).strict(),await readJson(req));
            new PersonalAccountDataSource(store,me.id,openRow).validateSelection(input.selection);
            const stored=store.accountRow(me.id,'investmentStrategies',input.strategyId);if(!stored||stored.deleted)throw new HttpError(404,'not_found','Estrategia no encontrada');
            const strategy=inPersonalScope(investmentStrategyRowSchema.parse(JSON.parse(openRow(stored.body))),input.selection.workspaceId);
            if(strategy.accountId&&!input.selection.accountIds.includes(strategy.accountId))throw new HttpError(403,'forbidden','Estrategia fuera de selección');
            if(input.thesisId){const t=agent.read(input.selection,input.thesisId).thesis;if(t.strategyId!==strategy.id||t.thesisDetails?.content.lifecycleStatus==='CLOSED')throw new HttpError(400,'invalid','Tesis incompatible/CLOSED');}
            const row={...strategy,effectiveThesisId:input.thesisId,updatedAt:at,version:strategy.version+1};
            store.accountRowsPut(me.id,[{tbl:'investmentStrategies',rowId:row.id,updatedAt:at,deleted:false,body:sealRow(JSON.stringify(row))}],()=>{const current=investmentStrategyRowSchema.parse(JSON.parse(openRow(store.accountRow(me.id,'investmentStrategies',row.id)!.body)));if((current.effectiveThesisId??null)!==input.expectedThesisId)throw new HttpError(409,'conflict','Asociación cambió');});
            store.audit('THESIS_ASSOCIATED',at,{userId:me.id});return send(res,200,{strategy:row});
          }
          throw new HttpError(404,'not_found','No encontrado');
        }catch(e){if(isDomainError(e))throw new HttpError(e.code==='CONFLICT'?409:e.code==='FORBIDDEN'?403:e.code==='NOT_FOUND'?404:400,e.code,e.message);throw e;}finally{res.off('close',abort);}
      }
      if (path === `${AGENT}/thesis/commit` && method === 'POST') {
        if (!options.thesis) throw new HttpError(503, 'agent_module_disabled', 'Thesis no habilitado');
        try { const input = parse(thesisRelayCommitSchema, await readJson(req)); return send(res, 200, commitThesisRevision(store, me.id, { seal: sealRow, open: openRow }, input)); }
        catch (e) { if (isDomainError(e)) throw new HttpError(e.code === 'CONFLICT' ? 409 : e.code === 'NOT_FOUND' ? 404 : e.code === 'FORBIDDEN' ? 403 : 400, e.code, e.message); throw e; }
      }
      if (path.startsWith(`${AGENT}/portfolio/`) && method === 'POST') {
        if (!options.portfolio) throw new HttpError(503, 'agent_module_disabled', 'Portfolio de evaluación no habilitado');
        if (!['preview','analyze','history','proposals'].some((n) => path === `${AGENT}/portfolio/${n}`)) throw new HttpError(404, 'not_found', 'No encontrado');
        const raw = await readJson(req);
        const controller = new AbortController(); const abort = () => { if (!res.writableEnded) controller.abort(); }; res.once('close', abort);
        try {
          const config = enforceAgentAI(options.portfolio, store, me.id);
          const portfolio = new PortfolioOrchestrator(store, me.id, { seal: sealRow, open: openRow }, config, now);
          if (path.endsWith('/proposals')) return send(res, 200, { proposal: portfolio.createProposal(parse(portfolioProposalRequestSchema, raw)) });
          const { selection } = parse(portfolioRequestSchema, raw);
          if (path.endsWith('/history')) {
            new PersonalAccountDataSource(store, me.id, openRow).validateSelection(selection);
            const reports = store.agentRecentRuns(me.id).flatMap((row) => { const run = portfolioRunSchema.safeParse(JSON.parse(openRow(row.body))); return run.success && run.data.userId === me.id && selectionKey(run.data.selection) === selectionKey(selection) ? [run.data.validatedOutput] : []; }).slice(0, 10);
            return send(res, 200, { reports });
          }
          if (path.endsWith('/analyze') && !limiter.allow(`portfolio-ai:${me.id}`, 3, 60000)) throw new HttpError(429, 'rate_limited', 'Demasiados análisis');
          return send(res, 200, { report: await portfolio.portfolio(selection, path.endsWith('/analyze'), controller.signal) });
        } catch (error) { if (isDomainError(error)) throw new HttpError(error.code === 'CONFLICT' ? 409 : error.code === 'NOT_FOUND' ? 404 : error.code === 'FORBIDDEN' ? 403 : 400, error.code.toLowerCase(), error.message); throw error; }
        finally { res.off('close', abort); }
      }
      if (path.startsWith(`${AGENT}/research/`) && method === 'POST') {
        if (!options.research) throw new HttpError(503, 'agent_module_disabled', 'Research de evaluación no habilitado');
        if (!['preview', 'analyze', 'history'].some((name) => path === `${AGENT}/research/${name}`)) throw new HttpError(404, 'not_found', 'No encontrado');
        const input = parse(researchRequestSchema, await readJson(req));
        try {
          if (path === `${AGENT}/research/history`) return send(res, 200, { reports: evidence.listResearch(input.assetId, input.selection) });
          if (path === `${AGENT}/research/analyze` && !limiter.allow(`research-ai:${me.id}`, 3, 60_000)) throw new HttpError(429, 'rate_limited', 'Demasiados análisis');
          const controller = new AbortController();
          const abort = () => { if (!res.writableEnded) controller.abort(); };
          res.once('close', abort);
          try {
            const agent = new SienaAgentOrchestrator(store, me.id, { seal: sealRow, open: openRow }, enforceAgentAI(options.research, store, me.id), now);
            return send(res, 200, { report: await agent.research(input.selection, input.assetId, path.endsWith('/analyze'), controller.signal) });
          } finally { res.off('close', abort); }
        } catch (error) {
          if (isDomainError(error)) throw new HttpError(error.code === 'NOT_FOUND' ? 404 : error.code === 'FORBIDDEN' ? 403 : 400, error.code.toLowerCase(), error.message);
          throw error;
        }
      }
      if (path === `${AGENT}/proposals` && method === 'GET') return send(res, 200, { proposals: evidence.listProposals().filter((p) => url.searchParams.get('schemaVersion') === '3' || !('schemaVersion' in p)) });
      const match = /^\/api\/agent\/v1\/proposals\/([A-Za-z0-9_-]{1,64})\/decision$/.exec(path);
      if (match && method === 'POST') {
        const b = parse(z.object({ decision: z.enum(['ACCEPTED', 'REJECTED']) }).strict(), await readJson(req));
        try {
          return send(res, 200, { proposal: evidence.decide(match[1]!, b.decision, at) });
        } catch (error) {
          if (isDomainError(error)) {
            const status = error.code === 'NOT_FOUND' ? 404 : error.code === 'CONFLICT' ? 409 : error.code === 'FORBIDDEN' ? 403 : 400;
            throw new HttpError(status, error.code.toLowerCase(), error.message);
          }
          throw error;
        }
      }
      throw new HttpError(404, 'not_found', 'No encontrado');
    }
    // --- Passkeys of this account (adding one asks for the password: a stolen session cannot plant its own).
    if (path === `${AUTH}/passkeys` && method === 'GET') {
      if (!me) throw new HttpError(403, 'forbidden', 'Solo con una cuenta');
      return send(res, 200, { passkeys: store.passkeysOf(me.id).map((p) => ({ id: p.id, name: p.name, createdAt: p.created_at, lastUsedAt: p.last_used_at })), available: !!rp });
    }
    if (path === `${AUTH}/passkeys/register/options` && method === 'POST') {
      if (!me) throw new HttpError(403, 'forbidden', 'Solo con una cuenta');
      if (!rp) throw new HttpError(503, 'passkeys_unavailable', 'Este servidor no tiene configurada su dirección pública (SIENA_PUBLIC_ORIGIN)');
      const b = parse(z.object({ password: z.string().min(1).max(256) }), await readJson(req));
      if (!(await verifyPassword(b.password, me.password_hash))) throw new HttpError(401, 'invalid_password', 'La contraseña no es correcta.');
      const optionsJson = await generateRegistrationOptions({
        rpName: 'Siena',
        rpID: rp.id,
        userName: me.email,
        userDisplayName: me.name,
        userID: new Uint8Array(Buffer.from(me.id, 'utf8')),
        attestationType: 'none',
        excludeCredentials: store.passkeysOf(me.id).map((p) => ({ id: p.id, ...(p.transports ? { transports: JSON.parse(p.transports) as string[] } : {}) })),
        authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
        timeout: 120_000,
      });
      challenges.set(`reg:${me.id}`, { challenge: optionsJson.challenge, userId: me.id, expires: now().getTime() + PASSKEY_CHALLENGE_MS });
      return send(res, 200, { options: optionsJson });
    }
    if (path === `${AUTH}/passkeys/register/verify` && method === 'POST') {
      if (!me) throw new HttpError(403, 'forbidden', 'Solo con una cuenta');
      if (!rp) throw new HttpError(503, 'passkeys_unavailable', 'Este servidor no tiene configurada su dirección pública (SIENA_PUBLIC_ORIGIN)');
      const b = parse(z.object({ name: z.string().trim().max(60).optional(), response: z.object({ id: z.string().max(512) }).passthrough() }), await readJson(req, 32 * 1024));
      const challenge = takeChallenge(`reg:${me.id}`);
      if (!challenge) throw new HttpError(400, 'expired', 'Se agotó el tiempo. Vuelve a intentarlo.');
      let verification: Awaited<ReturnType<typeof verifyRegistrationResponse>>;
      try {
        verification = await verifyRegistrationResponse({
          response: b.response as unknown as RegistrationResponseJSON,
          expectedChallenge: challenge.challenge,
          expectedOrigin: rp.origin,
          expectedRPID: rp.id,
          requireUserVerification: true,
        });
      } catch {
        throw new HttpError(400, 'passkey_failed', 'No se pudo registrar la llave de acceso.');
      }
      if (!verification.verified) throw new HttpError(400, 'passkey_failed', 'No se pudo registrar la llave de acceso.');
      const c = verification.registrationInfo.credential;
      if (store.passkey(c.id)) throw new HttpError(409, 'exists', 'Esta llave de acceso ya está registrada.');
      store.insertPasskey({
        id: c.id,
        userId: me.id,
        publicKey: Buffer.from(c.publicKey).toString('base64url'),
        counter: c.counter,
        transports: c.transports ?? null,
        name: b.name || describeUserAgent(req.headers['user-agent']),
        at,
      });
      store.audit('PASSKEY_ADDED', at, { deviceId: device.id });
      return send(res, 201, { ok: true });
    }
    const pk = new RegExp(`^${AUTH}/passkeys/([A-Za-z0-9_-]{16,512})$`).exec(path);
    if (pk && method === 'DELETE') {
      if (!me || !store.deletePasskey(me.id, pk[1]!)) throw new HttpError(404, 'not_found', 'Llave de acceso no encontrada');
      store.audit('PASSKEY_REMOVED', at, { deviceId: device.id });
      return send(res, 200, { ok: true });
    }
    if (path === `${AUTH}/me` && method === 'GET') {
      return send(res, 200, { user: me ? publicUser(me) : null, accounts: store.userCount() > 0, twoFactorAvailable: !!options.secretKey, mail: !!options.sendMail });
    }
    if (path.startsWith(`${AUTH}/account`) || path.startsWith(`${AUTH}/users`) || path === `${AUTH}/settings/shortcut` || path.startsWith(`${AUTH}/settings/ai`) || path.startsWith(`${AUTH}/promo-codes`) || path.startsWith(`${AUTH}/group-invites`) || path === `${AUTH}/server-status` || path.startsWith(`${AUTH}/billing`) || path === `${AUTH}/settings/signup` || path === `${AUTH}/settings/mail` || path.startsWith(`${AUTH}/feedback`) || path.startsWith(`${AUTH}/logs`) || path === `${AUTH}/client-log`) {
      if (!me) throw new HttpError(403, 'forbidden', 'Este dispositivo no está asociado a una cuenta. Inicia sesión con tu correo.');
      if (path === `${AUTH}/account/password` && method === 'POST') {
        await accounts.changePassword(me, await readJson(req), at, device.id);
        return send(res, 200, { ok: true, message: 'Contraseña actualizada. Cerramos tus demás sesiones.' });
      }
      if (path === `${AUTH}/account` && method === 'PATCH') {
        // The name, and «IA en la nube» (a choice of the account, the same on all its devices).
        const b = z.object({ name: z.string().trim().min(1).max(60).optional(), aiCloud: z.boolean().optional() }).safeParse(await readJson(req));
        if (!b.success) throw new HttpError(400, 'invalid_payload', 'Escribe tu nombre');
        store.updateUser(me.id, { ...(b.data.name ? { name: b.data.name } : {}), ...(b.data.aiCloud !== undefined ? { aiCloud: b.data.aiCloud } : {}) });
        return send(res, 200, { ok: true, user: publicUser(store.user(me.id)!) });
      }
      if (path === `${AUTH}/account/2fa/setup` && method === 'POST') return send(res, 200, { ok: true, ...accounts.totpSetup(me) });
      if (path === `${AUTH}/account/2fa/enable` && method === 'POST') return send(res, 200, { ok: true, ...(await accounts.totpEnable(me, await readJson(req), at, device.id)) });
      if (path === `${AUTH}/account/2fa/disable` && method === 'POST') {
        await accounts.totpDisable(me, await readJson(req), at, device.id);
        return send(res, 200, { ok: true });
      }
      // The guided tour was seen or skipped (on any device): it is not shown again on the others.
      if (path === `${AUTH}/account/tour-done` && method === 'POST') {
        if (!me.tour_done_at) store.updateUser(me.id, { tourDoneAt: at });
        return send(res, 200, { ok: true });
      }
      // Errors the app itself hits (the PWA): any signed-in person may report them; small, rate limited and redacted.
      if (path === `${AUTH}/client-log` && method === 'POST') {
        if (!limiter.allow(`client-log:${me.id}`, 30, 600_000)) throw new HttpError(429, 'rate_limited', 'Demasiados reportes');
        const b = clientLogBody.safeParse(await readJson(req));
        if (!b.success) throw new HttpError(400, 'invalid_payload', 'Reporte inválido');
        store.logs.record({
          category: 'APPLICATION',
          severity: b.data.kind === 'warning' ? 'WARN' : 'ERROR',
          event: `client.${b.data.kind}`,
          message: b.data.message,
          context: { route: b.data.route ?? null, stack: b.data.stack ?? null, version: b.data.version ?? null, userAgent: (req.headers['user-agent'] ?? '').toString().slice(0, 160) },
          userId: me.id,
        });
        return send(res, 200, { ok: true });
      }
      // Siena+ with a promo code (at most 10 tries an hour per account: codes cannot be guessed).
      if (path === `${AUTH}/account/redeem` && method === 'POST') {
        if (!limiter.allow(`redeem:${me.id}`, 10, 3_600_000)) throw new HttpError(429, 'rate_limited', 'Demasiados intentos. Intenta más tarde.');
        const body = await readJson(req);
        return send(res, 200, { ok: true, ...promo(() => redeemPromo(store, me, body, at)) });
      }
      // «Enviar comentario»: anyone signed in; a screenshot is optional (JPEG or PNG, checked by its bytes).
      if (path === `${AUTH}/feedback` && method === 'POST') {
        if (!limiter.allow(`feedback:${me.id}`, 10, 3_600_000)) throw new HttpError(429, 'rate_limited', 'Enviaste muchos comentarios seguidos. Intenta más tarde.');
        const f = parse(feedbackBody, await readJson(req, FEEDBACK_MAX));
        if (f.image && !matchesImageType(f.image.data, f.image.type)) throw new HttpError(400, 'invalid_payload', 'La captura no es una imagen JPEG o PNG');
        const id = newId();
        store.insertFeedback({ id, userId: me.id, kind: f.kind, message: f.message, screen: f.screen ?? null, appVersion: f.appVersion ?? null, platform: f.platform ?? null, image: f.image?.data ?? null, imageType: f.image?.type ?? null, at });
        const label = f.kind === 'BUG' ? 'un fallo' : f.kind === 'IDEA' ? 'una sugerencia' : 'un comentario';
        for (const a of store.users().filter((u) => u.role === 'ADMIN' && !u.disabled_at)) {
          store.audit('FEEDBACK_RECEIVED', at, { userId: a.id });
          if (sendMail && a.id !== me.id) {
            const { text, html } = renderMail(
              {
                title: f.kind === 'BUG' ? 'Nuevo reporte de fallo' : f.kind === 'IDEA' ? 'Nueva sugerencia' : 'Nuevo comentario',
                paragraphs: [`${me.name} (${me.email}) envió ${label} desde Siena.`],
                quote: f.message.slice(0, 1500),
                button: { label: 'Ver en Comentarios', url: options.publicOrigin ?? '' },
                notes: [
                  [f.screen ? `Pantalla: ${f.screen}` : null, f.platform, f.appVersion ? `versión ${f.appVersion}` : null].filter(Boolean).join(' · '),
                  f.image ? 'Incluye una captura: velo en la app, Más → Administración → Comentarios.' : '',
                ].filter(Boolean),
              },
              options.publicOrigin,
            );
            void sendMail!({ to: a.email, subject: `Siena: ${me.name} envió ${label}`, text, html }).catch(() => undefined);
          }
        }
        return send(res, 201, { ok: true, id });
      }
      // --- Siena+ by card: what is offered, the payment page, and the portal to manage it.
      if (path === `${AUTH}/billing` && method === 'GET') {
        const card = await payments.info(me);
        const mp = mercadoPago.info();
        return send(res, 200, {
          ...card,
          available: card.available || mp.available,
          // The card's prices are Stripe's; with only Mercado Pago, Siena's own.
          prices: card.available ? card.prices : mp.available ? mp.prices : card.prices,
          methods: { card: card.available, mercadopago: mp.available },
          // Paying once (no renewal): a month, a year, or for life when the server sets that price.
          oneTime: {
            available: payments.available || mp.available,
            prices: {
              monthly: { amount: PLANS.PLUS.prices!.monthly, currency: 'MXN' },
              annual: { amount: PLANS.PLUS.prices!.annual, currency: 'MXN' },
              lifetime: options.lifetimePrice ? { amount: options.lifetimePrice, currency: 'MXN' } : null,
            },
            methods: { card: payments.available, mercadopago: mp.available },
          },
        });
      }
      if (path === `${AUTH}/billing/checkout` && method === 'POST') {
        // interval: what is bought. method: «card» (Stripe) or «mercadopago». renew (card only, default yes): a subscription
        // that renews by itself; renew false is a single payment (a month, a year or, if offered, for life).
        const b = parse(z.object({ interval: z.enum(['monthly', 'annual', 'lifetime']), method: z.enum(['card', 'mercadopago']).default('card'), renew: z.boolean().optional() }), await readJson(req));
        if (!limiter.allow(`checkout:${me.id}`, 20, 3_600_000)) throw new HttpError(429, 'rate_limited', 'Demasiados intentos. Intenta más tarde.');
        if (b.method === 'mercadopago') return send(res, 200, await mercadoPago.checkout(me, b.interval));
        if (b.renew ?? true) {
          if (b.interval === 'lifetime') throw new HttpError(400, 'invalid_payload', 'Una suscripción no puede ser de por vida.');
          return send(res, 200, await payments.checkout(me, b.interval));
        }
        return send(res, 200, await payments.checkoutOnce(me, b.interval));
      }
      if (path === `${AUTH}/billing/portal` && method === 'POST') return send(res, 200, await payments.portal(me));
      // --- Administration: only admins, and never across the data itself (it stays encrypted per user).
      if (me.role !== 'ADMIN') throw new HttpError(403, 'forbidden', 'Solo un administrador puede hacer esto');
      // --- Logs: only administrators read them (nobody else, not even their own lines).
      if (path === `${AUTH}/logs` && method === 'GET') {
        const q = url.searchParams;
        const category = LOG_CATEGORIES.find((c) => c === q.get('category'));
        const minSeverity = LOG_SEVERITIES.find((v) => v === q.get('severity'));
        const limit = Number(q.get('limit') ?? 50);
        const before = Number(q.get('before') ?? 0);
        return send(res, 200, {
          events: store.logs.query({
            ...(category ? { category } : {}),
            ...(minSeverity ? { minSeverity } : {}),
            ...(q.get('since') ? { since: q.get('since')! } : {}),
            ...(q.get('q') ? { q: q.get('q')!.slice(0, 80) } : {}),
            ...(q.get('request') ? { requestId: q.get('request')!.slice(0, 64) } : {}),
            ...(Number.isInteger(before) && before > 0 ? { beforeId: before } : {}),
            limit: Number.isFinite(limit) ? limit : 50,
          }),
        });
      }
      if (path === `${AUTH}/logs/stats` && method === 'GET') return send(res, 200, { ...store.logs.stats(), labels: CATEGORY_LABELS });
      if (path === `${AUTH}/logs/runs` && method === 'GET') return send(res, 200, { runs: store.logs.runs(30) });
      if (path === `${AUTH}/logs/maintenance` && method === 'POST') {
        if (!limiter.allow(`logs-maint:${me.id}`, 20, 3_600_000)) throw new HttpError(429, 'rate_limited', 'Demasiadas ejecuciones seguidas');
        const b = z.object({ dryRun: z.boolean().default(true) }).safeParse(await readJson(req));
        if (!b.success) throw new HttpError(400, 'invalid_payload', 'Solicitud inválida');
        const result = store.logs.runMaintenance({ dryRun: b.data.dryRun, trigger: 'MANUAL', actorRef: store.logs.userRef(me.id) });
        if (!b.data.dryRun) store.audit('LOGS_MAINTENANCE_RUN', at, { userId: me.id });
        return send(res, 200, { ok: result.result !== 'ERROR', ...result });
      }
      if (path === `${AUTH}/logs/retention` && method === 'PUT') {
        const b = z.object({ category: z.enum(LOG_CATEGORIES), days: z.number().int().min(1).max(3650) }).safeParse(await readJson(req));
        if (!b.success) throw new HttpError(400, 'invalid_payload', 'Elige una categoría y entre 1 y 3650 días');
        if (b.data.category === 'AUDIT') throw new HttpError(400, 'invalid_payload', 'La auditoría vence a los 365 días y no se cambia; para conservar un periodo usa una retención legal.');
        const previousDays = store.logs.retention()[b.data.category];
        store.logs.setRetention(b.data.category, b.data.days);
        store.audit('LOGS_RETENTION_CHANGED', at, { userId: me.id, actorId: me.id, detail: { category: b.data.category, from: previousDays, to: b.data.days } });
        return send(res, 200, { ok: true, retention: store.logs.retention() });
      }
      if (path === `${AUTH}/logs/holds` && method === 'POST') {
        const b = z.object({ category: z.enum(LOG_CATEGORIES).nullable(), from: z.string().datetime(), to: z.string().datetime(), reason: z.string().trim().min(3).max(200) }).safeParse(await readJson(req));
        if (!b.success) throw new HttpError(400, 'invalid_payload', 'Indica el rango y el motivo');
        try {
          const id = store.logs.addHold({ ...b.data, actorRef: store.logs.userRef(me.id) });
          store.audit('LOGS_HOLD_CREATED', at, { userId: me.id, actorId: me.id, detail: { holdId: id } });
          return send(res, 201, { ok: true, id });
        } catch (error) {
          throw new HttpError(400, 'invalid_payload', error instanceof Error ? error.message : 'Rango inválido');
        }
      }
      const holdMatch = new RegExp(`^${AUTH}/logs/holds/(\\d{1,9})$`).exec(path);
      if (holdMatch && method === 'DELETE') {
        if (!store.logs.releaseHold(Number(holdMatch[1]))) throw new HttpError(404, 'not_found', 'Retención no encontrada');
        store.audit('LOGS_HOLD_RELEASED', at, { userId: me.id, actorId: me.id, detail: { holdId: Number(holdMatch[1]) } });
        return send(res, 200, { ok: true });
      }
      if (path === `${AUTH}/logs/export` && method === 'GET') {
        const category = LOG_CATEGORIES.find((c) => c === url.searchParams.get('category'));
        if (!category) throw new HttpError(400, 'invalid_payload', 'Elige una categoría');
        const after = Number(url.searchParams.get('after') ?? 0);
        if (!Number.isSafeInteger(after) || after < 0) throw new HttpError(400, 'invalid_payload', 'Cursor inválido');
        const page = store.logs.export(category, { limit: 5000, after });
        store.audit('LOGS_EXPORTED', at, { userId: me.id, actorId: me.id, detail: { category, after, rows: page.events.length } });
        // `hasMore` true: ask again with `after=<nextAfter>` until it is false; one page is not the whole trail.
        return send(res, 200, { ok: true, category, ...page });
      }
      if (path === `${AUTH}/logs/audit-purge` && method === 'POST') {
        const b = z.object({ olderThanDays: z.number().int().min(AUDIT_MIN_PURGE_DAYS).max(3650), confirm: z.literal('ELIMINAR AUDITORÍA') }).safeParse(await readJson(req));
        if (!b.success) throw new HttpError(400, 'invalid_payload', `Solo auditoría de más de ${AUDIT_MIN_PURGE_DAYS} días y con la confirmación escrita.`);
        return send(res, 200, { ok: true, deleted: store.logs.purgeAudit({ olderThanDays: b.data.olderThanDays, actorRef: store.logs.userRef(me.id) }) });
      }
      // The sales dashboard: money in and out, recurring revenue, new and leaving customers. Only counts and names the
      // administrator already sees in Usuarios; nobody's finances.
      if (path === `${AUTH}/billing/sales` && method === 'GET') {
        const raw = Number(url.searchParams.get('days') ?? 28);
        const days = Number.isInteger(raw) ? Math.min(90, Math.max(7, raw)) : 28;
        return send(res, 200, salesDashboard(store, now(), timeZone, days));
      }
      if (path === `${AUTH}/server-status` && method === 'GET') {
        const day = new Date(now().getTime() - 86_400_000).toISOString();
        const week = new Date(now().getTime() - 7 * 86_400_000).toISOString();
        const stats = store.serverStats({ day, week });
        let disk: { freeBytes: number; totalBytes: number } | null = null;
        if (options.dataDir) {
          try {
            const fsStats = statfsSync(options.dataDir);
            disk = { freeBytes: Number(fsStats.bavail) * Number(fsStats.bsize), totalBytes: Number(fsStats.blocks) * Number(fsStats.bsize) };
          } catch {
            disk = null;
          }
        }
        return send(res, 200, {
          ...stats,
          disk,
          mail: !!options.sendMail,
          ai: { configured: !!options.ai, model: options.ai?.modelId ?? null },
          payments: payments.available || mercadoPago.available,
          paymentMethods: { card: payments.available, mercadopago: mercadoPago.available },
          aiPaused: aiPaused(store),
          feedbackImageDays: { resolved: FEEDBACK_IMAGE_DONE_DAYS, max: FEEDBACK_IMAGE_MAX_DAYS },
          at,
        });
      }
      if (path === `${AUTH}/users` && method === 'GET') {
        // With each account's plan and AI uses this month, and the server's allowances.
        const list = accounts.listUsers(at);
        const month = monthKey(now(), timeZone);
        const used = store.aiUsageByUser(month);
        const q = quotas(store);
        const users = list.users.map((u) => {
          const row = store.user(u.id)!;
          const e = entitlementsOf(row, store, at.slice(0, 10), q);
          return { ...u, plan: e.plan, planUntil: e.planUntil, planSource: e.source, aiQuota: row.ai_quota, aiBlocked: row.ai_blocked === 1, aiUsed: used.get(u.id) ?? 0, aiLimit: e.ai.monthlyUses };
        });
        return send(res, 200, { ...list, users, aiQuotas: quotas(store), aiResetsOn: resetsOn(month), aiPaused: aiPaused(store) });
      }
      // An account's Siena+ periods (who gave them, until when).
      const subs = new RegExp(`^${AUTH}/users/([A-Za-z0-9_-]{1,64})/subscriptions$`).exec(path);
      if (subs && method === 'GET') {
        if (!store.user(subs[1]!)) throw new HttpError(404, 'not_found', 'Usuario no encontrado');
        return send(res, 200, { subscriptions: store.subscriptionsOf(subs[1]!).reverse().map(publicSubscription) });
      }
      // Group invitation links.
      if (path === `${AUTH}/group-invites` && method === 'GET') return send(res, 200, { links: accounts.groupInvites(at), mail: !!options.sendMail });
      if (path === `${AUTH}/group-invites` && method === 'POST') return send(res, 201, { ok: true, link: accounts.createGroupInvite(me, await readJson(req), at) });
      const gm = new RegExp(`^${AUTH}/group-invites/(sgi_[A-Za-z0-9_-]{43})$`).exec(path);
      if (gm && method === 'DELETE') {
        if (!store.disableGroupInvite(gm[1]!, at)) throw new HttpError(404, 'not_found', 'Enlace no encontrado');
        store.audit('GROUP_INVITE_DISABLED', at, { userId: me.id });
        return send(res, 200, { ok: true });
      }
      // Open sign-up: anyone can create an account from the sign-in page (with its AI uses a month).
      if (path === `${AUTH}/settings/signup` && method === 'GET') return send(res, 200, accounts.openSignup());
      if (path === `${AUTH}/settings/signup` && method === 'PUT') {
        const b = z.object({ open: z.boolean(), aiQuota: z.number().int().min(0).max(100_000).nullable().optional() }).safeParse(await readJson(req));
        if (!b.success) throw new HttpError(400, 'invalid_payload', 'Datos inválidos');
        store.setSetting(SIGNUP_OPEN, b.data.open ? '1' : null, at);
        if (b.data.aiQuota !== undefined) store.setSetting(SIGNUP_AI_QUOTA, b.data.aiQuota === null ? null : String(b.data.aiQuota), at);
        store.audit('SIGNUP_SETTINGS_CHANGED', at, { userId: me.id });
        return send(res, 200, { ok: true, ...accounts.openSignup() });
      }
      // «Enviar invitaciones por correo»: invitations and reset links go out by email, or the admin shares them.
      const mailSettings = () => ({ available: !!options.sendMail, invites: store.setting(INVITES_BY_MAIL) === '1', autoApprove: store.setting(INVITES_BY_MAIL) === '1' && store.setting(AUTO_APPROVE) === '1' });
      if (path === `${AUTH}/settings/mail` && method === 'GET') return send(res, 200, mailSettings());
      if (path === `${AUTH}/settings/mail` && method === 'PUT') {
        const b = z.object({ invites: z.boolean().optional(), autoApprove: z.boolean().optional() }).safeParse(await readJson(req));
        if (!b.success) throw new HttpError(400, 'invalid_payload', 'Datos inválidos');
        if ((b.data.invites || b.data.autoApprove) && !options.sendMail) throw new HttpError(400, 'no_mail', 'Tu servidor no tiene correo configurado (SIENA_SMTP_URL).');
        if (b.data.invites !== undefined) store.setSetting(INVITES_BY_MAIL, b.data.invites ? '1' : null, at);
        // Approving by itself only makes sense when the invitation goes out by email.
        if (b.data.autoApprove && store.setting(INVITES_BY_MAIL) !== '1') throw new HttpError(400, 'needs_mail', 'Primero enciende «Enviar invitaciones por correo».');
        if (b.data.autoApprove !== undefined) store.setSetting(AUTO_APPROVE, b.data.autoApprove ? '1' : null, at);
        if (b.data.invites === false) store.setSetting(AUTO_APPROVE, null, at);
        // Turning it on approves what is already waiting.
        const approved = b.data.autoApprove ? accounts.approveAllAccess(me, at).approved.length : 0;
        return send(res, 200, { ok: true, ...mailSettings(), approved });
      }
      // Feedback from everyone.
      if (path === `${AUTH}/feedback` && method === 'GET') {
        const names = new Map(store.users().map((u) => [u.id, { name: u.name, email: u.email }]));
        return send(res, 200, {
          items: store.feedbackList().map((f) => ({
            id: f.id,
            kind: f.kind,
            message: f.message,
            screen: f.screen,
            appVersion: f.app_version,
            platform: f.platform,
            hasImage: f.has_image === 1,
            status: f.status,
            createdAt: f.created_at,
            from: f.user_id ? (names.get(f.user_id) ?? null) : null,
          })),
        });
      }
      const fm = new RegExp(`^${AUTH}/feedback/([0-9a-f-]{36})(/image)?$`).exec(path);
      if (fm && fm[2] && method === 'GET') {
        const f = store.feedbackItem(fm[1]!);
        if (!f?.image) throw new HttpError(404, 'not_found', 'Sin captura');
        return send(res, 200, { type: f.image_type, data: f.image });
      }
      if (fm && !fm[2] && method === 'PATCH') {
        const b = z.object({ status: z.enum(['NEW', 'READ', 'DONE']) }).safeParse(await readJson(req));
        if (!b.success || !store.setFeedbackStatus(fm[1]!, b.data.status)) throw new HttpError(404, 'not_found', 'Comentario no encontrado');
        return send(res, 200, { ok: true });
      }
      if (fm && !fm[2] && method === 'DELETE') {
        if (!store.deleteFeedback(fm[1]!)) throw new HttpError(404, 'not_found', 'Comentario no encontrado');
        return send(res, 200, { ok: true });
      }
      // Siena+ promo codes.
      if (path === `${AUTH}/promo-codes` && method === 'GET') return send(res, 200, { codes: store.promoCodes().map((r) => publicPromo(r, at.slice(0, 10))) });
      if (path === `${AUTH}/promo-codes` && method === 'POST') {
        const body = await readJson(req);
        return send(res, 201, { ok: true, promo: promo(() => createPromo(store, me, body, at)) });
      }
      const pm = new RegExp(`^${AUTH}/promo-codes/([A-Z0-9-]{4,32})$`).exec(path);
      if (pm && method === 'DELETE') {
        store.disablePromoCode(pm[1]!, at);
        store.audit('PROMO_DISABLED', at, { userId: me.id });
        return send(res, 200, { ok: true });
      }
      // The month's AI: uses, who uses it most, tokens really spent and an estimated cost.
      if (path === `${AUTH}/settings/ai-stats` && method === 'GET') {
        const month = monthKey(now(), timeZone);
        const used = store.aiUsageByUser(month);
        const emails = new Map(accounts.listUsers(at).users.map((u) => [u.id, u.email]));
        const top = [...used.entries()].filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([id, n]) => ({ email: emails.get(id) ?? 'cuenta eliminada', used: n }));
        const tokens = store.aiTokens(month);
        const known = tokens.map((t) => estimateCostUsd(t.model, t.input, t.output));
        return send(res, 200, {
          month,
          resetsOn: resetsOn(month),
          uses: [...used.values()].reduce((a, b) => a + b, 0),
          accounts: [...used.values()].filter((n) => n > 0).length,
          top,
          calls: tokens.reduce((a, t) => a + t.calls, 0),
          inputTokens: tokens.reduce((a, t) => a + t.input, 0),
          outputTokens: tokens.reduce((a, t) => a + t.output, 0),
          estimatedUsd: tokens.length > 0 && known.every((k) => k != null) ? known.reduce<number>((a, k) => a + (k ?? 0), 0) : null,
        });
      }
      // «Probar la IA»: one minimal real request, and the reason in plain words when it fails.
      if (path === `${AUTH}/settings/ai-test` && method === 'POST') {
        if (!limiter.allow(`ai-test:${me.id}`, 10, 3_600_000)) throw new HttpError(429, 'rate_limited', 'Demasiadas pruebas seguidas. Intenta en un rato.');
        const ai = options.ai;
        if (!ai) return send(res, 200, { ok: false, reason: 'no_key', message: 'Falta la clave de Anthropic: pon ANTHROPIC_API_KEY en el .env del servidor y actualiza.' });
        try {
          await ai.ping?.();
          return send(res, 200, { ok: true, model: ai.modelId ?? null, message: `La IA responde bien${ai.modelId ? ` (modelo ${ai.modelId})` : ''}.` });
        } catch (error) {
          const failure = describeAiFailure(error, ai.modelId ?? 'desconocido');
          console.warn(`IA: la prueba falló (${failure.reason}).`);
          store.logs.record({ category: 'AI_AGENT', severity: 'WARN', event: 'ai.test_failed', message: `Prueba de IA fallida: ${failure.reason}`, userId: me.id });
          return send(res, 200, { ok: false, ...failure });
        }
      }
      // Pause or resume the AI for everyone.
      if (path === `${AUTH}/settings/ai-pause` && method === 'PUT') {
        const b = z.object({ paused: z.boolean() }).safeParse(await readJson(req));
        if (!b.success) throw new HttpError(400, 'invalid_payload', 'Datos inválidos');
        setAiPaused(store, b.data.paused, at);
        store.audit(b.data.paused ? 'AI_PAUSED' : 'AI_RESUMED', at, { userId: me.id });
        return send(res, 200, { ok: true, paused: b.data.paused });
      }
      // The monthly AI allowances of the free plan and Siena+.
      if (path === `${AUTH}/settings/ai` && method === 'PUT') {
        const b = z.object({ free: z.number().int().min(0).max(10_000), plus: z.number().int().min(0).max(100_000) }).safeParse(await readJson(req));
        if (!b.success) throw new HttpError(400, 'invalid_payload', 'Escribe números enteros de usos al mes');
        setQuotas(store, b.data, at);
        store.audit('AI_QUOTAS_CHANGED', at, { userId: me.id });
        return send(res, 200, { ok: true, aiQuotas: quotas(store) });
      }
      // The Apple Pay Shortcut to install in one tap (shared from an iPhone as an iCloud link, without a token).
      if (path === `${AUTH}/settings/shortcut` && method === 'PUT') {
        const b = z.object({ url: z.string().trim().regex(ICLOUD_SHORTCUT, 'Pega un enlace de iCloud de Atajos (https://www.icloud.com/shortcuts/…)').nullable() }).safeParse(await readJson(req));
        if (!b.success) throw new HttpError(400, 'invalid_payload', b.error.issues[0]?.message ?? 'Enlace inválido');
        store.setSetting(SHORTCUT_INSTALL_URL, b.data.url, at);
        return send(res, 200, { ok: true, shortcutInstallUrl: b.data.url });
      }
      if (path === `${AUTH}/users/invites` && method === 'POST') return send(res, 201, { ok: true, ...accounts.invite(me, await readJson(req), at) });
      if (path === `${AUTH}/users/invites/cancel` && method === 'POST') {
        const b = z.object({ email: z.string().max(254) }).safeParse(await readJson(req));
        if (!b.success || !accounts.cancelInvite(b.data.email, at)) throw new HttpError(404, 'not_found', 'Invitación no encontrada');
        return send(res, 200, { ok: true });
      }
      if (path === `${AUTH}/users/requests/approve-all` && method === 'POST') return send(res, 200, { ok: true, ...accounts.approveAllAccess(me, at) });
      const rm = new RegExp(`^${AUTH}/users/requests/([0-9a-f-]{36})/(approve|reject)$`).exec(path);
      if (rm && method === 'POST') {
        if (rm[2] === 'approve') return send(res, 200, { ok: true, ...accounts.approveAccess(me, rm[1]!, at) });
        accounts.rejectAccess(me, rm[1]!, at);
        return send(res, 200, { ok: true });
      }
      const um = new RegExp(`^${AUTH}/users/([0-9a-f-]{36})(/reset-link)?$`).exec(path);
      if (um && !um[2] && method === 'PATCH') {
        accounts.updateUser(me, um[1]!, await readJson(req), at);
        return send(res, 200, { ok: true });
      }
      if (um && um[2] && method === 'POST') return send(res, 200, { ok: true, ...accounts.adminResetLink(me, um[1]!, at) });
      if (um && !um[2] && method === 'DELETE') {
        accounts.deleteUser(me, um[1]!, at);
        return send(res, 200, { ok: true });
      }
      throw new HttpError(404, 'not_found', 'No encontrado');
    }


    // --- Active sessions: the owner's phones and browsers; close any of them.
    if (path === `${AUTH}/sessions` && method === 'GET') {
      return send(res, 200, {
        sessions: store.devicesOf(device.user_id).map((d) => ({
          id: d.id,
          kind: d.kind,
          name: d.kind === 'web' ? (d.label ?? 'Navegador') : d.name,
          createdAt: d.created_at,
          lastSeenAt: d.last_seen_at,
          current: d.id === device.id,
        })),
      });
    }
    const sess = new RegExp(`^${AUTH}/sessions/([0-9a-f-]{36})$`).exec(path);
    if (sess && method === 'DELETE') {
      const target = store.device(sess[1]!);
      if (!target || target.space_id || target.revoked_at || target.user_id !== device.user_id) throw new HttpError(404, 'not_found', 'Sesión no encontrada');
      store.revokeDevice(target.id, at);
      store.audit('DEVICE_REVOKED', at, { deviceId: target.id });
      if (target.id === device.id && device.viaCookie) res.setHeader('set-cookie', clearSessionCookie(secureCookies));
      return send(res, 200, { ok: true });
    }
    // A paired phone can replace its own secret (e.g. if it may have leaked).
    if (path === `${AUTH}/sessions/current/rotate` && method === 'POST') {
      if (device.kind !== 'app') throw new HttpError(400, 'invalid', 'Las sesiones web se renuevan solas');
      const secret = newSecret('sdk');
      store.rotateDeviceSecret(device.id, hashSecret(secret), at, at);
      store.audit('DEVICE_SECRET_ROTATED', at, { deviceId: device.id });
      return send(res, 200, { deviceId: device.id, deviceSecret: secret });
    }
    // Delete all the owner's data on this server (asked twice in the app).
    if (path === `${AUTH}/erase` && method === 'POST') {
      parse(eraseBody, await readJson(req));
      const summary = store.eraseUserData(device.user_id, at);
      store.audit('VAULT_DELETED', at, { deviceId: device.id });
      if (device.viaCookie) res.setHeader('set-cookie', clearSessionCookie(secureCookies));
      return send(res, 200, { ok: true, ...summary });
    }
    // Security alerts: what happened since the app last looked (no secrets, no amounts).
    if (path === `${AUTH}/events` && method === 'GET') {
      const raw = url.searchParams.get('after');
      const after = raw === null || raw === '' ? NaN : Number(raw);
      if (!Number.isInteger(after) || after < 0) return send(res, 200, { events: [], cursor: store.lastAuditId() });
      const events = store.securityEvents(device.user_id, after, SECURITY_EVENTS);
      return send(res, 200, {
        events: events.map((e) => ({ id: e.id, at: e.at, action: e.action, device: e.device_label ?? e.device_name ?? null, you: e.device_id === device.id })),
        cursor: events.at(-1)?.id ?? after,
      });
    }

    // --- Account sync (docs/adr/0003): the server keeps each person's records.
    // The account is always the session's; ids or users sent by the app are never trusted.
    if (path.startsWith(`${DATA}/`)) {
      if (!device.user_id || device.space_id) throw new HttpError(403, 'forbidden', 'Inicia sesión con tu cuenta para guardar tus datos en el servidor');
      if (!limiter.allow(`data:${device.id}`, limits.syncPerDeviceMinute * 3, 60_000)) throw new HttpError(429, 'rate_limited', 'Demasiadas sincronizaciones seguidas');
      const userId = device.user_id;
      if (path === `${DATA}/status` && method === 'GET') return send(res, 200, { ...store.accountRowsStatus(userId), supportedTables: ACCOUNT_TABLES, supportedCapabilities: [ACCOUNT_LEGACY_INTELLIGENCE_CAPABILITY, ACCOUNT_IDENTITY_CAPABILITY, ACCOUNT_PORTFOLIO_CAPABILITY, ACCOUNT_THESIS_CAPABILITY, ACCOUNT_SCOUT_CAPABILITY, ACCOUNT_INTELLIGENCE_CAPABILITY] });
      if (path === `${DATA}/rows` && method === 'GET') {
        const since = Number(url.searchParams.get('since') ?? '0');
        if (!Number.isInteger(since) || since < 0) throw new HttpError(400, 'invalid_payload', 'Cursor inválido');
        const page = store.accountRowsSince(userId, since, DATA_PAGE + 1);
        const more = page.length > DATA_PAGE;
        // Old clients cannot decode new tables. Advance over hidden rows without exposing them.
        const capability = url.searchParams.get('capability');
        const includeMonitoring = capability === ACCOUNT_INTELLIGENCE_CAPABILITY;
        const includeScout = includeMonitoring || capability === ACCOUNT_SCOUT_CAPABILITY;
        const includeThesis = includeScout || capability === ACCOUNT_THESIS_CAPABILITY;
        const includePortfolio = includeThesis || capability === ACCOUNT_PORTFOLIO_CAPABILITY;
        const includeIdentity = includePortfolio || capability === ACCOUNT_IDENTITY_CAPABILITY || capability === ACCOUNT_PORTFOLIO_CAPABILITY;
        const includeIntelligence = includeIdentity || capability === ACCOUNT_LEGACY_INTELLIGENCE_CAPABILITY;
        // Older databases cannot represent multi-listing identity or dependent rows.
        const hiddenAssets = new Set(includeIdentity ? [] : store.accountAssets(userId).filter((r) => hasIdentity(JSON.parse(openRow(r.body)))).map((r) => r.row_id));
        const rows = page.slice(0, DATA_PAGE).filter((r) => (includeIntelligence || !ACCOUNT_INTELLIGENCE_TABLES.includes(r.tbl)) && (includePortfolio || r.tbl !== 'investmentRiskPolicies') && (includeThesis || r.tbl !== 'investmentThesisRevisions') && (includeScout || r.tbl !== 'savedOpportunities') && (includeMonitoring || r.tbl !== 'monitoringRules')).map((r) => ({
          table: r.tbl,
          id: r.row_id,
          updatedAt: r.updated_at,
          deleted: r.deleted === 1,
          row: (() => { const row = JSON.parse(openRow(r.body)) as Record<string, unknown>; if (!includeThesis && r.tbl === 'investmentTheses') delete row.thesisDetails; if (!includeThesis && r.tbl === 'investmentStrategies') delete row.effectiveThesisId; if (!includePortfolio && r.tbl === 'investmentStrategies') delete row.targetAllocationBps; if (!includePortfolio && r.tbl === 'exchangeRates') delete row.baseCurrency; return row; })(),
        }));
        const compatibleRows = rows.filter((r) => {
          const row = r.row as { assetId?: string };
          return includeIdentity || (r.table !== 'assets' || !hiddenAssets.has(r.id)) && (!row.assetId || !hiddenAssets.has(row.assetId));
        });
        return send(res, 200, { rows: compatibleRows, cursor: page.slice(0, DATA_PAGE).at(-1)?.seq ?? since, more });
      }
      if (path === `${DATA}/rows` && method === 'POST') {
        const body = parse(dataPushBody, await readJson(req, DATA_MAX_BODY));
        if (body.rows.some((r) => ACCOUNT_INTELLIGENCE_TABLES.includes(r.table)) && body.capability !== ACCOUNT_INTELLIGENCE_CAPABILITY && body.capability !== ACCOUNT_SCOUT_CAPABILITY && body.capability !== ACCOUNT_THESIS_CAPABILITY && body.capability !== ACCOUNT_PORTFOLIO_CAPABILITY && body.capability !== ACCOUNT_IDENTITY_CAPABILITY && body.capability !== ACCOUNT_LEGACY_INTELLIGENCE_CAPABILITY) throw new HttpError(400, 'invalid_payload', 'Falta la capacidad de sincronización de Intelligence');
        if (body.rows.some((r) => r.table === 'investmentRiskPolicies') && body.capability !== ACCOUNT_INTELLIGENCE_CAPABILITY && body.capability !== ACCOUNT_SCOUT_CAPABILITY && body.capability !== ACCOUNT_THESIS_CAPABILITY && body.capability !== ACCOUNT_PORTFOLIO_CAPABILITY) throw new HttpError(426, 'upgrade_required', 'Política portfolio requiere sync v3');
        if(body.rows.some(r=>r.table==='savedOpportunities')&&body.capability!==ACCOUNT_INTELLIGENCE_CAPABILITY&&body.capability!==ACCOUNT_SCOUT_CAPABILITY)throw new HttpError(426,'upgrade_required','SavedOpportunity requiere sync v5');
        const prepared = body.rows.map((r) => {
          if(r.table==='monitoringRules'){if(body.capability!==ACCOUNT_INTELLIGENCE_CAPABILITY)throw new HttpError(426,'upgrade_required','Monitoring requiere sync v6');const current=store.accountRow(userId,r.table,r.id);const rule=monitoringRuleSchema.safeParse(r.row);if(!rule.success||!current||JSON.stringify(JSON.parse(openRow(current.body)))!==JSON.stringify(rule.data))throw new HttpError(409,'rule_conflict','Monitoring requiere confirmación CAS; no editable operational state');}

          if (r.table === 'investmentThesisRevisions' || r.table === 'investmentTheses' && ((r.row as { thesisDetails?: unknown }).thesisDetails || (() => { const old = store.accountRow(userId, r.table, r.id); return old && (JSON.parse(openRow(old.body)) as { thesisDetails?: unknown }).thesisDetails; })())) throw new HttpError(409, 'thesis_conflict', 'Requiere confirmación atómica expectedHeadRevisionId');
          if (r.table === 'investmentStrategies') { const old = store.accountRow(userId, r.table, r.id); const existing = old ? (JSON.parse(openRow(old.body)) as { effectiveThesisId?: string | null }).effectiveThesisId ?? null : null; const incoming = (r.row as { effectiveThesisId?: string | null }).effectiveThesisId ?? null; if (body.capability !== ACCOUNT_INTELLIGENCE_CAPABILITY && body.capability !== ACCOUNT_SCOUT_CAPABILITY && body.capability !== ACCOUNT_THESIS_CAPABILITY && existing) throw new HttpError(426,'upgrade_required','Asociación requiere sync v4'); if (!Object.hasOwn(r.row as object,'effectiveThesisId') && existing) (r.row as { effectiveThesisId?: string }).effectiveThesisId=existing; if(incoming){const stored=store.accountRow(userId,'investmentTheses',incoming);if(!stored||stored.deleted)throw new HttpError(400,'invalid','Tesis efectiva no encontrada');const t=JSON.parse(openRow(stored.body)) as { strategyId:string;thesisDetails?:{content:{lifecycleStatus:string}} };if(t.strategyId!==r.id||t.thesisDetails?.content.lifecycleStatus==='CLOSED')throw new HttpError(400,'invalid','Tesis incompatible/CLOSED');} }

          if (r.table === 'investmentStrategies' && body.capability !== ACCOUNT_INTELLIGENCE_CAPABILITY && body.capability !== ACCOUNT_SCOUT_CAPABILITY && body.capability !== ACCOUNT_THESIS_CAPABILITY && body.capability !== ACCOUNT_PORTFOLIO_CAPABILITY) { const old = store.accountRow(userId, r.table, r.id); if (old && (JSON.parse(openRow(old.body)) as { targetAllocationBps?: number | null }).targetAllocationBps != null) throw new HttpError(426, 'upgrade_required', 'Asignación objetivo requiere sync v3'); }
          if (r.table === 'exchangeRates' && body.capability !== ACCOUNT_INTELLIGENCE_CAPABILITY && body.capability !== ACCOUNT_SCOUT_CAPABILITY && body.capability !== ACCOUNT_THESIS_CAPABILITY && body.capability !== ACCOUNT_PORTFOLIO_CAPABILITY) { const old = store.accountRow(userId, r.table, r.id); if (old && (JSON.parse(openRow(old.body)) as { baseCurrency?: string | null }).baseCurrency) throw new HttpError(426, 'upgrade_required', 'Base FX verificada requiere sync v3'); }
          const incomingIdentity = r.table === 'assets' && hasIdentity(r.row);
          if (incomingIdentity && body.capability !== ACCOUNT_INTELLIGENCE_CAPABILITY && body.capability !== ACCOUNT_SCOUT_CAPABILITY && body.capability !== ACCOUNT_THESIS_CAPABILITY && body.capability !== ACCOUNT_PORTFOLIO_CAPABILITY && body.capability !== ACCOUNT_IDENTITY_CAPABILITY) throw new HttpError(426, 'upgrade_required', 'Identidad de activos requiere sync v2');
          if (r.table === 'assets' && !incomingIdentity) {
            const existing = store.accountRow(userId, 'assets', r.id);
            if (existing && hasIdentity(JSON.parse(openRow(existing.body)))) throw new HttpError(426, 'upgrade_required', 'No se puede eliminar identidad desde cliente legacy');
          }
          const problem = checkAccountRow(r);
          const json = JSON.stringify(r.row);
          if (problem || json.length > DATA_ROW_MAX) throw new HttpError(400, 'invalid_payload', `Registro inválido (${r.table} ${r.id.slice(0, 12)}): ${problem ?? 'demasiado grande'}`);
          return { tbl: r.table, rowId: r.id, updatedAt: r.updatedAt, deleted: r.deleted, body: sealRow(json) };
        });
        const result = store.accountRowsPut(userId, prepared);
        return send(res, 200, result);
      }
      // Which of these rows the server has (a migration checks it before calling itself done).
      if (path === `${DATA}/verify` && method === 'POST') {
        const b = parse(z.object({ keys: z.array(z.string().max(90)).max(50_000) }), await readJson(req, DATA_MAX_BODY));
        const have = store.accountRowIds(userId);
        const missing = b.keys.filter((k) => !have.has(k));
        return send(res, 200, { missing: missing.slice(0, 200), missingCount: missing.length });
      }
      throw new HttpError(404, 'not_found', 'No encontrado');
    }

    // --- Encrypted sync (Alpha 0.5): opaque envelopes, optimistic versions.
    // /vault is the owner's personal space; /spaces/<id>/vault a shared one.
    if (path.startsWith(`${SYNC}/`)) {
      if (!limiter.allow(`sync:${device.id}`, limits.syncPerDeviceMinute, 60_000)) throw new HttpError(429, 'rate_limited', 'Demasiadas sincronizaciones seguidas');
      if (path === `${SYNC}/spaces` && method === 'POST') {
        const id = newId();
        store.createSpace(id, device.id, at);
        store.audit('SPACE_CREATED', at, { deviceId: device.id });
        return send(res, 201, { spaceId: id });
      }
      const sm = new RegExp(`^${SYNC}/spaces/([0-9a-f-]{36})(/.*)$`).exec(path);
      // Each account has its own personal space; the owner from before accounts keeps ''.
      let space = device.user_id ? (store.user(device.user_id)?.personal_space ?? device.user_id) : '';
      let rest = path.slice(SYNC.length);
      // The personal space belongs to the owner's own devices: full access.
      let role: 'OWNER' | 'EDITOR' | 'VIEWER' = 'OWNER';
      if (sm) {
        const memberRole = store.space(sm[1]!) ? store.memberRole(sm[1]!, device.id) : null;
        if (!memberRole) throw new HttpError(404, 'not_found', 'Espacio no encontrado');
        space = sm[1]!;
        rest = sm[2]!;
        const creator = store.space(space)!.created_by === device.id;
        role = creator ? 'OWNER' : memberRole;
        if (rest === '/invites' && method === 'POST') {
          if (!creator) throw new HttpError(403, 'forbidden', 'Solo quien creó el espacio puede invitar');
          const { role: inviteRole } = parse(inviteBody, await readJson(req).catch(() => ({})));
          const code = newSecret('inv');
          const expiresAt = new Date(now().getTime() + INVITE_TTL_MS).toISOString();
          store.addInvite({ codeHash: hashSecret(code), spaceId: space, deviceId: device.id, role: inviteRole, expiresAt });
          store.audit('SPACE_INVITE_CREATED', at, { deviceId: device.id });
          return send(res, 201, { code, expiresAt });
        }
        if (rest === '/members' && method === 'GET') {
          return send(res, 200, {
            members: store.members(space).map((m) => ({ deviceId: m.device_id, name: m.name, role: m.creator === 1 ? 'OWNER' : m.role, joinedAt: m.joined_at, creator: m.creator === 1, you: m.device_id === device.id })),
          });
        }
        const mm = /^\/members\/([0-9a-f-]{36})$/.exec(rest);
        if (mm && method === 'PATCH') {
          if (!creator) throw new HttpError(403, 'forbidden', 'Solo quien creó el espacio puede cambiar permisos');
          const { role: newRole } = parse(roleBody, await readJson(req));
          if (mm[1] === device.id || !store.setMemberRole(space, mm[1]!, newRole)) throw new HttpError(404, 'not_found', 'Miembro no encontrado');
          store.audit('SPACE_ROLE_CHANGED', at, { deviceId: mm[1]! });
          return send(res, 200, { ok: true });
        }
        if (mm && method === 'DELETE') {
          const creator = store.space(space)!.created_by;
          // The creator removes anyone; everyone else can only leave.
          if (mm[1] !== device.id && creator !== device.id) throw new HttpError(403, 'forbidden', 'Solo quien creó el espacio puede quitar miembros');
          if (mm[1] === creator) throw new HttpError(400, 'invalid', 'Quien creó el espacio no puede salir de él');
          if (!store.removeMember(space, mm[1]!, at)) throw new HttpError(404, 'not_found', 'Miembro no encontrado');
          store.audit('SPACE_MEMBER_REMOVED', at, { deviceId: mm[1]! });
          return send(res, 200, { ok: true });
        }
      }
      const meta = (r: { version: number; device_name: string; size: number; created_at: string }) => ({ version: r.version, deviceName: r.device_name, size: r.size, createdAt: r.created_at });
      if (rest === '/vault' && method === 'GET') {
        const latest = store.vaultLatest(space, url.searchParams.get('data') === '1');
        if (!latest) return send(res, 200, { latest: null, role });
        return send(res, 200, { latest: meta(latest), role, ...(latest.envelope ? { envelope: JSON.parse(latest.envelope) as unknown } : {}) });
      }
      if (rest === '/vault' && method === 'PUT') {
        // Read-only members can download but never change the space (enforced here, not in the app).
        if (role === 'VIEWER') throw new HttpError(403, 'forbidden', 'Tienes acceso de solo lectura a este espacio');
        const body = parse(vaultBody, await readJson(req, VAULT_MAX));
        const result = store.vaultPut(space, { baseVersion: body.baseVersion, deviceId: device.id, deviceName: device.name, envelope: JSON.stringify(body.envelope), at });
        if (!result.ok) return send(res, 409, { ok: false, error: 'conflict', message: 'Otro dispositivo sincronizó antes; vuelve a intentar', latest: result.latest });
        store.audit('VAULT_UPLOADED', at, { deviceId: device.id });
        return send(res, 200, { ok: true, version: result.version });
      }
      if (rest === '/vault/history' && method === 'GET') return send(res, 200, { versions: store.vaultHistory(space).map(meta) });
      const vm = /^\/vault\/history\/(\d{1,9})$/.exec(rest);
      if (vm && method === 'GET') {
        const row = store.vaultVersion(space, Number(vm[1]));
        if (!row?.envelope) throw new HttpError(404, 'not_found', 'Versión no encontrada');
        return send(res, 200, { latest: meta(row), envelope: JSON.parse(row.envelope) as unknown });
      }
      throw new HttpError(404, 'not_found', 'No encontrado');
    }

    // --- Siena AI: the phone sends the minimum; nothing is stored or logged (only how many uses).
    const aiUser = device.user_id ? store.user(device.user_id) : undefined;
    if (path === `${AI}/usage` && method === 'GET') return send(res, 200, { ...usageOf(aiUser, store, now(), timeZone), available: !!options.ai, plans: quotas(store) });
    if (path.startsWith(`${AI}/`) && method === 'POST') {
      if (!options.ai) throw new HttpError(503, 'ai_unavailable', 'Este servidor no tiene la IA configurada');
      if (!limiter.allow(`ai:${device.id}:m`, limits.aiPerDeviceMinute, 60_000) || !limiter.allow(`ai:${device.id}:d`, limits.aiPerDeviceDay, 86_400_000)) {
        throw new HttpError(429, 'rate_limited', 'Llegaste al límite de consultas de IA. Intenta más tarde.');
      }
      const kind = path.slice(AI.length + 1) as keyof typeof AI_LIMITS;
      if (!(kind in AI_LIMITS)) throw new HttpError(404, 'not_found', 'No encontrado');
      // Paused by an admin: nobody (admins included) spends AI until it is resumed.
      if (aiPaused(store)) throw new HttpError(503, 'ai_paused', 'La IA está en pausa temporalmente. Vuelve a intentarlo más tarde.');
      // The month's allowance, checked here (the app cannot skip it); counted only when the AI answers.
      const usage = usageOf(aiUser, store, now(), timeZone);
      if (usage.blocked) throw new HttpError(403, 'ai_blocked', 'Quien administra el servidor desactivó la IA para tu cuenta.');
      // The person turned «IA en la nube» off for their account: nothing of theirs goes to the AI, from any device.
      if (aiUser && aiUser.ai_cloud === 0) throw new HttpError(403, 'ai_cloud_off', 'Apagaste «IA en la nube» para tu cuenta. Puedes activarla en Configuración.');
      const cost = AI_COSTS[kind];
      if (usage.quota !== null && usage.used + cost > usage.quota) {
        throw new HttpError(402, 'ai_quota', `Usaste tus ${usage.quota} usos de IA de este mes. Se renuevan el ${formatDayMonth(usage.resetsOn)}.${usage.plan === 'FREE' ? ' Con Siena+ tienes más: canjea un código en Más → Siena+ o pídelo a quien administra tu servidor.' : ''}`);
      }
      const charge = <T>(result: T): T => {
        if (aiUser) store.addAiUsage(aiUser.id, usage.month, cost);
        return result;
      };
      const body = await readJson(req, AI_LIMITS[kind]);
      try {
        if (kind === 'parse') return send(res, 200, charge(await options.ai.parse(parse(parseBody, body))));
        if (kind === 'receipt') {
          const receipt = parse(receiptBody, body);
          // Trust the bytes, not the declared type: a real JPEG/PNG/WebP or nothing.
          if (!matchesImageType(receipt.imageBase64, receipt.mediaType)) throw new HttpError(400, 'invalid_payload', 'La imagen no es JPEG, PNG ni WebP');
          return send(res, 200, charge(await options.ai.receipt(receipt)));
        }
        if (kind === 'statement') {
          const result = await options.ai.statement(parse(statementBody, body));
          // Not a statement: nothing is charged.
          return send(res, 200, result.isStatement ? charge(result) : result);
        }
        const ask = parse(askBody, body);
        // The conversation must start with the user.
        const first = ask.history.findIndex((m) => m.role === 'user');
        const history = first === -1 ? [] : ask.history.slice(first);
        return send(res, 200, charge(await options.ai.ask({ ...ask, history })));
      } catch (error) {
        if (error instanceof HttpError) throw error;
        if (error instanceof AiRefusal) throw new HttpError(422, 'refused', error.message);
        throw new HttpError(502, 'upstream_unavailable', 'La IA no respondió. Intenta de nuevo.');
      }
    }

    // --- Market data (read-only; the provider's API keys stay on this server).
    if (path.startsWith(`${MARKET}/`) && method === 'GET') {
      if (!options.market) throw new HttpError(503, 'market_unavailable', 'Este servidor no tiene datos de mercado configurados');
      if (!limiter.allow(`market:${device.id}`, limits.marketPerDeviceMinute, 60_000)) throw new HttpError(429, 'rate_limited', 'Demasiadas consultas de mercado');
      const q = url.searchParams;
      try {
        if (path === `${MARKET}/quotes`) {
          const symbols = (q.get('symbols') ?? '').toUpperCase();
          if (!SYMBOLS.test(symbols)) throw new HttpError(400, 'invalid_payload', 'Símbolos inválidos');
          return send(res, 200, { quotes: await options.market.getQuotes(symbols.split(',')) });
        }
        // The price series of a stock for its detail screen: 1D, 1W, 1M, 3M, 1Y, 5Y.
        if (path === `${MARKET}/chart`) {
          const symbol = (q.get('symbol') ?? '').toUpperCase();
          const range = CHART_RANGES.find((r) => r === (q.get('range') ?? '1D').toUpperCase());
          if (!SYMBOLS.test(symbol) || symbol.includes(',') || !range) throw new HttpError(400, 'invalid_payload', 'Símbolo o rango inválido');
          const chart = options.market.getChart ? await options.market.getChart(symbol, range) : null;
          if (!chart) throw new HttpError(404, 'not_found', 'No hay gráfica para ese símbolo');
          return send(res, 200, { chart });
        }
        if (path === `${MARKET}/search`) {
          const text = (q.get('q') ?? '').trim();
          if (text.length < 1 || text.length > 40) throw new HttpError(400, 'invalid_payload', 'Búsqueda inválida');
          return send(res, 200, { results: (await options.market.searchSymbol(text)).slice(0, 15) });
        }
        if (path === `${MARKET}/fx`) {
          const base = (q.get('base') ?? '').toUpperCase();
          const currencies = (q.get('currencies') ?? '').toUpperCase();
          if (!CURRENCIES.test(base) || !CURRENCIES.test(currencies)) throw new HttpError(400, 'invalid_payload', 'Monedas inválidas');
          return send(res, 200, { rates: await options.market.getExchangeRates(base, currencies.split(',')) });
        }
      } catch (error) {
        if (error instanceof HttpError) throw error;
        throw new HttpError(502, 'upstream_unavailable', 'El proveedor de datos no respondió');
      }
      throw new HttpError(404, 'not_found', 'No encontrado');
    }

    if (path === `${PREFIX}/devices/push-token` && method === 'PUT') {
      const { expoPushToken, discreet } = parse(pushBody, await readJson(req));
      store.setPushToken(device.id, expoPushToken, discreet);
      return send(res, 200, { ok: true });
    }

    if (path === `${PREFIX}/integrations` && method === 'POST') {
      const body = parse(integrationBody, await readJson(req));
      const id = newId();
      const token = newSecret('sst');
      store.insertIntegration({ id, deviceId: device.id, name: body.name, tokenHash: hashSecret(token), saveLocation: body.saveLocation, notify: body.notify, at });
      store.audit('SHORTCUT_CONNECTED', at, { deviceId: device.id, integrationId: id });
      store.audit('SHORTCUT_TOKEN_CREATED', at, { deviceId: device.id, integrationId: id });
      return send(res, 201, { ...status(ownIntegration(device, id)), token, tokenPreview: token.slice(-4) });
    }

    const m = new RegExp(`^${PREFIX}/integrations/([0-9a-f-]{36})(/token|/test)?$`).exec(path);
    if (m) {
      const integration = ownIntegration(device, m[1]!);
      const sub = m[2];
      if (!sub && method === 'GET') return send(res, 200, status(integration));
      if (!sub && method === 'PATCH') {
        const p = parse(integrationPatch, await readJson(req));
        store.updateIntegration(integration.id, { ...(p.saveLocation !== undefined ? { saveLocation: p.saveLocation } : {}), ...(p.notify !== undefined ? { notify: p.notify } : {}) });
        return send(res, 200, status(ownIntegration(device, integration.id)));
      }
      if (!sub && method === 'DELETE') {
        store.updateIntegration(integration.id, { revokedAt: at });
        store.audit('SHORTCUT_TOKEN_REVOKED', at, { deviceId: device.id, integrationId: integration.id });
        return send(res, 200, { ok: true });
      }
      if (sub === '/token' && method === 'POST') {
        const token = newSecret('sst');
        store.updateIntegration(integration.id, { tokenHash: hashSecret(token) });
        store.audit('SHORTCUT_TOKEN_REVOKED', at, { deviceId: device.id, integrationId: integration.id });
        store.audit('SHORTCUT_TOKEN_CREATED', at, { deviceId: device.id, integrationId: integration.id });
        return send(res, 200, { ...status(ownIntegration(device, integration.id)), token, tokenPreview: token.slice(-4) });
      }
      if (sub === '/test' && method === 'POST') {
        const eventId = `test-${newId()}`;
        const payload = { eventId, amount: '1', currency: null, merchant: 'Prueba de Siena', transactionDate: at, paymentMethod: 'APPLE_PAY', isTest: true };
        store.enqueueOnce({ inboxId: newId(), integrationId: integration.id, eventId, payload: JSON.stringify(payload), at });
        return send(res, 202, { ok: true, eventId });
      }
    }

    if (path === `${PREFIX}/inbox` && method === 'GET') {
      const events = store.inboxFor(device, now()).map((e) => ({ id: e.id, integrationId: e.integration_id, eventId: e.event_id, receivedAt: e.received_at, payload: JSON.parse(e.payload) as unknown }));
      return send(res, 200, { events });
    }

    if (path === `${PREFIX}/inbox/ack` && method === 'POST') {
      const { ids } = parse(ackBody, await readJson(req));
      return send(res, 200, { removed: store.ack(device, ids) });
    }

    throw new HttpError(404, 'not_found', 'No encontrado');
  }

  store.logs.setClock(now);
  return async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    // Every request has a Request ID (the caller's, if it is a safe value) that the response and the logs share.
    const ctx = newRequestContext({ requestId: headerOf(req, 'x-request-id'), correlationId: headerOf(req, 'x-correlation-id') });
    res.setHeader('x-request-id', ctx.requestId);
    const started = Date.now();
    res.once('finish', () => logRequest(store, req, res, Date.now() - started));
    return requestContext.run(ctx, async () => {
      try {
        await route(req, res);
      } catch (error) {
        if (error instanceof HttpError || error instanceof AccountError || error instanceof PaymentError) return send(res, error.status, { ok: false, error: error.code, message: error.message });
        // The person sees a generic message; the administrator gets the cause (redacted) with this Request ID.
        store.logs.record({ category: 'APPLICATION', severity: 'ERROR', event: 'http.unhandled', message: error instanceof Error ? `${error.name}: ${error.message}` : String(error), context: { method: req.method, path: normalizePath(req.url), stack: stackSummary(error) } });
        return send(res, 500, { ok: false, error: 'internal', message: 'Error interno', requestId: ctx.requestId });
      }
    });
  };
}

const headerOf = (req: IncomingMessage, name: string): string | undefined => {
  const v = req.headers[name];
  return typeof v === 'string' ? v : undefined;
};

/** The path without its query and without anything that identifies a record or a secret. */
export function normalizePath(url: string | undefined): string {
  const path = (url ?? '').split('?')[0]!.slice(0, 200);
  return path
    .split('/')
    .map((seg) => (/^(?:sst|sdk|sws|inv|spr|sui|pkc|ssu|sgi)_/.test(seg) || /^[0-9a-f]{8}-[0-9a-f-]{20,}$/i.test(seg) || /^\d{4,}$/.test(seg) || seg.length > 40 ? ':id' : seg))
    .join('/');
}

/** OPS-008: the one stdout line per request: method, normalized path (no ids or secrets, no query), status, duration. */
export function accessLogLine(method: string | undefined, url: string | undefined, status: number, durationMs: number): string {
  return `${method ?? '-'} ${normalizePath(url)} ${status} ${durationMs}ms\n`;
}

/** What an administrator needs of the traffic: failures, denials, throttling, slow calls and every AI/agent call. */
function logRequest(store: RelayStore, req: IncomingMessage, res: ServerResponse, durationMs: number): void {
  const path = normalizePath(req.url);
  if (!path.startsWith('/api/')) return;
  const status = res.statusCode;
  const base = { event: 'http.request', message: `${req.method} ${path} ${status}`, status, durationMs, context: { method: req.method, path } } as const;
  const ai = path.startsWith(AGENT) || path.startsWith(AI);
  if (ai) {
    store.logs.record({ ...base, category: 'AI_AGENT', severity: status >= 500 ? 'ERROR' : status >= 400 && status !== 404 ? 'WARN' : 'INFO' });
  } else if (status === 401 || status === 403) {
    store.logs.record({ ...base, category: 'SECURITY', severity: 'WARN', event: 'http.access_denied' });
  } else if (status === 429) {
    store.logs.record({ ...base, category: 'SECURITY', severity: 'WARN', event: 'http.rate_limited' });
  } else if (status >= 500) {
    store.logs.record({ ...base, category: 'API', severity: 'ERROR' });
  } else if (durationMs > 2000) {
    store.logs.record({ ...base, category: 'API', severity: 'WARN', event: 'http.slow' });
  }
}

function labelFor(amount: string, currency: string | null): string {
  if (!currency) return `$${amount}`;
  try {
    return formatMoneyLabel(parseMoney(amount, currency).amountMinor, currency);
  } catch {
    return `$${amount}`;
  }
}
