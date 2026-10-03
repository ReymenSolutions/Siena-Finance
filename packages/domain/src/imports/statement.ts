import type { LocalDate } from '../shared/dates';
import { isLocalDate, makeLocalDate } from '../shared/dates';
import { minorUnitExponent } from '../shared/money';

/**
 * Bank statements exported as CSV (spec: «Importar estado de cuenta»). Pure
 * functions: parse the file, guess which column is which, and turn each row
 * into a date, a description and a signed amount. Nothing is saved here.
 */

export const MAX_STATEMENT_ROWS = 5000;
const MAX_STATEMENT_BYTES = 5 * 1024 * 1024;

/** RFC 4180 CSV with `,`, `;` or tab (detected), quoted fields and CRLF. */
export function parseCsv(text: string): string[][] {
  if (text.length > MAX_STATEMENT_BYTES) throw new Error('El archivo es demasiado grande (máximo 5 MB)');
  const clean = text.replace(/^\uFEFF/, '');
  // The delimiter that appears most in the first lines, outside quotes (banks put a few lines of notes first).
  const head = clean.slice(0, 4000).replace(/"[^"]*"/g, '');
  const delimiter = ([',', ';', '\t'] as const).map((d) => [d, head.split(d).length] as const).sort((a, b) => b[1] - a[1])[0]![0];
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i]!;
    if (quoted) {
      if (ch === '"') {
        if (clean[i + 1] === '"') {
          field += '"';
          i++;
        } else quoted = false;
      } else field += ch;
    } else if (ch === '"' && field === '') quoted = true;
    else if (ch === delimiter) {
      row.push(field);
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && clean[i + 1] === '\n') i++;
      row.push(field);
      if (row.some((f) => f.trim() !== '')) rows.push(row);
      row = [];
      field = '';
      if (rows.length > MAX_STATEMENT_ROWS + 50) throw new Error(`El archivo tiene demasiadas filas (máximo ${MAX_STATEMENT_ROWS})`);
    } else field += ch;
  }
  row.push(field);
  if (row.some((f) => f.trim() !== '')) rows.push(row);
  return rows.map((r) => r.map((f) => f.trim()));
}

export interface StatementMapping {
  /** Row index of the headers (banks often put a few lines of account data first). */
  readonly headerRow: number;
  readonly date: number;
  readonly description: number;
  /** One signed amount column… */
  readonly amount: number | null;
  /** …or separate columns for money out (cargo / retiro) and money in (abono / depósito). */
  readonly debit: number | null;
  readonly credit: number | null;
  /** DMY (15/09/2026, usual in Mexico), MDY (09/15/2026) or ISO (2026-09-15). */
  readonly dateOrder: 'DMY' | 'MDY' | 'YMD';
  /** «1.234,56» instead of «1,234.56». */
  readonly decimalComma: boolean;
  /**
   * For a single amount column: whether a positive number is money out. Credit
   * card statements list purchases as positive; bank accounts as negative.
   */
  readonly positiveIsExpense: boolean;
}

const fold = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .trim();
const HEADERS = {
  date: /^(fecha( de)?( operacion| movimiento| transaccion| aplicacion)?|fecha|date|dia|posting date|transaction date)$/,
  description: /(descripcion|concepto|detalle|movimiento|referencia|comercio|establecimiento|description|merchant|payee|memo)/,
  amount: /^(importe|monto|cantidad|amount|valor|total)( mxn| usd)?$/,
  debit: /(cargo|cargos|retiro|retiros|debito|debit|egreso|salida|withdrawal)/,
  credit: /(abono|abonos|deposito|depositos|credito|credit|ingreso|entrada|deposit)/,
};

