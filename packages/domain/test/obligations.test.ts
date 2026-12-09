import { describe, expect, it } from 'vitest';
import { calculateNetWorth, nextMonthlyDate, summarizeGoals, summarizeLoans, summarizeReceivables } from '../src';
import { createTestEnv } from '../src/testing/env';

async function env() {
  const e = await createTestEnv({ now: '2026-09-15T18:00:00.000Z' });
  const bank = await e.services.accounts.createAccount(e.ctx, { name: 'BBVA', type: 'DEBIT', currency: 'MXN', openingBalance: '20000' });
  return { ...e, bank };
}

describe('Me deben (receivables)', () => {
  it('lending and being paid back are transfers; the summary tracks what is still owed', async () => {
    const e = await env();
    const s = e.services;
    const juan = await s.accounts.createAccount(e.ctx, { name: 'Juan', type: 'OTHER', currency: 'MXN', purpose: 'RECEIVABLE', dueOn: '2026-09-30' });
    expect(juan.includeInLiquidity).toBe(false);
    await s.transactions.recordTransfer(e.ctx, { fromAccountId: e.bank.id, toAccountId: juan.id, amount: '1500', occurredOn: '2026-09-01' });
    await s.obligations.addOwed(e.ctx, { accountId: juan.id, amount: '500', note: 'Cena' }); // paid in cash before
    await s.transactions.recordTransfer(e.ctx, { fromAccountId: juan.id, toAccountId: e.bank.id, amount: '800', occurredOn: '2026-09-10' });
    await s.obligations.writeOff(e.ctx, { accountId: juan.id, amount: '200' });
    const snap = await s.finance.snapshot(e.ctx);
    const [r] = summarizeReceivables(snap.accounts, snap.transactions, snap.fx, '2026-09-15');
    expect(r).toMatchObject({ owedMinor: 100_000n, lentMinor: 200_000n, repaidMinor: 80_000n, forgivenMinor: 20_000n, overdue: false, settled: false });
    expect(summarizeReceivables(snap.accounts, snap.transactions, snap.fx, '2026-10-01')[0]!.overdue).toBe(true);
    await expect(s.obligations.writeOff(e.ctx, { accountId: juan.id, amount: '2000' })).rejects.toThrow(/supera lo pendiente/);
    // Net worth: the bank lost 700 net, Juan owes 1,000 → the 500 dinner and −200 forgiven are the only changes.
    const nw = calculateNetWorth(s.finance.valuations(snap), 'MXN');
    expect(nw.groups.RECEIVABLES).toBe(100_000n);
    expect(nw.netWorthMinor).toBe(2_000_000n + 50_000n - 20_000n);
  });

  it('refuses a negative starting balance', async () => {
    const e = await env();
    await expect(e.services.accounts.createAccount(e.ctx, { name: 'Ana', type: 'OTHER', currency: 'MXN', purpose: 'RECEIVABLE', openingBalance: '-10' })).rejects.toThrow();
  });
});

describe('Debo (loans)', () => {
  it('tracks what is left, progress, payments left and the next due date', async () => {
    const e = await env();
    const s = e.services;
    const car = await s.accounts.createAccount(e.ctx, {
      name: 'Crédito auto', type: 'OTHER', currency: 'MXN', purpose: 'LOAN', openingBalance: '12000', target: '12000', installment: '1000', paymentDueDay: 5,
    });
    expect(car.openingBalanceMinor).toBe(-1_200_000n);
    await s.transactions.recordTransfer(e.ctx, { fromAccountId: e.bank.id, toAccountId: car.id, amount: '1000', occurredOn: '2026-09-05' });
    await s.obligations.addOwed(e.ctx, { accountId: car.id, amount: '150', note: 'Intereses' });
    const snap = await s.finance.snapshot(e.ctx);
    const [l] = summarizeLoans(snap.accounts, snap.transactions, snap.fx, '2026-09-15');
    expect(l).toMatchObject({ owedMinor: 1_115_000n, originalMinor: 1_200_000n, paidMinor: 100_000n, chargesMinor: 15_000n, paymentsLeft: 12, nextPaymentOn: '2026-10-05', paidOff: false });
    expect(l!.progress).toBeCloseTo(100_000 / 1_215_000, 6);
    expect(calculateNetWorth(s.finance.valuations(snap), 'MXN').groups.DEBT).toBe(-1_115_000n);
  });

  it('next monthly date clamps to short months', () => {
    expect(nextMonthlyDate(31, '2026-02-10')).toBe('2026-02-28');
    expect(nextMonthlyDate(5, '2026-12-20')).toBe('2027-01-05');
    expect(nextMonthlyDate(20, '2026-09-20')).toBe('2026-09-20');
  });
});

