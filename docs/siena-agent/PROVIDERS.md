# Siena Agent Providers

Actualizado: 2026-10-07 (America/Mexico_City)
Estado: PENDING_APPROVAL. Ningún proveedor seleccionado, contratado o integrado mediante adapter real.

## Presupuesto y prioridades aprobados

Objetivo: hasta **100 USD/mes**; hard ceiling inicial: **150 USD/mes** para el conjunto de datos de mercado (incluye proveedores complementarios, FX, news, add-ons y cargos de exchanges aplicables). No planes institucionales caros. Un importe anual dividido entre 12 no equivale a una suscripción cancelable mensual: mostrar ambos y el desembolso anual antes de aprobación. No asumir derechos de uso comercial por comprar un plan individual. IA/hosting no están cotizados en este presupuesto de datos.

Prioridad exacta: 1 NYSE/Nasdaq/NYSE American; 2 BMV/BIVA; 3 mapping correcto de SIC; 4 historical OHLCV; 5 adjusted OHLCV/corporate actions; 6 fundamentals; 7 earnings; 8 FX USD/MXN; 9 news; 10 analyst estimates; 11 pre-market/after-hours; 12 WebSocket/streaming únicamente si su costo se justifica.

SIC es mecanismo de tenencia/operación, no exchange original. ADR-007 separa activo/listado original, ticker original, venue del holding, símbolo local, moneda de cotización, moneda del subyacente, moneda del portfolio, ISIN y mapping por provider. Un precio AAPL/USD convertido a MXN es una referencia calculada; nunca una cotización local SIC observada.

## Comparación actualizada — candidatos, no cobertura certificada

| Candidato | Rol propuesto y cobertura real verificada | OHLCV / ajustes | Fundamentals / earnings / otros | Rate limits y costo mensual vigente | Licencia y datos faltantes |
|---|---|---|---|---|---|
| Financial Modeling Prep (FMP) | Candidato A para US equity/ETF research. NYSE/Nasdaq/NYSE American por plan NO VERIFICADOS; BMV/BIVA/SIC tampoco. | Verificar endpoint EOD, profundidad, ajustes de splits/dividendos en open/high/low/close y volume, corporate actions y ETFs; adjusted close solo no basta. | Candidato a integrar estados/ratios/earnings/news; cobertura, estimates y horarios extendidos requieren verificar endpoints/plan. | Precio, periodicidad, calls/min/day y add-ons NO VERIFICADOS. Total comercial no estimable con evidencia actual. | Confirmar uso SaaS multiusuario, display, caching, retención, redistribución, datos derivados y derechos por exchange. Faltan muestras y términos comerciales. |
| Twelve Data | Candidato a proveedor único o B para México/FX si se demuestra cobertura. Listados BMV y BIVA deben comprobarse separadamente; no equivalen a cobertura SIC. US/ETFs por plan NO VERIFICADOS. | Verificar time series, parámetros de adjustment, volumen, profundidad y acciones corporativas; distinguir datos originales/locales y timezone. | Fundamentals/earnings/news/estimates dependen de cobertura y plan; no asumir que un paquete time series los incluye. | Créditos por endpoint, cuotas por minuto/día, precio Business/comercial y streaming NO VERIFICADOS. Total comercial no estimable con evidencia actual. | Confirmar licencia para usuarios finales, mercados incluidos y costos de exchange. Faltan BMV/BIVA/local ETFs, mapping estable y entitlement de research. |
| Finnhub | Candidato alternativo A para US y reutilización del proveedor actual de quotes. El código existente no demuestra entitlement histórico ni cobertura mexicana/SIC. | Acceso a candles, adjusted OHLCV y corporate actions NO VERIFICADOS; quote access no prueba candles access. | Candidato a perfiles/financials/earnings/news; validar campos, estimates, cobertura ETF y extended hours. | Cuotas vigentes, acceso a candles, suscripción comercial y costo total NO VERIFICADOS. | Confirmar licencia SaaS/display/storage y exchanges. Faltan muestras históricas ajustadas y cobertura BMV/BIVA/SIC. |

“NO VERIFICADO” no significa inexistente: significa que no se puede prometer cobertura ni calcular una cotización de compra. No se han hecho requests autenticados ni pruebas con instrumentos reales. Ninguna de estas tres opciones tiene cobertura real certificada en esta sesión. El código de Siena sí contiene Finnhub quote adapter y Frankfurter FX adapter; eso es evidencia de implementación, no de datos vigentes ni licencia.

## Costo mensual estimado — escenario presupuestario, no tarifa comercial

| Escenario | Reserva de planificación | Total objetivo / techo | Condición |
|---|---|---|---|
| Un proveedor de datos + FX existente | Hasta 100 USD/mes agregado | ≤100 objetivo, ≤150 hard ceiling | Debe demostrar US + México y derechos requeridos; incluir costo de FX si lo hubiera. |
| A US + B México o FX | Referencia de reparto: A ≤70, B/FX/add-ons ≤30 USD/mes | ≤100 agregado | No son precios de FMP/Twelve Data/Finnhub; no hay plan combinado cotizado. |
| Excepción dentro del techo | Referencia de reparto: A ≤100, B/FX/add-ons ≤50 USD/mes | >100 y ≤150 agregado | Presentar beneficio verificable y total para aprobación; no adoptar automáticamente. |

Costo comercial mensual estimado por opción: **pendiente**, no hay base verificable para asignar un precio a un plan. El total debe sumar suscripciones, exchange fees, licencia comercial, límites/overage y conversión/impuestos aplicables. Rechazar propuestas que superen 150 USD/mes; si los derechos mínimos solo están disponibles en planes institucionales por encima del techo, reducir datos/alcance o cambiar candidato, nunca contratar de forma implícita.

