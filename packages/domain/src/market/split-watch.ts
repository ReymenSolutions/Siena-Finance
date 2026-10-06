/**
 * A stock split (or reverse split) shows up as a price that jumps by a whole factor overnight while the
 * position's value does not. Providers quote the new price at once, so Siena would show a huge fake gain
 * or loss until the split is registered. This spots that jump so the person can be told to review it.
 */

export interface SplitHint {
  /** new price / old price. */
  readonly factor: number;
  /** The likely split as the broker states it (numerator:denominator), when the factor is close to a whole number. */
  readonly suggestion: { readonly numerator: number; readonly denominator: number } | null;
}

/** A price that moved at least this far (up or down) between two quotes is worth a look. */
const MIN_JUMP = 1.8;
const MAX_WHOLE = 20;
const WHOLE_TOLERANCE = 0.08;

/** Parses a price as a plain number for comparison only (never for money). */
export function splitHint(oldPrice: number, newPrice: number): SplitHint | null {
  if (!(oldPrice > 0) || !(newPrice > 0) || !Number.isFinite(oldPrice) || !Number.isFinite(newPrice)) return null;
  const factor = newPrice / oldPrice;
  const jump = factor >= 1 ? factor : 1 / factor;
  if (jump < MIN_JUMP) return null;
  const whole = Math.round(jump);
  const fits = whole >= 2 && whole <= MAX_WHOLE && Math.abs(jump - whole) / whole <= WHOLE_TOLERANCE;
  if (!fits) return { factor, suggestion: null };
  // Price went up N times: fewer units, each worth more (reverse split 1:N). Down: more units (split N:1).
  return { factor, suggestion: factor >= 1 ? { numerator: 1, denominator: whole } : { numerator: whole, denominator: 1 } };
}
