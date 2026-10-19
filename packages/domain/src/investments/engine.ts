import type { LocalDate } from '../shared/dates';
import { addMonths, parts } from '../shared/dates';
import type { Fixed8 } from '../shared/decimal';
import { multiplyToMinor, ratio, roundHalfEven, unitPriceFromMinor } from '../shared/decimal';
import { DomainError } from '../shared/errors';
import type { AccountId, AssetId, InvestmentTransactionId } from '../shared/ids';
import type { CurrencyCode } from '../shared/money';
import type { Asset, AssetType, InvestmentTransaction, PriceSnapshot } from './model';

/**
 * Investment engine (spec §73–§83, §104, §123). Positions and lots are always
 * derived by replaying operations in chronological order (spec §77, §78); they
 * are never stored, so editing or deleting history simply replays again.
 *
 * Cost basis method: FIFO (spec §74). Commissions on buys are added to the lot
 * cost; commissions on sells reduce proceeds (spec §85).
 */

export interface Lot {
  readonly transactionId: InvestmentTransactionId;
  readonly openedOn: LocalDate;
  readonly originalQuantity: Fixed8;
  /** Remaining quantity (adjusted by splits). */
  readonly quantity: Fixed8;
  /** Remaining cost basis in minor units (unchanged by splits). */
  readonly costMinor: bigint;
}

export interface RealizedSale {
  readonly transactionId: InvestmentTransactionId;
  readonly occurredOn: LocalDate;
  readonly quantity: Fixed8;
  readonly proceedsMinor: bigint;
  readonly costMinor: bigint;
  readonly gainMinor: bigint;
}

export interface PositionState {
  readonly accountId: AccountId;
  readonly assetId: AssetId;
  readonly currency: CurrencyCode;
  readonly quantity: Fixed8;
  readonly costBasisMinor: bigint;
  readonly lots: readonly Lot[];
  readonly realizedGainMinor: bigint;
  readonly dividendsMinor: bigint;
  /** Stand-alone FEE operations tied to this asset (trade commissions live in cost/proceeds). */
  readonly feesMinor: bigint;
  readonly sales: readonly RealizedSale[];
  readonly lastTradePrice: Fixed8 | null;
  readonly lastTradeAt: string | null;
  /**
   * The splits applied to this position, in order: a price quoted before one is in another corporate base
   * (shares and price per share both changed) and must be brought to the current one before it is used.
   */
  readonly splits: readonly AppliedSplit[];
  /**
   * Cost of lots whose shares a corporate action reduced to nothing (a fraction too small to represent, before
   * any cash-in-lieu was recorded). Kept visible and apart: it is never consumed by a later sale nor handed to a
   * later purchase, and it is not hidden. New splits that would create it are rejected when recorded.
   */
  readonly residualCostMinor: bigint;
}

/** A split or reverse split already applied to a position: `numerator` new shares for every `denominator` old ones. */
export interface AppliedSplit {
  readonly occurredAt: string;
  readonly numerator: bigint;
  readonly denominator: bigint;
}

export function positionKey(accountId: AccountId, assetId: AssetId): string {
  return `${accountId}|${assetId}`;
}

export function sortInvestmentTransactions(txs: readonly InvestmentTransaction[]): InvestmentTransaction[] {
  return txs
    .filter((t) => t.deletedAt === null)
    .sort(
      (a, b) =>
        a.occurredOn.localeCompare(b.occurredOn) ||
        a.occurredAt.localeCompare(b.occurredAt) ||
        a.createdAt.localeCompare(b.createdAt) ||
        a.id.localeCompare(b.id),
    );
}

/** Removes `quantity` from the oldest lots first. */
export function consumeFifo(lots: readonly Lot[], quantity: Fixed8): { costMinor: bigint; remaining: Lot[] } {
  let toSell = quantity;
  let cost = 0n;
  const remaining: Lot[] = [];
  for (const lot of lots) {
    if (toSell === 0n) {
      remaining.push(lot);
      continue;
    }
    if (lot.quantity <= toSell) {
      cost += lot.costMinor;
      toSell -= lot.quantity;
      continue;
    }
    const lotCost = roundHalfEven(lot.costMinor * toSell, lot.quantity);
    cost += lotCost;
    remaining.push({ ...lot, quantity: lot.quantity - toSell, costMinor: lot.costMinor - lotCost });
    toSell = 0n;
  }
  if (toSell > 0n) {
    throw new DomainError('INSUFFICIENT_QUANTITY', 'No puedes vender más de lo que tienes en la posición');
  }
  return { costMinor: cost, remaining };
}

