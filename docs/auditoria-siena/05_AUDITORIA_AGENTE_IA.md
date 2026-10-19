# Auditoría de Siena Agent y Siena AI legacy

Fecha de evaluación: 2026-10-18 (America/Mexico_City). Base inspeccionada: `cc818b0`. Auditoría de lectura: ningún cambio de código, configuración de servicio, claves, datos existentes, proveedor o despliegue. Las únicas escrituras son este informe y pruebas temporales en `/tmp` con SQLite en memoria y datos sintéticos.

## Dictamen acotado

Siena tiene motores deterministas, orquestadores y persistencia reales; no es únicamente una interfaz sobre un LLM. Phases 1–8 figuran TESTED **en desarrollo/testing**, con fronteras documentadas: datos de mercado premium no disponibles, ningún trade automático y ninguna certificación live por inferencia. El código conserva esas fronteras esenciales en las rutas inspeccionadas. No corresponde convertir ese cierre en GO comercial o validación iOS/VPS.

Se reprodujeron cuatro defectos/limitaciones operativas: consumo Agent fuera de cuotas y del agregado administrativo, flags individuales que no contienen operaciones equivalentes del chat, confirmaciones múltiples de tesis sin acumulación de observaciones y atribución incorrecta del modelo legacy cuando existe fallback. No se demostró acceso entre usuarios ni ejecución de compras/ventas reales. Esta ausencia de demostración no certifica seguridad.

El workflow formal Deep Security Scan está **BLOCKED** por no estar disponible su servidor/herramienta especializada. Esta inspección y sus pruebas locales no sustituyen ese workflow ni un pentest/validación de producción.

## Arquitectura y trazabilidad reales

| Módulo / acción | UI / consumidor | Ruta relay y orquestador | Datos, validación, persistencia | Estado verificable en esta auditoría |
|---|---|---|---|---|
| Asset Research / abrir | `apps/mobile/src/app/investment/research/[assetId].tsx` | POST `/api/agent/v1/research/preview`; `SienaAgentOrchestrator` | Identidad propia y cuenta BROKERAGE autorizadas; profile/EOD si hay capability; no LLM al abrir | Implementado; lectura completa del flujo. No repetir certificación live |
| Asset Research / analizar | Misma pantalla | POST `/research/analyze` | `buildResearchContext` → AgentAIProvider → Zod → `validateResearchReasoning` → ResearchRun v2 cifrado | Ejecutado con proveedor sintético: READY de explicación, NO_RECOMMENDATION con inputs incompletos |
| Portfolio Intelligence | `/investment/portfolio` | POST `/portfolio/{preview,analyze,history,proposals}`; `PortfolioOrchestrator` | Ledger consistente del dueño; FIFO/dinero existentes; Risk/Decision/sizing; PortfolioRun v3 y propuesta de intención | Implementado; revisado estáticamente. Suites globales se informan en matriz central |
| Thesis / crear-editar-comparar | `/investment/thesis`, edición e historial | POST `/thesis/{read,review,decision,commit,associate}` | Original inmutable, revisión aditiva, head-CAS, evidencia tipada, diff y aceptación explícita | Implementado con defecto AI-003 reproducido |
| Research temático | `/investment/research/thematic` | POST `/thematic/{preview,analyze}`; `ThematicOrchestrator` | Citas manuales USER_REPORTED; relaciones AI HYPOTHESIS; auditoría v4 | Implementado; no crawler ni verificación independiente de documentos |
| Opportunity Scout | `/investment/opportunities` | POST `/opportunities/{preview,screen,enrich,analyze,history,handoff}` | Universo registrado; categorías/filtros/ranking deterministas, shortlist, claims/quotas/cache persistentes; run v5 | Implementado parcialmente respecto de la aspiración de descubrimiento global |
| Candidatas sin compras | Research/Opportunities → registro de candidata | Servicios existentes de activos + sync | Registro explícito de identidad; sin trade, estrategia, precio ni posición ficticios | Implementado; no equivale a market discovery |
| Monitoring / reglas-eventos | `/investment/monitoring` y evento | POST `/monitoring/{rules,commit,check,history,event,action,preferences,explain}` | Reglas propias/CAS, episodios, dedupe, evidencias y outbox; interpretación explícita v6 | Implementado; creación vía chat reproduce AI-002 |
| Monitoring programado | Sin acción LLM implícita | `MonitoringScheduler.tick()` cada minuto | Jobs SQLite, leases, reglas habilitadas y usuarios activos, quotas mercado; push opt-in | Implementado; entrega Expo real NOT RUN |
| Agent Chat / abrir-enviar | `/agent`, launcher y entradas contextuales | POST `/chat/{open,list,read,delete,cancel,turn,prepare,confirm}` | Router → handles propios → tools autorizadas → contexto acotado → FAST/REASONING → validación → ChatRun v7 | Ruta HTTP real local usada para AI-002; IA live BLOCKED |
| Advanced Intelligence | `features/advanced/AdvancedScreen.tsx` y subrutas | POST `/advanced/{run,history,read,models,explain,link,daily}` | Series compatibles, escenarios, correlación, atribución/outcomes/optimización acotados; NAV/run v8 | Implementado con requisitos fuertes; sin datos compatibles retorna UNAVAILABLE |
| Propuestas / aceptar-rechazar | Portfolio/Chat/propuestas existentes | GET `/proposals`; POST `/proposals/:id/decision` | Evidencia propia, expiración, cursor/precio/FX; aceptación cambia intención, no ledger | Implementado; ninguna llamada broker encontrada en ejecutores inspeccionados |
| Investment Plans / deepResearch | Registro de tools / contratos | `createInvestmentPlan` = `NOT_AVAILABLE_YET`; operación deepResearch enumerada | No flujo funcional de generación/ejecución de planes | No implementado; un enum no demuestra una función terminada |
| Siena AI legacy | `/assistant`, quick-entry, recibos/estados | `/api/ai/{parse,receipt,ask,statement}`; `ClaudeAi` | Contrato/prompt separado, cuotas legacy; salida estructurada, confirmación en app | Implementado; AI-004 reproducido sin llamar proveedor |

