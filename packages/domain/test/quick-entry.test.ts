import { describe, expect, it } from 'vitest';
import type { ParseContext } from '../src';
import { LocalRuleProvider, splitSegments } from '../src';

const categories = [
  { id: 'gas', name: 'Gasolina', kind: 'EXPENSE' as const },
  { id: 'super', name: 'Supermercado', kind: 'EXPENSE' as const },
  { id: 'uber', name: 'Uber / Taxi', kind: 'EXPENSE' as const },
  { id: 'rest', name: 'Restaurantes', kind: 'EXPENSE' as const },
  { id: 'sal', name: 'Salario', kind: 'INCOME' as const },
];
const ctx: ParseContext = {
  today: '2026-09-23', // Wednesday
  baseCurrency: 'MXN',
  categories,
  assets: [{ symbol: 'NBIS', name: 'Nebius Group', currency: 'USD' }, { symbol: 'MSFT', name: 'Microsoft', currency: 'USD' }],
};
const p = new LocalRuleProvider();

describe('quick entry (local rules)', () => {
  it('parses "340 gasolina" and "850 Costco"', () => {
    const [a] = p.parse('340 gasolina', ctx).entries;
    expect(a).toMatchObject({ kind: 'transaction', type: 'EXPENSE', amount: '340', categoryId: 'gas', merchant: null, occurredOn: '2026-09-23', needsReview: false });
    const [b] = p.parse('850 Costco', ctx).entries;
    expect(b).toMatchObject({ type: 'EXPENSE', amount: '850', merchant: 'Costco', categoryId: 'super' });
  });

  it('parses income with "mil" and relative dates', () => {
    expect(p.parse('Recibí 18 mil de nómina', ctx).entries[0]).toMatchObject({ type: 'INCOME', amount: '18000', categoryId: 'sal' });
    expect(p.parse('Ayer gasté 780 en HEB', ctx).entries[0]).toMatchObject({ amount: '780', merchant: 'HEB', categoryId: 'super', occurredOn: '2026-09-22' });
    expect(p.parse('El sábado pagué 1,200 de gasolina', ctx).entries[0]).toMatchObject({ amount: '1200', categoryId: 'gas', occurredOn: '2026-09-19' });
  });

  it('splits several movements in one sentence', () => {
    const r = p.parse('Gasté 250 de Uber y 430 cenando', ctx);
    expect(r.entries).toHaveLength(2);
    expect(r.entries[0]).toMatchObject({ amount: '250', merchant: 'Uber', categoryId: 'uber' });
    expect(r.entries[1]).toMatchObject({ amount: '430', merchant: null, categoryId: 'rest', type: 'EXPENSE' });
    expect(p.parse('Gasté 400 de gasolina, 250 en Starbucks y 900 en Costco', ctx).entries).toHaveLength(3);
    expect(splitSegments('pagué 1,250.50 de luz')).toEqual(['pagué 1,250.50 de luz']);
  });

  it('flags unknown categories for review instead of guessing', () => {
    const [e] = p.parse('570 Lonier', ctx).entries;
    expect(e).toMatchObject({ merchant: 'Lonier', categoryId: null, needsReview: true });
    const withMemory = p.parse('570 Lonier', { ...ctx, rememberedCategory: (m) => (m === 'Lonier' ? 'rest' : null) }).entries[0];
    expect(withMemory).toMatchObject({ categoryId: 'rest', needsReview: false });
  });

  it('parses investment shorthand and sentences (spec §65, §66, §98)', () => {
    for (const text of ['NBIS 1 239', 'NBIS | 1 | 239', 'Compré 1 NBIS a 239 dólares', 'Compré una NBIS a 239']) {
      expect(p.parse(text, ctx).entries[0]).toMatchObject({ kind: 'investment', operation: 'BUY', symbol: 'NBIS', quantity: '1', unitPrice: '239', currency: 'USD', needsReview: false });
    }
    expect(p.parse('MSFT | 2 | 430.50', ctx).entries[0]).toMatchObject({ symbol: 'MSFT', quantity: '2', unitPrice: '430.5' });
    expect(p.parse('Vendí 1 NBIS a 247', ctx).entries[0]).toMatchObject({ operation: 'SELL', quantity: '1', unitPrice: '247' });
    expect(p.parse('Compré tres acciones de Uber a 72 dólares', ctx).entries[0]).toMatchObject({ symbol: 'UBER', quantity: '3', unitPrice: '72', needsReview: true });
    expect(p.parse('Compré $200 de META a 700', ctx).entries[0]).toMatchObject({ symbol: 'META', quantity: null, amountToInvest: '200', unitPrice: '700' });
  });

  it('marks missing price or ambiguous amounts for confirmation (spec §68, §100)', () => {
    const noPrice = p.parse('Compré $200 de NBIS', ctx).entries[0];
    expect(noPrice).toMatchObject({ kind: 'investment', unitPrice: null, needsReview: true });
    expect(noPrice && 'reasons' in noPrice ? noPrice.reasons : []).toContain('Precio pendiente');
    const ambiguous = p.parse('Compré 500 de Microsoft', ctx).entries[0];
    expect(ambiguous).toMatchObject({ kind: 'investment', symbol: 'MSFT', needsReview: true });
    const sellAll = p.parse('Vendí mi acción de NBIS a 247', ctx).entries[0];
    expect(sellAll).toMatchObject({ operation: 'SELL', quantity: null, needsReview: true });
  });

  it('returns schema-valid output and reports what it could not read', async () => {
    const r = await p.parseTransaction('hola siena', ctx);
    expect(r.entries).toHaveLength(0);
    expect(r.unparsed).toEqual(['hola siena']);
  });
});
