import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import type { AiEngine } from '../src/ai';
import { AiRefusal, ClaudeAi, estimateCostUsd, toParseResult, toReceiptResult, toStatementResult } from '../src/ai';
import { createRelay } from '../src/app';
import { RelayStore } from '../src/store';

const PAIRING = 'codigo-de-emparejamiento-123';
const closers: (() => void)[] = [];
afterEach(() => closers.splice(0).forEach((c) => c()));
const categories = [
  { id: 'cat-food', name: 'Comida', kind: 'EXPENSE' as const },
  { id: 'cat-salary', name: 'Salario', kind: 'INCOME' as const },
];

describe('AI output is validated before it leaves the server', () => {
  it('keeps valid entries, drops unknown categories and bad amounts, clamps confidence', () => {
    const r = toParseResult(
      {
        entries: [
          { kind: 'transaction', type: 'EXPENSE', operation: null, amount: '$1,250.50', currency: null, merchant: 'Oxxo', categoryId: 'cat-food', symbol: null, quantity: null, unitPrice: null, amountToInvest: null, occurredOn: '2026-09-14', note: null, confidence: 1.4, reasons: [], sourceText: 'oxxo 1250.50' },
          { kind: 'transaction', type: 'EXPENSE', operation: null, amount: '20', currency: null, merchant: null, categoryId: 'invented', symbol: null, quantity: null, unitPrice: null, amountToInvest: null, occurredOn: 'ayer', note: null, confidence: 0.9, reasons: [], sourceText: 'chicle 20' },
          { kind: 'transaction', type: 'EXPENSE', operation: null, amount: 'mucho', currency: null, merchant: null, categoryId: null, symbol: null, quantity: null, unitPrice: null, amountToInvest: null, occurredOn: '2026-09-15', note: null, confidence: 0.3, reasons: [], sourceText: 'algo carísimo' },
          { kind: 'investment', type: null, operation: 'BUY', amount: null, currency: 'USD', merchant: null, categoryId: null, symbol: 'meta', quantity: '1', unitPrice: '777.29', amountToInvest: null, occurredOn: '2026-09-15', note: null, confidence: 0.95, reasons: [], sourceText: 'compré 1 meta a 777.29' },
        ],
        unparsed: [],
      },
      { today: '2026-09-15', categories },
    );
    expect(r.entries).toHaveLength(3);
    expect(r.entries[0]).toMatchObject({ amount: '1250.50', categoryId: 'cat-food', confidence: 1, needsReview: false });
    expect(r.entries[1]).toMatchObject({ categoryId: null, occurredOn: '2026-09-15', needsReview: true });
    expect(r.entries[2]).toMatchObject({ kind: 'investment', symbol: 'META', quantity: '1' });
    expect(r.unparsed).toEqual(['algo carísimo']);
  });

  it('a receipt always needs review; non-receipts give no entry', () => {
    const base = { merchant: 'Soriana', total: '532.40', currency: 'MXN', date: '2026-09-14', categoryId: 'cat-food', items: [{ name: 'Leche', amount: '28.50' }], confidence: 0.9, reasons: [] };
    const r = toReceiptResult({ ...base, isReceipt: true }, { today: '2026-09-15', categories, baseCurrency: 'MXN' });
    expect(r.entry).toMatchObject({ amount: '532.40', merchant: 'Soriana', categoryId: 'cat-food', occurredOn: '2026-09-14', needsReview: true });
    expect(toReceiptResult({ ...base, isReceipt: false }, { today: '2026-09-15', categories, baseCurrency: 'MXN' }).entry).toBeNull();
    // A future date on the ticket falls back to today; an income category is not accepted.
    expect(toReceiptResult({ ...base, isReceipt: true, date: '2030-01-01', categoryId: 'cat-salary' }, { today: '2026-09-15', categories, baseCurrency: 'MXN' }).entry).toMatchObject({ occurredOn: '2026-09-15', categoryId: null });
  });
});

