import { AdvancedScheduler } from './agent/advanced-scheduler';
import { MonitoringScheduler } from './agent/monitoring-scheduler';
import { sealSecret,openSecret } from './accounts';
import { randomUUID } from 'node:crypto';
import { dirname } from 'node:path';
import { createServer } from 'node:http';
import { emailField, parseSecretKey, passwordProblem } from './accounts';
import { createRelay } from './app';
import { parseSmtpUrl, smtpMailer } from './mailer';
import { ClaudeAi } from './ai';
import { monthKey } from './ai-quota';
import { setActiveLogs, stackSummary } from './logs';
import { marketFromEnv } from './market';
import { advancedFromEnv, researchFromEnv, portfolioFromEnv, thesisFromEnv, thesisBudgetFromEnv, scoutFromEnv, monitoringFromEnv, chatFromEnv } from './agent/research-config';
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

// `node relay.mjs create-user correo@dominio "Nombre" [--admin]`: creates an account; the password comes
// from stdin (never argv). The first account of a new server should be an administrator.
if (process.argv[2] === 'create-user') {
  const [, , , rawEmail = '', name = '', flag] = process.argv;
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) chunks.push(chunk as Buffer);
  const password = Buffer.concat(chunks).toString('utf8').replace(/\r?\n$/, '');
  const email = emailField.safeParse(rawEmail);
  const fail = (m: string) => {
    process.stderr.write(`${m}\n`);
    process.exit(1);
  };
  if (!email.success) fail('Correo inválido. Uso: node relay.mjs create-user correo@dominio "Nombre" [--admin]');
  if (!name.trim()) fail('Falta el nombre. Uso: node relay.mjs create-user correo@dominio "Nombre" [--admin]');
  const problem = passwordProblem(password, { email: email.data ?? null, name });
  if (problem) fail(problem);
  const users = new RelayStore(process.env.SIENA_RELAY_DB ?? '/data/relay.db');
  if (users.userByEmail(email.data!)) fail('Ya existe una cuenta con ese correo.');
  const id = randomUUID();
  const at = new Date().toISOString();
  users.insertUser({ id, email: email.data!, name: name.trim().slice(0, 60), passwordHash: await hashPassword(password), role: flag === '--admin' || users.userCount() === 0 ? 'ADMIN' : 'MEMBER', personalSpace: id, at });
  users.audit('USER_CREATED', at, { userId: id });
  users.close();
  process.stdout.write(`Cuenta creada: ${email.data}\n`);
  process.exit(0);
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
const adminLogin = process.env.SIENA_ADMIN_EMAIL?.trim().toLowerCase() || 'admin';
const publicOrigin = process.env.SIENA_PUBLIC_ORIGIN ?? '';
if (publicOrigin && !(production ? /^https:\/\/[^/\s]+$/ : /^https?:\/\/[^/\s]+$/).test(publicOrigin)) {
  console.error('SIENA_PUBLIC_ORIGIN debe ser https://tu-dominio (sin / al final).');
  process.exit(1);
}

