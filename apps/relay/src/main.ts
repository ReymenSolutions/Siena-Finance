import { createServer } from 'node:http';
import { createRelay } from './app';
import { ClaudeAi } from './ai';
import { marketFromEnv } from './market';
import { RelayStore } from './store';
import { hashPassword, isPasswordHash } from './web-auth';

// `node relay.mjs hash-password`: reads the password from stdin (never from argv, so it
// stays out of shell history and `ps`) and prints its scrypt hash for SIENA_WEB_PASSWORD_HASH.
if (process.argv[2] === 'hash-password') {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) chunks.push(chunk as Buffer);
  const password = Buffer.concat(chunks).toString('utf8').replace(/\r?\n$/, '');
  try {
    process.stdout.write(`${await hashPassword(password)}\n`);
    process.exit(0);
  } catch (e) {
    process.stderr.write(`${e instanceof Error ? e.message : String(e)}\n`);
    process.exit(1);
  }
}

const production = process.env.NODE_ENV === 'production';
const allowHttp = process.env.SIENA_RELAY_ALLOW_HTTP === '1';
if (production && allowHttp) {
  console.error('SIENA_RELAY_ALLOW_HTTP no se permite en producción: el relay solo acepta HTTPS.');
  process.exit(1);
}
const webPasswordHash = process.env.SIENA_WEB_PASSWORD_HASH ?? '';
if (webPasswordHash && !isPasswordHash(webPasswordHash)) {
  console.error('SIENA_WEB_PASSWORD_HASH no tiene el formato esperado. Genéralo con: node relay.mjs hash-password');
  process.exit(1);
}
if (!webPasswordHash) console.warn('SIENA_WEB_PASSWORD_HASH no está definido: el inicio de sesión web queda desactivado.');
const publicOrigin = process.env.SIENA_PUBLIC_ORIGIN ?? '';
if (publicOrigin && !(production ? /^https:\/\/[^/\s]+$/ : /^https?:\/\/[^/\s]+$/).test(publicOrigin)) {
  console.error('SIENA_PUBLIC_ORIGIN debe ser https://tu-dominio (sin / al final).');
  process.exit(1);
}

const pairingCode = process.env.SIENA_RELAY_PAIRING_CODE ?? '';
if (pairingCode.length < 20) {
  console.error('SIENA_RELAY_PAIRING_CODE es obligatorio (mínimo 20 caracteres; genera uno con: openssl rand -base64 24).');
  process.exit(1);
}
const store = new RelayStore(process.env.SIENA_RELAY_DB ?? '/data/relay.db');
const port = Number(process.env.PORT ?? 8787);

/** Expo push service. Only used when the phone registered a push token (development build or installed app). */
async function sendPush(message: { to: string; title: string; body: string; data: Record<string, string> }): Promise<void> {
  await fetch('https://exp.host/--/api/v2/push/send', {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({ ...message, sound: 'default' }),
    signal: AbortSignal.timeout(5000),
  });
}

const market = process.env.SIENA_MARKET_ENABLED === '0' ? undefined : marketFromEnv(process.env);
// Siena AI only when the server has an Anthropic API key (never on the phone).
const ai = process.env.ANTHROPIC_API_KEY ? new ClaudeAi(process.env.ANTHROPIC_API_KEY, process.env.SIENA_AI_MODEL || 'claude-opus-5') : undefined;
const handle = createRelay({
  store,
  pairingCode,
  sendPush,
  ...(market ? { market } : {}),
  ...(ai ? { ai } : {}),
  ...(webPasswordHash ? { webPasswordHash } : {}),
  ...(publicOrigin ? { publicOrigin } : {}),
  allowHttp,
});

const server = createServer((req, res) => {
  const started = Date.now();
  res.on('finish', () => {
    // Method, path without query and status only: never headers or bodies.
    const path = (req.url ?? '').split('?')[0];
    process.stdout.write(`${req.method} ${path} ${res.statusCode} ${Date.now() - started}ms\n`);
  });
  void handle(req, res);
});
// No request may hold a connection indefinitely (uploads of up to 25 MB still fit comfortably).
server.requestTimeout = 120_000;
server.headersTimeout = 15_000;
server.keepAliveTimeout = 5_000;
server.listen(port, () => process.stdout.write(`Siena relay escuchando en :${port}\n`));

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    store.close();
    process.exit(0);
  });
}
