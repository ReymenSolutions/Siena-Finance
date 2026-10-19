import { describe, expect, it } from 'vitest';
import { createTestEnv } from '../src/testing';
import { resolveInvestmentConflicts } from '../src';

// FIN-002: dos dispositivos del mismo dueño venden offline la misma acción única. Cada venta es válida por separado;
// juntas dejarían una posición negativa. La integración YA NO se rechaza: ambas operaciones se conservan y la que
// sobra (según el orden canónico, igual en todos los dispositivos) queda «en conflicto» hasta que la persona la
// resuelva. Nada se borra ni se ajusta solo.
type Env = Awaited<ReturnType<typeof createTestEnv>>;
async function twoDevices() {
  const a = await createTestEnv();
  const broker = await a.services.accounts.createAccount(a.ctx, { name: 'IB', type: 'BROKERAGE', currency: 'USD', openingBalance: '100000' });
  await a.services.investments.recordBuy(a.ctx, { accountId: broker.id, symbol: 'ABC', quantity: '1', unitPrice: '100', occurredOn: '2026-01-01' });
  const base = await a.services.backup.createBackup(a.ctx);
  const b = await createTestEnv();
  await b.services.backup.restoreBackup(b.ctx, base);
  const brokerB = (await b.services.accounts.listAccounts(b.ctx)).find((x) => x.name === 'IB')!;
  await a.services.investments.recordSell(a.ctx, { accountId: broker.id, symbol: 'ABC', quantity: '1', unitPrice: '110', occurredOn: '2026-01-05' });
  await b.services.investments.recordSell(b.ctx, { accountId: brokerB.id, symbol: 'ABC', quantity: '1', unitPrice: '120', occurredOn: '2026-01-06' });
  return { a, b };
}
const snap = (e: Env) => e.services.finance.snapshot(e.ctx);
const sells = async (e: Env) => (await snap(e)).investmentTransactions.filter((t) => t.type === 'SELL');

describe('FIN-002: ventas offline en dos dispositivos', () => {
  it('sincroniza en ambos órdenes sin perder ninguna venta y sin posición negativa; ambos dispositivos convergen', async () => {
    const { a, b } = await twoDevices();
    expect(await sells(a)).toHaveLength(1);
    expect(await sells(b)).toHaveLength(1);
    const fromA = await a.services.backup.createBackup(a.ctx);
    const fromB = await b.services.backup.createBackup(b.ctx);
    await expect(a.services.backup.restoreBackup(a.ctx, fromB)).resolves.toBeDefined();
    await expect(b.services.backup.restoreBackup(b.ctx, fromA)).resolves.toBeDefined();
    for (const e of [a, b]) {
      const s = await snap(e);
      // Ambas operaciones siguen guardadas; una cuenta, la otra queda en conflicto (la posterior en el orden canónico).
      expect(s.investmentTransactions.filter((t) => t.type === 'SELL')).toHaveLength(1);
      expect(s.conflictedInvestmentTransactions).toHaveLength(1);
      expect(s.conflictedInvestmentTransactions[0]).toMatchObject({ type: 'SELL', occurredOn: '2026-01-06' });
      expect([...s.positions.values()].every((p) => p.quantity >= 0n)).toBe(true);
    }
    // Convergencia: los dos dispositivos ven la misma venta efectiva y el mismo efectivo en la cuenta.
    const sa = await snap(a);
    const sb = await snap(b);
    expect(sa.investmentTransactions.map((t) => t.id)).toEqual(sb.investmentTransactions.map((t) => t.id));
    expect(sa.conflictedInvestmentTransactions.map((t) => t.id)).toEqual(sb.conflictedInvestmentTransactions.map((t) => t.id));
    const cash = (e: Env, s: typeof sa) => e.services.finance.valuations(s).map((v) => v.cashMinor);
    expect(cash(a, sa)).toEqual(cash(b, sb));
  });

  it('resolver = borrar el duplicado: desaparece el conflicto y la otra venta sigue; no se puede forzar una venta que vendería de más', async () => {
    const { a, b } = await twoDevices();
    await a.services.backup.restoreBackup(a.ctx, await b.services.backup.createBackup(b.ctx));
    const s = await snap(a);
    const conflict = s.conflictedInvestmentTransactions[0]!;
    await a.services.investments.deleteTransaction(a.ctx, conflict.id);
    const after = await snap(a);
    expect(after.conflictedInvestmentTransactions).toHaveLength(0);
    expect(after.investmentTransactions.filter((t) => t.type === 'SELL')).toHaveLength(1);
    // Una venta nueva que dejaría la posición corta se sigue rechazando.
    const broker = (await a.services.accounts.listAccounts(a.ctx)).find((x) => x.name === 'IB')!;
    await expect(a.services.investments.recordSell(a.ctx, { accountId: broker.id, symbol: 'ABC', quantity: '1', unitPrice: '130', occurredOn: '2026-01-07' })).rejects.toMatchObject({ code: 'INSUFFICIENT_QUANTITY' });
  });

  it('sin conflictos no cambia nada y borrar una compra de la que depende una venta sigue prohibido', async () => {
    const e = await createTestEnv();
    const broker = await e.services.accounts.createAccount(e.ctx, { name: 'IB', type: 'BROKERAGE', currency: 'USD', openingBalance: '100000' });
    const buy = await e.services.investments.recordBuy(e.ctx, { accountId: broker.id, symbol: 'ABC', quantity: '2', unitPrice: '100', occurredOn: '2026-01-01' });
    await e.services.investments.recordSell(e.ctx, { accountId: broker.id, symbol: 'ABC', quantity: '1', unitPrice: '110', occurredOn: '2026-01-05' });
    const all = (await snap(e)).investmentTransactions;
    expect(resolveInvestmentConflicts(all).conflicted).toHaveLength(0);
    await expect(e.services.investments.deleteTransaction(e.ctx, buy.id)).rejects.toMatchObject({ code: 'CONFLICT' });
  });
});
