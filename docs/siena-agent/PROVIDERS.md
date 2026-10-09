# Siena Agent Providers

Actualizado: 2026-10-09 (America/Mexico_City)
Estado: FMP Basic seleccionado únicamente para desarrollo/testing (ADR-010). Provider comercial PENDING_APPROVAL; ningún plan contratado. Adapter de evaluación implementado y probado con mocks; sin validación live.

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

Sin un conjunto que demuestre cobertura y derechos dentro de 150 USD/mes, presentar la brecha para decisión explícita de alcance. Mapping SIC verificado al underlying no certifica cotizaciones locales SIC. No añadir un cuarto candidato sin evidencia de ventaja clara para México/SIC. No selección ni suscripción comercial mientras siga abierta la decisión. ADR-010 autoriza código y adapter de evaluación FMP Basic en Phase 1.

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

Legacy quote/FX chain intacta: Finnhub → Yahoo → Stooq; Frankfurter FX; CachedMarket TTL. Yahoo/Stooq no certifican derechos de histórico ajustado para Agent. domain market/intelligence-provider.ts proporciona contratos OHLCV/capabilities; agent/ai-provider.ts tiene budgets, Zod/usage y fallo unconfigured. FMP Basic evaluation adapter implementado aparte; sin OHLCV live certificado; Agent Anthropic adapter implementado con mocks; fundamentals/news en Research requieren aprobación de fase posterior. No embeddings, vector DB o durable jobs necesarios para esta evaluación.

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

Siguiente paso externo: acceso a estos tres dominios oficiales en settings de red o documentación comercial vigente. No se cambió la allowlist ni se contactó a ventas. No solicitar ni enviar secrets en chat. Detener integración/display comercial hasta presentar evidencia y obtener aprobación explícita del provider/plan; ninguna aprobación se presume del silencio.

## Decisión vigente Phase 1 — FMP Basic evaluación (ADR-010)

La matriz anterior conserva **evidencia documental/comercial UNVERIFIED**. La nueva autorización del usuario define FMP Basic para desarrollo/testing: 250 calls/day, EOD histórico y profile/reference. No convertir esta autorización en CONFIRMED para cobertura de exchanges, ajustes o licencia SaaS. No compra, signup, llamadas reales ni aprobación comercial.

Implementado en apps/relay/src/market-data/fmp-basic.ts:
- EOD light (/stable/historical-price-eod/light): fechas/precio/volumen validados, precio decimal, orden cronológico, rango/símbolo/duplicados revisados. Es price series con adjustment UNKNOWN; NO OHLCV sintético. Endpoint y campos son contratos mock, todavía no verificados live con Basic.
- Profile (/stable/profile): listado original/currency/símbolo validados contra selección explícita del developer; campos reducidos/name/ISIN opcional. No mapping SIC ni búsqueda global por ticker.
- Capabilities EOD_HISTORY/PROFILE: disponibles por declaración del usuario y key configurada, no por prueba remota. OHLCV, ADJUSTED_OHLCV, fundamentals/earnings/news/estimates/corporate actions/market status no habilitadas. 402/403 o envelope premium deshabilita capability de esa instancia; no upgrade automático.
- Cuota rolling 24h persistida por hash de key en server_settings, incluso tras restart; máximo 250, configurable solo hacia abajo. Reserva previa y fallos cuentan; corrupciones/clock rollback/storage failure fallan cerrado. Burst local 6/minuto, sin retries automáticos. Counter no observa usos externos de la key.
- Cache en memoria máximo 128 entradas; profile 24h, EOD 6h; key con identidad/listado/currency/rango/capability. Coalescing sin señales propias; copias defensivas. Stale por máximo TTL +24h solo ante timeout/rate limit/outage y con STALE_DATA, retrievedAt original y motivo. No stale oculto ni resultado ficticio en primer fallo.
- Errores tipados sin URL/API key/vendor body; timeout 6s, cancelación explícita. Factory developmentMarketFromEnv solo con SIENA_AGENT_MARKET_MODE=development y NODE_ENV distinto de production; no route pública ni integración al chain legacy.

FMP_API_KEY y SIENA_MARKET_FMP_KEY ausentes en el entorno revisado; prueba live NO EJECUTADA. Fixtures ajustadas continúan validando Technical Engine cuando datos premium no están disponibles. El adapter no depende de adjusted OHLCV para tests/Foundation.

