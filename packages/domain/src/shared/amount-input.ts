/**
 * Live formatting for amount fields: the person types plain digits and the
 * field shows `5,000.5` while they type (the UI adds `$`, the missing
 * decimals and the currency code around it). The canonical value is the raw
 * decimal string (`5000.5`), which `parseMoney` turns into integer minor units
 * without floating point.
 *
 * `applyAmountEdit` works from the text before and after a keystroke, so the
 * caret lands next to the same digit it was next to, whatever the platform
 * reports about selection events or their order.
 */

export interface AmountInputOptions {
  /** Decimals the currency allows (2 for MXN/USD/EUR, 0 for JPY). */
  readonly decimals: number;
  readonly allowNegative?: boolean;
}

export interface AmountEdit {
  /** Canonical value: digits, at most one `.`, optional leading `-`. No grouping. */
  readonly raw: string;
  /** What the input shows: `raw` with thousands separators. */
  readonly formatted: string;
  /** Caret position inside `formatted`. */
  readonly caret: number;
}

/** 13 integer digits keeps any amount in minor units below Number.MAX_SAFE_INTEGER. */
export const MAX_AMOUNT_INTEGER_DIGITS = 13;

/** Adds thousands separators to a canonical raw amount: `-12500.5` → `-12,500.5`. */
export function formatAmountInput(raw: string): string {
  const negative = raw.startsWith('-');
  const body = negative ? raw.slice(1) : raw;
  const dot = body.indexOf('.');
  const int = dot === -1 ? body : body.slice(0, dot);
  const grouped = int.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return (negative ? '-' : '') + grouped + (dot === -1 ? '' : body.slice(dot));
}

/** Decimals still missing to show the full amount: `5000` → `.00`, `12500.5` → `0`, `` → `0.00`. */
export function missingAmountDecimals(raw: string, decimals: number): string {
  if (decimals === 0) return raw === '' || raw === '-' ? '0' : '';
  const body = raw.replace(/^-/, '');
  if (body === '') return `0.${'0'.repeat(decimals)}`;
  const dot = body.indexOf('.');
  if (dot === -1) return `.${'0'.repeat(decimals)}`;
  return '0'.repeat(Math.max(0, decimals - (body.length - dot - 1)));
}

interface Kept {
  readonly ch: string;
  /** Index in the edited text the character came from (fractional for inserted ones). */
  readonly src: number;
}

/** Keeps only what an amount can contain, remembering where each character came from. */
function sanitize(text: string, options: AmountInputOptions): Kept[] {
  const out: Kept[] = [];
  let negative: Kept | null = null;
  let seenDot = false;
  let intDigits = 0;
  let decDigits = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (ch === '-') {
      if (options.allowNegative && out.length === 0 && !negative) negative = { ch, src: i };
      continue;
    }
    if (ch === '.') {
      if (seenDot || options.decimals === 0) continue;
      seenDot = true;
      if (intDigits === 0) out.push({ ch: '0', src: i - 0.5 });
      out.push({ ch, src: i });
      continue;
    }
    if (ch < '0' || ch > '9') continue;
    if (seenDot) {
      if (decDigits >= options.decimals) continue;
      decDigits++;
      out.push({ ch, src: i });
      continue;
    }
    // No leading zeros: "05" → "5", but "0" and "0.5" stay.
    if (intDigits === 1 && out[out.length - 1]?.ch === '0') {
      out[out.length - 1] = { ch, src: i };
      continue;
    }
    if (intDigits >= MAX_AMOUNT_INTEGER_DIGITS) continue;
    intDigits++;
    out.push({ ch, src: i });
  }
  return negative ? [negative, ...out] : out;
}

/**
 * Applies one edit. `previous` is what the field showed, `next` what the text
 * input reports after the keystroke (or paste).
 */
export function applyAmountEdit(previous: string, next: string, options: AmountInputOptions): AmountEdit {
  // Where the edit happened: common prefix and suffix of both texts.
  let prefix = 0;
  const max = Math.min(previous.length, next.length);
  while (prefix < max && previous[prefix] === next[prefix]) prefix++;
  let suffix = 0;
  while (suffix < max - prefix && previous[previous.length - 1 - suffix] === next[next.length - 1 - suffix]) suffix++;
  const inserted = next.slice(prefix, next.length - suffix);
  const removed = previous.slice(prefix, previous.length - suffix);

  let text = next;
  let caret = next.length - suffix;
  if (inserted === '' && removed === ',' && prefix > 0) {
    // Backspace over a thousands separator deletes the digit before it.
    text = previous.slice(0, prefix - 1) + previous.slice(prefix + 1);
    caret = prefix - 1;
  } else if (inserted === ',' && removed === '') {
    // Keyboards that show "," as the decimal key: treat it as the decimal point.
    text = next.slice(0, prefix) + '.' + next.slice(prefix + 1);
  }

  const kept = sanitize(text, options);
  const raw = kept.map((k) => k.ch).join('');
  const before = kept.filter((k) => k.src < caret).length;
  const formatted = formatAmountInput(raw);
  return { raw, formatted, caret: caretAfter(formatted, before) };
}

/** Position right after the `count`-th non-separator character of `formatted`. */
function caretAfter(formatted: string, count: number): number {
  if (count <= 0) return 0;
  let seen = 0;
  for (let i = 0; i < formatted.length; i++) {
    if (formatted[i] !== ',') seen++;
    if (seen === count) return i + 1;
  }
  return formatted.length;
}
