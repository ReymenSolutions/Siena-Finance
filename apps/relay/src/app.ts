import type { IncomingMessage, ServerResponse } from 'node:http';
import type { MarketDataProvider } from '@siena/domain';
import { formatMoneyLabel, isDomainError, parseMoney, parseShortcutEvent, vaultEnvelopeSchema } from '@siena/domain';
import { z } from 'zod';
import type { AiEngine } from './ai';
import { AiRefusal } from './ai';
import { RateLimiter } from './rate-limit';
import { hashSecret, newId, newSecret, sameHash } from './security';
import type { IntegrationRow, RelayStore } from './store';

export interface RelayOptions {
  readonly store: RelayStore;
  /** Set by whoever runs the server; the phone needs it once to pair. */
  readonly pairingCode: string;
  readonly now?: () => Date;
  /** Only for local development and tests: accept plain HTTP. */
  readonly allowHttp?: boolean;
  readonly maxAmount?: number;
  /** Remote push (Expo). Best effort; never blocks the response. */
  readonly sendPush?: (message: { to: string; title: string; body: string; data: Record<string, string> }) => Promise<void>;
  readonly limits?: Partial<typeof DEFAULT_LIMITS>;
  /** Market data (Alpha 0.4), for paired phones only. */
  readonly market?: MarketDataProvider;
  /** Siena AI (Alpha 0.2), for paired phones only. */
  readonly ai?: AiEngine;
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
};

