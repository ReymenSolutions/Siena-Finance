import { openSienaAgent } from '../../features/siena-agent';
import { buildPortfolioReport, evaluatePortfolioRisk, defaultRiskLimits, brokerageSelectionSchema } from '@siena/domain';
import type { PortfolioReport, VersionedInvestmentProposal } from '@siena/domain';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { useData, useReady } from '../../data/session';
import { errorMessage } from '../../data/errors';
import { formatMoney } from '../../data/format';
import { loadPortfolio, createPortfolioProposal, portfolioProposals, decidePortfolioProposal } from '../../features/investment-portfolio';
import { Banner, Button, Card, Chip, ChipGroup, EmptyState, Input, Loading, Screen, SectionTitle, Text } from '../../ui/primitives';

function PolicyEditor({ report }: { report: PortfolioReport }) {
  const session = useReady(); const p = report.policy;
  const [single, setSingle] = useState(String(p.maxSinglePositionBps / 100));
  const [sector, setSector] = useState(String(p.maxSectorExposureBps / 100));
  const [high, setHigh] = useState(String(p.maxHighRiskExposureBps / 100));
  const [reserve, setReserve] = useState(String(p.reserve.kind === 'PERCENTAGE' ? p.reserve.minCashReserveBps / 100 : defaultRiskLimits.reserve.minCashReserveBps / 100));
  const [tolerance, setTolerance] = useState(p.riskTolerance); const [error, setError] = useState<string | null>(null); const [busy, setBusy] = useState(false);
  const percentage = (s: string) => { if (!/^\d{1,3}(\.\d{1,2})?$/.test(s) || Number(s) > 100) throw new Error('Usa un porcentaje entre 0 y 100, máximo dos decimales.'); return Math.round(Number(s) * 100); };
  async function save() {
    setBusy(true); setError(null);
    try { await session.services.investmentIntelligence.saveRiskPolicy(session.ctx, { accountIds: report.selection.accountIds, baseCurrency: report.selection.baseCurrency, maxSinglePositionBps: percentage(single), maxSectorExposureBps: percentage(sector), maxHighRiskExposureBps: percentage(high), reserve: { kind: 'PERCENTAGE', minCashReserveBps: percentage(reserve) }, riskTolerance: tolerance }); session.refresh(); }
    catch (e) { setError(errorMessage(e)); } finally { setBusy(false); }
  }
  return <Card><Text variant="heading">Política de riesgo · {p.origin}</Text><Text tone="muted">Defaults del sistema, sin inferir tus preferencias. Guardar registra USER_CONFIGURED y requiere sincronización antes de otro análisis del servidor.</Text>
    <Text variant="caption">Máximo por posición (%)</Text><Input accessibilityLabel="Máximo por posición (%)" value={single} onChangeText={setSingle} keyboardType="decimal-pad" /><Text variant="caption">Máximo por sector (%)</Text><Input accessibilityLabel="Máximo por sector (%)" value={sector} onChangeText={setSector} keyboardType="decimal-pad" /><Text variant="caption">Máximo alto riesgo (%)</Text><Input accessibilityLabel="Máximo alto riesgo (%)" value={high} onChangeText={setHigh} keyboardType="decimal-pad" /><Text variant="caption">Reserva cash (%)</Text><Input accessibilityLabel="Reserva cash (%)" value={reserve} onChangeText={setReserve} keyboardType="decimal-pad" />
    <ChipGroup>{(['LOW','MODERATE','HIGH'] as const).map((r) => <Chip key={r} label={r} selected={tolerance === r} onPress={() => setTolerance(r)} />)}</ChipGroup>
    {error ? <Banner tone="warning">{error}</Banner> : null}<Button label="Guardar política" busy={busy} onPress={() => void save()} />
  </Card>;
}
export default function Portfolio() {
  const session = useReady(); const [accounts, setAccounts] = useState<string[]>([]); const [base, setBase] = useState(session.workspace.baseCurrency);
  const selectionJson = JSON.stringify({ workspaceId: session.ctx.workspaceId, accountIds: [...accounts].sort(), baseCurrency: base });
  const key = JSON.stringify([selectionJson, session.version]);
  const { data, error } = useData(async (s) => {
    if (s.workspace.kind !== 'PERSONAL') return null;
    const snapshot = await s.services.finance.snapshot(s.ctx); let report: PortfolioReport | null = null;
    const activeIds = accounts.filter((id) => snapshot.accounts.some((a) => a.id === id && a.type === 'BROKERAGE' && a.archivedAt === null && a.deletedAt === null));
    if (activeIds.length) {
      const selection = brokerageSelectionSchema.parse({ ...JSON.parse(selectionJson), accountIds: [...activeIds].sort() }); await s.services.investmentIntelligence.selectPortfolio(s.ctx, selection);
      report = buildPortfolioReport({ ...snapshot, selection, id: 'local-preview', at: new Date().toISOString(), cursor: 0, strategies: await s.services.investmentIntelligence.listStrategies(s.ctx), theses: await s.services.investmentIntelligence.listTheses(s.ctx), policies: await s.services.investmentIntelligence.listRiskPolicies(s.ctx) }); report.risk = evaluatePortfolioRisk(report);
    }
    return { snapshot, report, key };
  }, [selectionJson]);
  const [remote, setRemote] = useState<{ key: string; report: PortfolioReport | null; proposals: VersionedInvestmentProposal[]; error: string | null }>({ key: '', report: null, proposals: [], error: null });
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let active = true;
    if (data?.key === key && data.report) { const selection = data.report.selection;
      void Promise.all([loadPortfolio(selection), portfolioProposals(selection)]).then(([report, proposals]) => { if (active) setRemote({ key, report, proposals, error: null }); }, (e: unknown) => { if (active) setRemote({ key, report: null, proposals: [], error: errorMessage(e) }); });
    }
    return () => { active = false; };
  }, [data, key]);
  const report = remote.key === key ? remote.report ?? data?.report : data?.report;
  const money = (v: string | null | undefined, currency = base) => v == null ? 'No disponible' : session.prefs.privacy !== 'normal' ? '$••••' : `${formatMoney(BigInt(v), currency)} ${currency}`;
  async function action(work: () => Promise<void>) { if (busy) return; setBusy(true); try { await work(); } catch (e) { setRemote((r) => ({ ...r, key, error: errorMessage(e) })); } finally { setBusy(false); } }
  if (session.workspace.kind !== 'PERSONAL') return <Screen back title="Mi portafolio"><Banner tone="warning">Solo espacios personales.</Banner></Screen>;
  if (error) return <Screen back title="Mi portafolio"><Banner tone="warning">{errorMessage(error)}</Banner></Screen>;
  if (!data || data.key !== key) return <Screen back title="Mi portafolio"><Loading /></Screen>;
  const brokers = data.snapshot.accounts.filter((a) => a.type === 'BROKERAGE' && a.deletedAt === null && a.archivedAt === null);
  return <Screen back title="Mi portafolio"><Button label="Preguntar a Siena" onPress={()=>openSienaAgent({source:"PORTFOLIO",mode:"PORTFOLIO",workspaceId:session.workspace.id,accountIds:accounts})}/><Button label="Crear alerta" onPress={()=>router.push('/investment/monitoring/edit')}/>
    <Banner>Desarrollo/testing · Abrir consume 0 tokens AI. ACCOUNTING_CASH es cash contable, no saldo certificado, SETTLED_CASH ni BUYING_POWER.</Banner>
    <SectionTitle title="Cuentas BROKERAGE" /><ChipGroup>{brokers.map((a) => <Chip key={a.id} label={`${a.name} · ${a.currency}`} selected={accounts.includes(a.id)} onPress={() => setAccounts((v) => v.includes(a.id) ? v.filter((id) => id !== a.id) : [...v, a.id])} />)}</ChipGroup>
    <SectionTitle title="Moneda de valoración" /><ChipGroup>{[...new Set([session.workspace.baseCurrency, 'USD','MXN'])].map((c) => <Chip key={c} label={c} selected={base === c} onPress={() => setBase(c)} />)}</ChipGroup>
    {!report ? <EmptyState title="Selecciona cuentas" message="No se crea una entidad Portfolio ni se incluyen cuentas automáticamente." /> : <>
      {remote.key === key && remote.error ? <Banner tone="warning">{remote.error} · Vista local disponible; sincroniza antes de analizar.</Banner> : null}
      <Card><Text variant="heading">Summary · {report.dataQualityState}</Text><Text variant="caption">{remote.key === key && remote.report ? 'Snapshot relay' : 'Snapshot local'} · {report.createdAt}</Text><Text>Total completo: {money(report.analytics.totalValueMinor)}</Text><Text>Subtotal conocido: {money(report.analytics.knownSubtotalMinor)}</Text><Text>Valoraciones faltantes: {report.analytics.missingValuation}</Text><Text>Cash contable: {money(report.analytics.cashMinor)}</Text><Text>Cost basis abierto: {money(report.analytics.investedCapitalMinor)}</Text><Text>Realized P&L: {money(report.analytics.realizedPnlMinor)}</Text><Text>Unrealized P&L: {money(report.analytics.unrealizedPnlMinor)}</Text><Text variant="caption">FIFO nativo traducido al FX de valoración; drawdown no disponible.</Text></Card>
      <Card><Text variant="heading">Cash por cuenta</Text>{report.cash.map((c) => <Text key={c.accountId}>{brokers.find((a) => a.id === c.accountId)?.name ?? c.accountId}: {money(c.value.amount, c.value.currency)} → {money(c.value.convertedMinor)} · FX {c.value.fxState} · {c.value.fxTimestamp ?? 'misma moneda'} · {c.value.fxSource}</Text>)}</Card>
      <PolicyEditor key={`${selectionJson}:${report.policy.id}:${report.policy.version}`} report={report} />
      <Card><Text variant="heading">Distribución y concentración</Text>{report.analytics.allocations.map((a) => <Text key={a.key}>{a.key}: {money(a.valueMinor)} · {a.allocationBps === null ? 'Allocation no disponible' : `${a.allocationBps / 100}%`}</Text>)}<Text>HHI: {report.analytics.hhi?.toFixed(3) ?? 'No disponible'} · exposiciones efectivas: {report.analytics.effectivePositions?.toFixed(2) ?? 'No disponible'}</Text></Card>
      <Card><Text variant="heading">Exposición</Text>{[['Currency',report.analytics.currencies], ['Underlying currency', report.analytics.underlyingCurrencies], ['Risk',report.analytics.riskExposure], ['Sector',report.analytics.sectors], ['Industry',report.analytics.industries]].map(([title, values]) => <Text key={String(title)}>{String(title)}: {(values as PortfolioReport['analytics']['currencies']).map((e) => `${e.key} ${money(e.valueMinor)}`).join(' · ') || 'UNAVAILABLE'}</Text>)}</Card>
      <Card><Text variant="heading">Riesgo / datos faltantes</Text>{[...report.warnings, ...report.missingCriticalData, ...report.risk.hardRules, ...report.risk.warnings, ...report.risk.unavailable].map((w, i) => <Text key={i} variant="caption" tone="warning">{w}</Text>)}</Card>
      <SectionTitle title="Posiciones" />{report.positions.map((p) => { const b = report.risk.boundaries.find((b) => b.assetId === p.assetId && b.accountId === p.accountId); return <Card key={`${p.accountId}:${p.assetId}`}><Text variant="heading">{p.symbol} · {p.quoteCurrency}</Text><Text>{p.originalMarket ?? 'Listing sin resolver'} · {p.holdingVenue ?? 'Venue sin resolver'} · underlying {p.underlyingCurrency ?? 'UNAVAILABLE'}</Text><Text>Valor: {money(p.value?.convertedMinor)} · {p.priceState} · {p.priceOrigin} · {p.priceSource ?? 'sin fuente'} · {p.priceTimestamp ?? 'sin fecha'}</Text><Text>Estrategia: {p.strategy ?? 'UNAVAILABLE'} · {p.strategyUpdatedAt ?? 'sin fecha'} · tesis: {p.thesisLifecycle??p.thesisStatus ?? 'UNAVAILABLE'} · {p.thesisUpdatedAt ?? 'sin fecha'} · {p.thesisContext??'NONE'} · revisión {p.thesisRevisionId??'legacy/sin head'}</Text><Text>Liquidez: {p.liquidity.state} · turnover EOD {money(p.liquidity.averageDailyTurnoverMinor, p.liquidity.currency)} · {p.liquidity.reason}</Text><Text>Máximo incremento permitido: {money(b?.maxAllowedSizeMinor)}. No es tamaño recomendado.</Text><Text>Suggested allocation: {b?.suggestedAllocationRange ? `${b.suggestedAllocationRange.minBps / 100}%` : 'No disponible; requiere target explícito'}</Text>{b?.reasons.map((r) => <Text key={r} variant="caption" tone="warning">{r}</Text>)}{p.thesisId?<Button label="Mi tesis" kind="secondary" onPress={()=>router.push({pathname:"/investment/thesis/[thesisId]",params:{thesisId:p.thesisId!}})}/>:null}<Button label="Investigar una acción" kind="secondary" onPress={() => router.push({ pathname: '/investment/research/[assetId]', params: { assetId: p.assetId, accounts: JSON.stringify(report.selection.accountIds) } })} /></Card>; })}
      <Card><Text variant="heading">AI Portfolio Analysis · {report.aiState}</Text><Button label="Analizar portafolio con Siena" busy={busy} disabled={!(remote.key === key && remote.report)} onPress={() => void action(async () => { const r = await loadPortfolio(report.selection, true); setRemote({ key, report: r, proposals: remote.proposals, error: null }); })} /><Text>{report.aiReason ?? 'AI solo mediante acción explícita.'}</Text><Text>{report.decision?.overallAssessment}</Text><Text>{report.decision?.recommendation ?? 'NO_RECOMMENDATION'}</Text>{report.decision?.positionRecommendations.map((r) => <Text key={`${r.assetId}:${r.accountId}`}>{r.action} · {r.rationale} · evidence {r.evidence.join(', ')}</Text>)}{report.decision?.riskOverrides.map((r) => <Text key={r} tone="warning">{r}</Text>)}{report.decision?.proposedActions.map((a) => <Button key={`${a.assetId}:${a.accountId}`} label={`Crear propuesta ${a.action}`} disabled={busy} onPress={() => void action(async () => { await createPortfolioProposal(report, a.assetId, a.accountId); const proposals = await portfolioProposals(report.selection); setRemote((r) => ({ ...r, proposals })); })} />)}</Card>
      <Card><Text variant="heading">Propuestas</Text><Text>Aceptar cambia intención; no ejecuta órdenes ni modifica ledger o tesis.</Text>{remote.key === key ? remote.proposals.map((p) => <Card key={p.id}><Text>{p.output.action} · {p.assetId} · {p.status}</Text><Text variant="caption">Vence: {p.expiresAt}</Text>{p.status === 'PENDING' ? <><Button label="Aceptar intención" disabled={busy} onPress={() => void action(async () => { await decidePortfolioProposal(p.id, 'ACCEPTED'); const proposals = await portfolioProposals(report.selection); setRemote((r) => ({ ...r, proposals })); })} /><Button label="Rechazar" kind="secondary" disabled={busy} onPress={() => void action(async () => { await decidePortfolioProposal(p.id, 'REJECTED'); const proposals = await portfolioProposals(report.selection); setRemote((r) => ({ ...r, proposals })); })} /></> : null}</Card>) : null}</Card>
    </>}
  </Screen>;
}
