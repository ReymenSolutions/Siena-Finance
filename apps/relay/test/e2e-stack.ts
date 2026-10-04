/**
 * Test stack for the browser e2e flows (apps/mobile/e2e): serves the web
 * export and the Siena server (relay + market with a fake provider) on one
 * origin, like nginx does in deploy/siena. Never used in production.
 *   node dist/e2e-stack.mjs <dist-web> <port> <pairing-code>
 */
import type { IncomingMessage, ServerResponse } from 'node:http';
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { readFile, stat } from 'node:fs/promises';
import { extname, join } from 'node:path';
import type { MarketDataProvider } from '@siena/domain';
import type { AiEngine } from '../src/ai';
import { randomBytes } from 'node:crypto';
import { createRelay } from '../src/app';
import { MAIL_LOGO_PNG_BASE64 } from '../src/mail-logo';
import { MAIL_LOGO_CID } from '../src/mail-template';
import type { Mail } from '../src/mailer';
import { RelayStore } from '../src/store';
import { hashPassword } from '../src/web-auth';

const [root = 'dist-web', portArg = '8090', pairingCode = 'codigo-de-prueba-e2e'] = process.argv.slice(2);
const PRICES: Record<string, { price: string; name: string; currency: string }> = {
  META: { price: '777.29', name: 'Meta Platforms Inc', currency: 'USD' },
  MSFT: { price: '516.10', name: 'Microsoft Corporation', currency: 'USD' },
  NBIS: { price: '101.50', name: 'Nebius Group NV', currency: 'USD' },
};
const market: MarketDataProvider = {
  async getQuotes(symbols) {
    return symbols.filter((s) => PRICES[s]).map((s) => ({ symbol: s, price: PRICES[s]!.price, currency: PRICES[s]!.currency, asOf: new Date().toISOString(), name: PRICES[s]!.name, changePercent: 1.25, source: 'e2e' }));
  },
  async searchSymbol(q) {
    const t = q.toLowerCase();
    return Object.entries(PRICES)
      .filter(([s, v]) => s.toLowerCase().startsWith(t) || v.name.toLowerCase().includes(t))
      .map(([symbol, v]) => ({ symbol, name: v.name, type: 'Common Stock', exchange: 'NASDAQ', currency: v.currency }));
  },
  async getExchangeRates(base, currencies) {
    const today = new Date().toISOString().slice(0, 10) as never;
    return currencies.map((c) => ({ currency: c, base, rate: c === 'USD' ? '18.4213' : '20.1', asOf: today, source: 'e2e' }));
  },
};
// Fake Siena AI: deterministic answers so the browser flows can check the whole path.
const ai: AiEngine = {
  async parse(req) {
    const food = req.categories.find((c) => c.kind === 'EXPENSE' && /comida|súper|super/i.test(c.name));
    const amount = /(\d[\d,]*(?:\.\d+)?)/.exec(req.text)?.[1]?.replace(/,/g, '') ?? '0';
    return {
      entries: [{ kind: 'transaction', type: 'EXPENSE', amount, currency: null, merchant: 'Súper', categoryId: food?.id ?? null, occurredOn: req.today, note: null, confidence: 0.9, needsReview: !food, reasons: [], sourceText: req.text }],
      unparsed: [],
    };
  },
  async receipt(req) {
    const food = req.categories.find((c) => c.kind === 'EXPENSE' && /comida/i.test(c.name));
    return {
      entry: { kind: 'transaction', type: 'EXPENSE', amount: '532.40', currency: null, merchant: 'Soriana', categoryId: food?.id ?? null, occurredOn: req.today, note: '2 artículos', confidence: 0.9, needsReview: true, reasons: [], sourceText: 'Recibo escaneado' },
      items: [{ name: 'Leche', amount: '28.50' }, { name: 'Pan', amount: '503.90' }],
    };
  },
  async ask(req) {
    const month = (req.context as { mesActual?: { gastos?: string } }).mesActual;
    return { answer: `Este mes llevas $${month?.gastos ?? '0'} en gastos.` };
  },
  async statement(req) {
    // A card statement: two purchases and a payment.
    const day = (d: number) => `${req.today.slice(0, 8)}${String(d).padStart(2, '0')}`;
    return {
      isStatement: true,
      rows: [
        { date: day(1), description: 'AMAZON MX', amount: '-1299.00' },
        { date: day(1), description: 'STARBUCKS REFORMA', amount: '-95.00' },
        { date: day(1), description: 'PAGO RECIBIDO GRACIAS', amount: '5000.00' },
      ],
    };
  },
};
// SIENA_E2E_ADMIN_PASSWORD: accounts mode, like production: login page, session check before the app
// (nginx auth_request) and an admin «admin@siena.test». Emails are kept in memory at /__e2e/mails.
const adminPassword = process.env.SIENA_E2E_ADMIN_PASSWORD;
const mails: Mail[] = [];
const origin = `http://localhost:${portArg}`;
const relay = createRelay({
  // SIENA_E2E_DB: keep the server's data in a file (a test that swaps app versions keeps its users).
  store: new RelayStore(process.env.SIENA_E2E_DB ?? ':memory:'),
  pairingCode,
  market,
  ai,
  allowHttp: true,
  dataDir: tmpdir(),
  ...(adminPassword
    ? { webPasswordHash: await hashPassword(adminPassword), adminLogin: 'admin@siena.test', publicOrigin: origin, secretKey: process.env.SIENA_E2E_SECRET ? Buffer.from(process.env.SIENA_E2E_SECRET, 'base64') : randomBytes(32), sendMail: async (m: Mail) => void mails.push(m) }
    : {}),
});
const loginRoot = process.env.SIENA_LOGIN_ROOT ?? '../../deploy/siena/login';
// Plain HTTP here, so the HTTPS upgrade directive is dropped.
const CSP = (() => {
  try {
    const conf = readFileSync(process.env.SIENA_SECURITY_HEADERS ?? '../../deploy/siena/security-headers.conf', 'utf8');
    return /Content-Security-Policy "([^"]+)"/.exec(conf)?.[1]?.replace(/;\s*upgrade-insecure-requests/, '') ?? null;
  } catch {
    return null;
  }
})();
if (!CSP) process.stderr.write('e2e stack: sin CSP (no se encontró deploy/siena/security-headers.conf)\n');

