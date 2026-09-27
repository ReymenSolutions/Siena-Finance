import { rememberedCategory } from '../engine/search';
import type { Category, Transaction } from '../ledger/model';
import { LocalRuleProvider } from '../quick-entry/local-parser';
import type { LocalDate } from '../shared/dates';
import type { CategoryId } from '../shared/ids';
import type { MerchantRule } from './model';

/** Lower case, no accents, no punctuation: the key merchant rules match on. */
export function merchantKey(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/**
 * Known brands (Mexico first). `category` is the name of one of Siena's
 * default categories; it only applies if the workspace still has it.
 * Order matters: more specific patterns first ("UBER EATS" before "UBER").
 */
export const SYSTEM_MERCHANTS: readonly { match: RegExp; name: string; category: string }[] = [
  { match: /\bSTARBUCKS\b/, name: 'Starbucks', category: 'Restaurantes' },
  { match: /\bUBER[\s*]*EATS\b/, name: 'Uber Eats', category: 'Restaurantes' },
  { match: /\bDIDI[\s*]*FOOD\b/, name: 'DiDi Food', category: 'Restaurantes' },
  { match: /\bRAPPI\b/, name: 'Rappi', category: 'Restaurantes' },
  { match: /\bUBER\b/, name: 'Uber', category: 'Uber / Taxi' },
  { match: /\bDIDI\b/, name: 'DiDi', category: 'Uber / Taxi' },
  { match: /\bCABIFY\b/, name: 'Cabify', category: 'Uber / Taxi' },
  { match: /\bH\s*-?\s*E\s*-?\s*B\b/, name: 'H-E-B', category: 'Supermercado' },
  { match: /\bCOSTCO\b/, name: 'Costco', category: 'Supermercado' },
  { match: /\bSAMS?\s*CLUB\b|\bSAM'?S\b/, name: "Sam's Club", category: 'Supermercado' },
  { match: /\bWAL\s*-?\s*MART\b|\bWALMEX\b/, name: 'Walmart', category: 'Supermercado' },
  { match: /\bBODEGA\s+AURRERA\b/, name: 'Bodega Aurrera', category: 'Supermercado' },
  { match: /\bSORIANA\b/, name: 'Soriana', category: 'Supermercado' },
  { match: /\bCHEDRAUI\b/, name: 'Chedraui', category: 'Supermercado' },
  { match: /\bLA\s+COMER\b/, name: 'La Comer', category: 'Supermercado' },
  { match: /\bOXXO\s*GAS\b/, name: 'Oxxo Gas', category: 'Gasolina' },
  { match: /\bOXXO\b/, name: 'OXXO', category: 'Supermercado' },
  { match: /\b7\s*-?\s*ELEVEN\b/, name: '7-Eleven', category: 'Supermercado' },
  { match: /\bPEMEX\b/, name: 'Pemex', category: 'Gasolina' },
  { match: /\bSHELL\b/, name: 'Shell', category: 'Gasolina' },
  { match: /\bMOBIL\b/, name: 'Mobil', category: 'Gasolina' },
  { match: /\bG500\b/, name: 'G500', category: 'Gasolina' },
  { match: /\bMC\s*DONALD'?S?\b/, name: "McDonald's", category: 'Restaurantes' },
  { match: /\bBURGER\s+KING\b/, name: 'Burger King', category: 'Restaurantes' },
  { match: /\bDOMINO'?S\b/, name: "Domino's", category: 'Restaurantes' },
  { match: /\bLITTLE\s+CAESARS\b/, name: 'Little Caesars', category: 'Restaurantes' },
  { match: /\bSANBORNS\b/, name: 'Sanborns', category: 'Restaurantes' },
  { match: /\bNETFLIX\b/, name: 'Netflix', category: 'Suscripciones' },
  { match: /\bSPOTIFY\b/, name: 'Spotify', category: 'Suscripciones' },
  { match: /\bAPPLE\.COM\s*\/?\s*BILL\b/, name: 'Apple', category: 'Suscripciones' },
  { match: /\bAMAZON\b|\bAMZN\b/, name: 'Amazon', category: 'Compras' },
  { match: /\bMERCADO\s*LIBRE\b/, name: 'Mercado Libre', category: 'Compras' },
  { match: /\bLIVERPOOL\b/, name: 'Liverpool', category: 'Compras' },
  { match: /\bFARMACIAS?\s+(GUADALAJARA|BENAVIDES|SIMILARES|DEL\s+AHORRO|SAN\s+PABLO)\b/, name: 'Farmacia', category: 'Salud' },
  { match: /\bCINEPOLIS\b/, name: 'Cinépolis', category: 'Entretenimiento' },
  { match: /\bCINEMEX\b/, name: 'Cinemex', category: 'Entretenimiento' },
  { match: /\bSMART\s*FIT\b/, name: 'Smart Fit', category: 'Gimnasio' },
];

// Processor prefixes ("SQ *", "MP *", "PAYPAL *"), store numbers and legal suffixes are noise.
const PREFIX = /^(SQ|SP|MP|TST|PAYPAL|PP|IZ|CLIP|MERPAGO|MERCADOPAGO|GOOGLE|DLO)\s*\*\s*/i;
const NOISE = [
  /\b(STORE|TIENDA|SUC(URSAL)?|UNIDAD|NO|NUM|#)\.?\s*#?\s*\d+\b/gi,
  /#\s*\d+/g,
  /\b\d{2,}\b/g,
  /\bS\.?\s*A\.?\s*(P\.?\s*I\.?\s*)?(DE\s+)?C\.?\s*V\.?\b/gi,
  /\bS\.?\s*DE\s+R\.?\s*L\.?(\s*DE\s+C\.?\s*V\.?)?\b/gi,
  /\b(MEXICO|MEX|MX|CDMX|MTY|GDL)\b/gi,
];

function titleCase(s: string): string {
  return s
    .toLowerCase()
    .split(' ')
    .map((w, i) => {
      if (!w) return w;
      if (i > 0 && ['de', 'del', 'la', 'las', 'los', 'y', 'e'].includes(w)) return w;
      return w.charAt(0).toUpperCase() + w.slice(1);
    })
    .join(' ');
}

export interface NormalizedMerchant {
  /** Display name: "Starbucks", "H-E-B", "Tacos El Güero". */
  readonly name: string;
  readonly key: string;
  /** Default category name when the merchant is a known brand. */
  readonly brandCategory: string | null;
}

/**
 * MerchantNormalizationService: "STARBUCKS STORE 12451" → Starbucks,
 * "HEB 123" → H-E-B, "TACOS EL GUERO SA DE CV" → Tacos El Guero.
 * Deterministic; returns null when nothing meaningful remains.
 */
export function normalizeMerchantName(raw: string | null | undefined): NormalizedMerchant | null {
  if (!raw) return null;
  const upper = raw.toUpperCase().replace(/\s+/g, ' ').trim();
  for (const brand of SYSTEM_MERCHANTS) {
    if (brand.match.test(upper)) return { name: brand.name, key: merchantKey(brand.name), brandCategory: brand.category };
  }
  let cleaned = upper.replace(PREFIX, '');
  for (const re of NOISE) cleaned = cleaned.replace(re, ' ');
  cleaned = cleaned.replace(/[*_|]+/g, ' ').replace(/\s+/g, ' ').replace(/^[\s\-.,]+|[\s\-.,]+$/g, '').trim();
  if (!/[A-ZÁÉÍÓÚÑÜ]/.test(cleaned)) return null;
  const name = titleCase(cleaned).slice(0, 80);
  return { name, key: merchantKey(name), brandCategory: null };
}

export interface CategorySuggestion {
  readonly categoryId: CategoryId | null;
  /** 0–1. USER rule 0.99, merchant memory 0.95, known brand 0.92, keyword 0.6. */
  readonly confidence: number | null;
  readonly source: 'USER_RULE' | 'MEMORY' | 'BRAND' | 'KEYWORD' | null;
}

export const DEFAULT_AUTO_CONFIRM_THRESHOLD = 0.85;

/** Whether a rule pattern applies to a merchant key: the same, or contained as whole words ("oxxo" in "oxxo insurgentes 12"). */
export function ruleMatches(pattern: string, key: string): boolean {
  return pattern === key || (pattern.length > 0 && ` ${key} `.includes(` ${pattern} `));
}

/** The person's rule for a merchant key: an exact one first, otherwise the most specific contained one. */
export function findUserRule(key: string, rules: readonly MerchantRule[]): MerchantRule | null {
  let best: MerchantRule | null = null;
  for (const r of rules) {
    if (r.deletedAt !== null || r.source !== 'USER' || !ruleMatches(r.pattern, key)) continue;
    if (r.pattern === key) return r;
    if (!best || r.pattern.length > best.pattern.length) best = r;
  }
  return best;
}
const rules = new LocalRuleProvider();

/** Deterministic classification with an explicit confidence (no ML). */
export function classifyMerchant(
  merchant: NormalizedMerchant | null,
  data: {
    readonly merchantRules: readonly MerchantRule[];
    readonly transactions: readonly Transaction[];
    readonly categories: readonly Category[];
  },
  context: { readonly today: LocalDate; readonly baseCurrency: string },
): CategorySuggestion {
  const none: CategorySuggestion = { categoryId: null, confidence: null, source: null };
  if (!merchant) return none;
  const usable = (id: string | null | undefined) => {
    const c = id ? data.categories.find((x) => x.id === id) : undefined;
    return c && c.deletedAt === null && c.kind === 'EXPENSE' ? c.id : null;
  };
  const rule = findUserRule(merchant.key, data.merchantRules);
  const fromRule = usable(rule?.categoryId);
  if (fromRule) return { categoryId: fromRule, confidence: 0.99, source: 'USER_RULE' };
  const remembered = usable(rememberedCategory(merchant.name, data.transactions));
  if (remembered) return { categoryId: remembered, confidence: 0.95, source: 'MEMORY' };
  if (merchant.brandCategory) {
    const brand = usable(data.categories.find((c) => c.deletedAt === null && c.kind === 'EXPENSE' && c.name === merchant.brandCategory)?.id);
    if (brand) return { categoryId: brand, confidence: 0.92, source: 'BRAND' };
  }
  const [entry] = rules.parse(`1 ${merchant.name}`, {
    today: context.today,
    baseCurrency: context.baseCurrency,
    categories: data.categories.filter((c) => c.deletedAt === null).map((c) => ({ id: c.id, name: c.name, kind: c.kind })),
    assets: [],
  }).entries;
  const keyword = entry?.kind === 'transaction' && entry.type === 'EXPENSE' ? usable(entry.categoryId) : null;
  return keyword ? { categoryId: keyword, confidence: 0.6, source: 'KEYWORD' } : none;
}
