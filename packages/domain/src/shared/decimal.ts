import { DomainError } from './errors';
import { minorUnitExponent } from './money';
import type { CurrencyCode } from './money';

/**
 * Fixed-point decimals with 8 fractional digits, stored as bigint (spec §121).
 * Used for asset quantities (1.63519 shares) and per-unit prices. Money totals
 * are always converted back to integer minor units with banker's rounding.
 */
export const DECIMAL_SCALE = 8;
export const DECIMAL_FACTOR = 10n ** BigInt(DECIMAL_SCALE);

/** A fixed-point value scaled by 10^8. */
export type Fixed8 = bigint;

const DECIMAL_RE = /^(\d+)(?:\.(\d+))?$/;

export function parseFixed8(input: string | number, what = 'Cantidad'): Fixed8 {
  const text = (typeof input === 'number' ? numberToPlainString(input) : input).trim().replace(/,/g, '');
  const match = DECIMAL_RE.exec(text);
  if (!match) throw new DomainError('VALIDATION_FAILED', `${what} inválida`);
  const fraction = match[2] ?? '';
  if (fraction.length > DECIMAL_SCALE) {
    throw new DomainError('VALIDATION_FAILED', `${what}: máximo ${DECIMAL_SCALE} decimales`);
  }
  return BigInt(match[1]! + fraction.padEnd(DECIMAL_SCALE, '0'));
}

function numberToPlainString(value: number): string {
  if (!Number.isFinite(value)) return 'NaN';
  // Avoid exponent notation for small numbers such as 1e-7.
  return Math.abs(value) < 1e-6 && value !== 0 ? value.toFixed(DECIMAL_SCALE) : String(value);
}

export function formatFixed8(value: Fixed8, maxDecimals = DECIMAL_SCALE, minDecimals = 0): string {
  const negative = value < 0n;
  const abs = negative ? -value : value;
  const rounded = maxDecimals < DECIMAL_SCALE ? roundHalfEven(abs, 10n ** BigInt(DECIMAL_SCALE - maxDecimals)) * 10n ** BigInt(DECIMAL_SCALE - maxDecimals) : abs;
  const digits = rounded.toString().padStart(DECIMAL_SCALE + 1, '0');
  const whole = digits.slice(0, -DECIMAL_SCALE);
  let fraction = digits.slice(-DECIMAL_SCALE).slice(0, maxDecimals).replace(/0+$/, '');
  if (fraction.length < minDecimals) fraction = fraction.padEnd(minDecimals, '0');
  return `${negative ? '-' : ''}${whole}${fraction ? `.${fraction}` : ''}`;
}

/** Integer division rounding half to even (banker's rounding). */
export function roundHalfEven(numerator: bigint, denominator: bigint): bigint {
  if (denominator === 0n) throw new DomainError('VALIDATION_FAILED', 'División entre cero');
  const negative = (numerator < 0n) !== (denominator < 0n);
  const n = numerator < 0n ? -numerator : numerator;
  const d = denominator < 0n ? -denominator : denominator;
  let q = n / d;
  const r = n % d;
  const twice = r * 2n;
  if (twice > d || (twice === d && q % 2n === 1n)) q += 1n;
  return negative ? -q : q;
}

/** quantity × unit price → money in minor units of `currency`. */
export function multiplyToMinor(quantity: Fixed8, unitPrice: Fixed8, currency: CurrencyCode): bigint {
  const exponent = minorUnitExponent(currency);
  return roundHalfEven(quantity * unitPrice, 10n ** BigInt(2 * DECIMAL_SCALE - exponent));
}

/** amount (minor units) ÷ unit price → quantity (spec §68, "compra por monto"). */
export function quantityForAmount(amountMinor: bigint, unitPrice: Fixed8, currency: CurrencyCode): Fixed8 {
  if (unitPrice <= 0n) throw new DomainError('VALIDATION_FAILED', 'El precio debe ser mayor a cero');
  const exponent = minorUnitExponent(currency);
  return roundHalfEven(amountMinor * 10n ** BigInt(2 * DECIMAL_SCALE - exponent), unitPrice);
}

/** Minor-unit amount ÷ quantity → per-unit price as Fixed8 (e.g. average cost). */
export function unitPriceFromMinor(amountMinor: bigint, quantity: Fixed8, currency: CurrencyCode): Fixed8 {
  if (quantity === 0n) return 0n;
  const exponent = minorUnitExponent(currency);
  return roundHalfEven(amountMinor * 10n ** BigInt(2 * DECIMAL_SCALE - exponent), quantity);
}

/** Money-per-unit converted to Fixed8 unit price (exact). */
export function minorToFixed8(amountMinor: bigint, currency: CurrencyCode): Fixed8 {
  return amountMinor * 10n ** BigInt(DECIMAL_SCALE - minorUnitExponent(currency));
}

/**
 * Ratio as a JS number for presentation only (e.g. percentages). Never feed the
 * result back into money arithmetic.
 */
export function ratio(numerator: bigint, denominator: bigint): number | null {
  if (denominator === 0n) return null;
  return Number(roundHalfEven(numerator * 10n ** 12n, denominator)) / 1e12;
}
