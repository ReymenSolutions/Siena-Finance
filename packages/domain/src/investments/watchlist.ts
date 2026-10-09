import type { LocalDate } from '../shared/dates';

/** A stock the person follows without owning it: «Acciones a monitorear». Prices are plain decimals in the stock's currency. */
export interface WatchItem {
  readonly id: string;
  readonly symbol: string;
  readonly name: string;
  readonly currency: string;
  /** Alert and highlight when the price falls to this level or lower (a price to buy at). */
  readonly buyBelow: number | null;
  /** Alert and highlight when the price rises to this level or higher (a price to sell at). */
  readonly sellAbove: number | null;
  readonly note: string;
  readonly addedOn: LocalDate;
  /** Last target already announced (so the alert is not repeated every refresh). */
  readonly notified: 'BUY' | 'SELL' | null;
  /** The person's own study of the company (see STUDY_CRITERIA); absent until they start it. */
  readonly study?: WatchStudy;
}

export const CAP_TIERS = ['LARGE', 'MID', 'SMALL'] as const;
export type CapTier = (typeof CAP_TIERS)[number];
export const CAP_TIER_LABELS: Record<CapTier, string> = { LARGE: 'Gran capitalización', MID: 'Mediana', SMALL: 'Pequeña' };

export interface WatchStudy {
  readonly country: string;
  readonly sector: string;
  readonly capTier: CapTier | '';
  readonly business: string;
  readonly growth: string;
  readonly netWorth: string;
}
export const EMPTY_STUDY: WatchStudy = { country: '', sector: '', capTier: '', business: '', growth: '', netWorth: '' };

/** «Cómo elegir una acción»: what to study before buying a single company, and why each point matters. */
export const STUDY_CRITERIA: readonly { key: keyof WatchStudy; label: string; question: string; why: string }[] = [
  { key: 'country', label: 'País', question: '¿En qué país opera y vende?', why: 'El país define la moneda, la regulación y el riesgo político. Concentrar todo en un solo país es un riesgo: reparte.' },
  { key: 'sector', label: 'Sector', question: '¿De qué sector es (tecnología, energía, salud, consumo…)?', why: 'Cada sector reacciona distinto a las tasas, la economía y las noticias. Dos acciones del mismo sector suelen caer juntas.' },
  { key: 'capTier', label: 'Capitalización', question: '¿Es una empresa grande, mediana o pequeña?', why: 'Capitalización = precio × número de acciones. Las grandes suelen ser más estables; las pequeñas pueden crecer más, pero con más riesgo.' },
  { key: 'business', label: 'Giro del negocio', question: '¿Cómo gana dinero? ¿Lo entiendo en una frase?', why: 'Si no puedes explicar cómo gana dinero, no sabes qué puede salir mal. Revisa qué vende, a quién y quién le compite.' },
  { key: 'growth', label: 'Crecimiento histórico', question: '¿Han crecido sus ventas y utilidades en los últimos años?', why: 'El precio sigue, a largo plazo, a las utilidades. Busca ventas y utilidades que suban de forma constante, no un solo buen año.' },
  { key: 'netWorth', label: 'Valor neto', question: '¿Cuánto vale la empresa por dentro (activos menos deudas)?', why: 'El valor en libros dice si la empresa se sostiene si el negocio se complica. Mucha deuda con poco capital es una señal de cuidado.' },
];

/** How many of the six points the person has filled in. */
export function studyProgress(study: WatchStudy | undefined): { done: number; total: number } {
  const s = study ?? EMPTY_STUDY;
  return { done: STUDY_CRITERIA.filter((c) => String(s[c.key]).trim() !== '').length, total: STUDY_CRITERIA.length };
}

/** How the followed stocks spread by country, sector and size, to spot concentration before buying. */
export function followedMix(items: readonly WatchItem[]): { country: [string, number][]; sector: [string, number][]; capTier: [string, number][] } {
  const count = (pick: (i: WatchItem) => string) => {
    const m = new Map<string, number>();
    for (const i of items) {
      const k = pick(i).trim();
      if (k) m.set(k, (m.get(k) ?? 0) + 1);
    }
    return [...m].sort((a, b) => b[1] - a[1]);
  };
  return {
    country: count((i) => i.study?.country ?? ''),
    sector: count((i) => i.study?.sector ?? ''),
    capTier: count((i) => (i.study?.capTier ? CAP_TIER_LABELS[i.study.capTier] : '')),
  };
}

export const MAX_WATCHLIST = 60;

export type WatchStatus = 'BUY_ZONE' | 'SELL_ZONE' | 'WATCHING';

/** Where the price stands against the person's own targets. */
export function watchStatus(item: Pick<WatchItem, 'buyBelow' | 'sellAbove'>, price: number | null): WatchStatus {
  if (price === null || !Number.isFinite(price)) return 'WATCHING';
  if (item.buyBelow !== null && price <= item.buyBelow) return 'BUY_ZONE';
  if (item.sellAbove !== null && price >= item.sellAbove) return 'SELL_ZONE';
  return 'WATCHING';
}

/** Percent the price still has to move to reach a target (positive: up, negative: down); null without data. */
export function distanceToTarget(price: number | null, target: number | null): number | null {
  if (price === null || target === null || price <= 0) return null;
  return ((target - price) / price) * 100;
}

/** Items whose target was just reached and not announced yet; the caller notifies and records `notified`. */
export function newlyReached(items: readonly WatchItem[], prices: ReadonlyMap<string, number>): { item: WatchItem; side: 'BUY' | 'SELL'; price: number }[] {
  const out: { item: WatchItem; side: 'BUY' | 'SELL'; price: number }[] = [];
  for (const item of items) {
    const price = prices.get(item.symbol) ?? null;
    const status = watchStatus(item, price);
    const side = status === 'BUY_ZONE' ? 'BUY' : status === 'SELL_ZONE' ? 'SELL' : null;
    if (side && price !== null && item.notified !== side) out.push({ item, side, price });
  }
  return out;
}
