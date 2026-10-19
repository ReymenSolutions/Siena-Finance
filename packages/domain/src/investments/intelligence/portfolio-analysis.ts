import { calculateAccountBalance } from '../../engine/balances';
import { convertBetween, findRate } from '../../engine/fx';
import type { FxTable } from '../../engine/fx';
import { resolveInvestmentConflicts } from '../conflicts';
import { currentPrice, replayPositions, valuePosition } from '../engine';
import type { Asset, InvestmentTransaction, PriceSnapshot } from '../model';
import type { Account, Transaction } from '../../ledger/model';
import type { InvestmentPositionStrategy, InvestmentThesis } from './model';
import { DECIMAL_FACTOR, formatFixed8, parseFixed8, roundHalfEven } from '../../shared/decimal';
import { DomainError } from '../../shared/errors';
import type { LocalDate } from '../../shared/dates';
import { defaultRiskLimits, portfolioReportSchema } from './portfolio-schemas';
import type { InvestmentRiskPolicy, PortfolioReport } from './portfolio-schemas';
export interface PortfolioInput {
  selection: PortfolioReport['selection']; id: string; at: string; cursor: number; fx: FxTable;
  accounts: readonly Account[]; transactions: readonly Transaction[]; investmentTransactions: readonly InvestmentTransaction[]; assets: readonly Asset[]; snapshots: readonly PriceSnapshot[];
  strategies: readonly InvestmentPositionStrategy[]; theses: readonly InvestmentThesis[]; policies: readonly InvestmentRiskPolicy[];
  /** Only authorized normalized evidence. Runtime never supplies fixtures or inferred sector metadata. */
  quotes?: readonly { assetId: string; currency: string; price: string; at: string; source: string; origin: 'LIVE_DATA' | 'CACHED_LIVE_DATA' | 'MOCK_TEST_DATA'; executable: boolean }[];
  liquidity?: readonly { assetId: string; currency: string; averageDailyTurnoverMinor: string; asOf: string; observations: number; source: string }[];
  classifications?: readonly { assetId: string; sector: string; industry: string | null }[];
}
export function selectionKey(selection: PortfolioReport['selection']): string { return JSON.stringify([selection.workspaceId, [...selection.accountIds].sort(), selection.baseCurrency]); }
export function defaultInvestmentRiskPolicy(selection: PortfolioReport['selection'], at: string): PortfolioReport['policy'] {
  return { id: 'default-risk-policy', workspaceId: selection.workspaceId, createdBy: 'system', accountIds: [...selection.accountIds].sort(), baseCurrency: selection.baseCurrency, ...defaultRiskLimits, origin: 'DEFAULT_POLICY', createdAt: at, updatedAt: at, version: 1, deletedAt: null, originDeviceId: null };
}
export function buildPortfolioReport(input: PortfolioInput): PortfolioReport {
  const { selection, at } = input; const selected = new Set(selection.accountIds); const ws = selection.workspaceId;
  const accounts = input.accounts.filter((a) => selected.has(a.id) && a.workspaceId === ws && a.deletedAt === null && a.archivedAt === null && a.type === 'BROKERAGE');
  if (accounts.length !== selected.size) throw new DomainError('FORBIDDEN', 'Selección BROKERAGE inválida');
  // FIN-002: sales set aside as conflicts count neither in cash nor in positions.
  const txs = resolveInvestmentConflicts(input.investmentTransactions.filter((t) => t.workspaceId === ws && selected.has(t.accountId) && t.deletedAt === null && t.occurredAt <= at)).effective;
  const ordinary = input.transactions.filter((t) => t.workspaceId === ws && t.deletedAt === null && t.occurredAt <= at);
  for (const t of ordinary) if (selected.has(t.accountId) || t.destinationAccountId && selected.has(t.destinationAccountId)) {
    const source = input.accounts.find((a) => a.id === t.accountId && a.workspaceId === ws);
    const destination = t.destinationAccountId ? input.accounts.find((a) => a.id === t.destinationAccountId && a.workspaceId === ws) : null;
    if (!source || source.currency !== t.currency || t.type === 'TRANSFER' && (!destination || destination.currency !== source.currency && t.destinationAmountMinor === null)) throw new DomainError('VALIDATION_FAILED', 'Movimiento cash incompatible');
  }
  const assets = new Map(input.assets.filter((a) => a.workspaceId === ws && a.deletedAt === null).map((a) => [a.id, a]));
  for (const t of txs) {
    if (t.currency !== accounts.find((a) => a.id === t.accountId)?.currency || t.assetId !== null && (!assets.has(t.assetId) || assets.get(t.assetId)!.currency !== t.currency)) throw new DomainError('VALIDATION_FAILED', 'Ledger de inversiones incompatible');
  }
  const fx: FxTable = { ...input.fx, rates: input.fx.rates.filter((r) => r.workspaceId === ws && (!r.baseCurrency || r.baseCurrency === input.fx.baseCurrency)) };
  const missing = new Set<string>(); let stale = false; let partial = false;
  const convert = (amount: bigint, currency: string): PortfolioReport['cash'][number]['value'] => {
    const on = at.slice(0, 10) as LocalDate;
    const rates = [currency, selection.baseCurrency].filter((c) => c !== fx.baseCurrency).map((c) => findRate(fx, c, on));
    const invalid = rates.some((r) => !r || parseFixed8(r.rate) <= 0n);
    const converted = amount === 0n || currency === selection.baseCurrency ? amount : invalid ? null : convertBetween(fx, amount, currency, selection.baseCurrency, on);
    const age = rates.length ? Math.max(...rates.map((r) => r ? Date.parse(at) - Date.parse(r.effectiveOn) : Infinity)) : 0;
    const state = amount === 0n ? 'READY' as const : converted === null ? 'INSUFFICIENT_DATA' as const : currency !== selection.baseCurrency && age > 4 * 86400000 ? 'STALE_DATA' as const : currency !== selection.baseCurrency && rates.some((r) => !r?.baseCurrency) ? 'PARTIAL_DATA' as const : 'READY' as const;
    if (converted === null) missing.add(`FX ${currency}/${selection.baseCurrency}`); if (state === 'STALE_DATA') stale = true; if (state === 'PARTIAL_DATA') partial = true;
    const fromRate = currency === fx.baseCurrency ? DECIMAL_FACTOR : findRate(fx, currency, on) ? parseFixed8(findRate(fx, currency, on)!.rate) : null;
    const toRate = selection.baseCurrency === fx.baseCurrency ? DECIMAL_FACTOR : findRate(fx, selection.baseCurrency, on) ? parseFixed8(findRate(fx, selection.baseCurrency, on)!.rate) : null;
    const numerator = currency === selection.baseCurrency ? DECIMAL_FACTOR : fromRate;
    const denominator = currency === selection.baseCurrency ? DECIMAL_FACTOR : toRate;
    return { amount: amount.toString(), currency, convertedMinor: converted?.toString() ?? null, valuationCurrency: selection.baseCurrency, baseCurrency: fx.baseCurrency,
      exchangeRate: numerator !== null && denominator !== null && denominator > 0n ? formatFixed8(roundHalfEven(numerator * DECIMAL_FACTOR, denominator)) : null, fxRateNumerator: numerator?.toString() ?? null, fxRateDenominator: denominator?.toString() ?? null,
      fxTimestamp: currency === selection.baseCurrency ? null : rates.map((r) => r?.effectiveOn ?? '').sort()[0] ?? null,
      fxSource: currency === selection.baseCurrency ? 'IDENTITY_CONVERSION' : rates.every((r) => r) ? rates.map((r) => `${r!.currency}->${r!.baseCurrency ?? 'UNVERIFIED_BASE'}:${r!.source}:${r!.rate}`).join(';') : null, fxState: state };
  };
  const policy = input.policies.filter((p) => p.workspaceId === ws && p.deletedAt === null && selectionKey({ workspaceId: p.workspaceId, accountIds: p.accountIds, baseCurrency: p.baseCurrency }) === selectionKey(selection)).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || b.id.localeCompare(a.id))[0] ?? defaultInvestmentRiskPolicy(selection, at);
  const cash = accounts.map((a) => ({ accountId: a.id, value: convert(calculateAccountBalance(a, ordinary, txs), a.currency) }));
  const states = replayPositions(txs);
  for (const s of input.strategies) if (s.workspaceId === ws && s.deletedAt === null && s.accountId && selected.has(s.accountId) && assets.has(s.assetId) && !states.has(`${s.accountId}|${s.assetId}`)) {
    const asset = assets.get(s.assetId)!;
    if (accounts.find((a) => a.id === s.accountId)?.currency !== asset.currency) throw new DomainError('VALIDATION_FAILED', 'Estrategia/moneda incompatible');
    states.set(`${s.accountId}|${s.assetId}`, { accountId: s.accountId, assetId: s.assetId, currency: asset.currency, quantity: 0n, costBasisMinor: 0n, lots: [], realizedGainMinor: 0n, dividendsMinor: 0n, feesMinor: 0n, sales: [], lastTradePrice: null, lastTradeAt: null, splits: [], residualCostMinor: 0n });
  }
  const positions: PortfolioReport['positions'] = [...states.values()].map((p) => {
    const a = assets.get(p.assetId)!;
    const strategy = input.strategies.filter((s) => s.workspaceId === ws && s.deletedAt === null && s.accountId === p.accountId && s.assetId === p.assetId).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || b.id.localeCompare(a.id))[0];
    const theses = input.theses.filter((t) => t.workspaceId === ws && t.deletedAt === null && t.strategyId === strategy?.id && t.assetId === p.assetId && t.accountId === p.accountId);
    const thesis = strategy?.effectiveThesisId ? theses.find((t) => t.id === strategy.effectiveThesisId) : undefined;
    const thesisContext = thesis ? 'ASSOCIATED' as const : theses.length > 1 ? 'AMBIGUOUS' as const : 'NONE' as const;
    const identity = a.identity; const venue = identity?.holdings.find((h) => h.accountId === p.accountId);
    const identityVerified = !!identity && identity.providerMappings.some((m) => Date.parse(m.verifiedAt) <= Date.parse(at) && m.market === identity.originalMarket && m.currency === identity.underlyingCurrency && m.representation === 'ORIGINAL');
    const quote = input.quotes?.filter((q) => q.assetId === a.id && q.currency === p.currency && q.at <= at).sort((a, b) => b.at.localeCompare(a.at))[0];
    const legacyPrice = currentPrice(p, input.snapshots.filter((s) => s.workspaceId === ws && s.asOf <= at));
    const price = quote ? { unitPrice: parseFixed8(quote.price), asOf: quote.at, source: 'PROVIDER' as const } : legacyPrice;
    const age = price ? Date.parse(at) - Date.parse(price.asOf) : Infinity;
    const priceState = !price ? 'INSUFFICIENT_DATA' as const : age > 4 * 86400000 ? 'STALE_DATA' as const : !quote || quote.origin === 'MOCK_TEST_DATA' ? 'PARTIAL_DATA' as const : 'READY' as const;
    if (priceState === 'STALE_DATA' && p.quantity > 0n) stale = true;
    const v = valuePosition(p, price); const liquidity = input.liquidity?.find((l) => l.assetId === a.id && l.currency === p.currency && l.asOf <= at && l.observations >= 20 && BigInt(l.averageDailyTurnoverMinor) >= 0n); const classification = input.classifications?.find((c) => c.assetId === a.id);
    return { assetId: a.id, accountId: p.accountId, symbol: a.symbol, name: a.name, economicKey: identityVerified ? `${a.assetType}:${identity!.isin ? `ISIN:${identity!.isin}` : `${identity!.originalMarket}:${identity!.originalTicker}:${identity!.underlyingCurrency}`}` : `ASSET:${a.id}`,
      originalMarket: identity?.originalMarket ?? null, originalTicker: identity?.originalTicker ?? null, underlyingCurrency: identity?.underlyingCurrency ?? null, holdingVenue: venue?.venue ?? null,
      quantity: formatFixed8(p.quantity), quoteCurrency: p.currency, price: price ? formatFixed8(price.unitPrice) : null, priceTimestamp: price?.asOf ?? null, priceSource: quote?.source ?? price?.source ?? null, priceOrigin: quote?.origin ?? (price ? 'LIVE_DATA' : 'UNAVAILABLE'), priceState,
      executableQuote: !!quote?.executable && quote.origin !== 'MOCK_TEST_DATA' && age <= 36 * 3600000 && identityVerified && (venue?.venue !== 'SIC' || identity?.providerMappings.some((m) => m.representation === 'LOCAL' && m.currency === p.currency && m.provider === quote.source) === true), identityVerified,
      value: p.quantity === 0n ? convert(0n, p.currency) : v.marketValueMinor === null ? null : convert(v.marketValueMinor, p.currency), cost: convert(p.costBasisMinor, p.currency), realized: convert(p.realizedGainMinor, p.currency), unrealized: p.quantity === 0n ? convert(0n, p.currency) : v.unrealizedGainMinor === null ? null : convert(v.unrealizedGainMinor, p.currency),
      currentAllocationBps: null, sector: classification?.sector ?? null, industry: classification?.industry ?? null, riskLevel: strategy?.riskLevel ?? 'UNCLASSIFIED', strategyId: strategy?.id ?? null, strategy: strategy?.strategy ?? null, strategyUpdatedAt: strategy?.updatedAt ?? null, maxPositionSizeBps: strategy?.maxPositionSizeBps ?? null, targetAllocationBps: strategy?.targetAllocationBps ?? null,
      thesisContext, thesisLifecycle: thesis?.thesisDetails?.content.lifecycleStatus ?? null, thesisRevisionId: thesis?.thesisDetails?.headRevisionId ?? null, thesisId: thesis?.id ?? null, thesisStatus: thesis?.status ?? null, thesisUpdatedAt: thesis?.updatedAt ?? null, liquidity: { state: !liquidity ? 'INSUFFICIENT_DATA' as const : Date.parse(at) - Date.parse(liquidity.asOf) > 4 * 86400000 ? 'STALE_DATA' as const : 'PARTIAL_DATA' as const, averageDailyTurnoverMinor: liquidity?.averageDailyTurnoverMinor ?? null, currency: p.currency, asOf: liquidity?.asOf ?? null, observations: liquidity?.observations ?? 0, source: liquidity?.source ?? null, reason: 'EOD turnover estimate only; spread, depth, settlement and execution liquidity unavailable.' } };
  });
  const sum = (values: (string | null | undefined)[]) => values.some((v) => v === null || v === undefined) ? null : values.reduce<bigint>((s, v) => s + BigInt(v!), 0n).toString();
  const allValues = [...cash.map((c) => c.value.convertedMinor), ...positions.map((p) => p.value?.convertedMinor ?? null)];
  const total = sum(allValues); const complete = total !== null && BigInt(total) > 0n;
  const allocation = (value: bigint) => complete ? Number(value * 10000n / BigInt(total!)) : null;
  const groups = (key: (p: PortfolioReport['positions'][number]) => string | null) => {
    const out = new Map<string, bigint>();
    for (const p of positions) { const k = key(p); if (p.quantity !== '0' && k && p.value?.convertedMinor !== null && p.value?.convertedMinor !== undefined) out.set(k, (out.get(k) ?? 0n) + BigInt(p.value.convertedMinor)); }
    return [...out].map(([key, value]) => ({ key, valueMinor: value.toString(), allocationBps: allocation(value) })).sort((a, b) => BigInt(a.valueMinor) > BigInt(b.valueMinor) ? -1 : BigInt(a.valueMinor) < BigInt(b.valueMinor) ? 1 : a.key.localeCompare(b.key));
  };
  for (const p of positions) p.currentAllocationBps = p.value?.convertedMinor === null || p.value?.convertedMinor === undefined ? null : allocation(BigInt(p.value.convertedMinor));
  const allocations = groups((p) => p.economicKey); const holdingsTotal = positions.reduce((s, p) => s + BigInt(p.value?.convertedMinor ?? '0'), 0n);
  const currencyValues = new Map(groups((p) => p.quoteCurrency).map((e) => [e.key, BigInt(e.valueMinor)]));
  for (const c of cash) if (c.value.convertedMinor !== null) currencyValues.set(c.value.currency, (currencyValues.get(c.value.currency) ?? 0n) + BigInt(c.value.convertedMinor));
  const currencies = [...currencyValues].map(([key, value]) => ({ key, valueMinor: value.toString(), allocationBps: allocation(value) }));
  const hhi = complete && holdingsTotal > 0n ? allocations.reduce((s, a) => s + (Number(BigInt(a.valueMinor) * 1000000n / holdingsTotal) / 1000000) ** 2, 0) : null;
  const missingValuation = allValues.filter((v) => v === null).length;
  if (missingValuation) missing.add('Complete portfolio valuation');
  const warnings = ['ACCOUNTING_CASH: ledger estimate; SETTLED_CASH/BUYING_POWER unavailable. No margin, pending orders, settlement or transfers assumed.', 'P&L uses native FIFO translated at valuation FX; not historical FX-inclusive P&L.', 'Portfolio drawdown unavailable: no consistent historical NAV/cash-flow series.'];
  if (positions.some((p) => p.quantity !== '0' && p.priceState === 'PARTIAL_DATA')) warnings.push('Legacy/manual/last-trade references do not certify an executable market quote.');
  return portfolioReportSchema.parse({ schemaVersion: 3, kind: 'PORTFOLIO_ANALYSIS', id: input.id, selection, createdAt: at, cursor: input.cursor, policy,
    dataQualityState: stale ? 'STALE_DATA' : total === null ? 'INSUFFICIENT_DATA' : partial || missing.size > 0 || positions.some((p) => p.quantity !== '0' && (p.priceState !== 'READY' || !p.sector || p.riskLevel === 'UNCLASSIFIED')) ? 'PARTIAL_DATA' : 'READY', missingCriticalData: [...missing], warnings,
    cashKind: 'ACCOUNTING_CASH', cash, positions, analytics: { totalValueMinor: total, knownSubtotalMinor: allValues.reduce<bigint>((s, v) => s + BigInt(v ?? '0'), 0n).toString(), missingValuation, cashMinor: sum(cash.map((c) => c.value.convertedMinor)), investedCapitalMinor: sum(positions.map((p) => p.cost.convertedMinor)), realizedPnlMinor: sum(positions.map((p) => p.realized.convertedMinor)), unrealizedPnlMinor: sum(positions.map((p) => p.unrealized?.convertedMinor ?? null)), pnlMethod: 'NATIVE_FIFO_TRANSLATED_AT_VALUATION_FX', allocations, sectors: groups((p) => p.sector), industries: groups((p) => p.industry), currencies, underlyingCurrencies: groups((p) => p.underlyingCurrency), riskExposure: groups((p) => p.riskLevel), topPositions: allocations.slice(0, 5), hhi, effectivePositions: hhi ? 1 / hhi : null, drawdown: null }, risk: { hardRules: [], warnings: [], unavailable: [], boundaries: [] }, aiState: 'NOT_REQUESTED', aiOrigin: 'UNAVAILABLE', aiReason: null, decision: null });
}
