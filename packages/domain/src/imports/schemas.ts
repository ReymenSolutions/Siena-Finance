import { z } from 'zod';
import { DomainError } from '../shared/errors';
import { isSupportedCurrency } from '../shared/money';
import { PAYMENT_METHODS } from './model';

/** Default ceiling for one imported purchase (configurable per call). */
export const DEFAULT_MAX_IMPORT_AMOUNT = 1_000_000;

// Control characters and bidi overrides never reach the ledger.
// eslint-disable-next-line no-control-regex
const UNSAFE = /[\u0000-\u001f\u007f-\u009f‪-‮⁦-⁩]/g;

/** Text from a Shortcut: unsafe characters removed, spaces collapsed, length capped. */
export const safeText = (max: number) =>
  z
    .string()
    .max(max * 4)
    .transform((s) => s.replace(UNSAFE, ' ').replace(/\s+/g, ' ').trim().slice(0, max));

const coordinate = (limit: number) => z.union([z.number(), z.string().trim().regex(/^-?\d+(\.\d+)?$/).transform(Number)]).pipe(z.number().min(-limit).max(limit));

const locationSchema = z.object({
  latitude: coordinate(90),
  longitude: coordinate(180),
  accuracy: z.union([z.number(), z.string().regex(/^\d+(\.\d+)?$/).transform(Number)]).pipe(z.number().min(0).max(100_000)).nullable().optional(),
  formattedAddress: safeText(200).nullable().optional(),
});
export type ImportLocation = z.output<typeof locationSchema>;

/**
 * What an iOS Shortcut may send. Only `eventId` and `amount` are required;
 * iOS does not always provide the rest (see docs/apple-pay-shortcuts.md).
 * Validated on the relay and again on the phone: never trusted as is.
 */
export const shortcutEventSchema = z.object({
  eventId: z.string().trim().min(8).max(100).regex(/^[A-Za-z0-9._:-]+$/, 'eventId inválido'),
  amount: z.union([z.number(), z.string().max(40)]),
  currency: z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/, 'Moneda ISO 4217').nullable().optional(),
  merchant: safeText(120).nullable().optional(),
  /** Wallet's name for the card (e.g. «Nu Mastercard Gold»): picks the account. Never a card number. */
  card: safeText(80).nullable().optional(),
  transactionDate: z.string().max(40).nullable().optional(),
  paymentMethod: z.enum(PAYMENT_METHODS).default('APPLE_PAY'),
  source: z.string().max(40).optional(),
  /** Validated separately: a bad location never blocks the purchase. */
  location: z.unknown().optional(),
  isTest: z.boolean().default(false),
});
export type ShortcutEventInput = z.input<typeof shortcutEventSchema>;

export interface ParsedShortcutEvent {
  readonly eventId: string;
  readonly amount: string;
  readonly currency: string | null;
  readonly merchant: string | null;
  readonly card: string | null;
  readonly occurredAt: string | null;
  readonly paymentMethod: (typeof PAYMENT_METHODS)[number];
  readonly location: ImportLocation | null;
  readonly isTest: boolean;
  /** Parts that were present but unusable and dropped (e.g. `location`). */
  readonly dropped: readonly string[];
}

const SYMBOL_CURRENCY: readonly [RegExp, string][] = [
  [/MX\$|MXN/i, 'MXN'],
  [/US\$|USD/i, 'USD'],
  [/€|EUR/i, 'EUR'],
];

/**
 * Amounts as Shortcuts may format them: 349.9, "349.90", "$349.90",
 * "MX$1,234.50", "1.234,50 €", "USD 12". Returns a canonical decimal string
 * (never a float) and the currency if the text carried one.
 */
