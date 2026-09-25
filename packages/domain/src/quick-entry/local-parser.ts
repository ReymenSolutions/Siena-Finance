import { defaultKeywordIndex } from '../ledger/defaults';
import type { LocalDate } from '../shared/dates';
import { addDays, dayOfWeek } from '../shared/dates';
import { normalizeMerchant } from '../engine/stats';
import type { AIProvider, ParseContext, ParsedEntry, ParsedInvestment, ParsedTransaction, ParseResult } from './ai-provider';
import { parseResultSchema } from './ai-provider';

/**
 * Deterministic, offline interpreter for quick entry (spec §2.1, §65, §135).
 * It is not AI: it recognises a documented set of Spanish phrasings and marks
 * anything uncertain for review. Examples:
 *   "340 gasolina", "850 Costco", "Recibí 18 mil de nómina",
 *   "Ayer gasté 780 en HEB", "Gasté 250 de Uber y 430 cenando",
 *   "NBIS 1 239", "NBIS | 1 | 239", "Compré una NBIS a 239 dólares",
 *   "Vendí 1 NBIS a 247", "Compré $200 de META a 700".
 */

const NUMBER_WORDS: Record<string, string> = {
  un: '1', una: '1', uno: '1', dos: '2', tres: '3', cuatro: '4', cinco: '5',
  seis: '6', siete: '7', ocho: '8', nueve: '9', diez: '10', media: '0.5', otra: '1', otro: '1',
};

const ASSET_ALIASES: Record<string, string> = {
  microsoft: 'MSFT', meta: 'META', facebook: 'META', google: 'GOOGL', alphabet: 'GOOGL', apple: 'AAPL',
  amazon: 'AMZN', nvidia: 'NVDA', tesla: 'TSLA', uber: 'UBER', nebius: 'NBIS', netflix: 'NFLX',
};

const WEEKDAYS: Record<string, number> = {
  domingo: 0, lunes: 1, martes: 2, miercoles: 3, miércoles: 3, jueves: 4, viernes: 5, sabado: 6, sábado: 6,
};

/** Words that describe a category rather than a merchant. */
const GENERIC_WORDS = new Set([
  'gasolina', 'gas', 'comida', 'cena', 'cenando', 'cenar', 'comiendo', 'desayuno', 'almuerzo', 'super', 'supermercado',
  'despensa', 'renta', 'luz', 'agua', 'internet', 'nomina', 'nómina', 'sueldo', 'salario', 'quincena', 'taxi',
  'estacionamiento', 'farmacia', 'ropa', 'cine', 'regalo', 'regalos', 'transporte', 'restaurante', 'cafe', 'café',
  'freelance', 'honorarios', 'reembolso', 'snack', 'snacks', 'propina', 'colegiatura', 'veterinario', 'mascota',
]);

/** Unicode-aware word boundaries (`\b` treats "é" as a non-letter). */
const B = String.raw`(?<![\p{L}\d])`;
const E = String.raw`(?![\p{L}\d])`;
const word = (body: string, flags = 'u') => new RegExp(`${B}(?:${body})${E}`, flags);

const CURRENCY_WORDS: [RegExp, string][] = [
  [word('d[oó]lares|d[oó]lar|usd|dls'), 'USD'],
  [word('euros?|eur'), 'EUR'],
  [word('pesos?|mxn'), 'MXN'],
];

const NUM = String.raw`\$?\s*(\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?)`;

function cleanNumber(raw: string): string {
  const n = raw.replace(/[$,\s]/g, '');
  return n.includes('.') ? n.replace(/0+$/, '').replace(/\.$/, '') : n;
}

function applyMultiplier(amount: string, suffix: string | undefined): string {
  if (!suffix) return amount;
  const [whole, frac = ''] = amount.split('.');
  const digits = (whole ?? '0') + frac.padEnd(3, '0');
  const result = digits.slice(0, digits.length - Math.max(0, frac.length - 3)).replace(/^0+(?=\d)/, '');
  return frac.length > 3 ? `${result}.${frac.slice(3)}` : result;
}

function detectCurrency(lower: string): string | null {
  for (const [re, code] of CURRENCY_WORDS) if (re.test(lower)) return code;
  return null;
}

