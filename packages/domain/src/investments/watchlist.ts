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
