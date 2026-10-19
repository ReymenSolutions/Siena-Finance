import { describe, expect, it } from 'vitest';
import { createTestEnv } from '../src/testing';
import { currentPrice, formatFixed8, valuePosition } from '../src';

/** Auditoría FIN-006: un split por sí solo no cambia el valor económico de la posición. */
async function setup() {
  const env = await createTestEnv();
  const ib = await env.services.accounts.createAccount(env.ctx, { name: 'IB', type: 'BROKERAGE', currency: 'USD', openingBalance: '100000' });
  const value = async (symbol = 'ABC') => {
    const s = await env.services.finance.snapshot(env.ctx);
    const p = [...s.positions.values()].find((x) => s.assets.find((a) => a.id === x.assetId)?.symbol === symbol)!;
    return { p, v: valuePosition(p, currentPrice(p, s.snapshots)) };
  };
  return { env, ib, value };
}

describe('FIN-006: precios anteriores a un split', () => {
  it('stock split 2:1 con precio manual anterior: el valor sigue en 100 y la ganancia en 0', async () => {
    const { env, ib, value } = await setup();
    await env.services.investments.recordBuy(env.ctx, { accountId: ib.id, symbol: 'ABC', quantity: '1', unitPrice: '100', occurredOn: '2026-01-01' });
    await env.services.investments.setPrice(env.ctx, 'ABC', '100', '2026-01-02T15:00:00.000Z');
    await env.services.investments.recordSplit(env.ctx, { accountId: ib.id, symbol: 'ABC', numerator: 2, denominator: 1, occurredOn: '2026-01-03' });
    const { p, v } = await value();
    expect(formatFixed8(p.quantity)).toBe('2');
    expect(v.marketValueMinor).toBe(10000n);
    expect(v.unrealizedGainMinor).toBe(0n);
    // El precio mostrado está en la base actual y conserva su fecha y su origen.
    expect(formatFixed8(v.price!.unitPrice)).toBe('50');
    expect(v.price).toMatchObject({ source: 'MANUAL', asOf: '2026-01-02T15:00:00.000Z' });
  });

  it('reverse split 1:10 con precio anterior', async () => {
    const { env, ib, value } = await setup();
    await env.services.investments.recordBuy(env.ctx, { accountId: ib.id, symbol: 'ABC', quantity: '10', unitPrice: '5', occurredOn: '2026-01-01' });
    await env.services.investments.setPrice(env.ctx, 'ABC', '5', '2026-01-02T15:00:00.000Z');
    await env.services.investments.recordSplit(env.ctx, { accountId: ib.id, symbol: 'ABC', numerator: 1, denominator: 10, occurredOn: '2026-01-03' });
    const { p, v } = await value();
    expect(formatFixed8(p.quantity)).toBe('1');
    expect(v.marketValueMinor).toBe(5000n);
    expect(v.unrealizedGainMinor).toBe(0n);
  });

  it('un precio posterior al split no se ajusta; varios splits se encadenan; compra y venta posteriores no se contaminan', async () => {
    const { env, ib, value } = await setup();
    await env.services.investments.recordBuy(env.ctx, { accountId: ib.id, symbol: 'ABC', quantity: '1', unitPrice: '100', occurredOn: '2026-01-01' });
    await env.services.investments.setPrice(env.ctx, 'ABC', '100', '2026-01-02T15:00:00.000Z');
    await env.services.investments.recordSplit(env.ctx, { accountId: ib.id, symbol: 'ABC', numerator: 2, denominator: 1, occurredOn: '2026-01-03' });
    await env.services.investments.setPrice(env.ctx, 'ABC', '55', '2026-01-04T15:00:00.000Z'); // ya en la base nueva
    expect((await value()).v.marketValueMinor).toBe(11000n);
    await env.services.investments.recordSplit(env.ctx, { accountId: ib.id, symbol: 'ABC', numerator: 3, denominator: 1, occurredOn: '2026-01-05' });
    // 55 (base tras el 2:1) ya en 3 acciones por 2 → 18.3333…; cantidad 6 → ~110
    const v = (await value()).v;
    expect(v.marketValueMinor).toBe(11000n);
    // Compra posterior: el lote nuevo no hereda costo ni precio anteriores.
    await env.services.investments.recordBuy(env.ctx, { accountId: ib.id, symbol: 'ABC', quantity: '1', unitPrice: '20', occurredOn: '2026-01-06' });
    const after = await value();
    expect(after.p.costBasisMinor).toBe(10000n + 2000n);
  });
});
