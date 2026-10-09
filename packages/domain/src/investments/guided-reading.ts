import type { ChartStats } from '../market/provider';
import type { Technicals } from '../market/technicals';

/**
 * «Lectura guiada» of a stock: plain-language reading of its price history, each point with the steps used to get it
 * so a newcomer can repeat it by hand. Descriptive only: it states what the numbers show, never what to buy or sell.
 */
export type Tone = 'positive' | 'neutral' | 'negative';

export interface ReadingPoint {
  readonly id: string;
  readonly title: string;
  /** The figure shown big, e.g. «RSI 71». */
  readonly value: string;
  readonly tone: Tone;
  /** What it means, in one or two sentences. */
  readonly reading: string;
  /** How it was computed, step by step, with this stock's numbers. */
  readonly how: readonly string[];
}

export interface GuidedReading {
  readonly points: readonly ReadingPoint[];
  /** Short joint reading («Lectura conjunta»). */
  readonly summary: string;
  readonly tone: Tone;
  readonly disclaimer: string;
}

const f = (n: number, d = 2) => n.toLocaleString('es-MX', { minimumFractionDigits: d, maximumFractionDigits: d });
const pct = (n: number) => `${n >= 0 ? '+' : ''}${f(n)}%`;

export function guidedReading(t: Technicals, stats: Pick<ChartStats, 'yearHigh' | 'yearLow' | 'dayHigh' | 'dayLow'> | null = null): GuidedReading {
  const points: ReadingPoint[] = [];

  // 1. Trend: price against its moving averages.
  const avgs: (readonly [string, number | null])[] = [
    ['20 días', t.sma20],
    ['50 días', t.sma50],
    ['200 días', t.sma200],
  ];
  const known = avgs.filter((a): a is readonly [string, number] => a[1] !== null);
  if (known.length > 0) {
    const above = known.filter(([, v]) => t.price >= v).length;
    const tone: Tone = above === known.length ? 'positive' : above === 0 ? 'negative' : 'neutral';
    points.push({
      id: 'trend',
      title: 'Tendencia',
      value: above === known.length ? 'Alcista' : above === 0 ? 'Bajista' : 'Mixta',
      tone,
      reading:
        tone === 'positive'
          ? 'El precio está por encima de sus promedios: en promedio, quien compró en los últimos meses va ganando.'
          : tone === 'negative'
            ? 'El precio está por debajo de sus promedios: en promedio, quien compró en los últimos meses va perdiendo.'
            : 'El precio está entre sus promedios: el movimiento de corto y largo plazo no coincide.',
      how: [
        'Un promedio móvil es el promedio de los últimos N cierres: suaviza el ruido del día a día.',
        ...known.map(([label, v]) => `Promedio de ${label}: ${f(v)} → el precio (${f(t.price)}) está ${t.price >= v ? 'por encima' : 'por debajo'} (${pct(((t.price - v) / v) * 100)}).`),
        `Está por encima de ${above} de ${known.length} promedios.`,
      ],
    });
  }

  // 2. RSI.
  if (t.rsi14 !== null) {
    const tone: Tone = t.rsi14 >= 70 ? 'negative' : t.rsi14 <= 30 ? 'positive' : 'neutral';
    points.push({
      id: 'rsi',
      title: 'Fuerza reciente (RSI)',
      value: `RSI ${f(t.rsi14, 0)}`,
      tone,
      reading:
        t.rsi14 >= 70
          ? 'Subió mucho y muy rápido: suele llamarse «sobrecompra». Puede enfriarse, aunque en tendencias fuertes se mantiene alto.'
          : t.rsi14 <= 30
            ? 'Bajó mucho y muy rápido: suele llamarse «sobreventa». Puede rebotar, aunque en caídas fuertes se mantiene bajo.'
            : 'Ni sobrecomprada ni sobrevendida: el ritmo reciente es normal.',
      how: [
        'Se toman los últimos 14 cierres y se separan los días que subió y los que bajó.',
        'RSI = 100 − 100 / (1 + promedio de subidas ÷ promedio de bajadas). Va de 0 a 100.',
        `Por encima de 70 se considera alto; por debajo de 30, bajo. Hoy: ${f(t.rsi14, 1)}.`,
      ],
    });
  }

  // 3. Momentum.
  const moves: (readonly [string, number | null])[] = [
    ['1 mes', t.change1m],
    ['3 meses', t.change3m],
    ['1 año', t.change1y],
  ];
  const withMoves = moves.filter((m): m is readonly [string, number] => m[1] !== null);
  if (withMoves.length > 0) {
    const ups = withMoves.filter(([, v]) => v > 0).length;
    const tone: Tone = ups === withMoves.length ? 'positive' : ups === 0 ? 'negative' : 'neutral';
    points.push({
      id: 'momentum',
      title: 'Rendimiento',
      value: withMoves.map(([l, v]) => `${l} ${pct(v)}`).join(' · '),
      tone,
      reading: tone === 'positive' ? 'Ha subido en todos los plazos revisados.' : tone === 'negative' ? 'Ha bajado en todos los plazos revisados.' : 'Los plazos no coinciden: subió en unos y bajó en otros.',
      how: ['Cambio % = (precio de hoy − precio de hace N sesiones) ÷ precio de hace N sesiones.', 'Un mes son ~21 sesiones de bolsa, tres meses ~63 y un año ~252.', ...withMoves.map(([l, v]) => `${l}: ${pct(v)}.`)],
    });
  }

  // 4. Where it sits in its range.
  const low = stats?.yearLow ?? t.low;
  const high = stats?.yearHigh ?? t.high;
  if (high > low) {
    const pos = ((t.price - low) / (high - low)) * 100;
    const tone: Tone = 'neutral';
    points.push({
      id: 'range',
      title: 'Dónde está en su rango del año',
      value: `${f(pos, 0)}% del rango`,
      tone,
      reading: pos >= 80 ? 'Cerca de su máximo del año: va fuerte, pero ya subió; un tropiezo duele más.' : pos <= 20 ? 'Cerca de su mínimo del año: está barata frente a sí misma, pero puede ser por una mala razón.' : 'A media altura entre su mínimo y su máximo del año.',
      how: [`Mínimo del año: ${f(low)} · máximo del año: ${f(high)}.`, 'Posición = (precio − mínimo) ÷ (máximo − mínimo).', `(${f(t.price)} − ${f(low)}) ÷ (${f(high)} − ${f(low)}) = ${f(pos, 0)}%.`],
    });
  }

  // 5. Volatility.
  if (t.volatility30 !== null) {
    const v = t.volatility30;
    const tone: Tone = v < 25 ? 'positive' : v > 50 ? 'negative' : 'neutral';
    points.push({
      id: 'volatility',
      title: 'Qué tanto se mueve (volatilidad)',
      value: `${f(v, 1)}% anual`,
      tone,
      reading: v < 25 ? 'Se mueve poco: sube y baja con calma.' : v > 50 ? `Se mueve mucho: en un año normal su precio puede variar ±${f(v, 0)}%. Requiere estómago.` : 'Se mueve a un ritmo moderado.',
      how: ['Se calcula el cambio diario (en logaritmo) de los últimos 30 días.', 'Se mide su desviación estándar y se anualiza multiplicando por √252.', `Resultado: ${f(v, 1)}%. Referencia: un índice amplio suele estar entre 12% y 20%.`],
    });
  }

  const score = points.reduce((n, p) => n + (p.tone === 'positive' ? 1 : p.tone === 'negative' ? -1 : 0), 0);
  const tone: Tone = score >= 2 ? 'positive' : score <= -2 ? 'negative' : 'neutral';
  const summary =
    points.length === 0
      ? 'Todavía no hay suficiente historial de precios para una lectura.'
      : tone === 'positive'
        ? 'Las señales del precio se alinean a favor: tendencia, fuerza y rendimiento apuntan hacia arriba. Eso describe el pasado reciente; no garantiza lo que viene.'
        : tone === 'negative'
          ? 'Las señales del precio se alinean en contra: tendencia, fuerza y rendimiento apuntan hacia abajo. Revisa qué cambió en la empresa antes de decidir.'
          : 'Las señales están mezcladas: no hay una dirección clara en el precio. Conviene mirar también los fundamentales de la empresa.';
  return { points, summary, tone, disclaimer: 'Lectura descriptiva del historial de precios con fines educativos. No es asesoría de inversión ni una recomendación de compra o venta.' };
}

