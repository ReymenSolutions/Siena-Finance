import type { LocalDate } from '@siena/domain';
import { diffDays, formatFixed8, formatMinor, parts, ratio, toLocalDate } from '@siena/domain';
import type { PrivacyLevel } from './prefs';

const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const MONTHS_LONG = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

function group(whole: string): string {
  return whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

export interface MoneyFormat {
  /** Show "+" for positive values. */
  signed?: boolean;
  /** Currency the user thinks in; other currencies get a code suffix. */
  baseCurrency?: string;
  /** Keep ".00". */
  alwaysDecimals?: boolean;
}

/** "$18,450", "-$245.50", "$8,400 USD" — no Intl dependency, exact from minor units. */
export function formatMoney(amountMinor: bigint, currency: string, opts: MoneyFormat = {}): string {
  const negative = amountMinor < 0n;
  const raw = formatMinor(negative ? -amountMinor : amountMinor, currency);
  const [whole = '0', fraction] = raw.split('.');
  const showFraction = fraction !== undefined && (opts.alwaysDecimals || !/^0+$/.test(fraction));
  const body = `$${group(whole)}${showFraction ? `.${fraction}` : ''}`;
  const sign = negative ? '-' : opts.signed && amountMinor > 0n ? '+' : '';
  const suffix = opts.baseCurrency && currency !== opts.baseCurrency ? ` ${currency}` : '';
  return `${sign}${body}${suffix}`;
}

export function maskMoney(currency: string, privacy: PrivacyLevel, baseCurrency?: string): string | null {
  if (privacy === 'normal') return null;
  return `$****${baseCurrency && currency !== baseCurrency ? ` ${currency}` : ''}`;
}

export function formatQuantity(q: bigint): string {
  const [whole = '0', frac] = formatFixed8(q).split('.');
  return `${group(whole)}${frac ? `.${frac}` : ''}`;
}

export function formatPrice(p: bigint): string {
  const [whole = '0', frac = ''] = formatFixed8(p, 6).split('.');
  return `$${group(whole)}.${frac.padEnd(2, '0')}`;
}

export function formatPercent(value: number | null, signed = true): string {
  if (value === null || !Number.isFinite(value)) return '—';
  const pct = value * 100;
  // UI rounds to 2 decimals; the engine keeps full precision (spec §130).
  const text = Math.abs(pct).toFixed(2).replace(/\.?0+$/, '');
  const sign = pct < 0 ? '-' : signed && pct > 0 ? '+' : '';
  return `${sign}${text}%`;
}

export function percentOf(part: bigint, total: bigint): string {
  return formatPercent(ratio(part, total), false);
}

export function formatDay(date: LocalDate, today: LocalDate): string {
  const d = diffDays(date, today);
  if (d === 0) return 'Hoy';
  if (d === 1) return 'Ayer';
  if (d === -1) return 'Mañana';
  const { day, month, year } = parts(date);
  const sameYear = parts(today).year === year;
  return `${day} ${MONTHS[month - 1]}${sameYear ? '' : ` ${year}`}`;
}

export function formatRelative(date: LocalDate, today: LocalDate): string {
  const d = diffDays(today, date);
  if (d === 0) return 'hoy';
  if (d === 1) return 'mañana';
  if (d === -1) return 'ayer';
  if (d > 1) return `en ${d} días`;
  return `hace ${-d} días`;
}

export function formatMonth(date: LocalDate): string {
  const { month, year } = parts(date);
  return `${MONTHS_LONG[month - 1]} ${year}`;
}

export function formatLongDate(date: LocalDate): string {
  const { day, month, year } = parts(date);
  return `${day} de ${MONTHS_LONG[month - 1]} de ${year}`;
}

export function greeting(now: Date): string {
  const h = now.getHours();
  return h < 12 ? 'Buenos días' : h < 19 ? 'Buenas tardes' : 'Buenas noches';
}

/** Minor units → editable decimal string ("1250.5" → "1250.50"). */
export function minorToInput(amountMinor: bigint, currency: string): string {
  return formatMinor(amountMinor, currency);
}

export function formatShortDate(date: LocalDate): string {
  const { day, month } = parts(date);
  return `${day} de ${MONTHS_LONG[month - 1]}`;
}

/** "Hace un momento", "Hace 5 min", "Hace 2 h", "Ayer 14:30", "12 sep 14:30". */
export function formatTimeAgo(iso: string, now: Date = new Date()): string {
  const at = new Date(iso);
  const minutes = Math.floor((now.getTime() - at.getTime()) / 60000);
  if (minutes < 1) return 'Hace un momento';
  if (minutes < 60) return `Hace ${minutes} min`;
  if (minutes < 12 * 60) return `Hace ${Math.floor(minutes / 60)} h`;
  const time = `${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}`;
  return `${formatDay(toLocalDate(at), toLocalDate(now))} ${time}`;
}

/** "15 sep" — compact axis label. */
export function formatDayMonth(date: LocalDate): string {
  const { day, month } = parts(date);
  return `${day} ${MONTHS[month - 1]}`;
}
