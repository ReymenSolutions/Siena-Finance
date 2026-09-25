import type { DateRange, Overview, PeriodSummary, PortfolioSummary, Subscriptions, WorkspaceSnapshot } from '@siena/domain';
import { ACCOUNT_TYPE_LABELS, calculatePeriodSummary, NET_WORTH_GROUP_LABELS } from '@siena/domain';
import { formatLongDate, formatMoney, formatPercent, formatQuantity, formatPrice } from '../data/format';

export interface ReportInput {
  readonly title: string;
  readonly range: DateRange;
  readonly today: string;
  readonly displayName: string;
  readonly baseCurrency: string;
  readonly overview: Overview;
  readonly snapshot: WorkspaceSnapshot;
  readonly subscriptions: Subscriptions;
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/**
 * Financial summary as printable HTML (spec §57). Every figure comes from the
 * financial and investment engines; nothing is computed here.
 */
export function buildReportHtml(input: ReportInput): string {
  const { overview: o, baseCurrency: base } = input;
  const m = (minor: bigint, currency = base, signed = false) => esc(formatMoney(minor, currency, { signed, baseCurrency: base }));
  const period: PeriodSummary = calculatePeriodSummary(input.snapshot.transactions, input.snapshot.categories, input.range, input.today);

  const accountsRows = o.netWorth.accounts
    .map(
      (v) =>
        `<tr><td>${esc(v.account.name)}</td><td class="muted">${esc(ACCOUNT_TYPE_LABELS[v.account.type])} · ${esc(NET_WORTH_GROUP_LABELS[v.group])}</td><td class="num">${m(v.totalMinor, v.account.currency)}</td></tr>`,
    )
    .join('');
  const unconverted = o.netWorth.unconverted.map((v) => `<tr><td>${esc(v.account.name)}</td><td class="muted">sin tipo de cambio</td><td class="num">${m(v.totalMinor, v.account.currency)}</td></tr>`).join('');

  const categories = period.byCategory
    .map((c) => `<tr><td>${esc(c.label)}</td><td class="num">${m(c.amountMinor)}</td><td class="num muted">${esc(formatPercent(c.ratio, false))}</td></tr>`)
    .join('');
  const merchants = period.byMerchant
    .slice(0, 10)
    .map((c) => `<tr><td>${esc(c.label)}</td><td class="num muted">${c.count}</td><td class="num">${m(c.amountMinor)}</td></tr>`)
    .join('');
  const budgets = o.budgets
    .map(
      (u) =>
        `<tr><td>${esc(u.budget.name)}</td><td class="num">${m(u.spentMinor)}</td><td class="num">${m(u.budget.amountMinor)}</td><td class="num ${u.remainingMinor < 0n ? 'neg' : ''}">${esc(formatPercent(u.usedRatio, false))}</td></tr>`,
    )
    .join('');
  const portfolio = (p: PortfolioSummary) => `
    <h3>Portafolio · ${esc(p.currency)}</h3>
    <div class="grid">
      ${kpi('Valor', m(p.marketValueMinor + p.cashMinor, p.currency))}
      ${kpi('Capital invertido', m(p.costBasisMinor, p.currency))}
      ${kpi('No realizado', `${m(p.unrealizedGainMinor, p.currency, true)} <small>${esc(formatPercent(p.unrealizedRatio))}</small>`)}
      ${kpi('Realizado', m(p.realizedGainMinor, p.currency, true))}
      ${kpi('Dividendos', m(p.dividendsMinor, p.currency, true))}
      ${kpi('Efectivo en broker', m(p.cashMinor, p.currency))}
    </div>
    <table><thead><tr><th>Activo</th><th class="num">Cantidad</th><th class="num">Costo prom.</th><th class="num">Valor</th><th class="num">No realizado</th></tr></thead><tbody>
    ${p.holdings
      .map(
        (h) =>
          `<tr><td>${esc(h.asset.symbol)}</td><td class="num">${esc(formatQuantity(h.position.quantity))}</td><td class="num">${esc(formatPrice(h.valuation.averageCost))}</td><td class="num">${h.valuation.marketValueMinor === null ? '—' : m(h.valuation.marketValueMinor, p.currency)}</td><td class="num">${esc(formatPercent(h.valuation.unrealizedRatio))}</td></tr>`,
      )
      .join('')}
    </tbody></table>`;

  return `<!DOCTYPE html><html lang="es"><head><meta charset="utf-8"><title>${esc(input.title)}</title><style>
    @page { margin: 18mm 16mm; }
    * { box-sizing: border-box; }
    body { font-family: -apple-system, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #1D2022; font-size: 11pt; margin: 0; }
    header { display: flex; justify-content: space-between; align-items: flex-end; border-bottom: 3px solid #A7DF00; padding-bottom: 8px; margin-bottom: 16px; }
    .brand { font-size: 10pt; letter-spacing: 3px; color: #587300; font-weight: 700; }
    h1 { font-size: 20pt; margin: 2px 0 0; }
    h2 { font-size: 13pt; margin: 22px 0 8px; }
    h3 { font-size: 11.5pt; margin: 16px 0 6px; }
    .muted, small { color: #5F6670; }
    .grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; }
    .kpi { border: 1px solid #E7E2DA; border-radius: 10px; padding: 8px 10px; }
    .kpi .l { font-size: 8.5pt; color: #5F6670; }
    .kpi .v { font-size: 13pt; font-weight: 700; font-variant-numeric: tabular-nums; }
    .big .v { font-size: 20pt; }
    table { width: 100%; border-collapse: collapse; font-size: 10pt; }
    th { text-align: left; font-size: 8.5pt; color: #5F6670; font-weight: 600; border-bottom: 1px solid #E7E2DA; padding: 4px 6px; }
    td { padding: 4px 6px; border-bottom: 1px solid #F0EDE7; }
    .num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
    .neg { color: #C24141; }
    .pos { color: #0F7A4B; }
    footer { margin-top: 24px; font-size: 8pt; color: #8E949B; border-top: 1px solid #E7E2DA; padding-top: 6px; }
    section { break-inside: avoid; }
  </style></head><body>
  <header>
    <div><div class="brand">SIENA</div><h1>${esc(input.title)}</h1></div>
    <div class="muted" style="text-align:right">${esc(input.displayName)}<br>${esc(formatLongDate(input.range.start))} – ${esc(formatLongDate(input.range.end))}</div>
  </header>

  <section>
    <div class="grid">
      <div class="kpi big">${kpiInner('Patrimonio neto', m(o.netWorth.netWorthMinor))}</div>
      <div class="kpi">${kpiInner('Liquidez', m(o.liquidMinor))}</div>
      <div class="kpi">${kpiInner('Deudas', m(o.netWorth.liabilitiesMinor))}</div>
    </div>
    <p class="muted" style="font-size:8.5pt">Patrimonio y saldos a la fecha de emisión (${esc(formatLongDate(input.today))}); flujos del periodo seleccionado.</p>
  </section>

  <section>
    <h2>Flujo del periodo</h2>
    <div class="grid">
      ${kpi('Ingresos', `<span class="pos">${m(period.incomeMinor, base, true)}</span>`)}
      ${kpi('Gastos', m(-period.expenseMinor, base, true))}
      ${kpi('Flujo neto', `<span class="${period.netMinor < 0n ? 'neg' : 'pos'}">${m(period.netMinor, base, true)}</span>`)}
    </div>
    <p class="muted">Promedio diario de gasto: ${m(period.dailyAverageMinor)}${period.previous ? ` · Periodo anterior: ${m(period.previous.expenseMinor)} en gastos${period.expenseChangeRatio !== null ? ` (${esc(formatPercent(period.expenseChangeRatio))})` : ''}` : ''}.
    ${period.unconvertedCount > 0 ? ` ${period.unconvertedCount} movimiento(s) en otra moneda sin tipo de cambio no se incluyen.` : ''}</p>
  </section>

  ${categories ? `<section><h2>Gastos por categoría</h2><table><thead><tr><th>Categoría</th><th class="num">Monto</th><th class="num">%</th></tr></thead><tbody>${categories}</tbody></table></section>` : ''}
  ${merchants ? `<section><h2>Comercios principales</h2><table><thead><tr><th>Comercio</th><th class="num">Veces</th><th class="num">Monto</th></tr></thead><tbody>${merchants}</tbody></table></section>` : ''}
  ${budgets ? `<section><h2>Presupuestos (periodo actual)</h2><table><thead><tr><th>Presupuesto</th><th class="num">Gastado</th><th class="num">Límite</th><th class="num">Uso</th></tr></thead><tbody>${budgets}</tbody></table></section>` : ''}

  <section>
    <h2>Cuentas</h2>
    <table><thead><tr><th>Cuenta</th><th>Tipo</th><th class="num">Saldo</th></tr></thead><tbody>${accountsRows}${unconverted}</tbody></table>
  </section>

  ${o.investments.portfolios.length > 0 ? `<section><h2>Inversiones</h2>${o.investments.portfolios.map(portfolio).join('')}</section>` : ''}

  ${input.subscriptions.items.length > 0 ? `<section><h2>Suscripciones</h2><p>${input.subscriptions.items.length} activas · ${m(input.subscriptions.monthlyTotalMinor)} al mes · ${m(input.subscriptions.yearlyTotalMinor)} al año.</p></section>` : ''}

  <footer>Generado por Siena el ${esc(formatLongDate(input.today))}. Cifras calculadas por el motor financiero de Siena a partir de tus registros. Ganancias de inversión por FIFO; no constituye asesoría fiscal. Documento con información financiera personal.</footer>
  </body></html>`;
}

function kpiInner(label: string, value: string): string {
  return `<div class="l">${esc(label)}</div><div class="v">${value}</div>`;
}
function kpi(label: string, value: string): string {
  return `<div class="kpi">${kpiInner(label, value)}</div>`;
}
