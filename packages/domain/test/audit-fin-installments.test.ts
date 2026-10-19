import { describe, expect, it } from 'vitest';
import { calendarEvents, deferredInstallmentsMinor, installmentProgress, installmentStatus, occurrenceAmountMinor, occurrencesBetween, splitInstallments } from '../src';
import { createTestEnv } from '../src/testing/env';

// FIN-004: the payments of a purchase a meses must add up to its principal, in minor units.
async function env(currency: 'MXN' | 'JPY' = 'MXN') {
  const e = await createTestEnv({ now: '2026-09-02T18:00:00.000Z', baseCurrency: currency });
  const bank = await e.services.accounts.createAccount(e.ctx, { name: 'Banco', type: 'DEBIT', currency, openingBalance: '300000' });
  const card = await e.services.accounts.createAccount(e.ctx, { name: 'Oro', type: 'CREDIT_CARD', currency, openingBalance: '0', creditLimit: '500000', statementDay: 5, paymentDueDay: 25 });
  return { ...e, bank, card };
}

describe('FIN-004: las mensualidades suman el principal', () => {
  it.each([
    [10_000n, 3, 3_333n, 3_334n],
    [10_000n, 6, 1_667n, 1_665n],
    [15n, 10, 1n, 6n],
    [3n, 3, 1n, 1n],
  ])('split %s en %s pagos', (total, months, payment, last) => {
    const s = splitInstallments(total, months)!;
    expect(s).toEqual({ paymentMinor: payment, lastMinor: last });
    expect(s.paymentMinor * BigInt(months - 1) + s.lastMinor).toBe(total);
    expect(s.lastMinor).toBeGreaterThan(0n);
  });
  it('rechaza un total menor a una unidad menor por pago (0.01 en 3 meses)', () => {
    expect(splitInstallments(1n, 3)).toBeNull();
  });

  it('100/3: el plan guarda el principal y registrar todos los pagos suma exactamente 100', async () => {
    const e = await env();
    const rule = await e.services.recurring.createInstallmentPlan(e.ctx, { name: 'Libro', cardAccountId: e.card.id, fromAccountId: e.bank.id, amount: '100', months: 3, purchaseOn: '2026-09-02' });
    expect(rule.installmentTotalMinor).toBe(10_000n);
    const dates = occurrencesBetween(rule, rule.startOn, rule.endOn!);
    expect(dates).toHaveLength(3);
    const amounts = dates.map((d) => occurrenceAmountMinor(rule, d));
    expect(amounts).toEqual([3_333n, 3_333n, 3_334n]);
    // Calendar and the deferred balance read the same amounts.
    const events = calendarEvents({ rules: [rule], transactions: [], accounts: [] }, { start: rule.startOn, end: rule.endOn! }, '2026-09-02');
    expect(events.filter((x) => x.ruleId === rule.id).map((x) => x.amountMinor)).toEqual(amounts);
    expect(deferredInstallmentsMinor(e.card, [rule], rule.startOn)).toBe(6_667n);
    // Really recorded: the bank pays exactly the principal in total.
    const before = (await e.services.finance.snapshot(e.ctx)).transactions.length;
    for (const d of dates) await e.services.transactions.recordOccurrence(e.ctx, rule, d, {});
    const snap = await e.services.finance.snapshot(e.ctx);
    const paid = snap.transactions.filter((t) => t.recurringRuleId === rule.id).reduce((n, t) => n + t.amountMinor, 0n);
    expect(snap.transactions.length - before).toBe(3);
    expect(paid).toBe(10_000n);
  });

  it('JPY (sin decimales): 100/6 suma exactamente 100', async () => {
    const e = await env('JPY');
    const rule = await e.services.recurring.createInstallmentPlan(e.ctx, { name: 'Libro', cardAccountId: e.card.id, fromAccountId: e.bank.id, amount: '100', months: 6, purchaseOn: '2026-09-02' });
    const dates = occurrencesBetween(rule, rule.startOn, rule.endOn!);
    expect(dates.reduce((n, d) => n + occurrenceAmountMinor(rule, d), 0n)).toBe(100n);
  });

  it('reglas guardadas antes (sin principal) siguen cobrando el mismo importe cada mes', () => {
    const legacy = { installmentMonths: 3, installmentTotalMinor: null, amountMinor: 3_333n, endOn: '2026-11-25' } as never;
    expect(occurrenceAmountMinor(legacy, '2026-11-25')).toBe(3_333n);
  });

  it('un plan de 0.01 en 3 meses se rechaza con un mensaje claro', async () => {
    const e = await env();
    await expect(e.services.recurring.createInstallmentPlan(e.ctx, { name: 'x', cardAccountId: e.card.id, fromAccountId: e.bank.id, amount: '0.01', months: 3, purchaseOn: '2026-09-02' })).rejects.toThrow(/demasiado pequeño/);
  });
});

describe('FIN-005: «pagado» sale del libro, no solo del calendario', () => {
  async function plan() {
    const e = await env();
    const rule = await e.services.recurring.createInstallmentPlan(e.ctx, { name: 'Tele', cardAccountId: e.card.id, fromAccountId: e.bank.id, amount: '300', months: 3, purchaseOn: '2026-09-02' });
    const dates = occurrencesBetween(rule, rule.startOn, rule.endOn!);
    const txs = async () => (await e.services.finance.snapshot(e.ctx)).transactions;
    return { e, rule, dates, txs };
  }
  it('cero pagos registrados: nada aparece pagado y las vencidas se ven como vencidas', async () => {
    const { rule, dates, txs } = await plan();
    const s = installmentStatus(rule, '2027-09-01', await txs());
    expect(s).toMatchObject({ total: 3, paid: 0, overdue: 3, remaining: 3, nextDueOn: dates[0], nextOn: null });
    // El calendario por sí solo sigue diciendo «pagadas» (no es el estado de pago).
    expect(installmentProgress(rule, '2027-09-01')).toMatchObject({ paid: 3, remaining: 0 });
  });
  it('pago parcial, tardío y fuera de secuencia', async () => {
    const { e, rule, dates, txs } = await plan();
    await e.services.transactions.recordOccurrence(e.ctx, rule, dates[1]!, {}); // la segunda primero
    let s = installmentStatus(rule, dates[1]!, await txs());
    expect(s).toMatchObject({ paid: 1, overdue: 1, remaining: 2, nextDueOn: dates[0] });
    await e.services.transactions.recordOccurrence(e.ctx, rule, dates[0]!, {}); // la primera, tarde
    s = installmentStatus(rule, dates[1]!, await txs());
    expect(s).toMatchObject({ paid: 2, overdue: 0, remaining: 1, nextDueOn: null, nextOn: dates[2] });
  });
  it('borrar un pago registrado lo devuelve a pendiente', async () => {
    const { e, rule, dates, txs } = await plan();
    const tx = await e.services.transactions.recordOccurrence(e.ctx, rule, dates[0]!, {});
    expect(installmentStatus(rule, dates[0]!, await txs()).paid).toBe(1);
    await e.services.transactions.deleteTransaction(e.ctx, tx.id);
    expect(installmentStatus(rule, dates[0]!, await txs())).toMatchObject({ paid: 0, overdue: 1 });
  });
});
