import { describe, expect, it } from 'vitest';
import { creditCardStatement, previousMonthlyDate } from '../src';
import { createTestEnv } from '../src/testing/env';

async function env(card: { statementDay?: number; paymentDueDay?: number } = { statementDay: 5, paymentDueDay: 25 }) {
  const e = await createTestEnv({ now: '2026-09-02T18:00:00.000Z' });
  const bank = await e.services.accounts.createAccount(e.ctx, { name: 'BBVA', type: 'DEBIT', currency: 'MXN', openingBalance: '30000' });
  const tdc = await e.services.accounts.createAccount(e.ctx, { name: 'Oro', type: 'CREDIT_CARD', currency: 'MXN', openingBalance: '0', creditLimit: '50000', ...card });
  const spend = (amount: string, occurredOn: string) => e.services.transactions.recordExpense(e.ctx, { accountId: tdc.id, amount, occurredOn });
  const pay = (amount: string, occurredOn: string) => e.services.transactions.recordTransfer(e.ctx, { fromAccountId: bank.id, toAccountId: tdc.id, amount, occurredOn });
  const statement = async (today: string) => {
    const snap = await e.services.finance.snapshot(e.ctx);
    return creditCardStatement(snap.accounts.find((a) => a.id === tdc.id)!, snap.transactions, today)!;
  };
  return { ...e, bank, tdc, spend, pay, statement };
}

describe('tarjetas de crédito: corte y pago para no generar intereses', () => {
  it('splits what is owed at the cut-off from purchases for the next statement', async () => {
    const e = await env();
    await e.spend('4000', '2026-08-20');
    await e.spend('1000', '2026-09-05'); // the cut-off day belongs to that statement
    await e.spend('700', '2026-09-10'); // next statement
    let s = await e.statement('2026-09-12');
    expect(s.statementOn).toBe('2026-09-05');
    expect(s.nextStatementOn).toBe('2026-10-05');
    expect(s.dueOn).toBe('2026-09-25');
    expect(s.statementBalanceMinor).toBe(500_000n);
    expect(s.payToAvoidInterestMinor).toBe(500_000n);
    expect(s.newChargesMinor).toBe(70_000n);
    expect(s.currentOwedMinor).toBe(570_000n);
    expect(s.status).toBe('PENDING');

    await e.pay('3000', '2026-09-15');
    s = await e.statement('2026-09-23');
    expect(s.payToAvoidInterestMinor).toBe(200_000n);
    expect(s.status).toBe('DUE_SOON');
    expect((await e.statement('2026-09-26')).status).toBe('OVERDUE');

    await e.pay('2000', '2026-09-24');
    s = await e.statement('2026-09-26');
    expect(s.payToAvoidInterestMinor).toBe(0n);
    expect(s.status).toBe('PAID');
  });

  it('handles a payment day before the cut-off day (due next month) and short months', async () => {
    const e = await env({ statementDay: 31, paymentDueDay: 20 });
    await e.spend('900', '2026-02-10');
    const s = await e.statement('2026-03-02');
    expect(s.statementOn).toBe('2026-02-28');
    expect(s.dueOn).toBe('2026-03-20');
    expect(s.payToAvoidInterestMinor).toBe(90_000n);
    expect(previousMonthlyDate(31, '2026-03-30')).toBe('2026-02-28');
    expect(previousMonthlyDate(31, '2026-03-31')).toBe('2026-03-31');
  });

  it('without a payment day, assumes the usual 20 days after the cut-off', async () => {
    const e = await env({ statementDay: 10 });
    const s = await e.statement('2026-09-12');
    expect(s.dueOn).toBe('2026-09-30');
    expect(s.dueEstimated).toBe(true);
    expect(s.status).toBe('NONE');
  });

  it('reminds at the cut-off, before the deadline and when overdue, once each', async () => {
    const e = await env();
    await e.spend('2500', '2026-09-01');
    const titles = async () => (await e.services.notifications.list(e.ctx)).map((n) => n.title).filter((t) => t.startsWith('Oro'));
    await e.services.obligations.remindCards(e.ctx, '2026-09-06');
    await e.services.obligations.remindCards(e.ctx, '2026-09-06');
    expect(await titles()).toEqual(['Oro: nuevo corte']);
    await e.services.obligations.remindCards(e.ctx, '2026-09-15'); // nothing in between
    await e.services.obligations.remindCards(e.ctx, '2026-09-23');
    await e.services.obligations.remindCards(e.ctx, '2026-09-24');
    await e.services.obligations.remindCards(e.ctx, '2026-09-27');
    expect((await titles()).sort()).toEqual(['Oro: nuevo corte', 'Oro: paga en 2 días', 'Oro: pago vencido'].sort());
    const all = await e.services.notifications.list(e.ctx);
    expect(all.find((n) => n.title === 'Oro: paga en 2 días')!.message).toContain('$2,500');
  });

  it('a paid card gets no reminder', async () => {
    const e = await env();
    await e.spend('2500', '2026-09-01');
    await e.pay('2500', '2026-09-07');
    await e.services.obligations.remindCards(e.ctx, '2026-09-24');
    await e.services.obligations.remindCards(e.ctx, '2026-09-27');
    expect((await e.services.notifications.list(e.ctx)).filter((n) => n.title.startsWith('Oro'))).toHaveLength(0);
  });
});