/** «Cómo leer esta gráfica»: short glossary for newcomers. */
export const CHART_GLOSSARY: readonly { term: string; meaning: string }[] = [
  { term: 'La línea y el área', meaning: 'Cada punto es el precio de cierre de ese momento. El área bajo la línea solo ayuda a verla; lo importante es si la línea sube o baja de izquierda a derecha.' },
  { term: 'Verde o rojo', meaning: 'Verde: el precio actual está por encima del cierre anterior (o del inicio del periodo). Rojo: por debajo.' },
  { term: '1D, 1S, 1M, 3M, 1A, 5A', meaning: 'El periodo que muestra la gráfica: un día, una semana, un mes, tres meses, un año y cinco años. Cambiar de periodo cambia la historia que cuenta: un día rojo puede ser un año verde.' },
  { term: 'Cierre anterior y apertura', meaning: 'El cierre anterior es el último precio de ayer. La apertura es el primer precio de hoy. La diferencia entre ambos se llama «gap».' },
  { term: 'Mínimo y máximo del día / 52 semanas', meaning: 'Los precios más bajo y más alto de hoy y del último año. Dicen qué tan lejos está el precio de sus extremos.' },
  { term: 'Volumen', meaning: 'Cuántas acciones se operaron. Un movimiento con mucho volumen es más confiable que uno con poco.' },
  { term: 'Promedio móvil', meaning: 'El promedio de los últimos N cierres. Si el precio está arriba, la tendencia es alcista; si está abajo, bajista.' },
  { term: 'RSI', meaning: 'Mide qué tan rápido subió o bajó el precio, de 0 a 100. Más de 70: muy subida. Menos de 30: muy bajada.' },
  { term: 'Volatilidad', meaning: 'Qué tanto se mueve el precio. Más volatilidad significa más oportunidad y más riesgo.' },
];
