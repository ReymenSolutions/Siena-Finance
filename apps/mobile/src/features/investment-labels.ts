// UX-005: plain-Spanish labels for the codes the investment tools work with. Only for presentation: the codes stay
// in the contracts, requests and logs. A code without a label is shown as it is (never hidden).
import type { ChatResponse } from '@siena/domain';

export const SCOUT_SOURCE_LABEL: Record<string, string> = {
  MANUAL: 'Manual',
  KNOWN_ASSETS: 'Activos conocidos',
  HOLDINGS: 'Mis posiciones',
  WATCHLIST: 'Lista de seguimiento',
  THEMATIC: 'Temática',
};
export const STRATEGY_LABEL: Record<string, string> = {
  LONG_TERM: 'Largo plazo',
  SWING: 'Swing (corto plazo)',
  POSITION_TRADE: 'Operación de posición',
  CORE: 'Núcleo del portafolio',
  DIVIDEND: 'Dividendos',
  SPECULATIVE: 'Especulativa',
  WATCHLIST: 'En observación',
};
export const SCOUT_CATEGORY_LABEL: Record<string, string> = {
  FUNDAMENTAL_QUALITY: 'Calidad fundamental',
  GROWTH: 'Crecimiento',
  VALUE: 'Valor',
  MOMENTUM: 'Momentum',
  PULLBACK: 'Retroceso',
  BREAKOUT: 'Ruptura',
  CATALYST: 'Catalizador',
  THEMATIC: 'Temática',
  SECOND_ORDER: 'Segundo orden',
  THIRD_ORDER: 'Tercer orden',
  BOTTLENECK: 'Cuello de botella',
  PORTFOLIO_COMPLEMENT: 'Complemento del portafolio',
};
export const OPERATOR_SYMBOL: Record<string, string> = { GTE: '≥', LTE: '≤', GT: '>', LT: '<', EQ: '=' };
export const OPERATOR_LABEL: Record<string, string> = { GTE: 'Mayor o igual (≥)', LTE: 'Menor o igual (≤)', GT: 'Mayor que (>)', LT: 'Menor que (<)', EQ: 'Igual (=)' };
export const AVAILABILITY_LABEL: Record<string, string> = { AVAILABLE: 'Disponible', PARTIAL: 'Parcial', UNAVAILABLE: 'No disponible' };
export const DATA_QUALITY_LABEL: Record<ChatResponse['dataQualityState'], string> = {
  READY: 'Datos completos',
  PARTIAL_DATA: 'Datos parciales',
  STALE_DATA: 'Datos desactualizados',
  PROVIDER_ERROR: 'Falló el proveedor de datos',
  INSUFFICIENT_DATA: 'Datos insuficientes',
};
export const ACTIONABILITY_LABEL: Record<string, string> = {
  WATCH: 'Vigilar',
  RESEARCH_MORE: 'Investigar más',
  ELIGIBLE_FOR_PROPOSAL: 'Puede convertirse en propuesta',
  BLOCKED_BY_RISK: 'Bloqueada por riesgo',
  INSUFFICIENT_DATA: 'Datos insuficientes',
};

/** The Spanish label for `code`, or the code itself when there is none. */
export function labelOf(map: Readonly<Record<string, string>>, code: string | null | undefined): string {
  if (code === null || code === undefined) return '';
  return map[code] ?? code;
}

export const THESIS_LIFECYCLE_LABEL: Record<string, string> = { ACTIVE: 'Activa', UNDER_REVIEW: 'En revisión', WEAKENING: 'Debilitándose', INVALIDATED: 'Invalidada', CLOSED: 'Cerrada' };
export const THESIS_ASSESSMENT_LABEL: Record<string, string> = { THESIS_STRONGER: 'Tesis más fuerte', UNCHANGED: 'Sin cambios', WEAKENING: 'Debilitándose', INVALIDATED: 'Invalidada' };
export const TIME_UNIT_LABEL: Record<string, string> = { DAYS: 'Días', WEEKS: 'Semanas', MONTHS: 'Meses', YEARS: 'Años' };
export const EVENT_STATUS_LABEL: Record<string, string> = { PENDING: 'Pendiente', MATERIALIZED: 'Se materializó', CANCELLED: 'Cancelado' };
export const CONDITION_KIND_LABEL: Record<string, string> = { QUALITATIVE: 'Cualitativa', FUNDAMENTAL: 'Fundamental', VALUATION: 'Valoración', TECHNICAL: 'Técnica', CATALYST: 'Catalizador', GUIDANCE: 'Guía de la empresa', MANAGEMENT: 'Gestión' };
export const TARGET_STATUS_LABEL: Record<string, string> = { PENDING: 'Pendiente', ACHIEVED: 'Alcanzado', MISSED: 'No alcanzado', CANCELLED: 'Cancelado' };
export const TARGET_TYPE_LABEL: Record<string, string> = { PRICE: 'Precio', VALUATION: 'Valoración', FUNDAMENTAL: 'Fundamental', MILESTONE: 'Hito', TIME_BASED: 'Por tiempo' };
export const TREND_TYPE_LABEL: Record<string, string> = { STRUCTURAL: 'Estructural', CYCLICAL: 'Cíclica', SPECULATIVE: 'Especulativa', UNKNOWN: 'Sin clasificar' };
export const SEVERITY_LABEL: Record<string, string> = { ALL: 'Todas', INFO: 'Informativa', WATCH: 'Vigilar', IMPORTANT: 'Importante', CRITICAL: 'Crítica' };
export const MONITOR_SCOPE_LABEL: Record<string, string> = { ALL: 'Todo el portafolio', POSITION: 'Una posición', SECTOR: 'Un sector', HIGH_RISK: 'Alto riesgo', RESERVE: 'Reserva' };
export const MONITOR_STATUS_LABEL: Record<string, string> = { ALL: 'Todos', NEW: 'Nuevo', SEEN: 'Visto', ACKNOWLEDGED: 'Atendido', RESOLVED: 'Resuelto', DISMISSED: 'Descartado', EXPIRED: 'Vencido' };
export const MONITOR_RULE_LABEL: Record<string, string> = {
  PRICE_ABOVE: 'El precio sube de',
  PRICE_BELOW: 'El precio baja de',
  PRICE_CHANGE_PCT: 'Cambio de precio (%)',
  DRAWDOWN: 'Caída desde el máximo',
  TARGET_REACHED: 'Objetivo alcanzado',
  INVALIDATION_CONDITION: 'Condición de invalidación',
  THESIS_REVIEW_DUE: 'Toca revisar la tesis',
  THESIS_WEAKENING: 'Tesis debilitándose',
  PORTFOLIO_CONCENTRATION: 'Concentración del portafolio',
  RISK_LIMIT: 'Límite de riesgo',
  CASH_RESERVE: 'Reserva de efectivo',
  SAVED_OPPORTUNITY_CHANGED: 'Cambió una oportunidad guardada',
  EARNINGS_UPCOMING: 'Resultados próximos',
  CATALYST_EVENT: 'Evento catalizador',
  DATA_STALE: 'Datos desactualizados',
};
export const SAVED_STATE_LABEL: Record<string, string> = { SAVED: 'Guardada', WATCHING: 'Vigilando', DISMISSED: 'Descartada', SNOOZED: 'Pospuesta', IRRELEVANT: 'Irrelevante' };
export const FILTER_RESULT_LABEL: Record<string, string> = { PASS: 'Cumple', FAIL: 'No cumple', UNKNOWN: 'Sin dato', NOT_APPLICABLE: 'No aplica' };
