import { describe, expect, it } from 'vitest';
import { calculateNetWorth, summarizeLoans } from '../src';
import { createTestEnv } from '../src/testing/env';

async function env() {
  const e = await createTestEnv({ now: '2026-09-02T18:00:00.000Z' });
  const nomina = await e.services.accounts.createAccount(e.ctx, { name: 'Nómina BBVA', type: 'DEBIT', currency: 'MXN', openingBalance: '20000' });
  const auto = await e.services.accounts.createAccount(e.ctx, { name: 'Crédito auto', type: 'OTHER', currency: 'MXN', purpose: 'LOAN', openingBalance: '150000', installment: '3800' });
  const rule = await e.services.recurring.createRule(e.ctx, {
    name: 'Crédito auto (nómina)', type: 'TRANSFER', amount: '3800', accountId: nomina.id, destinationAccountId: auto.id,
    frequency: 'SEMI_MONTHLY', startOn: '2026-09-15', autoPost: true,
  });
  return { ...e, nomina, auto, rule };
}

describe('aportaciones automáticas (descuento por nómina)', () => {
  it('records each quincena by itself and the loan balance goes down', async () => {
    const e = await env();
    expect(e.rule.autoPost).toBe(true);
    expect(e.rule.autoPostSince).toBe('2026-09-15');
    // Before the first quincena nothing happens.
    expect((await e.services.recurring.postDue(e.ctx, '2026-09-10')).posted).toHaveLength(0);
    // Opening Siena on October 2nd: Sep 15 and Sep 30 were charged.
    const r = await e.services.recurring.postDue(e.ctx, '2026-10-02');
    expect(r.posted.map((t) => t.occurredOn)).toEqual(['2026-09-15', '2026-09-30']);
    expect(r.posted.every((t) => t.type === 'TRANSFER' && t.amountMinor === 380_000n && t.source === 'RECURRING')).toBe(true);
    // Idempotent: opening again posts nothing new.
    expect((await e.services.recurring.postDue(e.ctx, '2026-10-02')).posted).toHaveLength(0);
    const snap = await e.services.finance.snapshot(e.ctx);
    const loan = summarizeLoans(snap.accounts, snap.transactions, snap.fx, '2026-10-02').find((l) => l.account.id === e.auto.id)!;
    expect(loan.owedMinor).toBe(15_000_000n - 760_000n); // 150,000 − 2 × 3,800
    const bank = e.services.finance.valuations(snap).find((v) => v.account.id === e.nomina.id)!;
    expect(bank.cashMinor).toBe(2_000_000n - 760_000n);
    expect(calculateNetWorth(e.services.finance.valuations(snap), 'MXN').netWorthMinor).toBe(2_000_000n - 15_000_000n);
    // A notification per payment.
    const n = await e.services.notifications.list(e.ctx);
    expect(n.filter((x) => x.title.includes('registrado automáticamente'))).toHaveLength(2);
  });

  it('someone who owes you: charged to your card each month and paid back at month end, both by themselves', async () => {
    const e = await createTestEnv({ now: '2026-09-29T18:00:00.000Z' });
    const card = await e.services.accounts.createAccount(e.ctx, { name: 'Tarjeta', type: 'CREDIT_CARD', currency: 'MXN', openingBalance: '0' });
    const lance = await e.services.accounts.createAccount(e.ctx, { name: 'Lance', type: 'OTHER', currency: 'MXN', purpose: 'RECEIVABLE', openingBalance: '0' });
    // Claude on your card for him (the 5th) and his payment onto the card (last day of the month).
    await e.services.recurring.createRule(e.ctx, {
      name: 'Claude de Lance', type: 'TRANSFER', amount: '400', accountId: card.id, destinationAccountId: lance.id, frequency: 'MONTHLY', startOn: '2026-10-05', autoPost: true,
    });
    await e.services.recurring.createRule(e.ctx, {
      name: 'Lance me paga', type: 'TRANSFER', amount: '400', accountId: lance.id, destinationAccountId: card.id, frequency: 'MONTHLY', dayOfMonth: 'LAST', startOn: '2026-10-31', autoPost: true,
    });
    const balances = async () => {
      const snap = await e.services.finance.snapshot(e.ctx);
      const v = e.services.finance.valuations(snap);
      return { card: v.find((x) => x.account.id === card.id)!.totalMinor, lance: v.find((x) => x.account.id === lance.id)!.totalMinor };
    };
    await e.services.recurring.postDue(e.ctx, '2026-10-06');
    expect(await balances()).toEqual({ card: -40_000n, lance: 40_000n });
    await e.services.recurring.postDue(e.ctx, '2026-10-31');
    expect(await balances()).toEqual({ card: 0n, lance: 0n });
    // Lending more from the card by hand works too (a card has no «insufficient funds»).
    await e.services.transactions.recordTransfer(e.ctx, { fromAccountId: card.id, toAccountId: lance.id, amount: '150', occurredOn: '2026-10-31' });
    expect(await balances()).toEqual({ card: -15_000n, lance: 15_000n });
    // It is not spending: no budget or expense total sees it.
    const snap = await e.services.finance.snapshot(e.ctx);
    expect(snap.transactions.every((t) => t.type === 'TRANSFER')).toBe(true);
  });

  it('never back-fills the past, and a deleted payment is not recreated', async () => {
    const e = await env();
    const late = await e.services.recurring.createRule(e.ctx, {
      name: 'Seguro', type: 'EXPENSE', amount: '500', accountId: e.nomina.id, frequency: 'MONTHLY', startOn: '2026-01-05', autoPost: true,
    });
    expect(late.autoPostSince).toBe('2026-09-02'); // from today, not from January
    const r = await e.services.recurring.postDue(e.ctx, '2026-10-06');
    const seguro = r.posted.filter((t) => t.recurringRuleId === late.id);
    expect(seguro.map((t) => t.occurredOn)).toEqual(['2026-09-05', '2026-10-05']);
    await e.services.transactions.deleteTransaction(e.ctx, seguro[0]!.id);
    expect((await e.services.recurring.postDue(e.ctx, '2026-10-06')).posted).toHaveLength(0);
  });

  it('two synced devices posting the same payment produce the same movement (no duplicates)', async () => {
    const a = await env();
    const r1 = await a.services.recurring.postDue(a.ctx, '2026-09-16');
    const b = await createTestEnv({ now: '2026-09-02T18:00:00.000Z' });
    await b.services.backup.restoreBackup(b.ctx, await a.services.backup.createBackup(a.ctx));
    // Device B had not synced the posted payment yet: it posts "again"…
    const tx = (await b.services.transactions.listTransactions(b.ctx)).find((t) => t.id === r1.posted[0]!.id);
    expect(tx).toBeDefined(); // …but it already came through the merge with the same id.
    expect((await b.services.recurring.postDue(b.ctx, '2026-09-16')).posted).toHaveLength(0);
  });
});
