import { describe, expect, it } from 'vitest';
import type { TestEnv } from '../src/testing';
import { createTestEnv } from '../src/testing';
import { formatFixed8, isDomainError, parseFixed8, previewSale, replayPositions } from '../src';

async function broker(env: TestEnv, opening = '10000') {
  return env.services.accounts.createAccount(env.ctx, { name: 'Interactive Brokers', type: 'BROKERAGE', currency: 'USD', openingBalance: opening });
}

async function expectCode(p: Promise<unknown>, code: string) {
  await p.then(
    () => {
      throw new Error(`expected ${code}`);
    },
    (e) => {
      expect(isDomainError(e) ? e.code : e).toBe(code);
    },
  );
}

describe('investment engine — spec §129 test case', () => {
  it('computes lots, average cost, unrealized and FIFO realized gain', async () => {
    const env = await createTestEnv();
    const ib = await broker(env);
    const inv = env.services.investments;
    await inv.recordBuy(env.ctx, { accountId: ib.id, symbol: 'NBIS', quantity: '1', unitPrice: '195', occurredOn: '2026-09-01' });
    await inv.recordBuy(env.ctx, { accountId: ib.id, symbol: 'nbis', quantity: 1, unitPrice: 210, occurredOn: '2026-09-02' });
    await inv.setPrice(env.ctx, 'NBIS', '239');

    const s = await env.services.finance.snapshot(env.ctx);
    const overview = env.services.finance.investments(s, env.services.finance.valuations(s));
    const usd = overview.portfolios.find((p) => p.currency === 'USD')!;
    const nbis = usd.holdings[0]!;
    expect(formatFixed8(nbis.position.quantity)).toBe('2');
    expect(nbis.position.costBasisMinor).toBe(40500n);
    expect(formatFixed8(nbis.valuation.averageCost)).toBe('202.5');
    expect(nbis.valuation.marketValueMinor).toBe(47800n);
    expect(nbis.valuation.unrealizedGainMinor).toBe(7300n);
    expect(nbis.valuation.unrealizedRatio).toBeCloseTo(0.1802469, 6);
    expect(nbis.position.lots).toHaveLength(2);

    await inv.recordSell(env.ctx, { accountId: ib.id, symbol: 'NBIS', quantity: '1', unitPrice: '247', occurredOn: '2026-09-10' });
    const after = [...(await inv.positions(env.ctx)).values()][0]!;
    expect(after.realizedGainMinor).toBe(5200n);
    expect(formatFixed8(after.quantity)).toBe('1');
    expect(after.costBasisMinor).toBe(21000n);
    expect(after.lots[0]!.openedOn).toBe('2026-09-02');

    // Broker cash: 10000 − 195 − 210 + 247
    expect((await env.services.accounts.getBalance(env.ctx, ib.id)).amountMinor).toBe(984200n);
  });

  it('adds buy fees to cost basis and subtracts sell fees from proceeds (spec §85)', async () => {
    const env = await createTestEnv();
    const ib = await broker(env);
    await env.services.investments.recordBuy(env.ctx, { accountId: ib.id, symbol: 'NBIS', quantity: '1', unitPrice: '239', fees: '1.20' });
    let p = [...(await env.services.investments.positions(env.ctx)).values()][0]!;
    expect(p.costBasisMinor).toBe(24020n);
    const preview = previewSale(p, parseFixed8('1'), 25000n, 100n);
    expect(preview.gainMinor).toBe(25000n - 100n - 24020n);
    await env.services.investments.recordSell(env.ctx, { accountId: ib.id, symbol: 'NBIS', quantity: '1', unitPrice: '250', fees: '1' });
    p = [...(await env.services.investments.positions(env.ctx)).values()][0]!;
    expect(p.realizedGainMinor).toBe(880n);
  });

  it('corrects a sale: the new operation replaces the old one atomically', async () => {
    const env = await createTestEnv();
    const ib = await broker(env);
    const inv = env.services.investments;
    await inv.recordBuy(env.ctx, { accountId: ib.id, symbol: 'META', quantity: '2', unitPrice: '750' });
    const wrong = await inv.recordSell(env.ctx, { accountId: ib.id, symbol: 'META', quantity: '2', unitPrice: '950' });
    await inv.recordSell(env.ctx, { accountId: ib.id, symbol: 'META', quantity: '1', unitPrice: '950', replacesId: wrong.id });
    const p = [...(await inv.positions(env.ctx)).values()][0]!;
    expect(p.quantity).toBe(parseFixed8('1'));
    const live = (await inv.listTransactions(env.ctx)).filter((t) => t.deletedAt === null);
    expect(live.map((t) => t.type).sort()).toEqual(['BUY', 'SELL']);
    // A correction that would leave a later sale uncovered is refused and changes nothing.
    const buy = live.find((t) => t.type === 'BUY')!;
    await expect(inv.recordBuy(env.ctx, { accountId: ib.id, symbol: 'META', quantity: '0.5', unitPrice: '750', replacesId: buy.id })).rejects.toThrow(/venta posterior/);
    expect((await inv.listTransactions(env.ctx)).filter((t) => t.deletedAt === null)).toHaveLength(2);
  });

  it('supports fractional shares, partial sales and buying by amount', async () => {
    const env = await createTestEnv();
    const ib = await broker(env);
    const inv = env.services.investments;
    await inv.recordBuy(env.ctx, { accountId: ib.id, symbol: 'MSFT', quantity: '3.12596', unitPrice: '430.50' });
    await inv.recordBuy(env.ctx, { accountId: ib.id, symbol: 'META', amount: '200', unitPrice: '700' });
    await inv.recordSell(env.ctx, { accountId: ib.id, symbol: 'MSFT', quantity: '1.5', unitPrice: '450' });
    const positions = [...(await inv.positions(env.ctx)).values()];
    const msft = positions.find((p) => p.lots[0]!.originalQuantity === parseFixed8('3.12596'))!;
    expect(formatFixed8(msft.quantity)).toBe('1.62596');
    // Cost 3.12596 × 430.50 = 1345.72578 → 134573 minor; 1.5/3.12596 of it (64575) leaves with the sale.
    expect(msft.costBasisMinor).toBe(134573n - 64575n);
    expect(msft.realizedGainMinor).toBe(67500n - 64575n);
    const meta = positions.find((p) => p !== msft)!;
    expect(formatFixed8(meta.quantity)).toBe('0.28571429');
    expect(meta.costBasisMinor).toBe(20000n);
  });

  it('never allows selling more than the position (no short selling)', async () => {
    const env = await createTestEnv();
    const ib = await broker(env);
    await env.services.investments.recordBuy(env.ctx, { accountId: ib.id, symbol: 'NBIS', quantity: '1', unitPrice: '195', occurredOn: '2026-09-05' });
    await expectCode(env.services.investments.recordSell(env.ctx, { accountId: ib.id, symbol: 'NBIS', quantity: '1.5', unitPrice: '200' }), 'INSUFFICIENT_QUANTITY');
    // A sale dated before the buy is also invalid.
    await expectCode(
      env.services.investments.recordSell(env.ctx, { accountId: ib.id, symbol: 'NBIS', quantity: '1', unitPrice: '200', occurredOn: '2026-09-01' }),
      'INSUFFICIENT_QUANTITY',
    );
    await expectCode(env.services.investments.recordSell(env.ctx, { accountId: ib.id, symbol: 'AAPL', quantity: '1', unitPrice: '200' }), 'NOT_FOUND');
  });

  it('protects history: a buy that a later sale depends on cannot be deleted', async () => {
    const env = await createTestEnv();
    const ib = await broker(env);
    const buy = await env.services.investments.recordBuy(env.ctx, { accountId: ib.id, symbol: 'NBIS', quantity: '1', unitPrice: '195', occurredOn: '2026-09-01' });
    const sell = await env.services.investments.recordSell(env.ctx, { accountId: ib.id, symbol: 'NBIS', quantity: '1', unitPrice: '247', occurredOn: '2026-09-03' });
    await expectCode(env.services.investments.deleteTransaction(env.ctx, buy.id), 'CONFLICT');
    await env.services.investments.deleteTransaction(env.ctx, sell.id);
    await env.services.investments.deleteTransaction(env.ctx, buy.id);
    expect((await env.services.accounts.getBalance(env.ctx, ib.id)).amountMinor).toBe(1000000n);
    await env.services.investments.restoreTransaction(env.ctx, buy.id);
    expect((await env.services.accounts.getBalance(env.ctx, ib.id)).amountMinor).toBe(1000000n - 19500n);
  });

  it('applies splits and reverse splits keeping total cost (spec §104–§105)', async () => {
    const env = await createTestEnv();
    const ib = await broker(env, '100000');
    await env.services.investments.recordBuy(env.ctx, { accountId: ib.id, symbol: 'SOXL', quantity: '10', unitPrice: '30', occurredOn: '2026-01-01' });
    await env.services.investments.recordSplit(env.ctx, { accountId: ib.id, symbol: 'SOXL', numerator: 2, denominator: 1, occurredOn: '2026-02-01' });
    let p = [...(await env.services.investments.positions(env.ctx)).values()][0]!;
    expect(formatFixed8(p.quantity)).toBe('20');
    expect(p.costBasisMinor).toBe(30000n);
    expect(formatFixed8(p.lastTradePrice!)).toBe('15');
    await env.services.investments.recordSplit(env.ctx, { accountId: ib.id, symbol: 'SOXL', numerator: 1, denominator: 4, occurredOn: '2026-03-01' });
    p = [...(await env.services.investments.positions(env.ctx)).values()][0]!;
    expect(formatFixed8(p.quantity)).toBe('5');
    expect(p.costBasisMinor).toBe(30000n);
  });

  it('keeps dividends separate and blocks buys not covered by broker cash unless confirmed', async () => {
    const env = await createTestEnv();
    const ib = await broker(env, '100');
    await expectCode(
      env.services.investments.recordBuy(env.ctx, { accountId: ib.id, symbol: 'VOO', quantity: '1', unitPrice: '500' }),
      'INSUFFICIENT_BROKER_CASH',
    );
    await env.services.investments.recordBuy(env.ctx, { accountId: ib.id, symbol: 'VOO', quantity: '1', unitPrice: '500', allowNegativeCash: true, assetType: 'ETF' });
    await env.services.investments.recordDividend(env.ctx, { accountId: ib.id, symbol: 'VOO', amount: '8.45', withholdingTax: '0.85' });
    const p = [...(await env.services.investments.positions(env.ctx)).values()][0]!;
    expect(p.dividendsMinor).toBe(760n);
    expect((await env.services.accounts.getBalance(env.ctx, ib.id)).amountMinor).toBe(10000n - 50000n + 760n);
    const month = await env.services.finance.overview(env.ctx, '2026-09-15');
    expect(month.month.incomeMinor).toBe(0n); // dividends are not salary income
    expect(month.month.expenseMinor).toBe(0n); // buying is not spending
  });

  it('replays deterministically regardless of insertion order', () => {
    const base = { workspaceId: 'w', createdBy: 'u', currency: 'USD', note: null, source: 'MANUAL', exchangeRate: null, baseAmountMinor: null, splitNumerator: null, splitDenominator: null, createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z', version: 1, deletedAt: null, originDeviceId: null, accountId: 'a', assetId: 'x', feesMinor: 0n } as const;
    const buy1 = { ...base, id: '1', type: 'BUY', quantity: parseFixed8('1'), unitPrice: parseFixed8('195'), grossAmountMinor: 19500n, occurredOn: '2026-01-01', occurredAt: '2026-01-01T10:00:00Z' } as const;
    const buy2 = { ...base, id: '2', type: 'BUY', quantity: parseFixed8('1'), unitPrice: parseFixed8('210'), grossAmountMinor: 21000n, occurredOn: '2026-01-02', occurredAt: '2026-01-02T10:00:00Z' } as const;
    const sell = { ...base, id: '3', type: 'SELL', quantity: parseFixed8('1'), unitPrice: parseFixed8('247'), grossAmountMinor: 24700n, occurredOn: '2026-01-03', occurredAt: '2026-01-03T10:00:00Z' } as const;
    const a = [...replayPositions([sell, buy2, buy1] as never).values()][0]!;
    expect(a.realizedGainMinor).toBe(5200n);
  });
});