export function parseShortcutAmount(value: number | string, max = DEFAULT_MAX_IMPORT_AMOUNT): { amount: string; currency: string | null } {
  let text = typeof value === 'number' ? (Number.isFinite(value) ? String(value) : '') : value.trim();
  let currency: string | null = null;
  for (const [re, code] of SYMBOL_CURRENCY) {
    if (re.test(text)) {
      currency = code;
      break;
    }
  }
  const code = /\b([A-Z]{3})\b/.exec(text)?.[1];
  if (!currency && code && isSupportedCurrency(code)) currency = code;
  const firstDigit = text.search(/\d/);
  if (firstDigit > 0 && /[-−(]/.test(text.slice(0, firstDigit))) throw new DomainError('VALIDATION_FAILED', 'El importe debe ser positivo');
  text = text.replace(/[^\d.,]/g, '');
  if (!/\d/.test(text)) throw new DomainError('VALIDATION_FAILED', 'Falta el importe o no se entiende');
  const lastDot = text.lastIndexOf('.');
  const lastComma = text.lastIndexOf(',');
  let decimalSep: string | null = null;
  if (lastDot !== -1 && lastComma !== -1) decimalSep = lastDot > lastComma ? '.' : ',';
  else if (lastComma !== -1) decimalSep = /,\d{1,2}$/.test(text) ? ',' : null;
  else if (lastDot !== -1) decimalSep = /\.\d{1,3}$/.test(text) && !/\.\d{3}$/.test(text) ? '.' : /^\d{1,3}(\.\d{3})+$/.test(text) ? null : '.';
  const [intPart, decPart = ''] = decimalSep ? [text.slice(0, text.lastIndexOf(decimalSep)), text.slice(text.lastIndexOf(decimalSep) + 1)] : [text, ''];
  const int = intPart.replace(/[.,]/g, '').replace(/^0+(?=\d)/, '') || '0';
  const dec = decPart.replace(/[.,]/g, '');
  if (dec.length > 2) throw new DomainError('VALIDATION_FAILED', 'El importe tiene demasiados decimales');
  const amount = dec ? `${int}.${dec}` : int;
  const numeric = Number(amount);
  if (!(numeric > 0)) throw new DomainError('VALIDATION_FAILED', 'El importe debe ser mayor a cero');
  if (numeric > max) throw new DomainError('VALIDATION_FAILED', `El importe supera el máximo permitido (${max})`);
  return { amount, currency };
}

/** Parses an event, degrading gracefully: optional parts that are invalid are dropped, not fatal. */
export function parseShortcutEvent(raw: unknown, options: { maxAmount?: number | undefined; now?: Date } = {}): ParsedShortcutEvent {
  const result = shortcutEventSchema.safeParse(raw);
  if (!result.success) {
    const first = result.error.issues[0];
    throw new DomainError('VALIDATION_FAILED', first ? `${first.path.join('.') || 'payload'}: ${first.message}` : 'Payload inválido');
  }
  const data = result.data;
  const dropped: string[] = [];
  const { amount, currency: detected } = parseShortcutAmount(data.amount, options.maxAmount);
  const currency = data.currency ?? detected;
  if (currency && !isSupportedCurrency(currency)) throw new DomainError('VALIDATION_FAILED', `Moneda no soportada: ${currency}`);

  let occurredAt: string | null = null;
  if (data.transactionDate) {
    const t = Date.parse(data.transactionDate);
    const now = (options.now ?? new Date()).getTime();
    // Future dates or very old ones are not trusted: "now" is used instead.
    if (Number.isFinite(t) && t <= now + 5 * 60_000 && t >= now - 7 * 86_400_000) occurredAt = new Date(t).toISOString();
    else dropped.push('transactionDate');
  }

  let location: ImportLocation | null = null;
  if (data.location !== undefined && data.location !== null) {
    const loc = locationSchema.safeParse(data.location);
    if (loc.success) location = loc.data;
    else dropped.push('location');
  }

  return {
    eventId: data.eventId,
    amount,
    currency,
    merchant: data.merchant ? data.merchant : null,
    card: data.card ? data.card : null,
    occurredAt,
    paymentMethod: data.paymentMethod,
    location,
    isTest: data.isTest,
    dropped,
  };
}
