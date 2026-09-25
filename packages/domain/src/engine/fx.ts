import type { ExchangeRate } from '../settings/model';
import type { LocalDate } from '../shared/dates';
import { DECIMAL_FACTOR, parseFixed8, roundHalfEven } from '../shared/decimal';
import type { CurrencyCode } from '../shared/money';
import { minorUnitExponent } from '../shared/money';

/** Base currency plus the manual rates known for other currencies. */
export interface FxTable {
  readonly baseCurrency: CurrencyCode;
  readonly rates: readonly ExchangeRate[];
}

/** Latest active rate for `currency` effective on or before `on` (or the latest overall). */
export function findRate(fx: FxTable, currency: CurrencyCode, on?: LocalDate): ExchangeRate | null {
  let best: ExchangeRate | null = null;
  for (const rate of fx.rates) {
    if (rate.deletedAt !== null || rate.currency !== currency) continue;
    if (on !== undefined && rate.effectiveOn > on) continue;
    if (!best || rate.effectiveOn > best.effectiveOn || (rate.effectiveOn === best.effectiveOn && rate.updatedAt > best.updatedAt)) {
      best = rate;
    }
  }
  return best;
}

/** Converts minor units of `from` into minor units of `to` using a decimal rate string. */
export function convertMinor(amountMinor: bigint, from: CurrencyCode, to: CurrencyCode, rate: string): bigint {
  const rate8 = parseFixed8(rate, 'Tipo de cambio');
  const scaleFrom = 10n ** BigInt(minorUnitExponent(from));
  const scaleTo = 10n ** BigInt(minorUnitExponent(to));
  return roundHalfEven(amountMinor * rate8 * scaleTo, DECIMAL_FACTOR * scaleFrom);
}

/**
 * Converts to the base currency. Returns null when no rate is known — callers
 * must surface that instead of guessing (spec §132).
 */
export function toBase(fx: FxTable, amountMinor: bigint, currency: CurrencyCode, on?: LocalDate): bigint | null {
  if (currency === fx.baseCurrency) return amountMinor;
  const rate = findRate(fx, currency, on);
  return rate ? convertMinor(amountMinor, currency, fx.baseCurrency, rate.rate) : null;
}

/**
 * Converts between any two currencies through the base currency (e.g. MXN →
 * USD with a USD rate). Null when a needed rate is unknown.
 */
export function convertBetween(fx: FxTable, amountMinor: bigint, from: CurrencyCode, to: CurrencyCode, on?: LocalDate): bigint | null {
  if (from === to) return amountMinor;
  const base = toBase(fx, amountMinor, from, on);
  if (base === null) return null;
  if (to === fx.baseCurrency) return base;
  const rate = findRate(fx, to, on);
  if (!rate) return null;
  const rate8 = parseFixed8(rate.rate, 'Tipo de cambio');
  if (rate8 === 0n) return null;
  const scaleBase = 10n ** BigInt(minorUnitExponent(fx.baseCurrency));
  const scaleTo = 10n ** BigInt(minorUnitExponent(to));
  return roundHalfEven(base * DECIMAL_FACTOR * scaleTo, rate8 * scaleBase);
}
