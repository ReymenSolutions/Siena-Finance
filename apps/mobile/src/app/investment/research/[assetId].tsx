import { openSienaAgent } from '../../../features/siena-agent';
import type { ResearchReport, ResearchSectionMeta } from '@siena/domain';
import { brokerageSelectionSchema, minorUnitExponent } from '@siena/domain';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { useData, useReady } from '../../../data/session';
import { errorMessage } from '../../../data/errors';
import { loadAssetResearch } from '../../../features/investment-research';
import { ChartCard, LineChart } from '../../../ui/charts';
import { Banner, Button, Card, Loading, Screen, Text } from '../../../ui/primitives';
import { usePalette } from '../../../ui/theme';

const missingMeta: ResearchSectionMeta = { origin: 'UNAVAILABLE', state: 'UNAVAILABLE', source: null, retrievedAt: null, effectiveAt: null, reasons: ['Datos no disponibles'] };
function Section({ title, meta = missingMeta, children }: { title: string; meta?: ResearchSectionMeta; children?: ReactNode }) {
  return <Card><Text variant="heading">{title}</Text><Text variant="caption" tone={meta.state === 'READY' ? 'muted' : 'warning'}>{meta.state} · {meta.origin}</Text>
    {meta.source ? <Text variant="caption" tone="muted">Fuente: {meta.source} · Recuperado: {meta.retrievedAt}{meta.effectiveAt ? ` · Fecha efectiva: ${meta.effectiveAt}` : ''}</Text> : null}
    {meta.reasons.map((reason) => <Text key={reason} variant="caption" tone="muted">{reason}</Text>)}{children}
  </Card>;
}
/** Exact decimal-to-minor conversion for the existing chart; rounded only for presentation. */
function chartPrice(price: string, currency: string): bigint {
  const exponent = minorUnitExponent(currency); const [whole = '0', fraction = ''] = price.split('.');
  const padded = fraction.padEnd(exponent + 1, '0');
  return BigInt(whole + padded.slice(0, exponent)) + (Number(padded[exponent]) >= 5 ? 1n : 0n);
}
export default function AssetResearch() {
  const session = useReady(); const p = usePalette();
  const params = useLocalSearchParams<{ assetId: string; accounts: string }>();
  const assetId = typeof params.assetId === 'string' ? params.assetId : '';
  const rawAccounts = typeof params.accounts === 'string' ? params.accounts : '';
  const { data: local, error } = useData(async (s) => {
    if (s.workspace.kind !== 'PERSONAL') return null;
    const snapshot = await s.services.finance.snapshot(s.ctx);
    let ids: unknown = []; try { ids = JSON.parse(rawAccounts); } catch { /* Validation handles malformed navigation. */ }
    const selection = brokerageSelectionSchema.parse({ workspaceId: s.ctx.workspaceId, accountIds: ids, baseCurrency: s.workspace.baseCurrency });
    await s.services.investmentIntelligence.selectPortfolio(s.ctx, selection);
    const asset = snapshot.assets.find((a) => a.id === assetId && a.deletedAt === null);
    if (!asset) throw new Error('Activo no encontrado en este espacio');
    const strategies = (await s.services.investmentIntelligence.listStrategies(s.ctx)).filter((v) => v.assetId === assetId && (v.accountId === null || selection.accountIds.includes(v.accountId)));
    const theses = (await s.services.investmentIntelligence.listTheses(s.ctx)).filter((v) => v.assetId === assetId && (v.accountId === null || selection.accountIds.includes(v.accountId)));
    return { asset, selection, strategies, theses, contextKey: JSON.stringify([s.ctx.workspaceId, assetId, rawAccounts, s.version]) };
  }, [assetId, rawAccounts]);
  const [remote, setRemote] = useState<{ key: string; report: ResearchReport | null; error: string | null }>({ key: '', report: null, error: null });
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const key = JSON.stringify([session.ctx.workspaceId, assetId, rawAccounts, session.version]);
  const report = remote.key === key ? remote.report : null;
  useEffect(() => {
    let active = true;
    if (local?.contextKey === key) loadAssetResearch(local.selection, assetId).then((r) => { if (active) setRemote({ key, report: r, error: null }); }, (e: unknown) => { if (active) setRemote({ key, report: null, error: errorMessage(e) }); });
    return () => { active = false; };
  }, [local, assetId, key]);
  async function analyze() {
    if (!local || local.contextKey !== key || busyKey) return;
    const requestedKey = key; setBusyKey(requestedKey);
    try { const r = await loadAssetResearch(local.selection, assetId, true); setRemote({ key: requestedKey, report: r, error: null }); }
    catch (e) { setRemote({ key: requestedKey, report, error: errorMessage(e) }); }
    finally { setBusyKey(null); }
  }
  if (session.workspace.kind !== 'PERSONAL') return <Screen back title="Asset Research"><Banner tone="warning">Solo espacios personales.</Banner></Screen>;
  if (error) return <Screen back title="Asset Research"><Banner tone="warning">{errorMessage(error)}</Banner></Screen>;
  if (!local || local.contextKey !== key) return <Screen back title="Asset Research"><Loading /></Screen>;
  const asset = local.asset; const history = report?.sections.history;
  const localMeta: ResearchSectionMeta = { origin: 'LIVE_DATA', state: 'READY', source: 'Siena · registros locales', retrievedAt: new Date().toISOString(), effectiveAt: asset.updatedAt, reasons: [] };
  const ai = report?.ai;
  const tech = report?.sections.technical.data;
  const metricLabels: Record<string, string> = { revenue: 'Ingresos', eps: 'EPS', freeCashFlow: 'Flujo de caja libre', debt: 'Deuda', cash: 'Caja', grossMarginPct: 'Margen bruto (%)', operatingMarginPct: 'Margen operativo (%)', netMarginPct: 'Margen neto (%)', debtEbitda: 'Deuda / EBITDA', pe: 'P/E', forwardPe: 'Forward P/E', ps: 'P/S', evEbitda: 'EV / EBITDA', roePct: 'ROE (%)', roicPct: 'ROIC (%)', revenueGrowthYoYPct: 'Crecimiento ingresos anual (%)', epsGrowthYoYPct: 'Crecimiento EPS anual (%)', revenueGrowthQoQPct: 'Crecimiento ingresos trimestral (%)', epsGrowthQoQPct: 'Crecimiento EPS trimestral (%)', revenueAccelerationPp: 'Aceleración ingresos (puntos)', peg: 'PEG' };
  const displayMetric = (value: number | null) => value === null ? 'No disponible' : value.toFixed(2);

  return <Screen back title={`${asset.symbol} · Research`}><Button label="Ask Siena" onPress={()=>openSienaAgent({source:"RESEARCH",mode:"ASSET_RESEARCH",workspaceId:session.workspace.id,assetId,accountIds:local.selection.accountIds})}/>
    <Button label="Crear alerta" onPress={()=>router.push({pathname:'/investment/monitoring/edit',params:{assetId}})}/>
    <Button label="Crear Investment Thesis" onPress={()=>router.push({pathname:"/investment/thesis/edit",params:{assetId}})}/>
    {local.theses.map((t)=><Button key={t.id} label={`Tesis ${t.thesisDetails?.content.lifecycleStatus??t.status}`} onPress={()=>router.push({pathname:"/investment/thesis/[thesisId]",params:{thesisId:t.id}})}/>)}
    <Button label="Investment Thesis" onPress={()=>router.push('/investment/thesis')}/><Banner>Evaluación de desarrollo · Asset Research. No calcula capital, allocation ni tamaño de posición.</Banner>
    {remote.key === key && remote.error ? <Banner tone="warning">{remote.error} Los registros locales siguen disponibles.</Banner> : null}
    <Section title="Overview" meta={report?.sections.profile.data ? report.sections.profile.meta : { ...localMeta, state: 'PARTIAL', reasons: ['Profile/reference no disponible; identidad registrada en Siena'] }}>
      <Text variant="heading">{report?.sections.profile.data?.name ?? asset.name}</Text>
      <Text>{asset.symbol} · moneda de cotización {asset.currency}</Text>
      <Text>Original: {asset.identity?.originalTicker ?? 'sin resolver'} / {asset.identity?.originalMarket ?? 'sin resolver'} / {asset.identity?.underlyingCurrency ?? 'sin resolver'}</Text>
      <Text variant="caption">Asset ID: {asset.id} · ISIN: {asset.identity?.isin ?? asset.isin ?? 'no disponible'}</Text>
      {asset.identity?.holdings.filter((h) => local.selection.accountIds.includes(h.accountId)).map((h) => <Text key={h.accountId} variant="caption">Venue {h.venue} · símbolo local {h.localSymbol ?? 'no disponible'} · {h.quoteCurrency}</Text>)}
      <Text variant="caption">Estrategia: {local.strategies.map((s) => s.strategy).join(', ') || 'no registrada'}</Text>
      {local.theses.map((t) => <Text key={t.id} variant="caption">Tesis {t.status}: {t.investmentReasons.join(' · ')}</Text>)}
    </Section>
    <Section title="Precio / histórico EOD" meta={history?.meta}>
      {history?.data ? <ChartCard title="Precio EOD" subtitle={`${history.data.currency} · adjustment UNKNOWN · no es precio live intradía`} table={{ head: ['Fecha', 'Precio'], rows: history.data.prices.slice(-10).map((v) => [v.date, `${v.price} ${history.data!.currency}`]) }}>
        <LineChart labels={history.data.prices.map((v) => v.date)} currency={history.data.currency} series={[{ label: 'EOD', color: p.accentInk, values: history.data.prices.map((v) => chartPrice(v.price, history.data!.currency)) }]} accessibilityLabel="Histórico de precios de cierre EOD" />
      </ChartCard> : null}
    </Section>
    <Section title="Technical" meta={report?.sections.technical.meta}>{tech ? <><Text>Tendencia: {tech.primaryTrend}</Text><Text>SMA 20 / 50 / 200: {displayMetric(tech.sma20)} / {displayMetric(tech.sma50)} / {displayMetric(tech.sma200)}</Text><Text>RSI: {displayMetric(tech.rsi14)} · MACD: {displayMetric(tech.macd)} · ATR: {displayMetric(tech.atr14)}</Text>{ai?.technicalAssessment ? <Text>{ai.technicalAssessment}</Text> : null}</> : <Text>Requiere OHLCV ajustado suficiente. EOD light no es compatible.</Text>}</Section>
    <Section title="Fundamentals" meta={report?.sections.fundamentals.meta}>{report?.sections.fundamentals.data ? <><Text variant="caption">{report.sections.fundamentals.data.currency} · periodo {report.sections.fundamentals.data.periodEnd} · {report.sections.fundamentals.data.basis}</Text>{Object.entries(report.sections.fundamentals.data.metrics).map(([name, value]) => <Text key={name}>{metricLabels[name] ?? name}: {displayMetric(value)}</Text>)}</> : <Text>Estados financieros no disponibles con el proveedor configurado.</Text>}</Section>
    <Section title="Valuation" meta={report?.sections.fundamentals.meta}><Text>{ai?.valuationAssessment ?? 'Sin evidencia suficiente para valoración.'}</Text></Section>
    <Section title="Growth" meta={report?.sections.fundamentals.meta}><Text>{ai?.fundamentalAssessment ?? 'Datos comparables de crecimiento no disponibles.'}</Text></Section>
    <Section title="Risk" meta={ai ? { ...localMeta, origin: report!.aiOrigin, state: report!.dataQualityState, source: 'Siena · análisis AI de evidencia', reasons: [] } : missingMeta}>{ai?.risks.map((v) => <Text key={v}>{v}</Text>)}</Section>
    <Section title="Catalysts" meta={report?.sections.news.meta}>{ai?.catalysts.map((v) => <Text key={v}>{v}</Text>)}</Section>
    <Section title="News" meta={report?.sections.news.meta} />
    <Section title="Investment Cases" meta={ai && (ai.bullCase || ai.baseCase || ai.bearCase) ? { ...localMeta, origin: report!.aiOrigin, state: 'PARTIAL', source: 'Siena · escenarios condicionales', reasons: ['Hipótesis, no predicciones'] } : missingMeta}>
      {ai?.bullCase ? <Text>Bull: {ai.bullCase}</Text> : null}{ai?.baseCase ? <Text>Base: {ai.baseCase}</Text> : null}{ai?.bearCase ? <Text>Bear: {ai.bearCase}</Text> : null}
    </Section>
    <Section title="AI Analysis" meta={ai ? { ...localMeta, origin: report!.aiOrigin, state: report!.dataQualityState, source: 'Siena Agent', reasons: [] } : { ...missingMeta, reasons: [report?.aiReason ?? 'Solo se ejecuta al pulsar Analizar con Siena'] }}>
      <Button label="Analizar con Siena" busy={busyKey === key} disabled={!report} onPress={() => void analyze()} />
      {ai ? <><Text>{ai.summary}</Text>{ai.positives.map((v) => <Text key={v}>{v}</Text>)}<Text>{ai.thesisImpact ?? 'Sin evaluación de tesis disponible.'}</Text></> : null}
      <Text variant="heading">{report?.recommendation ?? 'NO_RECOMMENDATION'}</Text><Text>{report?.recommendationReason ?? 'Faltan datos críticos para una recomendación.'}</Text>
      {report?.missingCriticalData.map((v) => <Text key={v} variant="caption" tone="warning">{v}</Text>)}
    </Section>
  </Screen>;
}