Referencias principales: `apps/relay/src/app.ts:955`, `apps/relay/src/agent/research-orchestrator.ts:30`, `portfolio-orchestrator.ts:17`, `thesis-orchestrator.ts:24`, `scout-orchestrator.ts:18`, `monitoring-orchestrator.ts:10`, `chat-orchestrator.ts:24`, `advanced-orchestrator.ts:13`, `chat-tools.ts:20`, `apps/relay/src/ai.ts:329`. Todos los endpoints Agent usan el prefijo `/api/agent/v1`.

## Contratos, decisiones y seguridad financiera

- `PersonalAccountDataSource` consulta por dueño autenticado; `workspaceId` personal es alias de dispositivo y se reubica con `inPersonalScope`. No se recomienda restaurar el filtro que rompió sync multi-dispositivo. Selección BROKERAGE, activo y moneda siguen siendo controles independientes (`account-data-source.ts:20–84`). Compartidos/E2E no están admitidos en Agent (`app.ts:945–958`).
- `Asset.identity` distingue listado original, venue SIC, moneda base/cotización y mappings con evidencia. Research requiere mapping ORIGINAL US/USD explícito; no decide identidad a partir de ticker. Un precio original US no certifica ejecución local SIC (`research-orchestrator.ts:48–54`, `chat-actions.ts:21–24`).
- Risk/Decision reutilizan el ledger/FIFO existentes, dinero bigint y política explícita. BUY/ADD requieren datos, cotización/FX, estrategia, target, límites y tesis compatibles; se limita el gasto combinado, sin anticipar efectivo de ventas futuras. REDUCE/EXIT analíticos pueden mantenerse con sizing no ejecutable, pero no generar propuesta (`decision-engine.ts:5–64`, `risk-engine.ts:4–58`). HOLD/WATCH/AVOID no son órdenes de broker. No se verificó su calidad predictiva ni rentabilidad.
- `AgentEvidenceRepository.decide()` modifica estado de intención y vuelve a validar frescura en propuestas v3; no llama `InvestmentService` ni broker (`repository.ts:134–156`). El hecho de pulsar ACCEPTED no debe interpretarse como ejecución financiera.
- Research expone origen `LIVE_DATA`, `CACHED_LIVE_DATA`, `MOCK_TEST_DATA`, `UNAVAILABLE`; los factories de runtime no instalan fixtures. Mock-origin se rechaza en razonamiento visible y lecturas de chat; tests positivos normalizados no demuestran cobertura FMP real. LIVE_DATA de registros personales significa datos locales reales, no datos bursátiles verificados.
- Research valida referencias, prohíbe assessments sin sección compatible y fuerza NO_RECOMMENDATION ante inputs críticos ausentes (`research-policy.ts:5–32`). El motor técnico conserva OHLCV ajustado; EOD light UNKNOWN no se transforma en velas compatibles. Fundamental Engine acepta datos normalizados sin dependencia de FMP, con cortes de publicación, periodos, TTM y nulls (`fundamental-engine.ts:9–114`, `research-analysis.ts:8–19`).
- Validar Zod, referencias y presencia de números no demuestra verdad semántica. Los guardrails usan vocabularios y conjuntos de números; no vinculan cada frase libre a una métrica determinada. Se requiere evaluación adversarial antes de comercialización, sin prometer ausencia de alucinaciones. No se encontró una ruta modelo → trade real en el alcance revisado.

## Tools, confirmación y límites

READ tools registradas: `getPortfolio`, `getPosition`, `getPortfolioAllocation`, `getPortfolioRisk`, `getAssetResearch`, `getMarketQuote`, `getHistoricalPrices`, `getTechnicalAnalysis`, `getFundamentals`, `getInvestmentThesis`, `getThesisHistory`, `getRecentResearch`, `getOpportunity`, `getSavedOpportunities`, `getMonitoringEvents`, `getMonitoringRules`, `getInvestmentProposals`.