describe('Metas (goals)', () => {
  it('progress and the monthly contribution needed to arrive on time', async () => {
    const e = await env();
    const s = e.services;
    const trip = await s.accounts.createAccount(e.ctx, { name: 'Viaje a Cancún', type: 'SAVINGS', currency: 'MXN', purpose: 'GOAL', target: '30000', dueOn: '2026-12-15' });
    await s.transactions.recordTransfer(e.ctx, { fromAccountId: e.bank.id, toAccountId: trip.id, amount: '6000' });
    const snap = await s.finance.snapshot(e.ctx);
    const [g] = summarizeGoals(snap.accounts, snap.transactions, '2026-09-15');
    expect(g).toMatchObject({ savedMinor: 600_000n, remainingMinor: 2_400_000n, monthsLeft: 4, monthlyNeededMinor: 600_000n, reached: false, late: false });
    expect(g!.progress).toBeCloseTo(0.2, 6);
    expect(calculateNetWorth(s.finance.valuations(snap), 'MXN').groups.SAVINGS).toBe(600_000n);
    await expect(s.accounts.updateAccount(e.ctx, trip.id, { includeInLiquidity: true })).rejects.toThrow();
  });

  it('accounts switched on for a goal count toward it (the emergency fund that sits in Nu)', async () => {
    const e = await env();
    const s = e.services;
    const nu = await s.accounts.createAccount(e.ctx, { name: 'Nu', type: 'SAVINGS', currency: 'MXN', openingBalance: '25000' });
    const card = await s.accounts.createAccount(e.ctx, { name: 'Banorte', type: 'CREDIT_CARD', currency: 'MXN' });
    const usd = await s.accounts.createAccount(e.ctx, { name: 'Dólares', type: 'SAVINGS', currency: 'USD', openingBalance: '100' });
    const fund = await s.accounts.createAccount(e.ctx, { name: 'Fondo de emergencia', type: 'SAVINGS', currency: 'MXN', purpose: 'GOAL', target: '60000' });
    await s.transactions.recordTransfer(e.ctx, { fromAccountId: e.bank.id, toAccountId: fund.id, amount: '5000' });
    await s.accounts.updateAccount(e.ctx, fund.id, { goalAccountIds: [nu.id] });
    let [g] = summarizeGoals((await s.finance.snapshot(e.ctx)).accounts, (await s.finance.snapshot(e.ctx)).transactions, '2026-09-15');
    expect(g).toMatchObject({ savedMinor: 3_000_000n, ownMinor: 500_000n, remainingMinor: 3_000_000n });
    expect(g!.linked.map((l) => [l.account.name, l.balanceMinor])).toEqual([['Nu', 2_500_000n]]);
    // Not for a goal: credit cards, other currencies, itself.
    await expect(s.accounts.updateAccount(e.ctx, fund.id, { goalAccountIds: [card.id] })).rejects.toThrow('tarjeta de crédito');
    await expect(s.accounts.updateAccount(e.ctx, fund.id, { goalAccountIds: [usd.id] })).rejects.toThrow('USD');
    await expect(s.accounts.updateAccount(e.ctx, fund.id, { goalAccountIds: [fund.id] })).rejects.toThrow();
    // Switched off: only the goal's own money.
    await s.accounts.updateAccount(e.ctx, fund.id, { goalAccountIds: [] });
    const snap = await s.finance.snapshot(e.ctx);
    [g] = summarizeGoals(snap.accounts, snap.transactions, '2026-09-15');
    expect(g).toMatchObject({ savedMinor: 500_000n, linked: [] });
    // Net worth never counts Nu twice.
    expect(calculateNetWorth(s.finance.valuations(snap), 'MXN').groups.SAVINGS).toBe(3_000_000n);
  });
});

