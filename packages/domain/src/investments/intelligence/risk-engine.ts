import type { PortfolioReport } from './portfolio-schemas';
const nonnegative = (v: bigint) => v > 0n ? v : 0n;
/** Pure hard boundaries. Unknown evidence never passes a hard rule. */
export function evaluatePortfolioRisk(report: PortfolioReport): PortfolioReport['risk'] {
  const { analytics: a, policy } = report; const total = BigInt(a.totalValueMinor ?? '0');
  const open = report.positions.filter((p) => p.quantity !== '0');
  const cash = BigInt(a.cashMinor ?? '0');
  const sectorUnknown = open.some((p) => !p.sector); const riskUnknown = open.some((p) => p.riskLevel === 'UNCLASSIFIED');
  const highRisk = open.filter((p) => p.riskLevel === 'HIGH' || p.riskLevel === 'VERY_HIGH').reduce((s, p) => s + BigInt(p.value?.convertedMinor ?? '0'), 0n);
  const unavailable = ['Liquidity / market impact', 'Historical drawdown', 'Calibrated loss probability', ...(sectorUnknown ? ['Sector/industry classification'] : []), ...(riskUnknown ? ['Complete risk classification'] : [])];
  const hardRules: string[] = []; const warnings: string[] = [];
  const reserve = policy.reserve.kind === 'PERCENTAGE' ? (nonnegative(total) * BigInt(policy.reserve.minCashReserveBps) + 9999n) / 10000n : policy.reserve.currency === report.selection.baseCurrency ? BigInt(policy.reserve.amountMinor) : null;
  if (reserve === null) hardRules.push('RESERVE_CURRENCY_UNAVAILABLE');
  if (cash < (reserve ?? 0n)) hardRules.push('CASH_RESERVE_BREACH');
  for (const e of a.allocations) if (total > 0n && BigInt(e.valueMinor) * 10000n > total * BigInt(policy.maxSinglePositionBps)) hardRules.push(`POSITION_LIMIT:${e.key}`);
  for (const e of a.sectors) if (total > 0n && BigInt(e.valueMinor) * 10000n > total * BigInt(policy.maxSectorExposureBps)) hardRules.push(`SECTOR_LIMIT:${e.key}`);
  if (total > 0n && highRisk * 10000n > total * BigInt(policy.maxHighRiskExposureBps)) hardRules.push('HIGH_RISK_LIMIT');
  if (a.totalValueMinor === null) warnings.push('Unknown portfolio value: allocations and capital increases cannot be certified.');
  if (cash < 0n) warnings.push('Negative accounting cash; no margin assumed.');
  warnings.push(`Risk tolerance ${policy.riskTolerance}: ${policy.origin}; AI cannot override limits.`, 'Underlying currency exposure is descriptive; currency-of-listing is not business revenue exposure.');
  for (const p of open) if (p.liquidity.averageDailyTurnoverMinor !== null) warnings.push(`LIQUIDITY_ESTIMATE:${p.assetId}:${p.liquidity.state}; EOD turnover is not executable depth.`);
  for(const p of report.positions)if(p.thesisInvalidationTriggered)warnings.push(`THESIS_INVALIDATION_TRIGGERED:${p.thesisId}; lifecycle unchanged, user confirmation required`);
  const boundaries = report.positions.map((p) => {
    const reasons: string[] = [];
    if (a.totalValueMinor === null || total <= 0n) reasons.push('PORTFOLIO_VALUE_UNAVAILABLE');
    if (!p.identityVerified) reasons.push('IDENTITY_UNVERIFIED');
    if (!p.executableQuote || p.priceState !== 'READY') reasons.push('COMPATIBLE_FRESH_QUOTE_REQUIRED');
    if (!p.strategyId || p.maxPositionSizeBps === null || p.riskLevel === 'UNCLASSIFIED') reasons.push('STRATEGY_RISK_UNAVAILABLE');
    if (sectorUnknown || !p.sector) reasons.push('SECTOR_HARD_RULE_UNKNOWN');
    if (riskUnknown && (p.riskLevel === 'HIGH' || p.riskLevel === 'VERY_HIGH')) reasons.push('HIGH_RISK_HARD_RULE_UNKNOWN');
    if (reserve === null) reasons.push('RESERVE_CURRENCY_UNAVAILABLE');
    const values = [...report.cash.map((c) => c.value), ...open.flatMap((p) => p.value ? [p.value] : [])];
    if (values.some((v) => BigInt(v.amount) !== 0n && (v.convertedMinor === null || v.fxState !== 'READY' || v.currency !== v.valuationCurrency && (!v.fxTimestamp || Date.parse(report.createdAt) - Date.parse(v.fxTimestamp) > 36 * 3600000 || v.fxSource?.includes('PROVIDER'))))) reasons.push('FRESH_VERIFIABLE_FX_REQUIRED');
    if (open.some((p) => p.priceState !== 'READY' || !p.executableQuote)) reasons.push('PORTFOLIO_PRICE_EVIDENCE_INCOMPLETE');
    const accountCash = report.cash.find((c) => c.accountId === p.accountId)?.value.convertedMinor;
    if (accountCash === undefined || accountCash === null) reasons.push('ACCOUNT_CASH_UNAVAILABLE');
    const existing = BigInt(a.allocations.find((e) => e.key === p.economicKey)?.valueMinor ?? '0');
    const own = BigInt(p.value?.convertedMinor ?? '0');
    const effectiveLimit = Math.min(policy.maxSinglePositionBps, p.maxPositionSizeBps ?? policy.maxSinglePositionBps);
    const sectorValue = BigInt(a.sectors.find((s) => s.key === p.sector)?.valueMinor ?? '0');
    const positionCap = total * BigInt(effectiveLimit) / 10000n - existing;
    const sectorCap = total * BigInt(policy.maxSectorExposureBps) / 10000n - sectorValue;
    const highRiskCap = p.riskLevel === 'HIGH' || p.riskLevel === 'VERY_HIGH' ? total * BigInt(policy.maxHighRiskExposureBps) / 10000n - highRisk : total;
    const cashCap = nonnegative(cash - (reserve ?? 0n));
    let maximum = [BigInt(accountCash ?? '0'), cashCap, positionCap, sectorCap, highRiskCap].reduce((a, b) => a < b ? a : b);
    if (maximum <= 0n) reasons.push('NO_CASH_OR_RISK_HEADROOM');
    if (reasons.length) maximum = 0n;
    const maxBps = total > 0n ? Math.min(10000, Number((own + nonnegative(maximum)) * 10000n / total)) : 0;
    const target = p.targetAllocationBps;
    return { assetId: p.assetId, accountId: p.accountId, maxAllowedSizeMinor: nonnegative(maximum).toString(), allowedAllocationRange: total > 0n ? { minBps: 0, maxBps } : null,
      suggestedAllocationRange: target !== null && !reasons.length ? { minBps: Math.min(target, maxBps), maxBps: Math.min(target, maxBps) } : null, blocked: reasons.length > 0, reasons };
  });
  return { hardRules, warnings, unavailable, boundaries };
}