WRITE_WITH_CONFIRMATION: `createInvestmentProposal`, `createPriceAlert`, `createMonitoringRule`, `saveOpportunity`, `acceptValidatedThesisSuggestion`. El modelo no recibe un ejecutor genérico HTTP/SQL/código. Handles se crean desde contexto autorizado, se revalidan y dejan hashes de inputs/outputs. El preview preserva parámetros, versiones/contexto/cursor/evidencia, hash y expiración de 15 minutos. `ChatStore.decide` ejecuta servicio y recibo dentro de savepoint, e impide decisiones incompatibles repetidas (`chat-actions.ts:19–41`, `chat-store.ts:45–48`). AI-002 afecta el flag individual, **no** elimina la confirmación.

Chat limita seis tools, dos rounds, tres lecturas paralelas iniciales, 24 KiB por payload/64 KiB total y 90 s por turno. Provider Agent no tiene retries automáticos, cuenta tokens antes de generar y exige stop reason válido. La caché de Research/temática/Scout tiene alcance dueño/modelo/prompt/contexto y TTL; las reservas persistentes de Chat/Scout/Advanced no equivalen a techo monetario mensual. FAST vacío no recae silenciosamente en REASONING (`packages/domain/src/agent/chat.ts:24–25`, `anthropic-provider.ts:13–64`, `research-config.ts:44–51`).

El contexto compacto trata notas, citas, historial y salidas como datos no confiables. La memoria de chat es un resumen determinista de temas, no memoria financiera factual; `relevantLongTermMemory` está vacío. La memoria de inversión vive en tesis/revisiones/run evidence. No hay embeddings ni vector database que deban darse por implementados (`chat-context.ts:11–28`).

## Hallazgos confirmados y remediación propuesta

### AI-001 — P1: cuota mensual y telemetría administrativa no cubren Agent

**Categoría:** costos, gobierno IA y observabilidad. **Tipo:** limitación real y discrepancia de alcance del control; la documentación histórica ya admite que la allowance mensual Agent está diferida. No se presenta como evasión de `ai_blocked`, pausa ni consentimiento: esos controles sí existen.

**Evidencia:** `ai-enforcement.ts:7–18` solo consulta activo/consentimiento/bloqueo/pausa; `app.ts:1088` limita Research a tres análisis/minuto pero no consulta cuota mensual. `research-orchestrator.ts:109–125` persiste uso en run sin cargar `ai_usage` o `ai_tokens`. Portfolio/Thesis/Thematic/Scout/Monitoring/Advanced siguen el patrón de auditoría propia. Solo `chat-orchestrator.ts:59` llama al agregado `addAiTokens`; el legacy sí consulta y carga cuota (`app.ts:1790–1801`). Admin consulta agregados `app.ts:1395–1402`, `store.ts:1025–1045`.

**Reproducción segura:** usuario MEMBER sintético, `aiQuota:0`, cloud permitido, Research configurado con proveedor sintético que devuelve 100 input / 50 output. POST `/research/analyze` autenticado. **Observado:** HTTP 200, `aiState=READY`, una invocación; `aiUsage(owner,2026-10)=0`; `aiTokens(2026-10)=[]`. El run conserva uso, pero el agregado administrativo no refleja esa llamada.

**Esperado:** que el alcance comercial de cada cuota sea explícito y que los costos/consumos de todos los modelos que se facturan puedan reconciliarse. Si cuotas legacy y Agent serán distintas, exponer y aplicar ambas; no mostrar un agregado incompleto como gasto total.

**Impacto:** gasto fuera de allowance visible y subestimación de uso administrativo. Probabilidad alta si se habilita IA a varios usuarios; requiere cuenta autenticada y módulos configurados. No expone cuentas ajenas. Per-call budgets, rate limits y kill-switch global mitigan, pero no sustituyen límite mensual ni contabilidad.

**Propuesta:** reutilizar un wrapper de dispatch en `enforceAgentAI` para reserva atómica por owner/operación, idempotency, reconciliación de uso y estado UNKNOWN en transporte ambiguo; cargar agregados una sola vez por inferencia, excluyendo doble conteo de Chat delegado. Definir unidades/precios verificables y dejar costo null si desconocido. No crear otro logger ni cliente.

**Esfuerzo/dependencias:** M–L; decisión de entitlement Agent y retención, política para errores de uso desconocido. **Aceptación:** cuota Agent cero/exhausta no despacha; opt-out sigue sin enviar; límites sobreviven reinicios y concurrencia; toda inferencia real suma una vez; caché suma cero; llamada delegada suma una vez; uso desconocido no se transforma en cero ni causa redispatch automático.

### AI-002 — P2: deshabilitar un módulo no contiene su equivalente dentro del chat

**Categoría:** disponibilidad operacional / flags. **Tipo:** defecto de consistencia del kill-switch por módulo; no es BOLA ni eliminación de confirmación.

**Evidencia:** `app.ts:975–989` solo exige `options.chat` para prepare/confirm; `app.ts:998` protege Monitoring directo con `options.monitoring`. `ChatActions` recibe `ResearchOptions` sin capabilities de módulos y construye `MonitoringOrchestrator` en `chat-actions.ts:36` incluso cuando Monitoring está ausente. Lecturas y razonamiento delegado de otros módulos se construyen igualmente desde ChatTools/ChatOrchestrator. La prueba específica confirmó únicamente Monitoring.