// Legacy: pairing phones with a shared code (they belong to the first administrator). Optional now that
// phones sign in with an account; leave it empty to turn it off.
const pairingCode = process.env.SIENA_RELAY_PAIRING_CODE ?? '';
if (pairingCode && pairingCode.length < 20) {
  console.error('SIENA_RELAY_PAIRING_CODE debe tener al menos 20 caracteres (openssl rand -base64 24), o déjalo vacío para desactivarlo.');
  process.exit(1);
}
let secretKey: Buffer | null = null;
try {
  secretKey = parseSecretKey(process.env.SIENA_SECRET_KEY);
} catch (e) {
  console.error(e instanceof Error ? e.message : String(e));
  process.exit(1);
}
if (!secretKey && process.env.NODE_ENV === 'production' && process.env.SIENA_AGENT_ENABLED === '1') {
  console.error('Siena Agent requiere SIENA_SECRET_KEY en producción para cifrar evidencia e historial.');
  process.exit(1);
}
if (!secretKey) console.warn('SIENA_SECRET_KEY no está definido: la verificación en dos pasos queda desactivada.');
let sendMail;
if (process.env.SIENA_SMTP_URL) {
  try {
    sendMail = smtpMailer(parseSmtpUrl(process.env.SIENA_SMTP_URL, process.env.SIENA_MAIL_FROM ?? ''));
  } catch (e) {
    console.error(e instanceof Error ? e.message : String(e));
    process.exit(1);
  }
} else {
  console.warn('SIENA_SMTP_URL no está definido: sin correos; los administradores comparten los enlaces de invitación y de restablecimiento.');
}
// Card payments for Siena+ (Stripe). All four or none: a half configuration would charge nobody or grant nothing.
const stripeEnv = {
  secretKey: process.env.SIENA_STRIPE_SECRET_KEY?.trim() ?? '',
  webhookSecret: process.env.SIENA_STRIPE_WEBHOOK_SECRET?.trim() ?? '',
  monthly: process.env.SIENA_STRIPE_PRICE_MONTHLY?.trim() ?? '',
  annual: process.env.SIENA_STRIPE_PRICE_ANNUAL?.trim() ?? '',
};
let stripe;
if (Object.values(stripeEnv).some(Boolean)) {
  const problems = [
    !/^(sk|rk)_(live|test)_[A-Za-z0-9]+$/.test(stripeEnv.secretKey) && 'SIENA_STRIPE_SECRET_KEY (sk_live_… o sk_test_…)',
    !/^whsec_[A-Za-z0-9]+$/.test(stripeEnv.webhookSecret) && 'SIENA_STRIPE_WEBHOOK_SECRET (whsec_…)',
    !/^price_[A-Za-z0-9]+$/.test(stripeEnv.monthly) && 'SIENA_STRIPE_PRICE_MONTHLY (price_…)',
    !/^price_[A-Za-z0-9]+$/.test(stripeEnv.annual) && 'SIENA_STRIPE_PRICE_ANNUAL (price_…)',
  ].filter(Boolean);
  if (problems.length) {
    console.error(`Pagos con Stripe: falta o no tiene el formato esperado: ${problems.join(', ')}.`);
    process.exit(1);
  }
  stripe = { secretKey: stripeEnv.secretKey, webhookSecret: stripeEnv.webhookSecret, prices: { monthly: stripeEnv.monthly, annual: stripeEnv.annual } };
  process.stdout.write(`Pagos con Stripe activos (modo ${stripeEnv.secretKey.includes('_live_') ? 'REAL' : 'prueba'}).\n`);
}
// Siena+ paid once with Mercado Pago. Both or none.
const mpEnv = { accessToken: process.env.SIENA_MP_ACCESS_TOKEN?.trim() ?? '', webhookSecret: process.env.SIENA_MP_WEBHOOK_SECRET?.trim() ?? '' };
let mercadoPago;
if (mpEnv.accessToken || mpEnv.webhookSecret) {
  const problems = [
    !/^(APP_USR|TEST)-[A-Za-z0-9_-]+$/.test(mpEnv.accessToken) && 'SIENA_MP_ACCESS_TOKEN (APP_USR-… o TEST-…)',
    !/^[A-Za-z0-9_-]{16,}$/.test(mpEnv.webhookSecret) && 'SIENA_MP_WEBHOOK_SECRET (la clave secreta de los webhooks)',
  ].filter(Boolean);
  if (problems.length) {
    console.error(`Pagos con Mercado Pago: falta o no tiene el formato esperado: ${problems.join(', ')}.`);
    process.exit(1);
  }
  mercadoPago = { accessToken: mpEnv.accessToken, webhookSecret: mpEnv.webhookSecret };
  process.stdout.write(`Pagos con Mercado Pago activos (modo ${mpEnv.accessToken.startsWith('TEST-') ? 'prueba' : 'REAL'}).\n`);
}
// «Pago único de por vida»: the price (MXN, a whole number) you choose; not set, that option is not offered.
const lifetimeRaw = process.env.SIENA_PRICE_LIFETIME?.trim() ?? '';
let lifetimePrice: number | undefined;
if (lifetimeRaw) {
  const n = Number(lifetimeRaw);
  if (!Number.isInteger(n) || n < 1 || n > 100_000) {
    console.error('SIENA_PRICE_LIFETIME debe ser un número entero de pesos entre 1 y 100000 (por ejemplo 1499), o déjalo vacío.');
    process.exit(1);
  }
  lifetimePrice = n;
}
if (production && !publicOrigin) {
  console.error('SIENA_PUBLIC_ORIGIN es obligatorio en producción (los enlaces de los correos lo usan).');
  process.exit(1);
}
const store = new RelayStore(process.env.SIENA_RELAY_DB ?? '/data/relay.db');
if (store.userCount() === 0 && !webPasswordHash) {
  console.warn('Aún no hay cuentas. Crea la primera con: node relay.mjs create-user correo@dominio "Tu nombre" --admin');
}
const port = Number(process.env.PORT ?? 8787);