/** Guesses the header row and columns. Null when no row looks like a header with a date and an amount. */
export function detectMapping(rows: readonly string[][]): StatementMapping | null {
  for (let h = 0; h < Math.min(rows.length, 15); h++) {
    const cells = rows[h]!.map(fold);
    const find = (re: RegExp, except: number[] = []) => cells.findIndex((c, i) => !except.includes(i) && re.test(c));
    const date = find(HEADERS.date);
    if (date < 0) continue;
    const debit = find(HEADERS.debit);
    const credit = find(HEADERS.credit, [debit]);
    const amount = find(HEADERS.amount);
    if (amount < 0 && debit < 0 && credit < 0) continue;
    const description = find(HEADERS.description, [date, amount, debit, credit]);
    const sample = rows.slice(h + 1, h + 40);
    return {
      headerRow: h,
      date,
      description: description >= 0 ? description : cells.findIndex((_, i) => ![date, amount, debit, credit].includes(i)),
      amount: amount >= 0 ? amount : null,
      debit: amount >= 0 ? null : debit >= 0 ? debit : null,
      credit: amount >= 0 ? null : credit >= 0 ? credit : null,
      dateOrder: guessDateOrder(sample.map((r) => r[date] ?? '')),
      decimalComma: guessDecimalComma(sample.flatMap((r) => [amount, debit, credit].filter((i) => i >= 0).map((i) => r[i] ?? ''))),
      positiveIsExpense: false,
    };
  }
  return null;
}

function guessDateOrder(samples: readonly string[]): StatementMapping['dateOrder'] {
  let dmy = false;
  let mdy = false;
  for (const s of samples) {
    if (/^\d{4}[-/.]\d{1,2}[-/.]\d{1,2}/.test(s)) return 'YMD';
    const m = /^(\d{1,2})[-/.](\d{1,2})[-/.]\d{2,4}/.exec(s);
    if (!m) continue;
    if (Number(m[1]) > 12) dmy = true;
    if (Number(m[2]) > 12) mdy = true;
  }
  return mdy && !dmy ? 'MDY' : 'DMY';
}

function guessDecimalComma(samples: readonly string[]): boolean {
  let comma = 0;
  let dot = 0;
  for (const s of samples) {
    if (/,\d{2}\)?$/.test(s) && !/\.\d{2}\)?$/.test(s)) comma++;
    if (/\.\d{2}\)?$/.test(s)) dot++;
  }
  return comma > dot;
}

const MONTHS: Record<string, number> = {
  ene: 1, jan: 1, feb: 2, mar: 3, abr: 4, apr: 4, may: 5, jun: 6, jul: 7, ago: 8, aug: 8, sep: 9, set: 9, oct: 10, nov: 11, dic: 12, dec: 12,
};

/** «15/09/2026», «15-09-26», «2026-09-15», «15/sep/2026», «15 SEP 2026», an Excel serial. Null when it is not a date. */
export function parseStatementDate(raw: string, order: StatementMapping['dateOrder']): LocalDate | null {
  const s = fold(raw).replace(/\s+\d{1,2}:\d{2}(:\d{2})?.*$/, '');
  let y: number;
  let m: number;
  let d: number;
  // An Excel date (days since 1899-12-30), as .xlsx files store them.
  if (/^\d{5}(\.\d+)?$/.test(s)) {
    const serial = Math.floor(Number(s));
    if (serial < 25569 || serial > 73050) return null;
    return new Date(Date.UTC(1899, 11, 30) + serial * 86_400_000).toISOString().slice(0, 10) as LocalDate;
  }
  let match = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/.exec(s);
  if (match) [y, m, d] = [Number(match[1]), Number(match[2]), Number(match[3])];
  else if ((match = /^(\d{1,2})[-/. ]([a-z]{3})[a-z]*\.?[-/. ](\d{2,4})$/.exec(s))) {
    const month = MONTHS[match[2]!];
    if (!month) return null;
    [d, m, y] = [Number(match[1]), month, Number(match[3])];
  } else if ((match = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})$/.exec(s))) {
    const [a, b] = [Number(match[1]), Number(match[2])];
    [d, m] = order === 'MDY' ? [b, a] : [a, b];
    y = Number(match[3]);
  } else return null;
  if (y < 100) y += 2000;
  if (m < 1 || m > 12 || d < 1 || d > 31 || y < 1970 || y > 2100) return null;
  const date = makeLocalDate(y, m, d);
  return isLocalDate(date) ? date : null;
}