Twelve Data Basic queda secundario **opcional**, con free/800 requests/day/US real-time equities/ETFs/forex/indicators declarados por usuario; sin adapter porque no es necesario para esta base. Esa declaración no confirma entitlement por exchange ni licencia SaaS. La aprobación de Phase 2 permite Research de desarrollo con Basic; antes de uso comercial reevaluar planes FMP o complemento y completar matriz documental/comercial. No planes gratuitos/personales para display/redistribución SaaS por inferencia.

## Cierre Foundation — validación mock, no certificación live

Phase 1 completa en alcance desarrollo/testing. FMP_API_KEY y SIENA_MARKET_FMP_KEY ausentes al comprobar solo presencia; smoke live profile/EOD NO EJECUTADA. Factory acepta canonical key y alias (key no vacía); producción bloqueada, sin display/ruta pública. Cuando exista key segura, smoke mínima: una profile + una EOD para un instrumento original explícito; conservar cache/cuota, no retries/premium probes, documentar resultado real.

Asset identity y resolver autorizado ahora implementados: original/local mapping separado, assetId estable, original market/underlying currency y venue SIC por cuenta. FMP acepta solo representation ORIGINAL, listing US/USD coherente; rechaza LOCAL y mapping de otro mercado. No soporte mexicano/SIC/entitlement live inferido.

Anthropic Agent transport separado implementado con SDK existente: SIENA_AGENT_AI_KEY/MODEL explícitos, dos counts exactos (contexto y prompt completo/schema) antes de una generación limitada, sin retry/fallback, usage/cached tokens/salida Zod y errores tipados. Tests con transporte mock, cero llamadas pagadas; estimatedCostUsd null. No modifica ClaudeAi ni habilita generación/model tools. Reevaluar costos comerciales/caching/redistribución y planes FMP o complemento antes de publicación comercial; matriz comercial anterior sigue UNVERIFIED. No Twelve Data añadido ni plan contratado.

## Phase 2 — Research evaluation runtime
FMP Basic remains the only market provider. PROFILE/EOD_HISTORY can feed authenticated development preview; no capability upgrades, premium probes, fixtures fallback or new provider. Full adjusted OHLCV, financials, earnings/news/estimates remain UNAVAILABLE. Normal clients reject MOCK_TEST_DATA; live/cache retrieval provenance is explicit and does not mean intraday real time. Technical integration refuses incompatible Basic EOD. Fundamental Engine operates only on normalized inputs in tests until an approved capable source exists.
Research requires SIENA_AGENT_ENABLED=1 + SIENA_AGENT_RESEARCH_MODE=development, blocked by production factory. Market mode separately required. SIENA_AGENT_AI_KEY/MODEL optional for explicit analyze; opening never reasons. Anthropic transport mock-tested, not live-certified. Successful compatible explanations cache up to 15min; all caching remains isolated evaluation policy, not licensed commercial retention.
Presence checks 2026-10-07: FMP_API_KEY, SIENA_MARKET_FMP_KEY, SIENA_AGENT_AI_KEY, SIENA_AGENT_AI_MODEL absent. No live authenticated provider requests, paid calls or subscriptions. Live FMP profile/EOD and AI token-count/structured output remain PENDING, independently from mock-tested Phase 2 completion. Public pricing/coverage/cache/SaaS matrix remains UNVERIFIED.

## Phase 3 — consumo y límites reales
FMP Basic sigue siendo el único adapter de evaluación, sin planes pagados ni providers nuevos. Portfolio preview/analyze no consultan vendors: reutilizan histórico EOD de Research ya auditado y quotes compatibles con assetId/listing/moneda. Para recuperar y guardar evidencia EOD nueva, usar el flujo Research existente; el análisis de Portfolio no hace refresh silencioso. Sin esa evidencia, los precios locales/legacy se muestran como referencias parciales, sin sizing accionable.
FMP Basic no aporta sector/industry normalizado al contrato actual ni fundamentos/earnings/news/estimates/adjusted OHLCV. No rellenar con fixtures. Turnover EOD puede estimarse con >=20 observaciones de precio/volumen compatibles; es PARTIAL, no spread/depth/intraday certification. No cambios al Technical Engine.
FX reutiliza tasas ya guardadas en Siena, sin añadir un proveedor. Las tasas nuevas conservan base explícita; legacy null se muestra parcial, provider genérico no certifica origen para propuestas. US convertido a MXN no es quote local SIC. Preview conserva política EOD/FX de 4 días calendario; propuestas usan <=36h de timestamp verificable y snapshot <=15min, sin calendario de sesión ni afirmación intradía.
2026-10-08: FMP_API_KEY y SIENA_MARKET_FMP_KEY ausentes; SIENA_AGENT_AI_KEY/MODEL ausentes. Live FMP y AI NOT VALIDATED; no llamadas autenticadas, cuota consumida ni keys expuestas. Los tests de transport/evidencia continúan con fixtures/mocks exclusivamente en suites. Licencia/cobertura/precios comerciales permanecen UNVERIFIED y no bloquean el cierre de desarrollo; no autorizan display SaaS comercial.

