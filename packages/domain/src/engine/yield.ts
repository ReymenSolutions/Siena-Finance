import type { YieldTier } from '../ledger/model';

/** What each tier of an account earns at the current balance. */
export interface YieldTierPortion {
  readonly fromMinor: bigint;
  /** Null: no upper limit. */
  readonly toMinor: bigint | null;
  readonly rateBps: number;
  /** Part of the balance that falls in this tier. */
  readonly balanceMinor: bigint;
  readonly annualMinor: bigint;
}

export interface YieldEstimate {
  /** Simple annual interest at today's balance and rates, before taxes. */
  readonly annualMinor: bigint;
  readonly monthlyMinor: bigint;
  readonly dailyMinor: bigint;
  /** Blended rate over the whole balance (13% on 25k + 6.8% on the rest → between both). */
  readonly effectiveRateBps: number;
  readonly tiers: readonly YieldTierPortion[];
}

const div = (a: bigint, b: bigint): bigint => (a >= 0n ? (a + b / 2n) / b : -((-a + b / 2n) / b));

/**
 * Estimated interest by tiers, as SOFIPOs and digital banks pay it: the
 * first $25,000 at 13% and the rest at 6.8% means $25,000 × 13% plus
 * (balance − $25,000) × 6.8%. Tiers are in order; a balance above the last
 * tier with a limit earns nothing more. A zero or negative balance earns 0.
 * Estimates only: real interest is paid daily and compounds, and rates change.
 */
export function estimateYield(balanceMinor: bigint, tiers: readonly YieldTier[]): YieldEstimate {
  let remaining = balanceMinor > 0n ? balanceMinor : 0n;
  let from = 0n;
  let annual = 0n;
  const portions: YieldTierPortion[] = [];
  for (const tier of tiers) {
    const room = tier.upToMinor === null ? remaining : tier.upToMinor > from ? tier.upToMinor - from : 0n;
    const inTier = remaining < room ? remaining : room;
    const earned = div(inTier * BigInt(tier.rateBps), 10000n);
    portions.push({ fromMinor: from, toMinor: tier.upToMinor, rateBps: tier.rateBps, balanceMinor: inTier, annualMinor: earned });
    annual += earned;
    remaining -= inTier;
    if (tier.upToMinor === null) break;
    from = tier.upToMinor;
  }
  const base = balanceMinor > 0n ? balanceMinor : 0n;
  return {
    annualMinor: annual,
    monthlyMinor: div(annual, 12n),
    dailyMinor: div(annual, 365n),
    effectiveRateBps: base > 0n ? Number(div(annual * 10000n, base)) : tiers[0]?.rateBps ?? 0,
    tiers: portions,
  };
}
