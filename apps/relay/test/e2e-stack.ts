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
import { createHmac, randomBytes } from 'node:crypto';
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
  // A deterministic series per range so the chart screens can be checked in the browser.
  async getChart(symbol, range) {
    const info = PRICES[symbol];
    if (!info) return null;
    const count = { '1D': 78, '1W': 100, '1M': 120, '3M': 90, '1Y': 250, '5Y': 260 }[range];
    const step = { '1D': 300, '1W': 900, '1M': 3600, '3M': 86_400, '1Y': 86_400, '5Y': 604_800 }[range];
    const price = Number(info.price);
    const end = Math.floor(Date.now() / 1000);
    const points = Array.from({ length: count }, (_, i) => ({ t: end - (count - 1 - i) * step, c: Number((price * (0.9 + 0.1 * (i / count) + 0.03 * Math.sin(i / 6))).toFixed(2)) }));
    return { symbol, currency: info.currency, range, points, price, previousClose: price * 0.99, stats: { open: price * 0.995, dayHigh: price * 1.01, dayLow: price * 0.98, previousClose: price * 0.99, yearHigh: price * 1.3, yearLow: price * 0.6, volume: 12_345_678, exchange: 'NASDAQ', name: info.name }, asOf: new Date().toISOString(), source: 'e2e' };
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
  modelId: 'e2e-model',
  async ping() {},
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
// SIENA_E2E_STRIPE=1 (with accounts): a pretend Stripe. Its «checkout page» pays with one button and
// then sends the server a correctly signed webhook, exactly what Stripe's servers do; «portal» cancels.
const stripeOn = !!process.env.SIENA_E2E_STRIPE && !!adminPassword;
const E2E_WHSEC = 'whsec_pruebaE2E';
const pendingCheckouts = new Map<string, { userId: string; interval: string; successUrl: string; once?: boolean; amountCents?: number }>();
const fakeSubscriptions = new Map<string, Record<string, unknown>>();
let stripeOnceCount = 0;
const subscriptionsByCustomer = new Map<string, string>();
const fakeStripe = {
  async checkout(p: { price: string; userId: string; successUrl: string }) {
    const token = randomBytes(8).toString('hex');
    pendingCheckouts.set(token, { userId: p.userId, interval: p.price === 'price_anual' ? 'annual' : 'monthly', successUrl: p.successUrl });
    return { url: `${origin}/__e2e/stripe/checkout?s=${token}` };
  },
  async checkoutOnce(p: { term: string; amountCents: number; userId: string; successUrl: string }) {
    const token = randomBytes(8).toString('hex');
    pendingCheckouts.set(token, { userId: p.userId, interval: p.term, successUrl: p.successUrl, once: true, amountCents: p.amountCents });
    return { url: `${origin}/__e2e/stripe/checkout?s=${token}` };
  },
  async portal(p: { customerId: string }) {
    return { url: `${origin}/__e2e/stripe/portal?c=${p.customerId}` };
  },
  async subscription(id: string) {
    return fakeSubscriptions.get(id);
  },
  async price(id: string) {
    return id === 'price_anual' ? { unit_amount: 39900, currency: 'mxn', recurring: { interval: 'year' } } : { unit_amount: 4900, currency: 'mxn', recurring: { interval: 'month' } };
  },
};
// SIENA_E2E_MP=1 (with accounts): a pretend Mercado Pago. Its page pays by card (approved) or OXXO (pending);
// «approve» is the OXXO slip being paid later. Each change is sent to the server as a signed notification.
const mpOn = !!process.env.SIENA_E2E_MP && !!adminPassword;
const E2E_MP_SECRET = 'secreto-mp-e2e-1234567890';
const mpCheckouts = new Map<string, { reference: string; amount: number; successUrl: string; pendingUrl: string }>();
const mpPayments = new Map<string, Record<string, unknown>>();
const fakeMp = {
  async preference(p: { reference: string; amount: number; successUrl: string; pendingUrl: string }) {
    const token = randomBytes(8).toString('hex');
    mpCheckouts.set(token, { reference: p.reference, amount: p.amount, successUrl: p.successUrl, pendingUrl: p.pendingUrl });
    return { url: `${origin}/__e2e/mp/checkout?s=${token}` };
  },
  async payment(id: string) {
    return mpPayments.get(id);
  },
};
async function sendMpNotice(paymentId: string): Promise<void> {
  const ts = String(Date.now());
  const requestId = randomBytes(6).toString('hex');
  const signature = `ts=${ts},v1=${createHmac('sha256', E2E_MP_SECRET).update(`id:${paymentId};request-id:${requestId};ts:${ts};`).digest('hex')}`;
  const res = await fetch(`http://127.0.0.1:${portArg}/api/auth/v1/billing/mercadopago/webhook?data.id=${paymentId}&type=payment&source_news=webhooks`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-signature': signature, 'x-request-id': requestId, 'x-forwarded-proto': 'https' },
    body: JSON.stringify({ action: 'payment.updated', type: 'payment', data: { id: paymentId } }),
  });
  if (!res.ok) throw new Error(`el webhook de Mercado Pago respondió ${res.status}`);
}
async function sendStripeEvent(type: string, object: unknown): Promise<void> {
  const raw = JSON.stringify({ id: `evt_${randomBytes(6).toString('hex')}`, type, created: Math.floor(Date.now() / 1000), data: { object } });
  const t = Math.floor(Date.now() / 1000);
  const signature = `t=${t},v1=${createHmac('sha256', E2E_WHSEC).update(`${t}.${raw}`).digest('hex')}`;
  const res = await fetch(`http://127.0.0.1:${portArg}/api/auth/v1/billing/webhook`, { method: 'POST', headers: { 'content-type': 'application/json', 'stripe-signature': signature, 'x-forwarded-proto': 'https' }, body: raw });
  if (!res.ok) throw new Error(`el webhook respondió ${res.status}`);
}
const relay = createRelay({
  // SIENA_E2E_DB: keep the server's data in a file (a test that swaps app versions keeps its users).
  store: new RelayStore(process.env.SIENA_E2E_DB ?? ':memory:'),
  pairingCode,
  market,
  ai,
  allowHttp: true,
  dataDir: tmpdir(),
  ...(adminPassword
    ? { webPasswordHash: await hashPassword(adminPassword), adminLogin: 'admin@siena.test', publicOrigin: origin, secretKey: process.env.SIENA_E2E_SECRET ? Buffer.from(process.env.SIENA_E2E_SECRET, 'base64') : randomBytes(32), sendMail: async (m: Mail) => void mails.push(m), ...(stripeOn ? { stripe: { secretKey: 'sk_test_e2e', webhookSecret: E2E_WHSEC, prices: { monthly: 'price_mensual', annual: 'price_anual' } }, stripeClient: fakeStripe } : {}), ...(mpOn ? { mercadoPago: { accessToken: 'TEST-e2e-token', webhookSecret: E2E_MP_SECRET }, mpClient: fakeMp } : {}), ...(process.env.SIENA_E2E_LIFETIME ? { lifetimePrice: Number(process.env.SIENA_E2E_LIFETIME) } : {}) }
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
    if (mpOn && pathname === '/__e2e/mp/checkout') {
      const token = new URL(req.url ?? '/', 'http://x').searchParams.get('s') ?? '';
      const c = mpCheckouts.get(token);
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end(`<!doctype html><meta charset="utf-8"><title>Mercado Pago (simulado)</title><body style="font-family:sans-serif;padding:32px"><h1>Mercado Pago Checkout Pro (simulado)</h1><p>Siena+ · $${c?.amount ?? 0} MXN</p><a href="/__e2e/mp/pay?s=${token}&r=approved"><button style="font-size:20px;padding:12px 24px">Pagar con tarjeta</button></a> <a href="/__e2e/mp/pay?s=${token}&r=pending"><button style="font-size:20px;padding:12px 24px">Pagar en OXXO</button></a></body>`);
      return;
    }
    if (mpOn && pathname === '/__e2e/mp/pay') {
      const q = new URL(req.url ?? '/', 'http://x').searchParams;
      const c = mpCheckouts.get(q.get('s') ?? '');
      if (!c) { res.writeHead(404).end('sin pago pendiente'); return; }
      const id = String(9000 + mpPayments.size + 1);
      const approved = q.get('r') === 'approved';
      mpPayments.set(id, { id: Number(id), status: approved ? 'approved' : 'pending', external_reference: c.reference, transaction_amount: c.amount, currency_id: 'MXN' });
      await sendMpNotice(id);
      res.writeHead(302, { location: (approved ? c.successUrl : c.pendingUrl).replace(/^https?:\/\/[^/]+/, '') }).end();
      return;
    }
    if (mpOn && pathname === '/__e2e/mp/payments') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify([...mpPayments.values()]));
      return;
    }
    if (mpOn && pathname === '/__e2e/mp/approve') {
      const id = new URL(req.url ?? '/', 'http://x').searchParams.get('p') ?? '';
      const payment = mpPayments.get(id);
      if (payment) { payment.status = 'approved'; await sendMpNotice(id); }
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ ok: !!payment }));
      return;
    }
    if (stripeOn && pathname === '/__e2e/stripe/checkout') {
      const token = new URL(req.url ?? '/', 'http://x').searchParams.get('s') ?? '';
      const c = pendingCheckouts.get(token);
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end(`<!doctype html><meta charset="utf-8"><title>Stripe (simulado)</title><body style="font-family:sans-serif;padding:32px"><h1>Stripe Checkout (simulado)</h1><p>${c?.once ? 'Pago único' : 'Suscripción'} · Siena+ ${c?.interval === 'lifetime' ? 'de por vida' : c?.interval === 'annual' ? 'anual' : 'mensual'} · $${((c?.amountCents ?? (c?.interval === 'annual' ? 39900 : 4900)) / 100).toFixed(2)} MXN</p><p>Tarjeta de prueba 4242 4242 4242 4242</p><a href="/__e2e/stripe/pay?s=${token}"><button style="font-size:20px;padding:12px 24px">Pagar</button></a> <a href="/siena-plus?pago=cancelado">Volver</a></body>`);
      return;
    }
    if (stripeOn && pathname === '/__e2e/stripe/pay') {
      const c = pendingCheckouts.get(new URL(req.url ?? '/', 'http://x').searchParams.get('s') ?? '');
      if (!c) { res.writeHead(404).end('sin pago pendiente'); return; }
      const n = fakeSubscriptions.size + stripeOnceCount++ + 1;
      const customer = `cus_e2e_${c.userId.slice(0, 8)}`;
      if (c.once) {
        // A single payment: one paid Checkout Session.
        await sendStripeEvent('checkout.session.completed', {
          id: `cs_e2e_${n}`, mode: 'payment', payment_status: 'paid', customer, client_reference_id: c.userId,
          metadata: { user_id: c.userId, term: c.interval }, amount_total: c.amountCents, currency: 'mxn', payment_intent: `pi_e2e_${n}`,
        });
      } else {
        const subId = `sub_e2e_${n}`;
        const days = c.interval === 'annual' ? 365 : 30;
        const sub = { id: subId, status: 'active', customer, metadata: { user_id: c.userId }, current_period_end: Math.floor(Date.now() / 1000) + days * 86400, items: { data: [{ price: { recurring: { interval: c.interval === 'annual' ? 'year' : 'month' } } }] } };
        fakeSubscriptions.set(subId, sub);
        subscriptionsByCustomer.set(customer, subId);
        await sendStripeEvent('checkout.session.completed', { mode: 'subscription', customer, subscription: subId, client_reference_id: c.userId });
        await sendStripeEvent('invoice.paid', { id: `in_e2e_${n}`, amount_paid: c.interval === 'annual' ? 39900 : 4900, currency: 'mxn', subscription: subId, payment_intent: `pi_e2e_${n}` });
      }
      res.writeHead(302, { location: c.successUrl.replace(/^https?:\/\/[^/]+/, '') }).end();
      return;
    }
    if (stripeOn && pathname === '/__e2e/stripe/portal') {
      const customer = new URL(req.url ?? '/', 'http://x').searchParams.get('c') ?? '';
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end(`<!doctype html><meta charset="utf-8"><title>Portal de Stripe (simulado)</title><body style="font-family:sans-serif;padding:32px"><h1>Portal de facturación (simulado)</h1><a href="/__e2e/stripe/cancel?c=${customer}"><button style="font-size:20px;padding:12px 24px">Cancelar suscripción</button></a></body>`);
      return;
    }
    if (stripeOn && pathname === '/__e2e/stripe/cancel') {
      const customer = new URL(req.url ?? '/', 'http://x').searchParams.get('c') ?? '';
      const sub = fakeSubscriptions.get(subscriptionsByCustomer.get(customer) ?? '');
      if (sub) await sendStripeEvent('customer.subscription.deleted', { ...sub, status: 'canceled' });
      res.writeHead(302, { location: '/siena-plus' }).end();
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