function stripCurrencyWords(lower: string): string {
  return CURRENCY_WORDS.reduce((s, [re]) => s.replace(new RegExp(re.source, 'gu'), ' '), lower);
}

function titleCase(text: string): string {
  return text === text.toLowerCase() ? text.replace(/(^|\s)(\p{L})/gu, (_, sp: string, c: string) => sp + c.toUpperCase()) : text;
}

export class LocalRuleProvider implements AIProvider {
  readonly id = 'local-rules';
  readonly isRemote = false;
  private readonly keywordIndex = defaultKeywordIndex();

  async parseTransaction(text: string, context: ParseContext): Promise<ParseResult> {
    return parseResultSchema.parse(this.parse(text, context));
  }

  /** Synchronous variant for instant previews while typing. */
  parse(text: string, context: ParseContext): ParseResult {
    const entries: ParsedEntry[] = [];
    const unparsed: string[] = [];
    let shared: { type: 'EXPENSE' | 'INCOME' | null; date: LocalDate; dateWord: boolean } = {
      type: null,
      date: context.today,
      dateWord: false,
    };

    for (const segment of splitSegments(text)) {
      const investment = this.parseInvestment(segment, context);
      if (investment) {
        entries.push(investment);
        continue;
      }
      const result = this.parseFlow(segment, context, shared);
      if (result) {
        entries.push(result.entry);
        shared = result.shared;
      } else if (segment.trim()) {
        unparsed.push(segment.trim());
      }
    }
    return { entries, unparsed };
  }

  private resolveSymbol(raw: string, context: ParseContext): { symbol: string; byName: boolean } | null {
    const token = raw.trim();
    const upper = token.toUpperCase();
    const known = context.assets.find((a) => a.symbol.toUpperCase() === upper);
    if (known) return { symbol: known.symbol, byName: false };
    const byName = context.assets.find((a) => normalizeMerchant(a.name).startsWith(normalizeMerchant(token)) && token.length >= 3);
    if (byName) return { symbol: byName.symbol, byName: true };
    const alias = ASSET_ALIASES[normalizeMerchant(token)];
    if (alias) return { symbol: alias, byName: token.toUpperCase() !== alias };
    if (/^[A-Z][A-Z.]{0,5}$/.test(token)) return { symbol: token, byName: false };
    return null;
  }