describe('Calendario', () => {
  it('lists recurring movements, card days, loan payments and promised dates', async () => {
    const { calendarEvents } = await import('../src');
    const e = await env();
    const s = e.services;
    await s.accounts.createAccount(e.ctx, { name: 'Amex', type: 'CREDIT_CARD', currency: 'MXN', openingBalance: '3000', statementDay: 20, paymentDueDay: 10 });
    const car = await s.accounts.createAccount(e.ctx, { name: 'Auto', type: 'OTHER', currency: 'MXN', purpose: 'LOAN', openingBalance: '10000', installment: '1000', paymentDueDay: 31, dueOn: '2027-06-30' });
    const ana = await s.accounts.createAccount(e.ctx, { name: 'Ana', type: 'OTHER', currency: 'MXN', purpose: 'RECEIVABLE', dueOn: '2026-09-12' });
    await s.transactions.recordTransfer(e.ctx, { fromAccountId: e.bank.id, toAccountId: ana.id, amount: '300', occurredOn: '2026-09-01' });
    const netflix = await s.recurring.createRule(e.ctx, { name: 'Netflix', type: 'EXPENSE', amount: '299', accountId: e.bank.id, frequency: 'MONTHLY', startOn: '2026-09-03' });
    await s.transactions.recordOccurrence(e.ctx, netflix, '2026-09-03');
    await s.recurring.createRule(e.ctx, { name: 'Gym', type: 'EXPENSE', amount: '500', accountId: e.bank.id, frequency: 'MONTHLY', startOn: '2026-09-25' });
    const snap = await s.finance.snapshot(e.ctx);
    const events = calendarEvents(snap, { start: '2026-09-01', end: '2026-09-30' }, '2026-09-15');
    const byTitle = (t: string) => events.filter((ev) => ev.title === t);
    expect(byTitle('Netflix')).toMatchObject([{ date: '2026-09-03', status: 'done', amountMinor: 29_900n }]);
    expect(byTitle('Gym')).toMatchObject([{ date: '2026-09-25', status: 'pending' }]);
    expect(byTitle('Corte Amex')).toMatchObject([{ date: '2026-09-20', status: 'info' }]);
    expect(byTitle('Pago Amex')).toMatchObject([{ date: '2026-09-10', status: 'info' }]);
    expect(byTitle('Pago Auto')).toMatchObject([{ date: '2026-09-30', amountMinor: 100_000n, status: 'pending' }]);
    expect(byTitle('Ana te paga')).toMatchObject([{ date: '2026-09-12', amountMinor: 30_000n, status: 'overdue' }]);
    // A recurring transfer to the loan replaces the generic loan reminder.
    await s.recurring.createRule(e.ctx, { name: 'Pago auto', type: 'TRANSFER', amount: '1000', accountId: e.bank.id, destinationAccountId: car.id, frequency: 'MONTHLY', startOn: '2026-09-30' });
    const again = calendarEvents(await s.finance.snapshot(e.ctx), { start: '2026-09-01', end: '2026-09-30' }, '2026-09-15');
    expect(again.filter((ev) => ev.kind === 'LOAN_PAYMENT')).toHaveLength(0);
    expect(again.filter((ev) => ev.title === 'Pago auto')).toHaveLength(1);
  });

  it('a linked account that was archived since does not block switching another one', async () => {
    const e = await env();
    const s = e.services;
    const nu = await s.accounts.createAccount(e.ctx, { name: 'Nu', type: 'SAVINGS', currency: 'MXN' });
    const open = await s.accounts.createAccount(e.ctx, { name: 'OpenBank', type: 'SAVINGS', currency: 'MXN' });
    const fund = await s.accounts.createAccount(e.ctx, { name: 'Fondo', type: 'SAVINGS', currency: 'MXN', purpose: 'GOAL', target: '1000' });
    await s.accounts.updateAccount(e.ctx, fund.id, { goalAccountIds: [nu.id] });
    await s.accounts.setArchived(e.ctx, nu.id, true);
    const updated = await s.accounts.updateAccount(e.ctx, fund.id, { goalAccountIds: [nu.id, open.id] });
    expect(updated.goalAccountIds).toEqual([open.id]);
    // A new one that cannot count is still refused.
    const card = await s.accounts.createAccount(e.ctx, { name: 'Tarjeta', type: 'CREDIT_CARD', currency: 'MXN' });
    await expect(s.accounts.updateAccount(e.ctx, fund.id, { goalAccountIds: [open.id, card.id] })).rejects.toThrow('tarjeta');
  });
});
