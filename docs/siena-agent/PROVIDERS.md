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

## Recomendación suspendida por evidencia insuficiente

FMP, Twelve Data y Finnhub permanecen candidatos sin ranking aprobado. Las hipótesis anteriores (FMP para US; Twelve Data único/complementario; Finnhub alternativo) no son conclusiones sobre cobertura/costo/licencia y no justifican seleccionar ninguno. Recomendación técnica vigente: conservar contratos desacoplados y posibilidad de composición/fallback compatible. La recomendación de provider principal y alternativa debe emitirse tras verificar evidencia del plan aplicable.

Sin un conjunto que demuestre cobertura y derechos dentro de 150 USD/mes, presentar la brecha para decisión explícita de alcance. Mapping SIC verificado al underlying no certifica cotizaciones locales SIC. No añadir un cuarto candidato sin evidencia de ventaja clara para México/SIC. No selección, suscripción, código o adapter real mientras siga abierta la decisión.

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

## Matriz final de evidencia por capacidad y proveedor

Corte: 2026-10-07 (America/Mexico_City). Esta matriz sustituye cualquier interpretación de las hipótesis anteriores como evidencia comercial.

Estados:
- **CONFIRMED**: evidencia oficial verificable que confirma el requisito y sus condiciones para el plan/mercado aplicable. Confirmación documental no equivale por sí sola a un smoke test operativo.
- **PARTIAL**: evidencia verificable confirma solo parte del requisito; declarar expresamente qué parte y cuál falta. No usar por conocimiento previo, marketing no inspeccionado o existencia de adapter legacy.
- **UNVERIFIED**: evidencia no accesible, insuficiente o sin términos/plan/exchange aplicable. No inferir soporte ni ausencia.
- **NOT SUPPORTED**: evidencia oficial explícita de falta de soporte en el plan/mercado evaluado. No usar por ausencia de resultados o por 403.

| Capacidad / condición | FMP | Twelve Data | Finnhub |
|---|---|---|---|
| Precio vigente y planes aplicables al SaaS | UNVERIFIED | UNVERIFIED | UNVERIFIED |
| NYSE: acciones y ETFs | UNVERIFIED | UNVERIFIED | UNVERIFIED |
| Nasdaq: acciones y ETFs | UNVERIFIED | UNVERIFIED | UNVERIFIED |
| NYSE American: acciones y ETFs | UNVERIFIED | UNVERIFIED | UNVERIFIED |
| BMV: acciones y ETFs locales | UNVERIFIED | UNVERIFIED | UNVERIFIED |
| BIVA: acciones y ETFs locales | UNVERIFIED | UNVERIFIED | UNVERIFIED |
| SIC: mapping verificable instrumento local → underlying/listado original | UNVERIFIED | UNVERIFIED | UNVERIFIED |
| Identificadores estables: ISIN/listado/moneda y provider symbol mapping | UNVERIFIED | UNVERIFIED | UNVERIFIED |
| Historical OHLCV: rango, intervalo y profundidad | UNVERIFIED | UNVERIFIED | UNVERIFIED |
| Adjusted OHLCV: todos los precios, volumen y base de ajuste | UNVERIFIED | UNVERIFIED | UNVERIFIED |
| Splits | UNVERIFIED | UNVERIFIED | UNVERIFIED |
| Dividendos | UNVERIFIED | UNVERIFIED | UNVERIFIED |
| Otras corporate actions | UNVERIFIED | UNVERIFIED | UNVERIFIED |
| Fundamentals | UNVERIFIED | UNVERIFIED | UNVERIFIED |
| Earnings: fechas y resultados | UNVERIFIED | UNVERIFIED | UNVERIFIED |
| News | UNVERIFIED | UNVERIFIED | UNVERIFIED |
| Analyst estimates | UNVERIFIED | UNVERIFIED | UNVERIFIED |
| Pre-market | UNVERIFIED | UNVERIFIED | UNVERIFIED |
| After-hours | UNVERIFIED | UNVERIFIED | UNVERIFIED |
| FX USD/MXN | UNVERIFIED | UNVERIFIED | UNVERIFIED |
| Rate limits: créditos/calls, frecuencia, concurrencia y overage | UNVERIFIED | UNVERIFIED | UNVERIFIED |
| Almacenamiento/retención | UNVERIFIED | UNVERIFIED | UNVERIFIED |
| Caching: TTL y datos derivados | UNVERIFIED | UNVERIFIED | UNVERIFIED |
| Licencia de display a usuarios de SaaS | UNVERIFIED | UNVERIFIED | UNVERIFIED |
| Redistribución: permisos, restricciones y costos adicionales | UNVERIFIED | UNVERIFIED | UNVERIFIED |
| WebSocket/streaming y costo incremental | UNVERIFIED | UNVERIFIED | UNVERIFIED |

No se asigna PARTIAL a Finnhub por su adapter legacy: este no verifica derechos SaaS, entitlements ni cobertura de exchange. Frankfurter sigue fuera de la matriz de los tres candidatos; su integración existente no confirma evidencia comercial de ninguno de ellos. No hay cotización comercial verificada ni costo mensual estimable por plan. Reservas presupuestarias anteriores son límites de planificación, no precios.

### Registro de acceso a fuentes

Diez lecturas públicas en esta revisión, sin API keys, recibieron `<urlopen error Tunnel connection failed: 403 Forbidden>`; no hubo contenido accesible ni respuesta del proveedor que demostrara falta de soporte. Las URLs son destinos intentados, no fuentes cuyo contenido se haya validado:

| ID | Proveedor | Destinos oficiales intentados | Resultado |
|---|---|---|---|
| E-FMP | FMP | /developer/docs/pricing; /developer/docs; /terms-of-service en financialmodelingprep.com | 3/3 proxy tunnel 403 |
| E-TD | Twelve Data | /pricing; /exchanges; /docs; /terms en twelvedata.com | 4/4 proxy tunnel 403 |
| E-FH | Finnhub | /pricing; /docs/api; /terms-of-service en finnhub.io | 3/3 proxy tunnel 403 |

Todas las celdas UNVERIFIED se explican por estos resultados y ausencia de documentos oficiales inspeccionables. Registro local adicional: /tmp/siena-provider-evidence-2026-10-07.json (temporal; la evidencia relevante está preservada arriba).

### Evidencia para cerrar cada celda

Registrar URL/documento, fecha, cita concreta, plan, exchange, endpoint y restricciones; separar declaración documental de muestra API cuando corresponda. Para precios: mensual/anual, desembolso, licencias/add-ons/exchange fees/overage y total agregado dentro del techo. Para datos: símbolos representativos por exchange, ETF local, mapping SIC por ISIN u otra evidencia estable y una serie alrededor de split/dividendo; cobertura BMV no confirma BIVA. Para derechos: cláusulas de almacenamiento/TTL/display multiusuario/redistribución/news y derivados, con confirmación comercial escrita si la documentación pública no alcanza. Un punto sin documentación suficiente permanece UNVERIFIED aunque se acceda al resto.

Siguiente paso externo: acceso a estos tres dominios oficiales en settings de red o documentación comercial vigente. No se cambió la allowlist ni se contactó a ventas. No solicitar ni enviar secrets en chat. Detener implementación hasta presentar evidencia y obtener aprobación explícita del provider/plan; ninguna aprobación se presume del silencio.
