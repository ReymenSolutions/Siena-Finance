import { describe, expect, it } from 'vitest';
import { createTestEnv } from '../src/testing';

// FIN-002 (caracterización): dos dispositivos del mismo dueño venden offline la misma acción única. Cada venta es
// válida por separado; juntas dejarían una posición negativa. La protección actual es rechazar la integración sin
// tocar nada. Este archivo fija ESE comportamiento seguro (no hay reconciliación automática ni se borra ninguna
// operación); la resolución explícita del conflicto espera una decisión de política (REMEDIACION.md).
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
const sells = async (e: Awaited<ReturnType<typeof createTestEnv>>) => (await e.services.finance.snapshot(e.ctx)).investmentTransactions.filter((t) => t.type === 'SELL' && t.deletedAt === null);

describe('FIN-002: ventas offline en dos dispositivos', () => {
  it('cada dispositivo conserva su venta válida y la integración se rechaza completa, en ambos sentidos', async () => {
    const { a, b } = await twoDevices();
    expect(await sells(a)).toHaveLength(1);
    expect(await sells(b)).toHaveLength(1);
    const fromB = await b.services.backup.createBackup(b.ctx);
    const fromA = await a.services.backup.createBackup(a.ctx);
    await expect(a.services.backup.restoreBackup(a.ctx, fromB)).rejects.toMatchObject({ code: 'CONFLICT', message: expect.stringContaining('No se restauró nada') });
    await expect(b.services.backup.restoreBackup(b.ctx, fromA)).rejects.toMatchObject({ code: 'CONFLICT' });
    // Nada cambió ni se perdió: cada lado sigue con su única venta y su posición en cero (nunca negativa).
    expect(await sells(a)).toHaveLength(1);
    expect(await sells(b)).toHaveLength(1);
    for (const e of [a, b]) {
      const positions = [...(await e.services.finance.snapshot(e.ctx)).positions.values()];
      expect(positions.every((p) => p.quantity >= 0n)).toBe(true);
    }
    // Las dos ventas siguen existiendo como intents: están en los respaldos de cada dispositivo.
    expect(fromA.data.investmentTransactions.filter((t) => t.type === 'SELL')).toHaveLength(1);
    expect(fromB.data.investmentTransactions.filter((t) => t.type === 'SELL')).toHaveLength(1);
  });
});