  private parseInvestment(segment: string, context: ParseContext): ParsedInvestment | null {
    const source = segment.trim();
    const lower = source.toLowerCase();
    const currency = detectCurrency(lower);
    const body = stripCurrencyWords(lower).replace(/\s+/g, ' ').trim();
    const original = source;
    const tickerAt = (value: string) => {
      // Recover the original casing of the ticker token from the source text.
      const idx = original.toLowerCase().indexOf(value);
      return idx >= 0 ? original.slice(idx, idx + value.length) : value;
    };

    const make = (
      operation: 'BUY' | 'SELL',
      symbolRaw: string,
      quantity: string | null,
      unitPrice: string | null,
      amountToInvest: string | null,
      reasons: string[],
    ): ParsedInvestment | null => {
      const resolved = this.resolveSymbol(tickerAt(symbolRaw), context);
      if (!resolved) return null;
      const asset = context.assets.find((a) => a.symbol === resolved.symbol);
      if (resolved.byName) reasons.push(`Interpreté «${symbolRaw}» como ${resolved.symbol}`);
      if (!asset) reasons.push(`${resolved.symbol} aún no está en tus activos`);
      if (quantity === null && amountToInvest === null) reasons.push('Falta la cantidad');
      if (unitPrice === null) reasons.push('Precio pendiente');
      const needsReview = reasons.length > 0;
      return {
        kind: 'investment',
        operation,
        symbol: resolved.symbol,
        quantity,
        unitPrice,
        amountToInvest,
        currency: currency ?? asset?.currency ?? null,
        occurredOn: context.today,
        confidence: needsReview ? 0.7 : 0.97,
        needsReview,
        reasons,
        sourceText: source,
      };
    };

    // "NBIS 1 239" · "NBIS | 1 | 239" · "NBIS 1 a 239" (ticker must be upper-case or a known asset)
    let m = /^([a-z][a-z.]{0,5})\s*[|\s]\s*(\d+(?:\.\d+)?)\s*[|\s]\s*(?:a\s+|@\s*)?\$?\s*(\d+(?:\.\d+)?)$/.exec(body);
    if (m) {
      const raw = tickerAt(m[1]!);
      const isKnown = context.assets.some((a) => a.symbol.toUpperCase() === raw.toUpperCase());
      if (raw === raw.toUpperCase() || isKnown) return make('BUY', m[1]!, cleanNumber(m[2]!), cleanNumber(m[3]!), null, []);
    }

    const verb = /^(?:siena,?\s+)?(compr[eé]|vend[ií]|met[ií]|invert[ií])\s+/.exec(body);
    if (!verb) return null;
    const operation = verb[1]!.startsWith('vend') ? 'SELL' : 'BUY';
    const rest = body.slice(verb[0].length);
    const qtyWord = `(\\d+(?:\\.\\d+)?|${Object.keys(NUMBER_WORDS).join('|')})`;

    // "compré $200 de META a 700" / "metí 300 a VOO" — amount to invest
    m = new RegExp(`^\\$\\s*(\\d+(?:\\.\\d+)?)\\s+(?:de|en|a)\\s+([a-z.]+)(?:\\s+(?:a|@)\\s*\\$?\\s*(\\d+(?:\\.\\d+)?))?$`).exec(rest)
      ?? (verb[1]!.startsWith('met') || verb[1]!.startsWith('invert')
        ? /^(\d+(?:\.\d+)?)\s+(?:de|en|a)\s+([a-z.]+)(?:\s+(?:a|@)\s*\$?\s*(\d+(?:\.\d+)?))?$/.exec(rest)
        : null);
    if (m) return make(operation, m[2]!, null, m[3] ? cleanNumber(m[3]) : null, cleanNumber(m[1]!), []);

    // "compré 1 NBIS a 239" · "compré tres acciones de Uber a 72" · "vendí mi acción de NBIS a 247"
    m = new RegExp(
      `^(?:${qtyWord}|mis?|la|las)?\\s*(?:acci[oó]n(?:es)?\\s+(?:de\\s+)?|de\\s+)?([a-z][a-z.]{0,11})\\s+(?:a|@|en)\\s*\\$?\\s*(\\d+(?:\\.\\d+)?)$`,
    ).exec(rest);
    if (m && (m[1] !== undefined || /acci[oó]n/.test(rest) || /^mis?\b/.test(rest))) {
      const qty = m[1] === undefined ? null : NUMBER_WORDS[m[1]] ?? cleanNumber(m[1]);
      const reasons: string[] = [];
      if (qty === null && operation === 'SELL') reasons.push('Confirma la cantidad a vender');
      return make(operation, m[2]!, qty, cleanNumber(m[3]!), null, reasons);
    }

    // "compré 500 de Microsoft" — ambiguous: $500 or 500 shares? (spec §100)
    m = /^(\d+(?:\.\d+)?)\s+de\s+([a-z.]+)$/.exec(rest);
    if (m && this.resolveSymbol(tickerAt(m[2]!), context)) {
      return make(operation, m[2]!, null, null, cleanNumber(m[1]!), [`¿$${m[1]} invertidos o ${m[1]} acciones?`]);
    }
    return null;
  }

  private findCategory(descriptor: string, type: 'EXPENSE' | 'INCOME', context: ParseContext): string | null {
    const norm = normalizeMerchant(descriptor);
    if (!norm) return null;
    const byKind = context.categories.filter((c) => c.kind === type);
    const exact = byKind.find((c) => normalizeMerchant(c.name) === norm);
    if (exact) return exact.id;
    const words = norm.split(' ');
    for (const [keyword, categoryName] of this.keywordIndex) {
      const k = normalizeMerchant(keyword);
      if (norm === k || words.includes(k) || (k.includes(' ') && norm.includes(k))) {
        const match = byKind.find((c) => normalizeMerchant(c.name) === normalizeMerchant(categoryName));
        if (match) return match.id;
      }
    }
    return byKind.find((c) => norm.length >= 4 && normalizeMerchant(c.name).startsWith(norm))?.id ?? null;
  }

