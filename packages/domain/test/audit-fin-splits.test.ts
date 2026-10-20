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

describe('FIN-003: residuo de un reverse split', () => {
  it('rechaza un split que dejaría costo sin acciones, sin ocultar ni mover costo', async () => {
    const { env, ib } = await setup();
    // 0.00000001 acciones a 100,000,000 USD: costo 1.00 USD en una fracción mínima.
    await env.services.investments.recordBuy(env.ctx, { accountId: ib.id, symbol: 'ABC', quantity: '0.00000001', unitPrice: '100000000', occurredOn: '2026-01-01', allowNegativeCash: true });
    await expect(env.services.investments.recordSplit(env.ctx, { accountId: ib.id, symbol: 'ABC', numerator: 1, denominator: 1000, occurredOn: '2026-01-02' })).rejects.toThrow(/cash-in-lieu/);
    // El historial no cambió: el lote y su costo siguen intactos.
    const s = await env.services.finance.snapshot(env.ctx);
    const p = [...s.positions.values()][0]!;
    expect(p.costBasisMinor).toBe(100n);
    expect(p.residualCostMinor).toBe(0n);
    expect(s.investmentTransactions.some((t) => t.type === 'REVERSE_SPLIT')).toBe(false);
  });

  it('política elegida: el costo de la fracción se reconoce cuando registras su venta (cash-in-lieu) y luego el split se acepta', async () => {
    const { env, ib } = await setup();
    await env.services.investments.recordBuy(env.ctx, { accountId: ib.id, symbol: 'ABC', quantity: '0.00000001', unitPrice: '100000000', occurredOn: '2026-01-01', allowNegativeCash: true });
    // El broker pagó 0.40 USD por la fracción: se registra esa venta antes del split.
    await env.services.investments.recordSell(env.ctx, { accountId: ib.id, symbol: 'ABC', quantity: '0.00000001', unitPrice: '40000000', occurredOn: '2026-01-02' });
    await env.services.investments.recordSplit(env.ctx, { accountId: ib.id, symbol: 'ABC', numerator: 1, denominator: 1000, occurredOn: '2026-01-03' });
    const p = [...(await env.services.finance.snapshot(env.ctx)).positions.values()][0]!;
    expect(p.residualCostMinor).toBe(0n);
    expect(p.costBasisMinor).toBe(0n);
    expect(p.realizedGainMinor).toBe(-60n); // costo 1.00 − cobro 0.40: la pérdida queda reconocida, con evidencia del cobro
  });

  it('un reverse split sin residuo se acepta; el costo se conserva', async () => {
    const { env, ib } = await setup();
    await env.services.investments.recordBuy(env.ctx, { accountId: ib.id, symbol: 'ABC', quantity: '10', unitPrice: '5', occurredOn: '2026-01-01' });
    await env.services.investments.recordSplit(env.ctx, { accountId: ib.id, symbol: 'ABC', numerator: 1, denominator: 10, occurredOn: '2026-01-02' });
    const p = [...(await env.services.finance.snapshot(env.ctx)).positions.values()][0]!;
    expect(formatFixed8(p.quantity)).toBe('1');
    expect(p.costBasisMinor).toBe(5000n);
  });
});

describe('FIN-003: datos ya guardados con residuo (historial heredado)', () => {
  it('el costo huérfano queda aparte y visible, y no contamina una compra y venta posteriores (FIN-T05)', async () => {
    const { replayPositions, parseFixed8 } = await import('../src');
    const base = { workspaceId: 'w', createdBy: 'u', currency: 'USD', note: null, source: 'MANUAL', exchangeRate: null, baseAmountMinor: null, splitNumerator: null, splitDenominator: null, createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z', version: 1, deletedAt: null, originDeviceId: null, accountId: 'a', assetId: 'x', feesMinor: 0n, unitPrice: null, quantity: null, grossAmountMinor: 0n } as const;
    const txs = [
      { ...base, id: '1', type: 'BUY', quantity: parseFixed8('0.00000001'), unitPrice: parseFixed8('100000000'), grossAmountMinor: 100n, occurredOn: '2026-01-01', occurredAt: '2026-01-01T10:00:00Z' },
      { ...base, id: '2', type: 'REVERSE_SPLIT', splitNumerator: 1, splitDenominator: 1000, occurredOn: '2026-01-02', occurredAt: '2026-01-02T10:00:00Z' },
      { ...base, id: '3', type: 'BUY', quantity: parseFixed8('1'), unitPrice: parseFixed8('1'), grossAmountMinor: 100n, occurredOn: '2026-01-03', occurredAt: '2026-01-03T10:00:00Z' },
      { ...base, id: '4', type: 'SELL', quantity: parseFixed8('1'), unitPrice: parseFixed8('2'), grossAmountMinor: 200n, occurredOn: '2026-01-04', occurredAt: '2026-01-04T10:00:00Z' },
    ];
    const p = [...replayPositions(txs as never).values()][0]!;
    expect(p.residualCostMinor).toBe(100n); // visible, not consumed
    expect(p.realizedGainMinor).toBe(100n); // la venta realizó el margen del lote nuevo (200 − 100)
    expect(p.costBasisMinor).toBe(0n);
  });
});