/** «$1,234.56», «-1,234.56», «(1,234.56)», «1.234,56», «1234.56 MXN» → signed minor units. Null when empty or not a number. */
export function parseStatementAmount(raw: string, currency: string, decimalComma: boolean): bigint | null {
  let s = raw.replace(/[\s$€]|mxn|usd|eur/gi, '');
  if (s === '' || s === '-') return null;
  let negative = false;
  if (/^\(.*\)$/.test(s)) {
    negative = true;
    s = s.slice(1, -1);
  }
  if (s.startsWith('-')) {
    negative = !negative;
    s = s.slice(1);
  } else if (s.endsWith('-')) {
    negative = !negative;
    s = s.slice(0, -1);
  } else if (s.startsWith('+')) s = s.slice(1);
  s = decimalComma ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
  const match = /^(\d{1,15})(?:\.(\d+))?$/.exec(s);
  if (!match) return null;
  const exponent = minorUnitExponent(currency);
  const fraction = (match[2] ?? '').padEnd(exponent, '0');
  // Extra decimals beyond the currency's (e.g. 3 decimals): rounded half up.
  const kept = BigInt(match[1]! + fraction.slice(0, exponent));
  const value = fraction.length > exponent && Number(fraction[exponent]) >= 5 ? kept + 1n : kept;
  return negative ? -value : value;
}

export interface StatementRow {
  /** 1-based line in the file, to point at problems. */
  readonly line: number;
  readonly date: LocalDate;
  readonly description: string;
  /** Positive: money in. Negative: money out. */
  readonly amountMinor: bigint;
}

export interface StatementParseResult {
  readonly rows: StatementRow[];
  /** Lines that looked like movements but could not be read. */
  readonly problems: { line: number; message: string }[];
}

/** Applies a mapping to the rows after the header. Blank and summary lines (no date) are skipped. */
export function readStatement(rows: readonly string[][], mapping: StatementMapping, currency: string): StatementParseResult {
  const out: StatementRow[] = [];
  const problems: { line: number; message: string }[] = [];
  for (let i = mapping.headerRow + 1; i < rows.length && out.length < MAX_STATEMENT_ROWS; i++) {
    const r = rows[i]!;
    const line = i + 1;
    const rawDate = r[mapping.date] ?? '';
    const date = parseStatementDate(rawDate, mapping.dateOrder);
    if (!date) {
      // Totals, balances and notes at the end have no date: skipped silently unless they look like a date.
      if (/\d/.test(rawDate) && /[-/.]/.test(rawDate)) problems.push({ line, message: `Fecha no reconocida: «${rawDate.slice(0, 30)}»` });
      continue;
    }
    let amount: bigint | null;
    if (mapping.amount !== null) {
      const v = parseStatementAmount(r[mapping.amount] ?? '', currency, mapping.decimalComma);
      amount = v === null ? null : mapping.positiveIsExpense ? -v : v;
    } else {
      const out_ = mapping.debit !== null ? parseStatementAmount(r[mapping.debit] ?? '', currency, mapping.decimalComma) : null;
      const in_ = mapping.credit !== null ? parseStatementAmount(r[mapping.credit] ?? '', currency, mapping.decimalComma) : null;
      amount = out_ === null && in_ === null ? null : (in_ ?? 0n) - (out_ !== null && out_ < 0n ? -out_ : (out_ ?? 0n));
    }
    if (amount === null) {
      problems.push({ line, message: 'Sin monto' });
      continue;
    }
    if (amount === 0n) continue;
    const description = (r[mapping.description] ?? '').replace(/\s+/g, ' ').trim().slice(0, 120);
    out.push({ line, date, description, amountMinor: amount });
  }
  return { rows: out, problems };
}