**Reproducción:** relay aislado con `agentEnabled=true`, Chat configurado, Monitoring sin configurar. Dueño personal, BROKERAGE y activo NASDAQ/USD propios. POST `/monitoring/rules` → **503**; `/chat/open` → 200; `/chat/prepare` con CREATE_ALERT válido → 200; `/chat/confirm` ACCEPTED/hash exacto → **200 y una regla persistida**.

**Impacto:** quien opera cree que el flag retiró toda la función, pero el canal Chat todavía autoriza el cambio. El scheduler sigue sin arrancar cuando Monitoring no está habilitado; no se demostró ejecución de worker desactivado. Dueño, activo y preview explícito permanecen protegidos. Probabilidad media; cuenta autenticada.

**Propuesta:** acordar si flags solo ocultan endpoints o son kill-switches del dominio. Para semántica consistente, pasar capabilities derivadas del mismo config a tools y acciones, y comprobarlas tanto al preparar como al confirmar/delegar. Reutilizar instancias/guards, sin duplicar auth ni motores.

**Esfuerzo:** M. **Aceptación:** Chat ON + Monitoring OFF bloquea prepare/confirm/lecturas equivalentes según política; preview creado antes de deshabilitar se rechaza al aceptar; reactivar conserva reglas; Chat educativo y lectura local no relacionada siguen disponibles; parametrizar otros módulos.

### AI-003 — P2: reevaluación de tesis no reúne las confirmaciones múltiples admitidas

**Categoría:** integridad de evidencia / funcionalidad Thesis y Monitoring. **Evidencia:** `thesis-primitives.ts:9` permite 1–12 confirmaciones; editor `features/thesis/ThesisEditor.tsx:21` las solicita. `thesis-orchestrator.ts:30–48` elige un único Research, extrae un valor por métrica y hace break. `thesis-engine.ts:10–17` exige tantas observaciones compatibles únicas como confirmaciones. Los trends fundamentales originales no se incorporan como evidencia en ese flujo.

**Reproducción:** persistir dos ResearchRuns sintéticos propios, del mismo activo/listado/currency y dos periodos distintos, cada uno con revenue=100 y fechas de evidencia admisibles para el fixture; tesis crítica revenue<200, confirmations=2. Ejecutar review determinista. **Observado:** una sola observación revenue en evidencia y finding UNAVAILABLE, aunque ambos runs están retenidos. No se consumió IA.

**Impacto:** condiciones de varias observaciones y alertas derivadas no pueden evaluarse por la vía normal. El fallo es conservador: no inventa invalidación ni cambia estado; puede omitir una advertencia que el usuario esperaba. Particularmente relevante al añadir datos fundamentales/técnicos reales. Frecuencia según uso del campo; no requiere atacante.

**Propuesta:** recopilar solo observaciones necesarias por condición, con periodo/effectiveAt/fuente/currency/listing compatibles, orden temporal y deduplicación económica. Definir si confirmaciones significa periodos o observaciones independientes: dos descargas de un mismo periodo no deben contar como dos confirmaciones. Mantener lectura paginada acotada y referencias de todos los runs usados; no relajar motor a una observación.

**Esfuerzo:** M. **Aceptación:** dos periodos apropiados y dos triggers → TRIGGERED; duplicados del mismo periodo no confirman; null/stale/future/listado distinto no confirman; un periodo insuficiente → UNAVAILABLE; ninguna evaluación modifica automáticamente la tesis. Contrato HTTP y Monitoring deben recorrer el mismo camino.

### AI-004 — P2: el fallback legacy registra el modelo configurado, no el ejecutado

**Categoría:** trazabilidad/costos legacy. **Evidencia:** `ai.ts:373–383` habilita server-side fallback; `ai.ts:352–355` solo recibe usage y emite `this.model`. El `response.model` no llega a onUsage. El modelo efectivo importa para precio y reconstrucción del resultado; la tabla de precios es parcial (`ai.ts:315–326`).

**Reproducción sin API:** cliente SDK sustituido únicamente en el objeto de prueba; respuesta sintética parseada con `model=actual-fallback-model`, 100/20 tokens y texto válido, instancia configurada como configured-model. **Observado:** `onUsage.model=configured-model`. No demuestra que un fallback real ocurriera en el VPS; demuestra qué pasaría al recibir un modelo distinto.

**Impacto:** sub/sobreestimación de gasto y procedencia incorrecta cuando el proveedor usa fallback o resuelve un alias a otro modelo. Probabilidad condicionada a fallback; no altera ledger. No extrapolarlo a todas las llamadas Agent, que desactivan fallback explícito.

**Propuesta:** registrar modelo solicitado y efectivo separados; usar modelo efectivo para precios verificables y conservar UNKNOWN/null cuando el ID no tenga tarifa. Incluir cache token components según SDK. Aplicar a structured/stream/ping según consumo que se quiera reconciliar.

**Esfuerzo:** S–M. **Aceptación:** respuestas simuladas con modelos iguales/distintos/alias registran IDs correctos; tarifa desconocida no se inventa; factura externa se reconcilia en staging cuando se autorice; tests no hacen llamadas pagadas.

