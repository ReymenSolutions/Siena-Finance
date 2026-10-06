import { describe, expect, it } from 'vitest';
import { lendBoundary, summarizeReceivables } from '../src';
import { createTestEnv } from '../src/testing/env';

async function env() {
  const e = await createTestEnv({ now: '2026-10-05T18:00:00.000Z' });
  const bank = await e.services.accounts.createAccount(e.ctx, { name: 'BBVA', type: 'DEBIT', currency: 'MXN', openingBalance: '20000' });
  return { ...e, bank };
}

async function lend(e: Awaited<ReturnType<typeof env>>, period: 'MONTHLY' | 'BIWEEKLY', rate = '3', startOn = '2026-09-01') {
  const juan = await e.services.accounts.createAccount(e.ctx, { name: 'Juan', type: 'OTHER', currency: 'MXN', purpose: 'RECEIVABLE', lendRate: rate, lendPeriod: period, lendStartOn: startOn });
  await e.services.transactions.recordTransfer(e.ctx, { fromAccountId: e.bank.id, toAccountId: juan.id, amount: '1000', occurredOn: startOn });
  return juan;
}

const owed = async (e: Awaited<ReturnType<typeof env>>) => {
  const snap = await e.services.finance.snapshot(e.ctx);
  return summarizeReceivables(snap.accounts, snap.transactions, snap.fx, '2026-10-05')[0]!.owedMinor;
};

describe('interest on loans to people', () => {
  it('adds each monthly period to what they owe, once, and catches up on missed periods', async () => {
    const e = await env();
    await lend(e, 'MONTHLY');
    expect(await e.services.obligations.accrueLendingInterest(e.ctx, '2026-10-05')).toBe(1); // Oct 1: 3% of 1,000
    expect(await owed(e)).toBe(103_000n);
    expect(await e.services.obligations.accrueLendingInterest(e.ctx, '2026-10-05')).toBe(0); // same day again: nothing
    expect(await e.services.obligations.accrueLendingInterest(e.ctx, '2026-12-10')).toBe(2); // Nov 1 and Dec 1, on the capital only
    expect(await owed(e)).toBe(109_000n);
  });

  it('charges every 15 days when biweekly', async () => {
    const e = await env();
    await lend(e, 'BIWEEKLY', '2');
    expect(await e.services.obligations.accrueLendingInterest(e.ctx, '2026-10-05')).toBe(2); // Sep 16 and Oct 1 (Oct 16 has not come)
    expect(await owed(e)).toBe(104_000n);
  });

  it('stops charging when the capital is paid back, and charges only what is still owed in capital', async () => {
    const e = await env();
    const juan = await lend(e, 'MONTHLY');
    await e.services.obligations.accrueLendingInterest(e.ctx, '2026-10-05'); // owes 1,030
    await e.services.transactions.recordTransfer(e.ctx, { fromAccountId: juan.id, toAccountId: e.bank.id, amount: '530', occurredOn: '2026-10-10' }); // owes 500: capital 470
    await e.services.obligations.accrueLendingInterest(e.ctx, '2026-11-02'); // 3% of 470 = 14.10
    expect(await owed(e)).toBe(51_410n);
    await e.services.transactions.recordTransfer(e.ctx, { fromAccountId: juan.id, toAccountId: e.bank.id, amount: '514.10', occurredOn: '2026-11-03' });
    expect(await e.services.obligations.accrueLendingInterest(e.ctx, '2027-02-01')).toBe(0); // settled: nothing more
    expect(await owed(e)).toBe(0n);
  });

  it('does nothing without interest terms, and the boundaries do not drift on month ends', async () => {
    const e = await env();
    await e.services.accounts.createAccount(e.ctx, { name: 'Ana', type: 'OTHER', currency: 'MXN', purpose: 'RECEIVABLE' });
    expect(await e.services.obligations.accrueLendingInterest(e.ctx, '2027-01-01')).toBe(0);
    expect(lendBoundary('2026-01-31', 'MONTHLY', 1)).toBe('2026-02-28');
    expect(lendBoundary('2026-01-31', 'MONTHLY', 2)).toBe('2026-03-31');
    expect(lendBoundary('2026-09-01', 'BIWEEKLY', 3)).toBe('2026-10-16');
  });

  it('can be switched on later and off again', async () => {
    const e = await env();
    const ana = await e.services.accounts.createAccount(e.ctx, { name: 'Ana', type: 'OTHER', currency: 'MXN', purpose: 'RECEIVABLE' });
    await e.services.transactions.recordTransfer(e.ctx, { fromAccountId: e.bank.id, toAccountId: ana.id, amount: '1000', occurredOn: '2026-09-01' });
    await e.services.accounts.updateAccount(e.ctx, ana.id, { lendRate: '5', lendPeriod: 'MONTHLY', lendStartOn: '2026-09-01' });
    expect(await e.services.obligations.accrueLendingInterest(e.ctx, '2026-10-05')).toBe(1);
    await e.services.accounts.updateAccount(e.ctx, ana.id, { lendRate: null });
    expect(await e.services.obligations.accrueLendingInterest(e.ctx, '2026-12-05')).toBe(0);
  });
});
