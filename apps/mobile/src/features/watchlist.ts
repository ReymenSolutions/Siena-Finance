import type { AccessContext, MarketQuote, SienaServices, WatchItem } from '@siena/domain';
import { isPaired, marketCall } from './shortcuts-relay';

/** Current prices of the followed stocks (symbol → price); empty when the server is not paired or unreachable. */
export async function watchPrices(items: readonly WatchItem[], onError?: (message: string) => void): Promise<Map<string, { price: number; changePercent: number | null }>> {
  const out = new Map<string, { price: number; changePercent: number | null }>();
  if (items.length === 0) return out;
  if (!(await isPaired())) {
    onError?.('Tu dispositivo no está conectado a tu servidor Siena (Más → Servidor).');
    return out;
  }
  try {
    const symbols = [...new Set(items.map((i) => i.symbol))];
    const quotes: MarketQuote[] = [];
    for (let i = 0; i < symbols.length; i += 50) quotes.push(...(await marketCall<{ quotes: MarketQuote[] }>(`/quotes?symbols=${encodeURIComponent(symbols.slice(i, i + 50).join(','))}`)).quotes);
    for (const q of quotes) {
      const price = Number(q.price);
      if (Number.isFinite(price) && price > 0) out.set(q.symbol.toUpperCase(), { price, changePercent: q.changePercent ?? null });
    }
  } catch (e) {
    // Offline or the provider failed: the list keeps its last view and no alert fires on missing data.
    onError?.(e instanceof Error ? e.message : 'No se pudieron traer los precios.');
  }
  return out;
}

/** Looks at the followed stocks and raises the bell notification for any target just reached. Never throws. */
export async function checkWatchlist(services: SienaServices, ctx: AccessContext): Promise<number> {
  try {
    const items = await services.watchlist.list(ctx);
    if (items.length === 0) return 0;
    const prices = await watchPrices(items);
    if (prices.size === 0) return 0;
    return (await services.watchlist.checkPrices(ctx, new Map([...prices].map(([s, v]) => [s, v.price])))).length;
  } catch {
    return 0;
  }
}