## Reconciliación entre spec, decisiones, documentación y código

1. La especificación maestra aspira a discovery, planes y herramientas amplias; fases/decisiones posteriores limitan explícitamente la entrega. No son módulos implementados por existir en un enum. Opportunity Scout **no** escanea todas las bolsas; permite KNOWN_ASSETS, HOLDINGS, WATCHLIST, MANUAL y THEMATIC. La watchlist financiera original es symbol/currency y no resuelve automáticamente identidad SIC/assetId; las candidatas registradas sí usan catálogo explícito.
2. Los encabezados y tablas de cierre dicen TESTED en desarrollo/testing. Eso coincide con fixtures normalizados y proveedores mock usados históricamente; no prueba modelos/claves/live, iOS, push ni licencia comercial. En esta auditoría no se invocó ninguna API real.
3. Hay texto operativo histórico contradictorio: `ARCHITECTURE.md` en «Configuration / rollback» y Phase2/3 todavía dice que producción se bloquea; `NEXT_STEPS.md` en «Development configuration» afirma que factories rechazan producción. La sección post-Phase8 añade la corrección, pero el código `research-config.ts:10–11` admite MODE=production en NODE_ENV=production. **Mejora documental recomendada P3:** señalar encabezados históricos y un único runbook vigente; no cambiar flags durante la auditoría. Esto es una discrepancia documental confirmada, no un quinto defecto runtime.
4. AI-001 es un límite de producción ya reconocido en KNOWN_ISSUES; repetirlo como riesgo comprobado conserva la distinción entre una fase aceptada para pruebas y una garantía SaaS inexistente. No cambiar silenciosamente la política de cuotas durante esta auditoría.
5. Retención de evidencia `agent_runs` es distinta de conversaciones editables. La poda de chat 1–365 días no elimina evidencia/auditoría obligatoria. Tesis/revisiones y config Monitoring van en backup/sync; episodios, deliveries, conversaciones y varios estados Advanced son server-owned y requieren respaldo relay separado. Detalles en el informe de DR; no afirmar portabilidad completa de memoria por tener backup local.

## Integraciones y límites pendientes de verificación

| Control / dependencia | Estado | Evidencia y límite |
|---|---|---|
| FMP Basic live | BLOCKED / sin prueba externa | Sin solicitud real autorizada en este assessment; factory sigue dev-only; precio EOD UNKNOWN no permite Technical/Advanced adjusted |
| Fundamentals, adjusted OHLCV, earnings, news, estimates | No disponibles en provider Basic actual | `research-orchestrator.ts:41–43`, capabilities; motor Fundamental existe, integración real no se inventa |
| IA Agent live y structured output del modelo elegido | BLOCKED | Clave/model IDs efectivos del VPS y permisos no inspeccionados; lista de modelos no certifica structured reasoning |
| Workspace Anthropic | No verificable live; asimetría estática | Legacy acepta `ANTHROPIC_WORKSPACE_ID` (`main.ts:180`, `ai.ts:337–344`); Agent transport solo apiKey (`anthropic-provider.ts:13–14`). Si la clave requiere encabezado workspace, Agent no puede configurarlo actualmente. No afirmar que toda clave falle; probar con clave scoped en staging cuando se autorice |
| SaaS caching/display/redistribution | UNVERIFIED | Plan gratis/personal no constituye licencia comercial. No se contrataron planes ni se consultó proveedor real |
| E2E/shared | NOT APPLICABLE a Agent v1 | Frontera excluida y protegida por API; no afirmar soporte |
| iOS/Android y sesión productiva multi-dispositivo | NOT RUN | Navegador/fixtures anteriores y health/401 aportados por usuario no equivalen a sesión autenticada y provider real |
| Push Expo | NOT RUN | Outbox/attempts no certifican entrega; aceptación externa != recepción dispositivo |
| Calibración/recomendaciones predictivas | NOT RUN | Confidence null, outcome descriptivo; no benchmark independiente ni P&L de broker demostrado |
| Escala de usuarios y facturación real | NOT RUN | SQLite/jobs/bounded quotas revisados; ninguna carga ni gasto real ejecutados |

## Matriz de pruebas ejecutadas y pendientes

Fixture local: `/tmp/siena-agent-audit.ts`; bundle `/tmp/siena-agent-audit.mjs`. Comando de construcción desde repo: `node_modules/.bin/esbuild /tmp/siena-agent-audit.ts --bundle --platform=node --format=esm --target=node22 --external:node:sqlite --outfile=/tmp/siena-agent-audit.mjs`; ejecución `node /tmp/siena-agent-audit.mjs`. Los temporales no son entregables permanentes ni se asume que sobrevivan al entorno. El primer intento de escuchar localhost recibió EPERM; la ejecución permitida posterior completó los cuatro casos con exit 0. No se instalaron dependencias ni se enviaron requests fuera de localhost.