No streaming inicial. Evaluar EOD y consultas bajo demanda con caching permitido por licencia. Consumo a cotizar: instrumentos activos × frecuencia × peso del endpoint, más cache misses, refresh de fundamentals/earnings, news y margen para retries. Usuarios/instrumentos/frecuencia todavía no están dimensionados; no inferir una cuota suficiente de un precio.

## Recomendación técnica principal y alternativa

**Principal, condicional:** arquitectura componible con FMP como candidato A de US research y reutilización de Frankfurter para FX diario USD/MXN, tras verificar disponibilidad y condiciones. Añadir B solo si la prueba de cobertura mexicana demuestra que A no cubre lo requerido; Twelve Data es candidato B, no un proveedor mexicano confirmado. La preferencia por FMP deriva de agrupar US series y research, no de un costo/licencia/cobertura ya verificados. Esta recomendación puede quedar descartada por precio comercial o prueba BMV/BIVA.

**Alternativa:** Twelve Data como proveedor único de series US/México/FX si supera la matriz de cobertura y costo; verificar si research/news requiere add-ons que excedan el objetivo. Finnhub queda como alternativa A para US si candles ajustadas/licencia/costo resultan superiores, conservando su adapter legacy de quotes. No añadir tres suscripciones por defecto.

Si ningún conjunto cumple US + BMV/BIVA + identidad SIC dentro del techo, presentar explícitamente la brecha para decisión de alcance. Mantener mapping/tenencia SIC independiente del vendor; analizar el subyacente US con mapping verificado no habilita cotizaciones/ejecuciones locales SIC inventadas.

Datos potencialmente faltantes, hasta prueba: BIVA independiente de BMV, ETFs locales y US, OHLCV local de holdings SIC, ISIN/mappings, histórico ajustado completo, corporate actions, fundamentales/earnings mexicanos, estimates, extended hours y news redistribuibles. FX diario no ofrece precio intradía de ejecución. Conservar null/unsupported y fuente/freshness; el motor técnico actual rechaza series unadjusted, aunque estas puedan mostrarse como históricos sin análisis. No debilitar esa regla para ahorrar costo.

## Composición y fallback — diseño pendiente, contratos existentes desacoplados

Preservar MarketDataProvider legacy y el contrato separado IntelligenceMarketDataProvider. Implementación futura de composición en relay por capability + instrumento/listado/venue/currency, sin importar vendors en dominio/UI. Resolver identidad estable antes de pedir datos. Validar entitlement, rango histórico, adjustment y actualidad para cada resultado; unsupported explícito, timeouts/retries acotados y rate limits por provider.

Fallback solo entre datasets compatibles del mismo listado, moneda, intervalo y base de ajustes. No unir velas de distintos vendors automáticamente ni sustituir una cotización local por una del subyacente. Si cambia la fuente, conservar series coherentes y procedencia; errores de configuración/licencia no se “resuelven” consultando fuentes sin derechos. Cache key: identidad/listado/provider/currency/interval/adjustment/rango; TTL y retención limitados por términos. Telemetría de llamadas, cuota y costo previsto, sin secrets. Sin WebSocket, Redis o jobs nuevos para esta evaluación.

## Evidencia y aprobación requerida

Intentos de lectura oficiales el 2026-10-07 devolvieron **Tunnel connection failed: 403 Forbidden** para pricing/terms/exchanges y Frankfurter currencies. No existe navegación web adicional disponible en esta sesión. Fuentes a verificar (algunas rutas pueden redirigir/cambiar):
- https://financialmodelingprep.com/developer/docs/pricing
- https://financialmodelingprep.com/developer/docs
- https://financialmodelingprep.com/terms-of-service
- https://twelvedata.com/pricing
- https://twelvedata.com/exchanges
- https://twelvedata.com/docs
- https://twelvedata.com/terms
- https://finnhub.io/pricing
- https://finnhub.io/docs/api
- https://finnhub.io/terms-of-service
- https://api.frankfurter.dev/v1/currencies

Habilitar acceso a financialmodelingprep.com, twelvedata.com, finnhub.io y api.frankfurter.dev en settings de red, preservando la allowlist existente, o aportar documentación comercial vigente. No secret values en chat. No se cambió configuración de red ni se seleccionó proveedor.

Antes de aprobación: plan comercial exacto, mensual/anual y total agregado; límites/endpoint weights; derechos escritos de SaaS/display/cache/storage/derived data/news por exchange; muestras de acciones/ETFs NYSE/Nasdaq/NYSE American y BMV/BIVA; Apple NASDAQ + holding SIC con mapping verificado; ticker collision e ISIN cuando exista; OHLCV alrededor de split/dividendo y monedas; campos faltantes, fallback y costo. Aprobar provider/plan explícitamente antes del adapter real. Comparación comercial permanece BLOQUEADA; no solicitar aprobación de compra sobre cifras ficticias.

## Infraestructura ya implementada

Legacy quote/FX chain intacta: Finnhub → Yahoo → Stooq; Frankfurter FX; CachedMarket TTL. Yahoo/Stooq no certifican derechos de histórico ajustado para Agent. domain market/intelligence-provider.ts proporciona contratos OHLCV/capabilities; agent/ai-provider.ts tiene budgets, Zod/usage y fallo unconfigured. Sin live OHLCV/Agent AI adapters; fundamentals/news en Research requieren aprobación de fase posterior. No embeddings, vector DB o durable jobs necesarios para esta evaluación.