/** Expo push service. Only used when the phone registered a push token (development build or installed app). */
async function sendPush(message: { to: string; title: string; body: string; data: Record<string, string> }): Promise<void> {
  const response=await fetch('https://exp.host/--/api/v2/push/send', {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({ ...message, sound: 'default' }),
    signal: AbortSignal.timeout(5000),
  });
  if(!response.ok)throw new Error('Push unavailable');
  const body=await response.json() as {data?:{status?:string}};if(body.data?.status!=='ok')throw new Error('Push rejected');
}

const market = process.env.SIENA_MARKET_ENABLED === '0' ? undefined : marketFromEnv(process.env);
// Siena AI only when the server has an Anthropic API key (never on the phone).
const ai = process.env.ANTHROPIC_API_KEY ? new ClaudeAi(process.env.ANTHROPIC_API_KEY, process.env.SIENA_AI_MODEL || 'claude-sonnet-5-5', process.env.ANTHROPIC_WORKSPACE_ID || undefined) : undefined;
const aiTimeZone = process.env.SIENA_TIMEZONE || 'America/Mexico_City';
if (ai)
  ai.onUsage = (u) => {
    store.addAiTokens(monthKey(new Date(), aiTimeZone), u.model, u.input, u.output);
    // Technical trace only: model and tokens, never what was asked or answered.
    store.logs.record({ category: 'AI_AGENT', severity: 'INFO', event: 'ai.usage', message: `IA: ${u.model} ${u.input}+${u.output} tokens`, context: { model: u.model, inputTokens: u.input, outputTokens: u.output } });
  };
const research = researchFromEnv(process.env, store);
const advanced = advancedFromEnv(process.env,store);
const monitoring = monitoringFromEnv(process.env,store,research);
const scout = scoutFromEnv(process.env,store,research);
const thesis = thesisFromEnv(process.env, store, research);
const portfolio = portfolioFromEnv(process.env, store, research);
const handle = createRelay({
  chat: chatFromEnv(process.env,store,research),
  ...(advanced?{advanced}:{}),
  agentEnabled: process.env.SIENA_AGENT_ENABLED === '1',
  ...(research ? { research } : {}),
  ...(portfolio ? { portfolio } : {}),
  ...(scout ? {scout} : {}),
  ...(monitoring ? {monitoring} : {}),
  ...(thesis ? { thesis, thesisBudget:thesisBudgetFromEnv(process.env) } : {}),
  store,
  pairingCode,
  sendPush,
  ...(market ? { market } : {}),
  ...(ai ? { ai } : {}),
  ...(webPasswordHash ? { webPasswordHash, adminLogin } : {}),
  ...(sendMail ? { sendMail } : {}),
  dataDir: dirname(process.env.SIENA_RELAY_DB ?? '/data/relay.db'),
  ...(stripe ? { stripe } : {}),
  ...(mercadoPago ? { mercadoPago } : {}),
  ...(lifetimePrice ? { lifetimePrice } : {}),
  secretKey,
  breachCheck: process.env.SIENA_PASSWORD_BREACH_CHECK !== '0',
  // The month of the AI allowance (TZ of the server's people; the container runs in UTC).
  timeZone: process.env.SIENA_TIMEZONE || 'America/Mexico_City',
  ...(publicOrigin ? { publicOrigin } : {}),
  allowHttp,
});