interface MutablePosition {
  accountId: AccountId;
  assetId: AssetId;
  currency: CurrencyCode;
  lots: Lot[];
  realizedGainMinor: bigint;
  dividendsMinor: bigint;
  feesMinor: bigint;
  sales: RealizedSale[];
  lastTradePrice: Fixed8 | null;
  lastTradeAt: string | null;
  splits: AppliedSplit[];
  residualCostMinor: bigint;
}

/**
 * Replays all operations. Throws INSUFFICIENT_QUANTITY if at any point a sale
 * exceeds the position (no short selling, spec §153).
 */
export function replayPositions(transactions: readonly InvestmentTransaction[]): Map<string, PositionState> {
  const positions = new Map<string, MutablePosition>();
  const get = (tx: InvestmentTransaction): MutablePosition => {
    const assetId = tx.assetId!;
    const key = positionKey(tx.accountId, assetId);
    let p = positions.get(key);
    if (!p) {
      p = {
        accountId: tx.accountId,
        assetId,
        currency: tx.currency,
        lots: [],
        realizedGainMinor: 0n,
        dividendsMinor: 0n,
        feesMinor: 0n,
        sales: [],
        lastTradePrice: null,
        lastTradeAt: null,
        splits: [],
        residualCostMinor: 0n,
      };
      positions.set(key, p);
    }
    return p;
  };

  for (const tx of sortInvestmentTransactions(transactions)) {
    if (tx.assetId === null) continue; // account-level fee: affects cash only
    const p = get(tx);
    switch (tx.type) {
      case 'BUY': {
        p.lots.push({
          transactionId: tx.id,
          openedOn: tx.occurredOn,
          originalQuantity: tx.quantity!,
          quantity: tx.quantity!,
          costMinor: tx.grossAmountMinor + tx.feesMinor,
        });
        p.lastTradePrice = tx.unitPrice;
        p.lastTradeAt = tx.occurredAt;
        break;
      }
      case 'SELL': {
        const { costMinor, remaining } = consumeFifo(p.lots, tx.quantity!);
        const proceeds = tx.grossAmountMinor - tx.feesMinor;
        p.lots = remaining;
        p.realizedGainMinor += proceeds - costMinor;
        p.sales.push({
          transactionId: tx.id,
          occurredOn: tx.occurredOn,
          quantity: tx.quantity!,
          proceedsMinor: proceeds,
          costMinor,
          gainMinor: proceeds - costMinor,
        });
        p.lastTradePrice = tx.unitPrice;
        p.lastTradeAt = tx.occurredAt;
        break;
      }
      case 'DIVIDEND':
        p.dividendsMinor += tx.grossAmountMinor - tx.feesMinor;
        break;
      case 'FEE':
        p.feesMinor += tx.feesMinor;
        break;
      case 'STOCK_SPLIT':
      case 'REVERSE_SPLIT': {
        const n = BigInt(tx.splitNumerator!);
        const d = BigInt(tx.splitDenominator!);
        const next: Lot[] = [];
        for (const lot of p.lots) {
          const quantity = roundHalfEven(lot.quantity * n, d);
          if (quantity === 0n && lot.costMinor > 0n) {
            // Nothing left to sell: the cost stays on record, apart, instead of riding on a zero-share lot.
            p.residualCostMinor += lot.costMinor;
            continue;
          }
          next.push({ ...lot, quantity, originalQuantity: roundHalfEven(lot.originalQuantity * n, d) });
        }
        p.lots = next;
        if (p.lastTradePrice !== null) p.lastTradePrice = roundHalfEven(p.lastTradePrice * d, n);
        p.splits.push({ occurredAt: tx.occurredAt, numerator: n, denominator: d });
        break;
      }
    }
  }

  const result = new Map<string, PositionState>();
  for (const [key, p] of positions) {
    result.set(key, {
      ...p,
      quantity: p.lots.reduce((s, l) => s + l.quantity, 0n),
      costBasisMinor: p.lots.reduce((s, l) => s + l.costMinor, 0n),
    });
  }
  return result;
}