describe('statement rows read from a PDF', () => {
  it('keeps signed decimal amounts and ISO dates up to today; drops totals, zeros and future dates', () => {
    const r = toStatementResult(
      {
        isStatement: true,
        rows: [
          { date: '2026-09-01', description: '  COMPRA   OXXO ', amount: '-$1,234.50' },
          { date: '2026-09-02', description: 'SPEI RECIBIDO', amount: '16000' },
          { date: '02/09/2026', description: 'fecha mala', amount: '-10' },
          { date: '2026-09-03', description: 'cero', amount: '0.00' },
          { date: '2026-12-01', description: 'futuro', amount: '-5' },
          { date: '2026-09-04', description: 'sin monto', amount: 'mucho' },
        ],
      },
      { today: '2026-09-15' },
    );
    expect(r).toEqual({ isStatement: true, rows: [{ date: '2026-09-01', description: 'COMPRA OXXO', amount: '-1234.50' }, { date: '2026-09-02', description: 'SPEI RECIBIDO', amount: '16000' }] });
    expect(toStatementResult({ isStatement: false, rows: [{ date: '2026-09-01', description: 'x', amount: '1' }] }, { today: '2026-09-15' })).toEqual({ isStatement: false, rows: [] });
  });
});

describe('relay AI endpoints', () => {
  async function start(ai?: AiEngine) {
    const store = new RelayStore(':memory:');
    const handle = createRelay({ store, pairingCode: PAIRING, ...(ai ? { ai } : {}) });
    const server = createServer((req, res) => void handle(req, res));
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    closers.push(() => (server.close(), store.close()));
    const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const call = async (path: string, body: unknown, auth?: string) => {
      const res = await fetch(`${origin}${path}`, {
        method: 'POST',
        headers: { 'x-forwarded-proto': 'https', 'content-type': 'application/json', ...(auth ? { authorization: auth } : {}) },
        body: JSON.stringify(body),
      });
      return { status: res.status, body: (await res.json()) as Record<string, unknown> };
    };
    const res = await fetch(`${origin}/api/shortcuts/v1/devices`, { method: 'POST', headers: { 'x-forwarded-proto': 'https', 'x-siena-pairing-code': PAIRING, 'content-type': 'application/json' }, body: '{}' });
    const d = (await res.json()) as { deviceId: string; deviceSecret: string };
    return { call, device: `Device ${d.deviceId}.${d.deviceSecret}` };
  }
  const seen: unknown[] = [];
  const fake: AiEngine = {
    parse: async (req) => (seen.push(req), { entries: [], unparsed: [req.text] }),
    receipt: async () => ({ entry: null, items: [] }),
    ask: async (req) => (seen.push(req), { answer: `Recibí ${req.history.length} mensajes previos` }),
    statement: async () => ({ isStatement: true, rows: [] }),
  };
  const parseBody = { text: 'café 45', today: '2026-09-15', baseCurrency: 'MXN', categories, assets: [] };

  it('paired phones only; validates input; strips a leading assistant turn', async () => {
    const { call, device } = await start(fake);
    expect((await call('/api/ai/v1/parse', parseBody)).status).toBe(401);
    expect((await call('/api/ai/v1/parse', parseBody, device)).body).toEqual({ entries: [], unparsed: ['café 45'] });
    expect((await call('/api/ai/v1/parse', { ...parseBody, text: 'x'.repeat(1001) }, device)).status).toBe(400);
    expect((await call('/api/ai/v1/receipt', { imageBase64: 'not base64!!', mediaType: 'image/gif', today: '2026-09-15', baseCurrency: 'MXN', categories }, device)).status).toBe(400);
    // The declared type must match the real bytes (an HTML/script file renamed as JPEG is refused).
    const fakeJpeg = Buffer.from('<html><script>alert(1)</script>' + 'x'.repeat(200)).toString('base64');
    expect((await call('/api/ai/v1/receipt', { imageBase64: fakeJpeg, mediaType: 'image/jpeg', today: '2026-09-15', baseCurrency: 'MXN', categories }, device)).status).toBe(400);
    const realJpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(200, 1)]).toString('base64');
    expect((await call('/api/ai/v1/receipt', { imageBase64: realJpeg, mediaType: 'image/jpeg', today: '2026-09-15', baseCurrency: 'MXN', categories }, device)).status).toBe(200);
    const ask = await call('/api/ai/v1/ask', { question: '¿Cuánto gasté?', context: { mes: 'sep' }, history: [{ role: 'assistant', content: 'Hola' }, { role: 'user', content: 'hola' }, { role: 'assistant', content: 'dime' }] }, device);
    expect(ask.body).toEqual({ answer: 'Recibí 2 mensajes previos' });
    // A statement must really be a PDF.
    const statement = { pdfBase64: Buffer.from('%PDF-1.7\n'.padEnd(200, ' ')).toString('base64'), today: '2026-09-15', accountKind: 'CREDIT_CARD', currency: 'MXN' };
    expect((await call('/api/ai/v1/statement', statement, device)).status).toBe(200);
    expect((await call('/api/ai/v1/statement', { ...statement, pdfBase64: fakeJpeg }, device)).status).toBe(400);
    expect((await call('/api/ai/v1/nope', {}, device)).status).toBe(404);
  });

  it('503 without an engine; 422 on refusal; 502 without leaking details', async () => {
    const none = await start();
    expect((await none.call('/api/ai/v1/parse', parseBody, none.device)).status).toBe(503);
    const refusing = await start({ ...fake, parse: async () => { throw new AiRefusal('No puedo ayudar con esa solicitud.'); } });
    expect((await refusing.call('/api/ai/v1/parse', parseBody, refusing.device)).status).toBe(422);
    const broken = await start({ ...fake, parse: async () => { throw new Error('sk-ant-secret upstream'); } });
    const r = await broken.call('/api/ai/v1/parse', parseBody, broken.device);
    expect(r.status).toBe(502);
    expect(JSON.stringify(r.body)).not.toContain('sk-ant');
  });

  it('rate limits per device', async () => {
    const { call, device } = await start(fake);
    const statuses: number[] = [];
    for (let i = 0; i < 11; i++) statuses.push((await call('/api/ai/v1/parse', parseBody, device)).status);
    expect(statuses.slice(0, 10).every((s) => s === 200)).toBe(true);
    expect(statuses[10]).toBe(429);
  });
});