const stopMonitoring=monitoring&&process.env.SIENA_AGENT_ENABLED==='1'?new MonitoringScheduler(store,{seal:plain=>secretKey?sealSecret(plain,secretKey):`p.${plain}`,open:body=>body.startsWith('p.')?body.slice(2):secretKey?openSecret(body,secretKey):(()=>{throw new Error('Missing server key');})()},monitoring,()=>new Date(),aiTimeZone,sendPush).start():()=>undefined;

setActiveLogs(store.logs);
store.logs.mirror = (line) => void process.stdout.write(`${line}\n`);
// Anything that escapes every other handler still leaves a trace (with its redacted cause) before the process decides.
process.on('uncaughtException', (error) => {
  store.logs.record({ category: 'APPLICATION', severity: 'FATAL', event: 'process.uncaught', message: error instanceof Error ? `${error.name}: ${error.message}` : String(error), context: { stack: stackSummary(error) } });
  process.exitCode = 1;
  setTimeout(() => process.exit(1), 200).unref();
});
process.on('unhandledRejection', (reason) => {
  store.logs.record({ category: 'APPLICATION', severity: 'ERROR', event: 'process.unhandled_rejection', message: reason instanceof Error ? `${reason.name}: ${reason.message}` : String(reason), context: { stack: stackSummary(reason) } });
});
// Log retention (docs/logging.md): every 6 hours, and shortly after starting. Idempotent and guarded by a lock.
const runLogMaintenance = () => {
  try {
    const result = store.logs.runMaintenance({ dryRun: false, trigger: 'SCHEDULED' });
    const removed = Object.values(result.deleted).reduce((a, b) => a + b, 0);
    store.logs.record({ category: 'AUTOMATION', severity: result.result === 'ERROR' ? 'ERROR' : 'INFO', event: 'logs.maintenance', message: `Limpieza de logs: ${result.result}, ${removed} eliminados${result.error ? ` (${result.error})` : ''}`, context: { deleted: result.deleted, held: result.held, runId: result.runId } });
  } catch (error) {
    store.logs.record({ category: 'AUTOMATION', severity: 'ERROR', event: 'logs.maintenance', message: `La limpieza de logs falló: ${error instanceof Error ? error.message : String(error)}` });
  }
};
const logTimer = setInterval(runLogMaintenance, 6 * 3_600_000);
logTimer.unref();
setTimeout(runLogMaintenance, 120_000).unref();
store.logs.record({ category: 'APPLICATION', severity: 'INFO', event: 'process.started', message: 'Siena relay iniciado' });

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

const stopAdvanced=advanced&&process.env.SIENA_AGENT_ENABLED==='1'?new AdvancedScheduler(store,{seal:plain=>secretKey?sealSecret(plain,secretKey):`p.${plain}`,open:body=>body.startsWith('p.')?body.slice(2):secretKey?openSecret(body,secretKey):(()=>{throw new Error('Missing server key');})()},advanced).start():()=>undefined;

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    clearInterval(logTimer);
    stopMonitoring();
    stopAdvanced();
    store.close();
    process.exit(0);
  });
}
