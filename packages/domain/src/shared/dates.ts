import { DomainError } from './errors';

/**
 * Calendar dates in the user's local time zone, as `YYYY-MM-DD` strings.
 * Financial periods (day, week, fortnight, month) are computed on these, so a
 * purchase at 23:30 never lands in another month because of UTC (spec §154).
 */
export type LocalDate = string;

const LOCAL_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

export function isLocalDate(value: string): boolean {
  const m = LOCAL_DATE_RE.exec(value);
  if (!m) return false;
  const month = Number(m[2]);
  const day = Number(m[3]);
  return month >= 1 && month <= 12 && day >= 1 && day <= daysInMonth(Number(m[1]), month);
}

export function parts(date: LocalDate): { year: number; month: number; day: number } {
  const m = LOCAL_DATE_RE.exec(date);
  if (!m || !isLocalDate(date)) throw new DomainError('VALIDATION_FAILED', `Fecha inválida: ${date}`);
  return { year: Number(m[1]), month: Number(m[2]), day: Number(m[3]) };
}

export function makeLocalDate(year: number, month: number, day: number): LocalDate {
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/** The calendar date of `instant` in the device's time zone. */
export function toLocalDate(instant: Date): LocalDate {
  return makeLocalDate(instant.getFullYear(), instant.getMonth() + 1, instant.getDate());
}

export function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

export function daysInMonth(year: number, month: number): number {
  return [31, isLeapYear(year) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1]!;
}

function toUtcDays(date: LocalDate): number {
  const { year, month, day } = parts(date);
  return Date.UTC(year, month - 1, day) / 86_400_000;
}

function fromUtcDays(days: number): LocalDate {
  const d = new Date(days * 86_400_000);
  return makeLocalDate(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
}

export function addDays(date: LocalDate, days: number): LocalDate {
  return fromUtcDays(toUtcDays(date) + days);
}

/** Adds months, clamping the day to the target month's length (Jan 31 + 1 → Feb 28/29). */
export function addMonths(date: LocalDate, months: number): LocalDate {
  const { year, month, day } = parts(date);
  const index = year * 12 + (month - 1) + months;
  const y = Math.floor(index / 12);
  const m = (index % 12) + 1;
  return makeLocalDate(y, m, Math.min(day, daysInMonth(y, m)));
}

/** Whole days from `a` to `b` (b − a). */
export function diffDays(a: LocalDate, b: LocalDate): number {
  return toUtcDays(b) - toUtcDays(a);
}

/** 0 = Sunday … 6 = Saturday. */
export function dayOfWeek(date: LocalDate): number {
  return new Date(toUtcDays(date) * 86_400_000).getUTCDay();
}

export function startOfMonth(date: LocalDate): LocalDate {
  const { year, month } = parts(date);
  return makeLocalDate(year, month, 1);
}

export function endOfMonth(date: LocalDate): LocalDate {
  const { year, month } = parts(date);
  return makeLocalDate(year, month, daysInMonth(year, month));
}

/** Weeks start on Monday. */
export function startOfWeek(date: LocalDate): LocalDate {
  return addDays(date, -((dayOfWeek(date) + 6) % 7));
}

export function endOfWeek(date: LocalDate): LocalDate {
  return addDays(startOfWeek(date), 6);
}

/** Mexican-style "quincena": days 1–15 and 16–end of month. */
export function fortnightRange(date: LocalDate): DateRange {
  const { year, month, day } = parts(date);
  return day <= 15
    ? { start: makeLocalDate(year, month, 1), end: makeLocalDate(year, month, 15) }
    : { start: makeLocalDate(year, month, 16), end: endOfMonth(date) };
}

export function quarterRange(date: LocalDate): DateRange {
  const { year, month } = parts(date);
  const first = Math.floor((month - 1) / 3) * 3 + 1;
  const start = makeLocalDate(year, first, 1);
  return { start, end: endOfMonth(makeLocalDate(year, first + 2, 1)) };
}

/** Inclusive date range. */
export interface DateRange {
  readonly start: LocalDate;
  readonly end: LocalDate;
}

export function inRange(date: LocalDate, range: DateRange): boolean {
  return date >= range.start && date <= range.end;
}

export function rangeLength(range: DateRange): number {
  return diffDays(range.start, range.end) + 1;
}

export function monthRange(date: LocalDate): DateRange {
  return { start: startOfMonth(date), end: endOfMonth(date) };
}

/** The range of equal length immediately before `range`, month-aligned when `range` is a full month. */
export function previousRange(range: DateRange): DateRange {
  if (range.start === startOfMonth(range.start) && range.end === endOfMonth(range.start)) {
    const prev = addMonths(range.start, -1);
    return monthRange(prev);
  }
  const length = rangeLength(range);
  return { start: addDays(range.start, -length), end: addDays(range.start, -1) };
}

const MONTH_NAMES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

/** "25 de septiembre", for messages written by the domain (notifications). */
export function dayLabel(date: LocalDate): string {
  const { day, month } = parts(date);
  return `${day} de ${MONTH_NAMES[month - 1]}`;
}