## Phase 4 thesis/thematic usage — development only

No added provider, subscription or premium assumption. FMP Basic still provides only explicit profile/reference and EOD evaluation capabilities; no authenticated FMP smoke has run because FMP_API_KEY / SIENA_MARKET_FMP_KEY is absent. Thesis and thematic reevaluation read existing owned Research evidence; thematic preview does not fetch additional market data. Basic does not establish adjusted technical structure, customers/contracts/thematic revenue, complete fundamentals, news/earnings/estimates, peer universe or local SIC quotes.

Primary document citations may be supplied manually with URL/title/data date/consultation date/excerpt. The relay does not retrieve, authenticate or independently verify them. They remain USER_REPORTED; no client can elevate them to verified commercial facts. News is context. Missing dilution, customer concentration and capital expenditure evidence is reported explicitly. Future normalized financial providers can feed the same Fundamental Engine and optional peer medians; no duplicated calculation or present premium endpoint.

AgentAIProvider remains separate from legacy ClaudeAi/quick-entry, using the installed SDK and secure SIENA_AGENT_AI_KEY/MODEL. Keys/model are absent; live AI NOT VALIDATED. Development tests use mock providers/fixtures only. Explicit thesis/thematic requests can degrade without AI; opening/history/preview/deterministic comparisons consume zero tokens. Per-call input/context/output defaults 7000/5000/2000, lowerable via SIENA_AGENT_THESIS_*_TOKENS and capped at these maxima. Exact SDK token preflight remains in the existing adapter. One generation, no retries/tools/fallback/model substitutions. Identical successful thematic reasoning cache TTL 15 minutes; no claim of commercial licensed retention or monthly enforcement.

Commercial market rights/cost/coverage/cache/display/redistribution remain UNVERIFIED and require separate approval. Free/personal evaluation plans are not treated as SaaS licenses. Original US/USD quote converted to MXN remains a reference, never a verified executable SIC quote. Live FMP/AI and native/connected client validation remain separate completion limits, not fabricated successes.

Phase 4 validation: deterministic engines and bounded AI transport were exercised with fixtures/mocks; no FMP or AI live call was made. Thematic/reevaluation reuse owned normalized Research evidence, not new provider queries. Correcting restored-device workspace mapping does not certify data quality, exchange coverage or provider entitlement. Missing compatible financial/technical/price inputs still degrade; no paid plan or second provider added.

## Phase 5 — bounded explicit enrichment / reasoning

FMP Basic remains the only development/testing provider. No paid plan, new provider or premium probe. Opening/preview/screen and handoff read available evidence only: zero new market or AI requests. Explicit enrichment requests existing profile/reference/EOD capabilities for at most10 distinct registered mapped assets; an empty deterministic shortlist permits bounded exploratory collection, never a claim that filters passed. Full discovery, adjusted OHLCV, normalized financials, earnings/news/estimates remain unavailable from Basic. Cached legacy profiles are not a fabricated sector classifier or SIC entitlement.

Scout dispatch reservation <=20/user/rolling24h is additional to the existing global shared <=250/rolling24h and conservative six/minute burst. The callback runs after cache/in-flight reuse, before provider/global reservation. Cache hits do not reserve Scout quota; bounded marked stale cache may survive quota/outage. A reservation can be consumed when a later global/burst/transport guard fails, conservatively protecting limits. Quotas cannot observe external use of the same API key.

Explicit top-candidate AI: <=5, per candidate context2500/input3500/output700; total input17500/output3500 per run. <=2 AI runs/user/24h and <=10 server screening runs/user/24h. Existing exact SDK preflight remains authoritative; oversized or invalid output degrades. No tools/URL retrieval/retries/model substitutions. Successful unchanged evidence/configuration/head/cursor/policy/provider/model/prompt/schema/budget cache is fresh for15min and records zero new tokens. Persistent inference claims suppress concurrent duplicate calls; unknown failed usage remains null.

