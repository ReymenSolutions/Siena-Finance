import { DomainError } from './errors';

/**
 * Money is stored as integer minor units (bigint) — never binary floats
 * (spec §120). The currency determines how many minor units make one major unit.
 */

const MINOR_UNIT_EXPONENTS: Readonly<Record<string, number>> = {
  MXN: 2,
  USD: 2,
  EUR: 2,
  GBP: 2,
  CAD: 2,
  JPY: 0,
};

export type CurrencyCode = string;

export interface Money {
  readonly amountMinor: bigint;
  readonly currency: CurrencyCode;
}

const CURRENCY_RE = /^[A-Z]{3}$/;

export function isSupportedCurrency(code: string): boolean {
  return CURRENCY_RE.test(code) && code in MINOR_UNIT_EXPONENTS;
}

export function minorUnitExponent(currency: CurrencyCode): number {
  const exponent = MINOR_UNIT_EXPONENTS[currency];
  if (exponent === undefined) {
    throw new DomainError('VALIDATION_FAILED', `Moneda no soportada: ${currency}`);
  }
  return exponent;
}

// A trailing dot ("5000.") is what an amount looks like while the decimals are being typed.
const DECIMAL_RE = /^(\d+)(?:\.(\d*))?$/;

/**
 * Parses a positive or zero decimal amount ("340", "427.68", "1,250.5") into
 * minor units without going through floating point.
 */
export function parseMoney(input: string | number, currency: CurrencyCode): Money {
  const exponent = minorUnitExponent(currency);
  const text = (typeof input === 'number' ? String(input) : input).trim().replace(/,/g, '');
  const match = DECIMAL_RE.exec(text);
  if (!match) {
    throw new DomainError('VALIDATION_FAILED', 'Monto inválido');
  }
  const whole = match[1]!;
  const fraction = match[2] ?? '';
  if (fraction.length > exponent) {
    throw new DomainError('VALIDATION_FAILED', `El monto admite como máximo ${exponent} decimales`);
  }
  const amountMinor = BigInt(whole + fraction.padEnd(exponent, '0'));
  return { amountMinor, currency };
}

export function formatMinor(amountMinor: bigint, currency: CurrencyCode): string {
  const exponent = minorUnitExponent(currency);
  const negative = amountMinor < 0n;
  const digits = (negative ? -amountMinor : amountMinor).toString().padStart(exponent + 1, '0');
  const whole = exponent === 0 ? digits : digits.slice(0, -exponent);
  const fraction = exponent === 0 ? '' : `.${digits.slice(-exponent)}`;
  return `${negative ? '-' : ''}${whole}${fraction}`;
}