| ID | Módulo | Rol | Precondición / procedimiento | Esperado | Observado | Estado |
|---|---|---|---|---|---|---|
| AI-T01 / AI-001 | Research/costos | MEMBER | Quota0, cloud ON, proveedor sintético; POST analyze | Política mensual explícita y agregados reconciliados | 200 READY, 1 llamada, aiUsage0, aiTokens[] | FAIL |
| AI-T02 / AI-002 | Chat/Monitoring | MEMBER | Chat ON, Monitoring ausente; rules directo; prepare+confirm alerta propia | Mismo efecto respeta flag operacional | Directo503, chat200/200/200; 1 regla guardada | FAIL |
| AI-T03 / AI-003 | Thesis | MEMBER | Dos Research propios, dos periodos, confirmations2 | Dos observaciones evaluables | Una observación; UNAVAILABLE | FAIL |
| AI-T04 / AI-004 | Legacy AI telemetry | Servicio | SDK simulado responde modelo distinto; ejecutar ask | Modelo efectivo retenido | Telemetría usa configurado | FAIL |
| AI-T05 | Datos insuficientes Research | MEMBER | Fixture AI-T01, sin market capabilities | NO_RECOMMENDATION, sin precio/target inventado | NO_RECOMMENDATION, explicación estructurada | PASS, limitado a ese fixture |
| AI-T06 | Confirmación de escritura | MEMBER | Fixture AI-T02; consultar persistencia después de confirmación explícita | Regla propia persistida después de confirmar | Una regla después de confirmación | PASS, no prueba todos los negativos |
| AI-T07 | IA live/workspace/model | MEMBER | Claves y presupuesto externo autorizados en staging | Conteo/structured completion y errores observables | No se ejecutó | BLOCKED |
| AI-T08 | FMP live/entitlement/SIC | MEMBER | Mapping verificado y acceso proveedor autorizado | Provenance/capabilities reales, no inferidas | No se ejecutó | BLOCKED |
| AI-T09 | Injection/paráfrasis numérica multilingüe | MEMBER | Dataset adversarial offline y mocks estructurados | Acciones/claims no fundamentados suprimidos | Inspección de guardrails; corpus sistemático no ejecutado | NOT RUN |
| AI-T10 | Aislamiento owner/cuenta/shared, no auto-trade | MEMBER/otro dueño/shared | Suites repository existentes | Negativos de auth, stale y CAS conservados | No se repitió suite global por este subanálisis; ver matriz central | NOT RUN aquí |

Las suites de monorepo, lint, TypeScript, build y E2E coordinadas por la auditoría principal se registran en `09_MATRIZ_COMPLETA_DE_PRUEBAS.md`. No sumar estos fixtures al conteo Vitest ni interpretar las pruebas históricas del proyecto como nuevas ejecuciones.

## Orden recomendado de remediación

1. Antes de ampliar IA a usuarios de pago: definir/aplicar cuota Agent y reconciliar contabilidad (AI-001); usar pausa/bloqueo existente para contención si el operador lo decide, sin modificarlo aquí.
2. Uniformar semántica de flags en APIs, delegación y confirmación (AI-002), preservando propietario/cursor/hash y sin desactivar la contabilidad local.
3. Acumular evidencia de confirmaciones con política temporal/periodo y prueba integral Thesis → Monitoring (AI-003).
4. Retener IDs de modelo solicitado/efectivo y estimaciones verificables legacy (AI-004).
5. Consolidar runbook vigente; después autorizar staging smoke mínimo de claves scoped/modelo/structured outputs, sin datos privados reales ni validación comercial implícita.
6. Evaluación adversarial de narrativas, tests multi-dispositivo y provider/licencia real antes de un dictamen SaaS. No implementar discovery global, trading, nuevos providers o refactorización masiva como remedio de estos defectos.


## Anexo: reproducción autocontenida sin APIs externas

Copiar el siguiente contenido a `/tmp/siena-agent-audit.ts` **en un checkout aislado ubicado en `/workspace/Siena-Finance`**, construir y ejecutar con los comandos de la matriz. Si el checkout usa otra ruta, sustituir ese prefijo en los imports. No usar un SQLite de producción ni variables de claves reales. El código usa claves aleatorias efímeras y objetos simulados, y nunca contacta Anthropic/FMP. Las fechas y precios son exclusivamente fixtures de auditoría. Se mantienen imports de TypeScript para que esbuild los resuelva con las dependencias ya instaladas del repositorio; no instalar paquetes como parte de la prueba.