No verified model pricing configured: estimatedCostUsd=null for every Scout run, including no-call and cache runs. USD/run/day/month hard limits remain disabled; token/run caps are enforced. This is not a production monthly spend guarantee. FMP_API_KEY / SIENA_MARKET_FMP_KEY / SIENA_AGENT_AI_KEY / SIENA_AGENT_AI_MODEL are absent; live FMP/AI remain NOT VALIDATED, with no live dispatch performed. Fixtures exist only in test suites. Free/personal plans do not imply commercial SaaS display/cache/redistribution rights; commercial pricing/coverage/licensing remain UNVERIFIED.

## Phase 6 — Monitoring provider use

FMP Basic is still the sole development/testing provider; no Twelve Data, paid plan, premium probe or new adapter. Verified original US/USD mapping only. EOD prices are partial unadjusted references, never streaming, exact crossing, local executable SIC quote or adjusted OHLCV. Price above/below and explicit price targets can observe compatible EOD; variation/drawdown unavailable without explicit compatible adjustments. Earnings/news/provider events unavailable. Portfolio/Thesis reuse current normalized evidence and existing checks, not fabricated financials.

Persisted authorized Research/shared normalized instrument observations first; daily observation reuse by original provider/symbol/market/currency, without sharing personal context. Instrument fetch leases coalesce rules across requests and relay workers. Monitoring dispatch ceilings global20/owner10 per rolling24h supplement the existing shared FMP250/rolling24h and six/minute burst. Monitoring never receives another250. The callback runs after adapter cache/in-flight checks; reservations can count conservatively when a later global/burst guard rejects. Counter corruption or clock rollback fails closed. Cache/outage data retain true date and cannot resolve episodes when stale. Isolated evaluation cache is not evidence of commercial retention rights.

Scheduled checks may fetch compatible EOD within caps; foreground checks never fetch vendors; explicit manual check may fetch after cache. Thesis due dates and saved metadata require zero provider calls. EVENT_DRIVEN_PROVIDER remains UNAVAILABLE. No external events/news simulation.

ZERO automatic AI. Only explicit explanation/Thesis/Portfolio action can reason. monitoring-v1 uses existing AgentAIProvider, context5000/input7000/output700, guarded refs/numbers, no tools/retries. Current HTTP interpretation limit is two/user/24h in process, not a durable monthly spend guarantee. Existing cloud opt-out/block applies.

2026-10-08: FMP_API_KEY/alias and SIENA_AGENT_AI_KEY/MODEL ABSENT. Live FMP/AI NOT VALIDATED; no real authenticated requests. Expo outbox tested with mocked sender, native/actual delivery UNRUN. Free/personal plans are not presumed SaaS display/redistribution licenses. Commercial price/coverage/caching/retention/redistribution remain UNVERIFIED; target$100/ceiling$150 does not authorize purchases.

## Phase7 — explicit role routing, shared market capabilities and enforcement

No new provider/dependency/paid plan. FMP Basic remains development/testing only; approved profile/reference and EOD via the existing adapter/cache/shared250 quota. Chat may request authorized Research preview when no owned report is available; other financial reads reuse persisted/domain services. getMarketQuote is explicitly EOD_REFERENCE, not intraday executable data. getHistoricalPrices retains UNKNOWN adjustment. Basic fundamentals/adjusted technicals/news/earnings/estimates remain unavailable; no runtime fixture or premium fallback. Existing FX records only; no Twelve Data.

SIENA_AGENT_AI_KEY stays server-only; SIENA_AGENT_FAST_MODEL and SIENA_AGENT_REASONING_MODEL configure roles using the same Anthropic adapter. The latter may use explicit existing SIENA_AGENT_AI_MODEL alias. FAST absent never silently selects reasoning. Common permission helper applies to Research/Portfolio/Thesis/thematic/Scout/Monitoring/Chat at dispatch; cloud opt-out/admin block/global pause/disabled owner prohibits provider generation. Deterministic reads remain usable.

FAST routing1800 input/250 output/1200 context; quick4500/900/3500. Existing stock7000/1800/5500,thesis7000/2000/5000,portfolio9000/2500/6500 retained. One turn reserves max14000 input/4000 output,2 FAST1 REASONING; no retries or deepResearch. Summary is deterministic topic-only, no added call. Exact SDK preflight remains authoritative. Persistent rolling20 AI turns/5 reasoning owner/24h default maxima are lowerable and separate from legacy quotas; qualified conversation+turn IDs prevent cross-conversation quota reuse. Failed/unknown dispatch counts conservatively. Transport usage failure is null, not estimated zero; overspent known usage is audited and never READY. Price configuration remains unverified, so paid-call estimatedCostUsd stays null; known no-call chat cost is zero. No USD/month spend guarantee.

