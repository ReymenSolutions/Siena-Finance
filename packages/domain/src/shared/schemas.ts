import { z } from 'zod';
import { isLocalDate } from './dates';
import { isSupportedCurrency } from './money';

export const amountField = z.union([z.string(), z.number()]);
export const localDateField = z.string().refine(isLocalDate, 'Fecha inválida');
export const currencyField = z.string().refine(isSupportedCurrency, 'Moneda no soportada');
/**
 * 13–19 digits (spaces or dashes allowed) that pass the Luhn check: a full card
 * number. Siena never stores those (docs/security.md §30); names and notes are
 * rejected with a clear message instead.
 */
export function containsCardNumber(text: string): boolean {
  for (const m of text.matchAll(/(?:\d[ -]?){12,18}\d/g)) {
    const digits = m[0].replace(/\D/g, '');
    if (digits.length < 13 || digits.length > 19) continue;
    let sum = 0;
    for (let i = 0; i < digits.length; i++) {
      let d = Number(digits[digits.length - 1 - i]);
      if (i % 2 === 1) {
        d *= 2;
        if (d > 9) d -= 9;
      }
      sum += d;
    }
    if (sum % 10 === 0) return true;
  }
  return false;
}

const NO_CARDS = 'No guardes números de tarjeta completos. Para identificarla usa un nombre como «BBVA Débito».';

/** Required free text (names). Trimmed, bounded, never a card number. */
export const nameText = (max: number) => z.string().trim().min(1).max(max).refine((v) => !containsCardNumber(v), NO_CARDS);

export const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .refine((v) => !containsCardNumber(v), NO_CARDS)
    .optional()
    .nullable()
    .transform((v) => (v ? v : null));
