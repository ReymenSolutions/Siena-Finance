import type { AccessContext } from '../access/access-context';
import { requireScope } from '../access/access-context';
import { resolveInvestmentConflicts } from '../investments/conflicts';
import { replayPositions } from '../investments/engine';
import type { PriceSnapshot } from '../investments/model';
import type { LedgerServiceDeps } from '../ledger/deps';
import { loadFx, recordAudit, touch } from '../ledger/deps';
import type { ExchangeRate } from '../settings/model';
import { isLocalDate } from '../shared/dates';
import { formatFixed8, parseFixed8 } from '../shared/decimal';
import { DomainError } from '../shared/errors';
import type { ExchangeRateId, PriceSnapshotId } from '../shared/ids';
import { newSyncMetadata } from '../shared/sync';
import { publishNotification } from '../notifications/service';
import { splitHint } from './split-watch';
import type { MarketDataProvider, SymbolMatch } from './provider';

export interface QuoteRefresh {
  /** Assets whose price changed or was added. */
  readonly updated: number;
  readonly unchanged: number;
  /** Asked but the provider had no price. */
  readonly missing: readonly string[];
  /** The provider quoted another currency than the asset's; ignored. */
  readonly mismatched: readonly string[];
}

export interface RateRefresh {
  readonly updated: number;
  readonly missing: readonly string[];
}

/** The most recent recorded quote (manual or from a provider) of an asset; trades are not quotes. */
function latestSnapshot(snapshots: readonly PriceSnapshot[], assetId: string, currency: string): PriceSnapshot | null {
  let best: PriceSnapshot | null = null;
  for (const s of snapshots) if (s.deletedAt === null && s.assetId === assetId && s.currency === currency && (!best || s.asOf > best.asOf)) best = s;
  return best;
}

const SYMBOL = /^[A-Z0-9.\-^=]{1,15}$/;

/**
 * Automatic prices and exchange rates (Alpha 0.4). Provider results become
 * the same records as manual ones, marked `source: 'PROVIDER'`: at most one
 * provider price per asset per day and one provider rate per currency per
 * day (later refreshes that day update it), so history stays small and the
 * engine needs no changes. Offline, the last known values keep working.
 */
export class MarketService {
  constructor(private readonly deps: LedgerServiceDeps) {}

  /** Symbols worth pricing: open positions and favorites. */
  async trackedSymbols(ctx: AccessContext): Promise<string[]> {
    requireScope(ctx, 'investments:read');
    const repos = this.deps.store.forWorkspace(ctx);
    const [assets, txs] = await Promise.all([repos.assets.list(), repos.investmentTransactions.list()]);
    const held = new Set([...replayPositions(resolveInvestmentConflicts(txs).effective).values()].filter((p) => p.quantity > 0n).map((p) => p.assetId as string));
    return assets.filter((a) => a.deletedAt === null && (held.has(a.id) || a.isFavorite)).map((a) => a.symbol);
  }

  async refreshQuotes(ctx: AccessContext, provider: MarketDataProvider): Promise<QuoteRefresh> {
    requireScope(ctx, 'investments:write');
    const symbols = await this.trackedSymbols(ctx);
    if (symbols.length === 0) return { updated: 0, unchanged: 0, missing: [], mismatched: [] };
    let quotes;
    try {
      quotes = await provider.getQuotes(symbols);
    } catch {
      throw new DomainError('UNAVAILABLE', 'No se pudieron consultar los precios. Se mantienen los últimos conocidos.');
    }
    const repos = this.deps.store.forWorkspace(ctx);
    const [assets, snapshots, txs] = await Promise.all([repos.assets.list(), repos.priceSnapshots.list(), repos.investmentTransactions.list()]);
    const positions = [...replayPositions(resolveInvestmentConflicts(txs).effective).values()].filter((p) => p.quantity > 0n);
    let updated = 0;
    let unchanged = 0;
    const seen = new Set<string>();
    const mismatched: string[] = [];
    for (const q of quotes) {
      const symbol = String(q.symbol ?? '').toUpperCase();
      const asset = assets.find((a) => a.deletedAt === null && a.symbol === symbol);
      if (!asset || !SYMBOL.test(symbol) || seen.has(symbol)) continue;
      seen.add(symbol);
      if (q.currency.toUpperCase() !== asset.currency) {
        mismatched.push(symbol);
        continue;
      }
      let price: bigint;
      try {
        price = parseFixed8(q.price, 'Precio');
      } catch {
        continue;
      }
      const asOfMs = Date.parse(q.asOf);
      if (price <= 0n || !Number.isFinite(asOfMs)) continue;
      const asOf = new Date(Math.min(asOfMs, this.deps.clock.now().getTime())).toISOString();
      // A price that jumped by a whole factor against what we knew is probably a split: tell the person to review it.
      for (const position of positions.filter((p) => p.assetId === asset.id && p.currency === asset.currency)) {
        const before = latestSnapshot(snapshots, position.assetId, position.currency);
        const hint = before ? splitHint(Number(formatFixed8(before.unitPrice)), Number(formatFixed8(price))) : null;
        // Only against a recent quote: a stock that simply doubled since you bought it is not a split.
        if (!before || !hint || asOfMs - Date.parse(before.asOf) > 10 * 86_400_000) continue;
        const factor = hint.factor >= 1 ? hint.factor : 1 / hint.factor;
        const ratio = hint.suggestion ? `${hint.suggestion.numerator}:${hint.suggestion.denominator}` : null;
        await publishNotification(this.deps, ctx, repos, {
          type: 'INVESTMENT',
          title: `Posible split de ${symbol}`,
          message: `El precio pasó de ${formatFixed8(before.unitPrice)} a ${formatFixed8(price)} (${hint.factor >= 1 ? '×' : '÷'}${factor.toFixed(1)}).${ratio ? ` Si fue un split ${ratio}, regístralo para ajustar tu posición.` : ' Si fue un split, regístralo para ajustar tu posición.'} Si no, ignora este aviso.`,
          relatedEntityType: 'asset',
          relatedEntityId: symbol,
          dedupeKey: `split:${symbol}:${asOf.slice(0, 10)}`,
          metadata: { symbol, factor: Number(hint.factor.toFixed(4)), suggestion: ratio },
        });
      }
      const sameDay = snapshots.find((s) => s.deletedAt === null && s.assetId === asset.id && s.source === 'PROVIDER' && s.asOf.slice(0, 10) === asOf.slice(0, 10));
      if (sameDay) {
        if (sameDay.unitPrice === price && sameDay.asOf === asOf) {
          unchanged++;
          continue;
        }
        await repos.priceSnapshots.save(touch(sameDay, this.deps.clock, { unitPrice: price, asOf }));
      } else {
        const snapshot: PriceSnapshot = {
          id: this.deps.ids.next() as PriceSnapshotId,
          workspaceId: ctx.workspaceId,
          createdBy: ctx.userId,
          assetId: asset.id,
          unitPrice: price,
          currency: asset.currency,
          asOf,
          source: 'PROVIDER',
          ...newSyncMetadata(this.deps.clock),
        };
        await repos.priceSnapshots.save(snapshot);
        await recordAudit(this.deps, ctx, repos, 'CREATE', 'price_snapshot', snapshot.id);
      }
      updated++;
    }
    return { updated, unchanged, missing: symbols.filter((s) => !seen.has(s) && !mismatched.includes(s)), mismatched };
  }