describe('AI-004: el uso se registra con el modelo que respondió', () => {
  const answer = (model: unknown) => ({
    model,
    usage: { input_tokens: 100, output_tokens: 20 },
    stop_reason: 'end_turn',
    parsed_output: { ok: true },
  });
  async function run(model: unknown) {
    const ai = new ClaudeAi('sk-test-no-network', 'configured-model');
    const seen: { model: string; requestedModel: string; input: number; output: number }[] = [];
    ai.onUsage = (u) => seen.push(u);
    (ai as unknown as { client: unknown }).client = { beta: { messages: { parse: async () => answer(model) } } };
    await (ai as unknown as { structured: (s: z.ZodType, sys: string, content: string, effort: 'low') => Promise<unknown> }).structured(z.object({ ok: z.boolean() }), 'system', 'texto', 'low');
    return seen;
  }
  it('modelo distinto (fallback): registra el que respondió y conserva el pedido', async () => {
    expect(await run('actual-fallback-model')).toEqual([{ model: 'actual-fallback-model', requestedModel: 'configured-model', input: 100, output: 20 }]);
  });
  it('mismo modelo: sin cambios; sin modelo en la respuesta: el configurado', async () => {
    expect((await run('configured-model'))[0]).toMatchObject({ model: 'configured-model' });
    expect((await run(undefined))[0]).toMatchObject({ model: 'configured-model' });
  });
  it('una tarifa desconocida no se inventa', () => {
    expect(estimateCostUsd('actual-fallback-model', 100, 20)).toBeNull();
    expect(estimateCostUsd('claude-sonnet-5-5', 1_000_000, 0)).toBe(2);
  });
});