const types: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.wasm': 'application/wasm', '.png': 'image/png', '.ico': 'image/x-icon', '.json': 'application/json', '.css': 'text/css' };

createServer((req, res) => void serve(req, res)).listen(Number(portArg), () => process.stdout.write(`e2e stack on :${portArg}\n`));

async function serve(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const pathname = new URL(req.url ?? '/', 'http://x').pathname;
  if (pathname.startsWith('/api/')) return relay(req, res);
  let base = root;
  let rel = decodeURIComponent(pathname);
  if (adminPassword) {
    if (pathname === '/__e2e/mails') {
      res.writeHead(200, { 'content-type': 'application/json' });
      // A browser cannot follow cid: (the mailer attaches the logo); show it inline instead.
      res.end(JSON.stringify(mails).replaceAll(`cid:${MAIL_LOGO_CID}`, `data:image/png;base64,${MAIL_LOGO_PNG_BASE64}`));
      return;
    }
    if (pathname.startsWith('/login/')) {
      base = loginRoot;
      rel = rel.slice('/login'.length) || '/';
    } else if (!/^\/(_expo|assets|icons)\/|^\/(manifest\.webmanifest|sw\.js|favicon\.ico)$/.test(pathname)) {
      // What nginx's auth_request does: no valid session, no app.
      const check = await fetch(`http://127.0.0.1:${portArg}/api/auth/v1/check`, { headers: { cookie: String(req.headers.cookie ?? '') } });
      if (check.status !== 204) {
        res.writeHead(302, { location: '/login/' });
        res.end();
        return;
      }
    }
  }
  let path = join(base, rel);
  try {
    if ((await stat(path)).isDirectory()) path = join(path, 'index.html');
  } catch {
    path = join(base, 'index.html');
  }
  try {
    const body = await readFile(path);
    res.writeHead(200, {
      'Content-Type': types[extname(path)] ?? 'application/octet-stream',
      'Cross-Origin-Opener-Policy': 'same-origin',
      'Cross-Origin-Embedder-Policy': 'require-corp',
      // The icon is also shown inside Siena's emails (another origin), like nginx does for /icons/.
      'Cross-Origin-Resource-Policy': pathname.startsWith('/icons/') ? 'cross-origin' : 'same-origin',
      // The production CSP (deploy/siena/security-headers.conf), so e2e flows fail on any violation.
      ...(CSP ? { 'Content-Security-Policy': CSP } : {}),
    });
    res.end(body);
  } catch {
    res.writeHead(404);
    res.end();
  }
}
