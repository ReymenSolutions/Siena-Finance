/**
 * Test stack for the browser e2e flows (apps/mobile/e2e): serves the web
 * export and the Siena server (relay + market with a fake provider) on one
 * origin, like nginx does in deploy/siena. Never used in production.
 *   node dist/e2e-stack.mjs <dist-web> <port> <pairing-code>
 */
import type { IncomingMessage, ServerResponse } from 'node:http';
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join } from 'node:path';
import type { MarketDataProvider } from '@siena/domain';
import { createRelay } from '../src/app';
import { RelayStore } from '../src/store';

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
const relay = createRelay({ store: new RelayStore(':memory:'), pairingCode, market, allowHttp: true });
const types: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.wasm': 'application/wasm', '.png': 'image/png', '.ico': 'image/x-icon', '.json': 'application/json', '.css': 'text/css' };

createServer((req, res) => void serve(req, res)).listen(Number(portArg), () => process.stdout.write(`e2e stack on :${portArg}\n`));

async function serve(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const pathname = new URL(req.url ?? '/', 'http://x').pathname;
  if (pathname.startsWith('/api/')) return relay(req, res);
  let path = join(root, decodeURIComponent(pathname));
  try {
    if ((await stat(path)).isDirectory()) path = join(path, 'index.html');
  } catch {
    path = join(root, 'index.html');
  }
  try {
    const body = await readFile(path);
    res.writeHead(200, { 'Content-Type': types[extname(path)] ?? 'application/octet-stream', 'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Embedder-Policy': 'require-corp', 'Cross-Origin-Resource-Policy': 'same-origin' });
    res.end(body);
  } catch {
    res.writeHead(404);
    res.end();
  }
}
