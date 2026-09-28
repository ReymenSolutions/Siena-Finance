import { describe, expect, it } from 'vitest';
import { estimateYield } from '../src';
import { createTestEnv } from '../src/testing/env';

const NU = [{ upToMinor: 2_500_000n, rateBps: 1300 }, { upToMinor: null, rateBps: 680 }];

describe('rendimientos por tramos (SOFIPOs)', () => {
  it('first $25,000 at 13%, the rest at 6.8%', () => {
    // 25,000 × 13% = 3,250 ; 15,000 × 6.8% = 1,020 → 4,270 al año.
    const e = estimateYield(4_000_000n, NU);
    expect(e.annualMinor).toBe(427_000n);
    expect(e.monthlyMinor).toBe(35_583n);
    expect(e.dailyMinor).toBe(1_170n);
    expect(e.effectiveRateBps).toBe(1068);
    expect(e.tiers.map((t) => t.balanceMinor)).toEqual([2_500_000n, 1_500_000n]);
  });

  it('below the first limit only the first rate applies; nothing on a zero or negative balance', () => {
    expect(estimateYield(1_000_000n, NU).annualMinor).toBe(130_000n);
    expect(estimateYield(1_000_000n, NU).effectiveRateBps).toBe(1300);
    expect(estimateYield(0n, NU).annualMinor).toBe(0n);
    expect(estimateYield(-500n, NU).annualMinor).toBe(0n);
  });

  it('a balance above a last tier with a limit earns nothing more', () => {
    const capped = [{ upToMinor: 1_000_000n, rateBps: 1500 }];
    expect(estimateYield(5_000_000n, capped).annualMinor).toBe(150_000n);
    expect(estimateYield(5_000_000n, capped).effectiveRateBps).toBe(300);
  });

  it('three tiers', () => {
    const t = [{ upToMinor: 1_000_000n, rateBps: 1500 }, { upToMinor: 5_000_000n, rateBps: 1000 }, { upToMinor: null, rateBps: 500 }];
    // 10,000 × 15% + 40,000 × 10% + 10,000 × 5% = 1,500 + 4,000 + 500
    expect(estimateYield(6_000_000n, t).annualMinor).toBe(600_000n);
  });

  it('the service validates tiers, records when rates changed and refuses them where no yield applies', async () => {
    const e = await createTestEnv({ now: '2026-09-28T18:00:00.000Z' });
    const nu = await e.services.accounts.createAccount(e.ctx, {
      name: 'Nu', type: 'HIGH_YIELD', currency: 'MXN', institution: 'Nu', openingBalance: '40000',
      yieldTiers: [{ upTo: '25,000', rate: '13' }, { upTo: null, rate: '6.8' }],
    });
    expect(nu.yieldTiers).toEqual(NU);
    expect(nu.yieldRatesOn).toBe('2026-09-28');
    // New savings default to not spendable.
    expect(nu.includeInLiquidity).toBe(false);

    e.clock.set('2026-10-15T18:00:00.000Z');
    // Same rates: the date stays. New rates: the date moves.
    expect((await e.services.accounts.updateAccount(e.ctx, nu.id, { name: 'Nu cajita', yieldTiers: [{ upTo: '25000', rate: '13' }, { upTo: null, rate: '6.80' }] })).yieldRatesOn).toBe('2026-09-28');
    const changed = await e.services.accounts.updateAccount(e.ctx, nu.id, { yieldTiers: [{ upTo: '25000', rate: '12.5' }, { upTo: null, rate: '6.8' }] });
    expect(changed.yieldTiers?.[0]?.rateBps).toBe(1250);
    expect(changed.yieldRatesOn).toBe('2026-10-15');

    await expect(e.services.accounts.updateAccount(e.ctx, nu.id, { yieldTiers: [{ upTo: null, rate: '13' }, { upTo: '25000', rate: '6.8' }] })).rejects.toThrow(/último tramo/);
    await expect(e.services.accounts.updateAccount(e.ctx, nu.id, { yieldTiers: [{ upTo: '25000', rate: '13' }, { upTo: '10000', rate: '6.8' }] })).rejects.toThrow(/mayor/);
    await expect(e.services.accounts.updateAccount(e.ctx, nu.id, { yieldTiers: [{ upTo: null, rate: '130' }] })).rejects.toMatchObject({ details: { issues: [{ message: 'La tasa no puede pasar de 100%' }] } });
    await expect(
      e.services.accounts.createAccount(e.ctx, { name: 'Tarjeta', type: 'CREDIT_CARD', currency: 'MXN', yieldTiers: [{ upTo: null, rate: '10' }] }),
    ).rejects.toThrow(/no genera rendimientos/);
  });
});
