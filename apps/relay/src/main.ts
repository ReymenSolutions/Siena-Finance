import { createServer } from 'node:http';
import { createRelay } from './app';
import { ClaudeAi } from './ai';
import { marketFromEnv } from './market';
import { RelayStore } from './store';

const pairingCode = process.env.SIENA_RELAY_PAIRING_CODE ?? '';
if (pairingCode.length < 12) {
  console.error('SIENA_RELAY_PAIRING_CODE es obligatorio (mínimo 12 caracteres).');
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
const handle = createRelay({ store, pairingCode, sendPush, ...(market ? { market } : {}), ...(ai ? { ai } : {}), allowHttp: process.env.SIENA_RELAY_ALLOW_HTTP === '1' });

createServer((req, res) => {
  const started = Date.now();
  res.on('finish', () => {
    // Method, path without query and status only: never headers or bodies.
    const path = (req.url ?? '').split('?')[0];
    process.stdout.write(`${req.method} ${path} ${res.statusCode} ${Date.now() - started}ms\n`);
  });
  void handle(req, res);
}).listen(port, () => process.stdout.write(`Siena relay escuchando en :${port}\n`));

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    store.close();
    process.exit(0);
  });
}