export interface PriceQuote {
  readonly unitPrice: Fixed8;
  readonly asOf: string;
  /** MANUAL / PROVIDER snapshot, or the last recorded trade when no snapshot is newer. */
  readonly source: 'MANUAL' | 'PROVIDER' | 'LAST_TRADE';
}

/**
 * A price quoted before a split is per share of the old base: bring it to today's (each split after the quote
 * multiplies the price by denominator/numerator). Only the number changes, never its date or its source.
 */
export function toCurrentBase(price: Fixed8, asOf: string, splits: readonly AppliedSplit[]): Fixed8 {
  let out = price;
  for (const split of splits) if (asOf < split.occurredAt) out = roundHalfEven(out * split.denominator, split.numerator);
  return out;
}

/**
 * Most recent known price: a snapshot, or the last trade price if that is newer. Never invented.
 *
 * A market quote from the same day as the trade (or later) wins even when its
 * time is earlier: quotes carry the time of the exchange's last trade (the
 * close, after hours), and a position registered today is often entered at its
 * average cost, which is not today's price (bug: every holding showed 0%).
 */
export function currentPrice(position: PositionState, snapshots: readonly PriceSnapshot[]): PriceQuote | null {
  let best: PriceQuote | null = null;
  for (const s of snapshots) {
    if (s.deletedAt !== null || s.assetId !== position.assetId || s.currency !== position.currency) continue;
    if (!best || s.asOf > best.asOf) best = { unitPrice: toCurrentBase(s.unitPrice, s.asOf, position.splits), asOf: s.asOf, source: s.source };
  }
  if (position.lastTradePrice !== null && position.lastTradeAt !== null && (!best || position.lastTradeAt > best.asOf)) {
    const marketSameDay = best?.source === 'PROVIDER' && best.asOf.slice(0, 10) >= position.lastTradeAt.slice(0, 10);
    if (!marketSameDay) best = { unitPrice: position.lastTradePrice, asOf: position.lastTradeAt, source: 'LAST_TRADE' };
  }
  return best;
}

export interface PositionValuation {
  readonly averageCost: Fixed8;
  readonly price: PriceQuote | null;
  readonly marketValueMinor: bigint | null;
  readonly unrealizedGainMinor: bigint | null;
  /** Presentation only. */
  readonly unrealizedRatio: number | null;
  /** realized + unrealized + dividends − stand-alone fees (spec §94). */
  readonly totalReturnMinor: bigint | null;
}

export function valuePosition(position: PositionState, price: PriceQuote | null): PositionValuation {
  const averageCost = unitPriceFromMinor(position.costBasisMinor, position.quantity, position.currency);
  const marketValue = price ? multiplyToMinor(position.quantity, price.unitPrice, position.currency) : null;
  const unrealized = marketValue === null ? null : marketValue - position.costBasisMinor;
  return {
    averageCost,
    price,
    marketValueMinor: marketValue,
    unrealizedGainMinor: unrealized,
    unrealizedRatio: unrealized === null ? null : ratio(unrealized, position.costBasisMinor),
    totalReturnMinor:
      unrealized === null ? null : position.realizedGainMinor + unrealized + position.dividendsMinor - position.feesMinor,
  };
}

export interface SalePreview {
  readonly costMinor: bigint;
  readonly proceedsMinor: bigint;
  readonly gainMinor: bigint;
  readonly gainRatio: number | null;
}

/** What a sale would realise under FIFO, before recording it (spec §71). */
export function previewSale(position: PositionState, quantity: Fixed8, grossMinor: bigint, feesMinor: bigint): SalePreview {
  const { costMinor } = consumeFifo(position.lots, quantity);
  const proceeds = grossMinor - feesMinor;
  return { costMinor, proceedsMinor: proceeds, gainMinor: proceeds - costMinor, gainRatio: ratio(proceeds - costMinor, costMinor) };
}

export interface HoldingRow {
  readonly asset: Asset;
  readonly position: PositionState;
  readonly valuation: PositionValuation;
}