At Phase7 closure FMP_API_KEY/alias and SIENA_AGENT_AI_KEY/MODEL/FAST_MODEL/REASONING_MODEL ABSENT; authenticated smoke NOT RUN, AI live NOT VALIDATED. Tests/harness use fixtures solely in test modules. Commercial prices/exchange coverage/caching/retention/SaaS display/redistribution UNVERIFIED, not inferred from free/personal evaluation access. US underlying quotes cannot certify local SIC execution. Live roles/FMP/native checks remain separate.

## Phase8 data and explanation boundary

FMP Basic remains the only development/testing market provider; no Twelve Data, new provider, subscription or premium probe. Advanced endpoints/jobs use existing owned profile/EOD Research and ledger quotes/FX; no new market fetch or quota consumption is introduced. Basic does not certify adjusted-price/corporate-action history or normalized fundamentals. Its series remain UNKNOWN and are rejected for advanced historical metrics. An original US EOD reference is not a SIC-local quote.

Historical calculations require declared PRICE_RETURN/SPLIT_ADJUSTED or TOTAL_RETURN/TOTAL_RETURN_ADJUSTED with corporate-action context, verified identity/mapping known at the cut, compatible currencies/basis/intervals and dated FX when converting. Benchmarks are explicit asset/listing/currency/basis/source/effective-date configurations. Missing/unknown inputs yield UNAVAILABLE/PARTIAL/INSUFFICIENT_DATA, not a premium fixture fallback. 252 is a configurable daily annualization convention, not certified exchange sessions.

Advanced explanation reuses the existing Anthropic Agent provider/reasoning model only, via explicit user action. SIENA_AGENT_ADVANCED_MODE=development + SIENA_AGENT_ENABLED=1 enable the optional feature; production mode refuses the development factory. Opening and all financial arithmetic are zero AI. Key/model absence returns AI_UNAVAILABLE without blocking deterministic reports. No retry or additional provider/tool call.

At Phase8 validation, FMP_API_KEY/actual configured alias SIENA_MARKET_FMP_KEY and SIENA_AGENT_AI_KEY/MODEL/FAST_MODEL/REASONING_MODEL are absent; no authenticated market/AI request was performed. Live FMP/AI NOT VALIDATED; fixtures certify tests only. Existing 250/day evaluation cap/caching/rate limits and commercial target$100/hard ceiling$150 remain unchanged. Retention/cache/display/redistribution/exchange rights remain UNVERIFIED; server snapshots do not confer SaaS licensing.

## 2026-10-09 — Production module availability is not provider enablement

ADR-027 supersedes the blanket production factory refusal in historical phase notes. SIENA_AGENT_*_MODE=production explicitly enables relay functionality only; SIENA_AGENT_ENABLED must also be1. FMP Basic remains development/testing-only and is still rejected by developmentMarketFromEnv in production, even with a key. Its env vars are not passed in VPS Compose. No premium capability, provider, entitlement, market price or mock fallback was added.

Absent approved provider/mapping leaves Research profile/EOD unavailable; missing adjusted OHLCV prevents indicators, and missing fundamentals/news/estimates remain explicit. Original instrument mapping must be verified independently of ticker/local SIC representation. Optional Agent AI key/model are passed only to relay, independently of legacy ClaudeAi. Blank reasoning model uses explicitly selected Agent model; blank FAST remains unavailable. Keys absent in this workspace: live FMP/AI validation still NOT RUN. Public VPS smoke could not reach the domain due environment proxy403; no response attributed to FMP or auth without evidence.


## 2026-10-09 — Global Scout discovery remains blocked

The user requests discovery across the market as well as manual candidate registration. Current Scout evaluates a bounded configured catalog. No commercially licensed discovery/reference/financial provider is enabled; FMP Basic does not supply global discovery, compatible adjusted OHLCV or complete financial evidence and remains development/testing-only. Adding SCOUT_MODE=production activates the module, not a provider or license. No plan contracted, new provider added, live smoke or real recommendations claimed. Reevaluate existing FMP/Twelve Data/Finnhub candidates with confirmed discovery, display, retention and redistribution rights within target $100/month / hard ceiling $150 before implementation dependent on real global discovery.