const MAX_BODY = 4 * 1024;
const RETENTION_MS = 30 * 86_400_000;
const PREFIX = '/api/shortcuts/v1';
const MARKET = '/api/market/v1';
const AI = '/api/ai/v1';
const SYNC = '/api/sync/v1';
const VAULT_MAX = 25 * 1024 * 1024;
const vaultBody = z.object({ baseVersion: z.number().int().min(1).nullable(), envelope: vaultEnvelopeSchema });
const joinBody = z.object({ code: z.string().regex(/^inv_[A-Za-z0-9_-]{43}$/), name: z.string().trim().min(1).max(60) });
const INVITE_TTL_MS = 7 * 86_400_000;
const roleBody = z.object({ role: z.enum(['EDITOR', 'VIEWER']) });
const inviteBody = z.object({ role: z.enum(['EDITOR', 'VIEWER']).default('EDITOR') });
const AI_LIMITS = { parse: 16 * 1024, receipt: 4 * 1024 * 1024, ask: 32 * 1024 } as const;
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
const askBody = z.object({
  question: z.string().trim().min(1).max(500),
  context: z.record(z.string(), z.unknown()),
  history: z.array(z.object({ role: z.enum(['user', 'assistant']), content: z.string().max(4000) })).max(12).default([]),
});
const SYMBOLS = /^[A-Z0-9.\-^=]{1,15}(,[A-Z0-9.\-^=]{1,15}){0,49}$/;
const CURRENCIES = /^[A-Z]{3}(,[A-Z]{3}){0,9}$/;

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
const pushBody = z.object({ expoPushToken: z.string().regex(/^(Expo|Exponent)PushToken\[[A-Za-z0-9_-]{10,100}\]$/).nullable() });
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

  function authDevice(req: IncomingMessage) {
    const m = /^Device ([0-9a-f-]{36})\.(sdk_[A-Za-z0-9_-]{43})$/.exec(req.headers.authorization ?? '');
    if (!m) return authFailed(req);
    const device = store.device(m[1]!);
    if (!device || device.revoked_at || !sameHash(device.secret_hash, hashSecret(m[2]!))) return authFailed(req);
    if (!limiter.allow(`device:${device.id}`, limits.perDeviceMinute, 60_000)) throw new HttpError(429, 'rate_limited', 'Demasiadas solicitudes');
    store.touchDevice(device.id, now().toISOString());
    return device;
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

  const ownIntegration = (deviceId: string, id: string) => {
    const i = store.integrationOf(deviceId, id);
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
  });

  async function route(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const url = new URL(req.url ?? '/', 'http://relay');
    const path = url.pathname;
    const method = req.method ?? 'GET';
    const at = now().toISOString();
    if (now().getTime() - lastPurge > 3_600_000) {
      store.purge(new Date(now().getTime() - RETENTION_MS).toISOString());
      lastPurge = now().getTime();
    }

    if ((path === `${PREFIX}/health` || path === `${MARKET}/health` || path === `${AI}/health`) && method === 'GET') return send(res, 200, { ok: true, market: !!options.market, ai: !!options.ai });
    if (!options.allowHttp && req.headers['x-forwarded-proto'] !== 'https') throw new HttpError(403, 'https_required', 'Usa HTTPS');

    // --- Shortcut: the only endpoint a Shortcut token can use.
    if (path === `${PREFIX}/transactions` && method === 'POST') {
      const integration = authShortcut(req);
      const body = await readJson(req);
      let event;
      try {
        event = parseShortcutEvent(body, { now: now(), ...(options.maxAmount ? { maxAmount: options.maxAmount } : {}) });
      } catch (error) {
        store.audit('SHORTCUT_TRANSACTION_REJECTED', at, { deviceId: integration.device_id, integrationId: integration.id });
        throw new HttpError(422, 'invalid_payload', isDomainError(error) ? error.message : 'Datos inválidos');
      }
      // Minimal, validated copy. Location only if this integration allows it.
      const payload = {
        eventId: event.eventId,
        amount: event.amount,
        currency: event.currency,
        merchant: event.merchant,
        transactionDate: event.occurredAt,
        paymentMethod: event.paymentMethod,
        isTest: event.isTest,
        ...(integration.save_location === 1 && event.location ? { location: event.location } : {}),
      };
      const { duplicate } = store.enqueueOnce({ inboxId: newId(), integrationId: integration.id, eventId: event.eventId, payload: JSON.stringify(payload), at });
      store.updateIntegration(integration.id, { lastUsedAt: at });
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
              title: `Siena detectó un gasto de ${label}`,
              body: `${event.merchant ?? 'Comercio sin nombre'} · Toca para revisar`,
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
      const id = newId();
      const secret = newSecret('sdk');
      store.insertDevice({ id, name, secretHash: hashSecret(secret), at });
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

    // --- Everything else is for paired phones only.
    const device = authDevice(req);
    // Invited devices reach nothing but their shared space.
    if (device.space_id && !path.startsWith(`${SYNC}/spaces/${device.space_id}/`)) throw new HttpError(403, 'forbidden', 'Este dispositivo solo tiene acceso a su espacio compartido');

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
      let space = '';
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

    // --- Siena AI: the phone sends the minimum; nothing is stored or logged.
    if (path.startsWith(`${AI}/`) && method === 'POST') {
      if (!options.ai) throw new HttpError(503, 'ai_unavailable', 'Este servidor no tiene la IA configurada');
      if (!limiter.allow(`ai:${device.id}:m`, limits.aiPerDeviceMinute, 60_000) || !limiter.allow(`ai:${device.id}:d`, limits.aiPerDeviceDay, 86_400_000)) {
        throw new HttpError(429, 'rate_limited', 'Llegaste al límite de consultas de IA. Intenta más tarde.');
      }
      const kind = path.slice(AI.length + 1) as keyof typeof AI_LIMITS;
      if (!(kind in AI_LIMITS)) throw new HttpError(404, 'not_found', 'No encontrado');
      const body = await readJson(req, AI_LIMITS[kind]);
      try {
        if (kind === 'parse') return send(res, 200, await options.ai.parse(parse(parseBody, body)));
        if (kind === 'receipt') return send(res, 200, await options.ai.receipt(parse(receiptBody, body)));
        const ask = parse(askBody, body);
        // The conversation must start with the user.
        const first = ask.history.findIndex((m) => m.role === 'user');
        const history = first === -1 ? [] : ask.history.slice(first);
        return send(res, 200, await options.ai.ask({ ...ask, history }));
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
      const { expoPushToken } = parse(pushBody, await readJson(req));
      store.setPushToken(device.id, expoPushToken);
      return send(res, 200, { ok: true });
    }

    if (path === `${PREFIX}/integrations` && method === 'POST') {
      const body = parse(integrationBody, await readJson(req));
      const id = newId();
      const token = newSecret('sst');
      store.insertIntegration({ id, deviceId: device.id, name: body.name, tokenHash: hashSecret(token), saveLocation: body.saveLocation, notify: body.notify, at });
      store.audit('SHORTCUT_CONNECTED', at, { deviceId: device.id, integrationId: id });
      store.audit('SHORTCUT_TOKEN_CREATED', at, { deviceId: device.id, integrationId: id });
      return send(res, 201, { ...status(ownIntegration(device.id, id)), token, tokenPreview: token.slice(-4) });
    }

    const m = new RegExp(`^${PREFIX}/integrations/([0-9a-f-]{36})(/token|/test)?$`).exec(path);
    if (m) {
      const integration = ownIntegration(device.id, m[1]!);
      const sub = m[2];
      if (!sub && method === 'GET') return send(res, 200, status(integration));
      if (!sub && method === 'PATCH') {
        const p = parse(integrationPatch, await readJson(req));
        store.updateIntegration(integration.id, { ...(p.saveLocation !== undefined ? { saveLocation: p.saveLocation } : {}), ...(p.notify !== undefined ? { notify: p.notify } : {}) });
        return send(res, 200, status(ownIntegration(device.id, integration.id)));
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
        return send(res, 200, { ...status(ownIntegration(device.id, integration.id)), token, tokenPreview: token.slice(-4) });
      }
      if (sub === '/test' && method === 'POST') {
        const eventId = `test-${newId()}`;
        const payload = { eventId, amount: '1', currency: null, merchant: 'Prueba de Siena', transactionDate: at, paymentMethod: 'APPLE_PAY', isTest: true };
        store.enqueueOnce({ inboxId: newId(), integrationId: integration.id, eventId, payload: JSON.stringify(payload), at });
        return send(res, 202, { ok: true, eventId });
      }
    }

    if (path === `${PREFIX}/inbox` && method === 'GET') {
      const events = store.inboxFor(device.id).map((e) => ({ id: e.id, integrationId: e.integration_id, eventId: e.event_id, receivedAt: e.received_at, payload: JSON.parse(e.payload) as unknown }));
      return send(res, 200, { events });
    }

    if (path === `${PREFIX}/inbox/ack` && method === 'POST') {
      const { ids } = parse(ackBody, await readJson(req));
      return send(res, 200, { removed: store.ack(device.id, ids) });
    }

    throw new HttpError(404, 'not_found', 'No encontrado');
  }

  return async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    try {
      await route(req, res);
    } catch (error) {
      if (error instanceof HttpError) return send(res, error.status, { ok: false, error: error.code, message: error.message });
      // Sanitised: no stack traces, no payload echoes.
      return send(res, 500, { ok: false, error: 'internal', message: 'Error interno' });
    }
  };
}

function labelFor(amount: string, currency: string | null): string {
  if (!currency) return `$${amount}`;
  try {
    return formatMoneyLabel(parseMoney(amount, currency).amountMinor, currency);
  } catch {
    return `$${amount}`;
  }
}
