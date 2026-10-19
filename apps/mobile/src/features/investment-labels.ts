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