export interface PortfolioSummary {
  readonly currency: CurrencyCode;
  readonly holdings: readonly HoldingRow[];
  readonly marketValueMinor: bigint;
  readonly costBasisMinor: bigint;
  readonly unrealizedGainMinor: bigint;
  readonly unrealizedRatio: number | null;
  readonly realizedGainMinor: bigint;
  readonly dividendsMinor: bigint;
  readonly feesMinor: bigint;
  readonly cashMinor: bigint;
  /** Holdings whose value is unknown because no price has been recorded. */
  readonly unpricedCount: number;
  readonly allocationByAsset: readonly { label: string; valueMinor: bigint; ratio: number | null }[];
  readonly allocationByType: readonly { type: AssetType | 'CASH'; valueMinor: bigint; ratio: number | null }[];
}

/**
 * Portfolio figures for all brokerage positions in one currency (spec §79–§91).
 * `cashMinor` is the uninvested broker cash in that currency.
 */
export function summarizePortfolio(
  currency: CurrencyCode,
  positions: readonly PositionState[],
  assets: ReadonlyMap<AssetId, Asset>,
  snapshots: readonly PriceSnapshot[],
  cashMinor: bigint,
): PortfolioSummary {
  const holdings: HoldingRow[] = [];
  let value = 0n;
  let cost = 0n;
  let unrealized = 0n;
  let realized = 0n;
  let dividends = 0n;
  let fees = 0n;
  let unpriced = 0;
  for (const position of positions) {
    if (position.currency !== currency) continue;
    realized += position.realizedGainMinor;
    dividends += position.dividendsMinor;
    fees += position.feesMinor;
    const asset = assets.get(position.assetId);
    if (!asset || position.quantity === 0n) continue;
    const valuation = valuePosition(position, currentPrice(position, snapshots));
    holdings.push({ asset, position, valuation });
    cost += position.costBasisMinor;
    if (valuation.marketValueMinor === null) {
      unpriced++;
      continue;
    }
    value += valuation.marketValueMinor;
    unrealized += valuation.unrealizedGainMinor!;
  }
  holdings.sort((a, b) => Number((b.valuation.marketValueMinor ?? 0n) - (a.valuation.marketValueMinor ?? 0n)));

  const total = value + (cashMinor > 0n ? cashMinor : 0n);
  const byType = new Map<AssetType | 'CASH', bigint>();
  const byAsset = holdings
    .filter((h) => h.valuation.marketValueMinor !== null)
    .map((h) => {
      byType.set(h.asset.assetType, (byType.get(h.asset.assetType) ?? 0n) + h.valuation.marketValueMinor!);
      return { label: h.asset.symbol, valueMinor: h.valuation.marketValueMinor!, ratio: ratio(h.valuation.marketValueMinor!, total) };
    });
  if (cashMinor > 0n) {
    byAsset.push({ label: 'Efectivo', valueMinor: cashMinor, ratio: ratio(cashMinor, total) });
    byType.set('CASH', cashMinor);
  }
  const pricedCost = holdings.filter((h) => h.valuation.marketValueMinor !== null).reduce((s, h) => s + h.position.costBasisMinor, 0n);

  return {
    currency,
    holdings,
    marketValueMinor: value,
    costBasisMinor: cost,
    unrealizedGainMinor: unrealized,
    unrealizedRatio: ratio(unrealized, pricedCost),
    realizedGainMinor: realized,
    dividendsMinor: dividends,
    feesMinor: fees,
    cashMinor,
    unpricedCount: unpriced,
    allocationByAsset: byAsset,
    allocationByType: [...byType].map(([type, v]) => ({ type, valueMinor: v, ratio: ratio(v, total) })),
  };
}

/** Money put into investments (buy outlays incl. fees) per month, by currency (spec §89). */
export function monthlyContributions(
  transactions: readonly InvestmentTransaction[],
  month: LocalDate,
): Map<CurrencyCode, bigint> {
  const { year, month: m } = parts(month);
  const prefix = `${year}-${String(m).padStart(2, '0')}`;
  const result = new Map<CurrencyCode, bigint>();
  for (const tx of transactions) {
    if (tx.deletedAt !== null || tx.type !== 'BUY' || !tx.occurredOn.startsWith(prefix)) continue;
    result.set(tx.currency, (result.get(tx.currency) ?? 0n) + tx.grossAmountMinor + tx.feesMinor);
  }
  return result;
}

export function previousMonth(month: LocalDate): LocalDate {
  return addMonths(month, -1);
}