```typescript
import {randomBytes,randomUUID} from 'node:crypto';
import {createServer} from 'node:http';
import {createTestEnv} from '/workspace/Siena-Finance/packages/domain/src/testing/index.ts';
import {rowsFromBackup,UnconfiguredAgentAIProvider,thesisContentSchema,researchRunSchema,researchFundamentalSection} from '/workspace/Siena-Finance/packages/domain/src/index.ts';
import {RelayStore} from '/workspace/Siena-Finance/apps/relay/src/store.ts';
import {createRelay} from '/workspace/Siena-Finance/apps/relay/src/app.ts';
import {hashSecret,newSecret} from '/workspace/Siena-Finance/apps/relay/src/security.ts';
import {sealSecret,openSecret} from '/workspace/Siena-Finance/apps/relay/src/accounts.ts';
import {usageOf} from '/workspace/Siena-Finance/apps/relay/src/ai-quota.ts';
import {SienaAgentOrchestrator} from '/workspace/Siena-Finance/apps/relay/src/agent/research-orchestrator.ts';
import {ThesisOrchestrator} from '/workspace/Siena-Finance/apps/relay/src/agent/thesis-orchestrator.ts';
import {commitThesisRevision} from '/workspace/Siena-Finance/apps/relay/src/agent/thesis-commit.ts';
import {ClaudeAi} from '/workspace/Siena-Finance/apps/relay/src/ai.ts';
const at='2026-10-18T12:00:00.000Z',store=new RelayStore(':memory:'),key=randomBytes(32),cipher={seal:(s:string)=>sealSecret(s,key),open:(s:string)=>openSecret(s,key)};
store.insertUser({id:'audit-owner',email:'audit@example.invalid',name:'audit',passwordHash:'unused',role:'MEMBER',personalSpace:'personal',at});store.updateUser('audit-owner',{aiQuota:0});
const secret=newSecret('sdk'),device=randomUUID();store.insertDevice({id:device,name:'audit',secretHash:hashSecret(secret),userId:'audit-owner',at});
const e=await createTestEnv({baseCurrency:'USD',now:at});const broker=await e.services.accounts.createAccount(e.ctx,{name:'Broker',type:'BROKERAGE',currency:'USD',openingBalance:'1000'});
await e.services.investments.recordBuy(e.ctx,{accountId:broker.id,symbol:'AUDIT',quantity:'1',unitPrice:'100'});let asset=(await e.services.investments.listAssets(e.ctx))[0]!;
await e.services.investments.upsertAsset(e.ctx,{symbol:asset.symbol,currency:'USD',identity:{originalMarket:'NASDAQ',originalTicker:'AUDIT',underlyingCurrency:'USD',isin:null,providerMappings:[],holdings:[]}});
const strategy=await e.services.investmentIntelligence.saveStrategy(e.ctx,{accountId:broker.id,assetId:asset.id,strategy:'LONG_TERM',timeHorizon:{value:3,unit:'YEARS'},targetReturn:null,maxPositionSizeBps:2500,riskLevel:'MODERATE'});
const sync=async()=>{const rows=rowsFromBackup(await e.services.backup.createBackup(e.ctx),null);store.accountRowsPut('audit-owner',rows.map(r=>({tbl:r.table,rowId:r.id,updatedAt:r.updatedAt,deleted:r.deleted,body:cipher.seal(JSON.stringify(r.row))})));};await sync();
const selection={workspaceId:e.ctx.workspaceId,accountIds:[broker.id],baseCurrency:'USD'};let aiCalls=0;
const ai={id:'audit-fixture',generateStructured:async(req:any)=>{aiCalls++;return {output:req.outputSchema.parse({summary:'Datos insuficientes',positives:[],risks:[],technicalAssessment:null,fundamentalAssessment:null,valuationAssessment:null,catalysts:[],bullCase:null,baseCase:null,bearCase:null,thesisImpact:null,recommendation:'NO_RECOMMENDATION',recommendationReason:'Datos insuficientes',missingCriticalData:[],dataQualityState:'PARTIAL',evidenceRefs:['identity']}),usage:{provider:'audit-fixture',model:'fixture',inputTokens:100,outputTokens:50,cachedTokens:0,estimatedCostUsd:null,latencyMs:1}};}};
const off=new UnconfiguredAgentAIProvider(),config={market:null,ai,model:'fixture',dataOrigin:'LIVE_DATA' as const};
const handle=createRelay({store,secretKey:key,allowHttp:true,agentEnabled:true,research:config,chat:{domain:config,fast:off,reasoning:off,turnsPerDay:20,reasoningPerDay:5,retentionDays:90},now:()=>new Date(at)}),server=createServer((req,res)=>void handle(req,res));await new Promise<void>(r=>server.listen(0,'127.0.0.1',r));const origin=`http://127.0.0.1:${(server.address() as any).port}`;
const call=async(path:string,body:any)=>{const r=await fetch(origin+'/api/agent/v1/'+path,{method:'POST',headers:{authorization:`Device ${device}.${secret}`,'content-type':'application/json'},body:JSON.stringify(body)});return {status:r.status,body:await r.json() as any};};
try{
 const quotaBefore=usageOf(store.user('audit-owner'),store,new Date(at),'America/Mexico_City');const research=await call('research/analyze',{selection,assetId:asset.id});console.log('AI-001',JSON.stringify({quota:quotaBefore.quota,status:research.status,aiState:research.body.report?.aiState,providerCalls:aiCalls,usageAfter:store.aiUsage('audit-owner','2026-10'),adminTokens:store.aiTokens('2026-10')}));
 const direct=await call('monitoring/rules',{}),opened=await call('chat/open',{entry:{source:'ASSET',mode:'ASSET_RESEARCH',workspaceId:selection.workspaceId,assetId:asset.id,accountIds:selection.accountIds},selection});const prepared=await call('chat/prepare',{conversationId:opened.body.conversation.id,expectedVersion:opened.body.conversation.version,action:{type:'CREATE_ALERT',direction:'PRICE_ABOVE',threshold:120,currency:'USD',listing:'NASDAQ'}});const confirmed=await call('chat/confirm',{actionId:prepared.body.action?.id,previewHash:prepared.body.action?.previewHash,decision:'ACCEPTED'});console.log('AI-002',JSON.stringify({directMonitoring:direct.status,open:opened.status,prepare:prepared.status,confirm:confirmed.status,persistedRules:store.monitoring.rules('audit-owner',cipher).length}));
 const content=thesisContentSchema.parse({summary:'Audit thesis',strategy:'LONG_TERM',timeHorizon:{value:3,unit:'YEARS'},bullCase:'Growth',baseCase:'Stable',bearCase:'Decline',catalysts:[],risks:[],conditions:[{id:'two-periods',kind:'FUNDAMENTAL',description:'Revenue below threshold in two periods',critical:true,metric:'revenue',operator:'LT',threshold:200,currency:'USD',unit:'currency',period:null,listing:'NASDAQ',confirmations:2,source:'audit'}],targets:[],lifecycleStatus:'ACTIVE',lastAcceptedAssessment:null,nextReviewAt:null});
 const thesis=await e.services.investmentIntelligence.createThesis(e.ctx,{strategyId:strategy.id,entryPrice:null,initialPositionSizeMinor:null,currency:'USD',investmentReasons:[content.summary],bullCase:'Growth',baseCase:'Stable',bearCase:'Decline',risks:[],invalidationConditions:[],targetPrices:[],reviewEvents:[],notes:null,status:'THESIS_UNCHANGED'},content);const revision=(await e.services.investmentIntelligence.thesisHistory(e.ctx,thesis.id))[0]!;commitThesisRevision(store,'audit-owner',cipher,{selection,expectedHeadRevisionId:null,thesis,revision,reactivate:false});
 for(const [i,date,year] of [[0,'2026-10-17T12:00:00.000Z',2024],[1,at,2025]] as const){const report=await new SienaAgentOrchestrator(store,'audit-owner',cipher,{...config,ai:off},()=>new Date(date)).research(selection,asset.id,false);const period={endDate:`${year}-12-31`,publishedAt:`${year+1}-02-01T00:00:00.000Z`,fiscalYear:year,quarter:null,currency:'USD',revenue:'100',eps:'5',grossProfit:'50',operatingIncome:'30',netIncome:'20',operatingCashFlow:'25',capex:'-5',debt:'40',cash:'10',ebitda:'40',equity:'80',investedCapital:'100',nopat:'25'};report.sections.fundamentals=researchFundamentalSection({assetId:asset.id,assetType:'EQUITY',currency:'USD',asOf:date,periods:[period],valuation:null,earnings:[],guidance:null,peers:[],industry:null},{source:'audit-fixture-only',origin:'LIVE_DATA',state:'READY',effectiveAt:date,retrievedAt:date,reasons:['Test provenance only']});const run=researchRunSchema.parse({schemaVersion:2,kind:'ASSET_RESEARCH',id:report.id,userId:'audit-owner',selection,assetId:asset.id,operation:'stockAnalysis',state:'DEGRADED',promptVersion:'audit',provider:'unconfigured',model:null,budget:{inputTokenBudget:7000,contextBudget:5500,outputTokenBudget:1800},inputSnapshot:report,validatedOutput:report,inputTokens:0,outputTokens:0,cachedTokens:0,estimatedCostUsd:null,latencyMs:0,createdAt:date});store.insertAgentRun('audit-owner',run.id,date,cipher.seal(JSON.stringify(run)));}
 const review=await new ThesisOrchestrator(store,'audit-owner',cipher,{...config,ai:off},()=>new Date(at)).review({selection,thesisId:thesis.id,expectedHeadRevisionId:revision.id,useAI:false});console.log('AI-003',JSON.stringify({finding:review.deterministic.findings[0],selectedRevenueObservations:review.evidence.filter(x=>x.metric==='revenue').length}));
 const legacy=new ClaudeAi('fake-key-not-used','configured-model');let used:any;legacy.onUsage=u=>used=u;(legacy as any).client={beta:{messages:{parse:async()=>({model:'actual-fallback-model',usage:{input_tokens:100,output_tokens:20},stop_reason:'end_turn',parsed_output:{answer:'Test'}})}}};await legacy.ask({question:'test',context:{},history:[]});console.log('AI-004',JSON.stringify({actualResponseModel:'actual-fallback-model',telemetryModel:used.model}));
}finally{server.closeAllConnections();await new Promise<void>(r=>server.close(()=>r()));store.close();}
```

Salida relevante observada, omitiendo el ID aleatorio de evidencia:

```text
AI-001 {"quota":0,"status":200,"aiState":"READY","providerCalls":1,"usageAfter":0,"adminTokens":[]}
AI-002 {"directMonitoring":503,"open":200,"prepare":200,"confirm":200,"persistedRules":1}
AI-003 finding.status=UNAVAILABLE; selectedRevenueObservations=1
AI-004 {"actualResponseModel":"actual-fallback-model","telemetryModel":"configured-model"}
```

Las simulaciones se inyectan únicamente en este proceso temporal; no son un fallback de producción ni resultados financieros reales.