  private parseFlow(
    segment: string,
    context: ParseContext,
    shared: { type: 'EXPENSE' | 'INCOME' | null; date: LocalDate; dateWord: boolean },
  ): { entry: ParsedTransaction; shared: typeof shared } | null {
    const source = segment.trim();
    let lower = source.toLowerCase();
    const reasons: string[] = [];

    // Date words
    let date = shared.date;
    let dateWord = shared.dateWord;
    const dateMatch = word('(hoy|ayer|antier|anteayer|(?:el\\s+)?(lunes|martes|mi[eé]rcoles|jueves|viernes|s[aá]bado|domingo)(?:\\s+pasado)?)').exec(lower);
    if (dateMatch) {
      const word = dateMatch[1]!;
      if (word === 'hoy') date = context.today;
      else if (word === 'ayer') date = addDays(context.today, -1);
      else if (word === 'antier' || word === 'anteayer') date = addDays(context.today, -2);
      else {
        const target = WEEKDAYS[dateMatch[2]!]!;
        const back = (dayOfWeek(context.today) - target + 7) % 7;
        date = addDays(context.today, -back);
      }
      dateWord = true;
      lower = lower.replace(dateMatch[0], ' ');
    }

    // Type from verbs / keywords
    let type = shared.type;
    const verb = word('(gast[eé]|pagu[eé]|compr[eé]|recib[ií]|me pagaron|me depositaron|cobr[eé]|ingres[oó]|me cayeron|me cay[oó])').exec(lower);
    if (verb) {
      type = /recib|pagaron|depositaron|cobr|ingres|cay/.test(verb[1]!) ? 'INCOME' : 'EXPENSE';
      lower = lower.replace(verb[0], ' ');
    }
    if (type === null) type = word('n[oó]mina|sueldo|salario|quincena').test(lower) ? 'INCOME' : 'EXPENSE';

    const currency = detectCurrency(lower);
    lower = stripCurrencyWords(lower);

    const amountMatch = new RegExp(`${NUM}\\s*(mil|k)?\\b`).exec(lower);
    if (!amountMatch) return null;
    const amount = applyMultiplier(cleanNumber(amountMatch[1]!), amountMatch[2]);
    if (!/^\d+(\.\d+)?$/.test(amount) || Number(amount) <= 0) return null;

    const idx = amountMatch.index;
    const descriptorLower = (lower.slice(0, idx) + ' ' + lower.slice(idx + amountMatch[0].length))
      .replace(new RegExp(`${B}(?:de|del|en|el|la|los|las|por|para|a|al|un|una|con|y|pesos?)${E}`, 'gu'), ' ')
      .replace(/[.,;:!?]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    // Recover original casing for the merchant name.
    let descriptor = descriptorLower;
    const origIdx = source.toLowerCase().indexOf(descriptorLower);
    if (origIdx >= 0 && descriptorLower) descriptor = source.slice(origIdx, origIdx + descriptorLower.length);

    const isGeneric = descriptorLower.split(' ').every((w) => GENERIC_WORDS.has(w));
    const merchant = descriptorLower && !isGeneric ? titleCase(descriptor) : null;

    let categoryId: string | null = null;
    if (merchant && context.rememberedCategory) categoryId = context.rememberedCategory(merchant);
    if (!categoryId && descriptorLower) categoryId = this.findCategory(descriptorLower, type, context);
    if (!categoryId) reasons.push('Elige una categoría');
    if (!descriptorLower) reasons.push('Sin descripción');

    const confidence = categoryId ? (merchant || isGeneric ? 0.95 : 0.9) : descriptorLower ? 0.75 : 0.6;
    return {
      entry: {
        kind: 'transaction',
        type,
        amount,
        currency: currency ?? null,
        merchant,
        categoryId,
        occurredOn: date,
        note: null,
        confidence,
        needsReview: confidence < 0.85,
        reasons,
        sourceText: source,
      },
      shared: { type, date, dateWord },
    };
  }
}

/** Splits "Gasté 250 de Uber y 430 cenando, 90 de café" into single movements. */
export function splitSegments(text: string): string[] {
  return text
    .replace(/\s+/g, ' ')
    .split(/\s*(?:,(?!\d{3}(?:\D|$))|;|\n|\s+y\s+(?=\$?\d)|\s+e\s+(?=\$?\d))\s*/i)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}