  /** Rates for every currency used by accounts, assets or recurring rules. */
  async refreshRates(ctx: AccessContext, provider: MarketDataProvider): Promise<RateRefresh> {
    requireScope(ctx, 'accounts:write');
    const repos = this.deps.store.forWorkspace(ctx);
    const fx = await loadFx(this.deps, ctx, repos);
    const [accounts, assets, rules] = await Promise.all([repos.accounts.list(), repos.assets.list(), repos.recurringRules.list()]);
    const wanted = [...new Set([...accounts, ...assets, ...rules].filter((x) => x.deletedAt === null).map((x) => x.currency))].filter((c) => c !== fx.baseCurrency);
    if (wanted.length === 0) return { updated: 0, missing: [] };
    let quotes;
    try {
      quotes = await provider.getExchangeRates(fx.baseCurrency, wanted);
    } catch {
      throw new DomainError('UNAVAILABLE', 'No se pudieron consultar los tipos de cambio. Se mantienen los últimos conocidos.');
    }
    const existing = await repos.exchangeRates.list();
    let updated = 0;
    const got = new Set<string>();
    for (const q of quotes) {
      const currency = q.currency.toUpperCase();
      if (!wanted.includes(currency) || q.base.toUpperCase() !== fx.baseCurrency || !isLocalDate(q.asOf) || got.has(currency)) continue;
      let rate8: bigint;
      try {
        rate8 = parseFixed8(q.rate, 'Tipo de cambio');
      } catch {
        continue;
      }
      if (rate8 <= 0n) continue;
      got.add(currency);
      const rate = formatFixed8(rate8);
      const same = existing.find((r) => r.deletedAt === null && r.currency === currency && r.source === 'PROVIDER' && r.effectiveOn === q.asOf);
      if (same) {
        if (same.rate === rate && same.baseCurrency === fx.baseCurrency) continue;
        await repos.exchangeRates.save(touch(same, this.deps.clock, { rate, baseCurrency: fx.baseCurrency }));
      } else {
        const row: ExchangeRate = {
          id: this.deps.ids.next() as ExchangeRateId,
          workspaceId: ctx.workspaceId,
          createdBy: ctx.userId,
          currency,
          rate,
          baseCurrency: fx.baseCurrency,
          effectiveOn: q.asOf,
          source: 'PROVIDER',
          ...newSyncMetadata(this.deps.clock),
        };
        await repos.exchangeRates.save(row);
        await recordAudit(this.deps, ctx, repos, 'CREATE', 'exchange_rate', row.id);
      }
      updated++;
    }
    return { updated, missing: wanted.filter((c) => !got.has(c)) };
  }

  async search(provider: MarketDataProvider, query: string): Promise<SymbolMatch[]> {
    const q = query.trim();
    if (q.length < 1 || q.length > 40) return [];
    try {
      return (await provider.searchSymbol(q)).slice(0, 15);
    } catch {
      throw new DomainError('UNAVAILABLE', 'La búsqueda no está disponible ahora.');
    }
  }
}
