import type { AccessContext, FxQuote, MarketDataProvider, MarketQuote, SienaServices, SymbolMatch } from '@siena/domain';
import { kv as Storage } from '../data/kv';
import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useSession } from '../data/session';
import { isPaired, marketCall } from './shortcuts-relay';
import { checkWatchlist } from './watchlist';

const SOURCES = 'siena.market.sources';
const SOURCE_NAMES: Record<string, string> = { finnhub: 'Finnhub', yahoo: 'Yahoo', stooq: 'Stooq' };

/** Which provider gave each symbol's last market price, kept to explain odd prices. */
function rememberSources(quotes: readonly MarketQuote[]): void {
  try {
    const known = JSON.parse(Storage.getItemSync(SOURCES) ?? '{}') as Record<string, string>;
    for (const q of quotes) if (q.source) known[String(q.symbol).toUpperCase()] = q.source;
    Storage.setItemSync(SOURCES, JSON.stringify(known));
  } catch {
    // A note for the user only; never breaks a refresh.
  }
}

/** «Yahoo», «Finnhub» or «Stooq» for the provider of this symbol's last market price, or null if unknown. */
export function marketSourceOf(symbol: string): string | null {
  try {
    const known = JSON.parse(Storage.getItemSync(SOURCES) ?? '{}') as Record<string, string>;
    const source = known[symbol.toUpperCase()];
    return source ? (SOURCE_NAMES[source] ?? source) : null;
  } catch {
    return null;
  }
}

/** The Siena server's market endpoints; its providers' keys never reach the phone. */
export const serverMarket: MarketDataProvider = {
  async getQuotes(symbols) {
    const out: MarketQuote[] = [];
    for (let i = 0; i < symbols.length; i += 50) {
      const chunk = symbols.slice(i, i + 50).join(',');
      out.push(...(await marketCall<{ quotes: MarketQuote[] }>(`/quotes?symbols=${encodeURIComponent(chunk)}`)).quotes);
    }
    rememberSources(out);
    return out;
  },
  async searchSymbol(query) {
    return (await marketCall<{ results: SymbolMatch[] }>(`/search?q=${encodeURIComponent(query)}`)).results;
  },
  async getExchangeRates(base, currencies) {
    return (await marketCall<{ rates: FxQuote[] }>(`/fx?base=${base}&currencies=${currencies.join(',')}`)).rates;
  },
};

const LAST = 'siena.market.lastRefresh';
const AUTO = 'siena.market.auto';
const EVERY_MS = 15 * 60_000;

export function marketAutoEnabled(): boolean {
  try {
    return Storage.getItemSync(AUTO) !== '0';
  } catch {
    return true;
  }
}

export function setMarketAuto(on: boolean): void {
  Storage.setItemSync(AUTO, on ? '1' : '0');
}

export function lastMarketRefresh(): string | null {
  try {
    return Storage.getItemSync(LAST);
  } catch {
    return null;
  }
}

export interface MarketRefreshResult {
  readonly prices: number;
  readonly rates: number;
  readonly problems: readonly string[];
  readonly at: string;
}

let inFlight: Promise<MarketRefreshResult | null> | null = null;

/**
 * Updates exchange rates and the prices of your positions and favorites from
 * the Siena server. Throttled to once every 15 minutes unless `force`. Without
 * a paired server (or offline) it does nothing: the last known values stay.
 */
export function refreshMarket(services: SienaServices, ctx: AccessContext, { force = false } = {}): Promise<MarketRefreshResult | null> {
  inFlight ??= (async () => {
    try {
      if (!(await isPaired())) return null;
      const last = lastMarketRefresh();
      if (!force && last && Date.now() - Date.parse(last) < EVERY_MS) return null;
      const problems: string[] = [];
      let rates = 0;
      let prices = 0;
      try {
        rates = (await services.market.refreshRates(ctx, serverMarket)).updated;
      } catch (e) {
        problems.push(e instanceof Error ? e.message : 'Tipos de cambio no disponibles');
      }
      try {
        const q = await services.market.refreshQuotes(ctx, serverMarket);
        prices = q.updated + q.unchanged;
        if (q.missing.length) problems.push(`Sin precio para ${q.missing.join(', ')}`);
      } catch (e) {
        problems.push(e instanceof Error ? e.message : 'Precios no disponibles');
      }
      // Targets of «Acciones a monitorear»: the bell announces the ones just reached.
      await checkWatchlist(services, ctx);
      const at = new Date().toISOString();
      // «Precios de mercado · hace X» only when prices really arrived (or there was nothing to price).
      if (problems.length === 0 || prices > 0) Storage.setItemSync(LAST, at);
      return { prices, rates, problems, at };
    } finally {
      inFlight = null;
    }
  })();
  return inFlight;
}

/** Refreshes on focus (throttled) when automatic prices are on. */
export function useMarketAutoRefresh(): void {
  const session = useSession();
  const ref = useRef(session);
  useEffect(() => {
    ref.current = session;
  });
  useFocusEffect(
    useCallback(() => {
      const s = ref.current;
      if (s.status !== 'ready' || !s.ctx || !marketAutoEnabled()) return;
      void refreshMarket(s.services, s.ctx)
        .then((r) => {
          if (r && r.prices + r.rates > 0) ref.current.refresh();
        })
        .catch(() => undefined);
    }, []),
  );
}

/** Manual «Actualizar precios» with its own busy/result state. */
export function useMarketRefresh() {
  const session = useSession();
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<MarketRefreshResult | null>(null);
  const run = useCallback(async () => {
    if (!session.ctx) return;
    setBusy(true);
    try {
      const r = await refreshMarket(session.services, session.ctx, { force: true });
      setResult(r);
      session.refresh();
    } finally {
      setBusy(false);
    }
  }, [session]);
  return { busy, result, run };
}

/**
 * While typing a ticker: company matches (buy form) and the current market
 * price for the typed symbol. Debounced; silent when offline or unpaired.
 */
export function useTickerLookup(symbol: string, { search }: { search: boolean }) {
  const [paired, setPaired] = useState<boolean | null>(null);
  // The answer remembers which text it is for, so «searching» is simply «no answer for what is typed now».
  const [found, setFound] = useState<{ query: string; matches: SymbolMatch[]; failed: boolean } | null>(null);
  const [quote, setQuote] = useState<MarketQuote | null>(null);
  useEffect(() => {
    void isPaired().then(setPaired);
  }, []);
  useEffect(() => {
    const s = symbol.trim().toUpperCase();
    if (!paired || !s) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      if (search) {
        void serverMarket
          .searchSymbol(s)
          .then((r) => !cancelled && setFound({ query: s, matches: r.slice(0, 8), failed: false }))
          .catch(() => !cancelled && setFound({ query: s, matches: [], failed: true }));
      }
      if (/^[A-Z0-9.\-^=]{1,15}$/.test(s)) {
        void serverMarket
          .getQuotes([s])
          .then((r) => !cancelled && setQuote(r[0] ?? null))
          .catch(() => !cancelled && setQuote(null));
      }
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [symbol, paired, search]);
  const s = symbol.trim().toUpperCase();
  const answered = !!found && found.query === s;
  return {
    paired,
    matches: s && answered ? found.matches : [],
    /** True while the text typed has no answer yet (the list shows «Buscando…»). */
    searching: search && !!paired && !!s && !answered,
    /** The search for the typed text failed (offline, server): the list says so instead of staying silent. */
    searchFailed: answered && found.failed,
    quote: quote && quote.symbol === s ? quote : null,
  };
}
