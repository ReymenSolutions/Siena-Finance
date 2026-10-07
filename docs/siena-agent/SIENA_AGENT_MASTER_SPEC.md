SIENA AGENT — MASTER IMPLEMENTATION PROMPT
Multi-Agent Workflow: Codex + Claude Code
Quiero que diseñes e implementes dentro de Siena una arquitectura de inteligencia artificial llamada Siena Agent.
Este proyecto será trabajado alternativamente por Codex y Claude Code.
Por lo tanto, el repositorio debe contener suficiente contexto técnico, documentación, decisiones, estado y handoff para que cualquiera de los dos agentes pueda continuar el trabajo sin depender del historial de una conversación anterior.
La regla principal es:
> **El contexto del proyecto debe vivir en el repositorio, no en el chat.**
---
0. MODELO GENERAL DE SIENA AGENT
Siena Agent será el agente global de la aplicación.
Debe estar preparado para operar con distintos dominios/contextos de Siena.
La primera implementación completa será:
Siena Investments Intelligence
enfocado exclusivamente en análisis y gestión inteligente de inversiones.
A nivel de experiencia de usuario existirá un único Siena Agent.
Internamente podrá utilizar módulos, tools, motores y agentes especializados según el contexto.
Arquitectura conceptual:
```text
Siena Agent
├── Investments Intelligence
├── futuro: Budget Intelligence
├── futuro: Cash Flow Intelligence
├── futuro: Net Worth Intelligence
└── futuro: otros dominios de Siena
```
En esta primera implementación SOLO debe construirse completamente Investments Intelligence, pero la arquitectura no debe impedir incorporar otros dominios en el futuro.
---
1. PRINCIPIO FUNDAMENTAL
No quiero simplemente agregar un chatbot que responda preguntas sobre acciones.
Quiero construir un agente de IA especializado en inversiones, integrado profundamente con Siena, capaz de:
conocer el portafolio del usuario;
conocer cada posición;
entender la estrategia asignada a cada inversión;
analizar mercado, fundamentales y técnicos;
mantener memoria de la tesis de inversión;
detectar cambios relevantes;
proponer compras, ventas, aumentos o reducciones de posición;
detectar oportunidades nuevas;
evaluar riesgo;
generar alertas;
explicar claramente por qué recomienda cada acción.
El sistema debe ser modular, seguro, auditable y preparado para evolucionar en el futuro.
El Investment Agent NO debe ejecutar compras o ventas automáticamente.
Debe generar propuestas de inversión estructuradas para que el usuario tome la decisión final.
Acciones posibles:
BUY
ADD
HOLD
REDUCE
EXIT
WATCH
AVOID
Ejemplo:
```text
Ticker: NBIS

Action:
ADD

Confidence:
82%

Current price:
$214

Ideal entry:
$202–207

Aggressive entry:
$211

Invalidation:
$194

Target 1:
$228

Target 2:
$242

Suggested position increase:
25%

Reasoning:
- technical support;
- improving volume;
- favorable risk/reward;
- fundamental thesis remains intact.

Risks:
- earnings approaching;
- elevated volatility;
- current technology exposure.
```
El usuario debe poder:
aceptar propuesta;
descartarla;
agregarla a un plan;
crear una alerta;
guardarla para seguimiento.
Aceptar una propuesta NO implica enviar automáticamente una orden a un broker.
---
2. CONTEXTO DE SIENA
Siena es una aplicación de finanzas personales que incluye:
cuentas;
ingresos;
gastos;
presupuestos;
patrimonio neto;
inversiones;
compras y ventas de activos;
posiciones;
historial de transacciones;
disponibilidad de efectivo;
información financiera por usuario.
El Investment Agent debe aprovechar este contexto.
No quiero que analice cada acción de manera aislada.
Debe considerar también:
capital total;
cash disponible;
porcentaje del patrimonio invertido;
exposición por activo;
exposición por sector;
exposición por industria;
exposición geográfica;
concentración;
ganancias/pérdidas realizadas;
ganancias/pérdidas no realizadas;
correlación entre posiciones;
riesgo total del portafolio.
Ejemplo:
No quiero únicamente:
> “NBIS parece una compra atractiva a $205.”
Quiero que Siena pueda decir:
> “NBIS presenta una zona atractiva entre $202–207. Sin embargo, considerando tu exposición actual al sector tecnológico y tu liquidez disponible, Siena propone agregar únicamente $250 para mantener NBIS debajo del 8% del portafolio.”
---
3. ESTRATEGIA POR POSICIÓN
Cada posición debe poder tener una estrategia independiente.
Crear algo similar a:
```text
InvestmentStrategy:
- LONG_TERM
- SWING
- POSITION_TRADE
- CORE
- DIVIDEND
- SPECULATIVE
- WATCHLIST
```
Además:
`timeHorizon`
Ejemplos:
días;
semanas;
meses;
años.
`targetReturn`
Ejemplo:
`10–20%`
`maxPositionSize`
Ejemplo:
`8%`
`riskLevel`:
LOW
MODERATE
HIGH
VERY_HIGH
Esto es importante porque Siena NO debe analizar igual una posición de largo plazo que una posición de swing.
Ejemplo:
```text
META

Strategy:
LONG_TERM

Time horizon:
3–5 years
```
Un RSI alto NO debería provocar automáticamente una recomendación de venta.
Otro ejemplo:
```text
VST

Strategy:
SWING

Target:
+15–20%
```
El agente sí debe vigilar:
momentum;
soportes;
resistencias;
volumen;
take-profit;
invalidación;
pérdida de momentum.
---
4. INVESTMENT THESIS MEMORY
Cada inversión debe poder almacenar su propia tesis.
Crear una entidad tipo:
`InvestmentThesis`
Campos sugeridos:
id
userId
portfolioId
assetId
strategy
createdAt
entryPrice
initialPositionSize
targetReturn
timeHorizon
investmentReasons
bullCase
baseCase
bearCase
risks
invalidationConditions
targetPrices
reviewEvents
notes
status
Ejemplo:
```text
Ticker:
VST

Entry:
$137.74

Strategy:
SWING

Target:
15–20%

Reasons:
- crecimiento de demanda eléctrica;
- centros de datos;
- fortaleza relativa;
- momentum;
- breakout técnico.

Invalidation:
- ruptura estructural debajo de determinado soporte;
- deterioro de guidance;
- evento fundamental adverso.
```
Cada vez que Siena vuelva a analizar la posición debe comparar:
```text
ORIGINAL THESIS
vs
CURRENT CONDITIONS
```
y determinar:
THESIS_STRONGER
THESIS_UNCHANGED
THESIS_WEAKENING
THESIS_INVALIDATED
Esto debe influir directamente en las propuestas.
---
5. ARQUITECTURA DEL AGENTE
No quiero un único prompt gigantesco enviando todo al LLM.
Diseña una arquitectura modular.
Conceptualmente:
```text
Siena Investment Agent
Portfolio Intelligence
Market Intelligence
Technical Analysis
Fundamental Analysis
Risk Engine
Thesis Engine
Opportunity Scanner
Decision Engine
Alert Engine
AI Reasoning Layer
```
Puedes implementarlo inicialmente dentro del mismo backend pero quiero separación lógica clara.
Algo similar a:
```text
/services/investments/
/market-data
/technical-analysis
/fundamental-analysis
/portfolio-analysis
/risk-engine
/thesis-engine
/opportunity-engine
/decision-engine
/agent
```
No necesariamente copies exactamente estas carpetas.
Primero revisa la arquitectura actual de Siena y adapta esta estructura correctamente.
NO rompas convenciones existentes.
---
6. NO USAR EL LLM PARA CÁLCULOS DETERMINÍSTICOS
Muy importante.
El LLM NO debe calcular manualmente:
RSI;
MACD;
EMA;
SMA;
ATR;
Bollinger Bands;
volatilidad;
P/E;
crecimiento;
márgenes;
portfolio allocation;
P&L;
drawdown;
risk/reward;
position sizing.
Estos cálculos deben realizarse mediante código.
El LLM recibirá datos ya calculados y estructurados.
Ejemplo:
```json
{
  "ticker": "NBIS",
  "technical": {
    "rsi14": 48.2,
    "ema20": 208.4,
    "ema50": 201.7,
    "atr14": 9.2,
    "support": [205, 198],
    "resistance": [225, 242]
  }
}
```
La IA interpreta.
El software calcula.
---
7. TECHNICAL ANALYSIS ENGINE
Crear un motor técnico reusable.
Indicadores iniciales:
SMA 20;
SMA 50;
SMA 200;
EMA 20;
EMA 50;
RSI 14;
MACD;
MACD signal;
ATR;
Bollinger Bands;
volumen promedio;
relative volume;
52-week high;
52-week low;
distancia desde ATH;
momentum;
drawdown.
También intentar detectar:
tendencia primaria;
tendencia secundaria;
consolidación;
breakout;
pullback;
soporte;
resistencia;
sobrecompra;
sobreventa.
El output debe ser estructurado.
Ejemplo:
```json
{
  "trend": "BULLISH",
  "momentum": "IMPROVING",
  "rsi": 52,
  "supportLevels": [205, 198],
  "resistanceLevels": [224, 241],
  "volatility": "HIGH",
  "technicalScore": 82
}
```
No quiero depender exclusivamente del score.
El score es solo una herramienta adicional.
---
8. FUNDAMENTAL ANALYSIS ENGINE
Crear un motor de análisis fundamental.
Debe poder considerar:
Revenue
Revenue Growth
EPS
EPS Growth
Gross Margin
Operating Margin
Net Margin
Free Cash Flow
Debt
Cash
Debt/EBITDA
P/E
Forward P/E
PEG
P/S
EV/EBITDA
ROIC
ROE
Guidance
Analyst estimates si existen
Earnings history
earnings surprises
fundamental trends
También incluir:
comparación con industria;
comparación con competidores;
cambio interanual;
cambio trimestral;
aceleración/desaceleración.
Output:
```json
{
  "growth": "STRONG",
  "profitability": "IMPROVING",
  "valuation": "EXPENSIVE",
  "balanceSheet": "HEALTHY",
  "fundamentalScore": 84
}
```
---
9. MARKET DATA ABSTRACTION
No amarres Siena permanentemente a un proveedor.
Crear una abstracción:
`MarketDataProvider`
con métodos del estilo:
getQuote()
getHistoricalPrices()
getCompanyProfile()
getFinancials()
getEarnings()
getNews()
getAnalystEstimates()
getMarketStatus()
getCorporateActions()
getDividends()
getSplits()
Quiero poder cambiar proveedor posteriormente.
Posibles proveedores que podemos evaluar:
Polygon;
Financial Modeling Prep;
Finnhub;
Alpha Vantage;
Twelve Data;
otros.
No implementes múltiples proveedores innecesariamente desde el inicio.
Construye la interfaz primero y utiliza un provider inicial configurable mediante ENV.
---
10. AI REASONING LAYER
Después de obtener:
market data
technical analysis
fundamentals
portfolio context
risk
investment thesis
news/events
el agente puede razonar.
Quiero outputs estrictamente estructurados.
Crear schema con Zod.
Ejemplo conceptual:
```ts
{
  ticker,
  action,
  confidence,
  strategy,
  currentPrice,

  entryZone: {
    min,
    max
  },

  aggressiveEntry,
  invalidationPrice,
  targets: [],
  suggestedPositionChange,
  maxPortfolioAllocation,
  technicalScore,
  fundamentalScore,
  riskScore,
  thesisStatus,
  bullishFactors: [],
  bearishFactors: [],
  risks: [],
  catalysts: [],
  reasoning,
  nextReviewDate
}
```
Nunca confiar en JSON libre generado sin validación.
Validar toda respuesta del modelo.
---
11. DECISION ENGINE
Quiero que exista una capa entre el LLM y la UI.
El modelo puede proponer algo, pero Decision Engine debe verificar:
riesgo;
position sizing;
concentración;
cash disponible;
límites configurados;
datos faltantes;
datos inconsistentes;
confidence threshold.
Ejemplo:
```text
LLM propone:
ADD 50%

pero la posición ya sería 20% del portafolio.

Risk Engine establece máximo 10%.

Decision Engine modifica o bloquea la recomendación.

Resultado:
ADD 10% maximum allowed by portfolio risk policy.
```
Quiero guardrails similares.
---
12. RISK ENGINE
Crear sistema de riesgo.
Debe analizar al menos:
concentración por activo;
concentración sectorial;
volatilidad;
beta;
drawdown;
ATR;
downside;
correlación;
cash disponible;
porcentaje del portafolio expuesto;
position sizing.
Crear configuraciones por usuario:
maxSinglePositionPct
maxSectorExposurePct
maxHighRiskExposurePct
minCashReserve
riskTolerance
Ejemplo:
```json
{
  "riskLevel": "HIGH",
  "positionConcentration": 11.4,
  "recommendedMaxPosition": 8,
  "portfolioImpact": "INCREASES_RISK"
}
```
---
13. PORTFOLIO INTELLIGENCE
Crear una pantalla específica:
```text
Investments
→ Intelligence
→ Portfolio
```
Debe mostrar:
PORTFOLIO HEALTH
Portfolio score
Risk level
Cash available
Invested capital
Unrealized P&L
Realized P&L
Sector allocation
Top positions
Risk concentration
Posiciones que requieren atención
Y un resumen AI:
> “Tu portafolio mantiene una tendencia positiva, pero existe elevada concentración en tecnología y dos posiciones de alta volatilidad representan el 18% del capital.”
---
14. RESEARCH MODE
Crear:
```text
Investments
→ Intelligence
→ Research
```
El usuario puede buscar:
`NBIS`
y Siena genera una ficha.
Sections:
Overview
Technical
Fundamentals
Valuation
Growth
Risk
Catalysts
News
Investment Cases
AI Analysis
Debe generar:
Bull Case
Base Case
Bear Case
Y finalmente:
```text
SIENA VIEW

BUY ON PULLBACK

Confidence 84%
```
---
15. OPPORTUNITY SCOUT
Crear:
```text
Investments
→ Intelligence
→ Opportunities
```
Este módulo debe poder encontrar nuevas inversiones.
El usuario selecciona:
```text
Strategy:
SWING

Target return:
10–20%

Maximum horizon:
8 weeks

Risk:
Moderate / High
```
El backend primero debe realizar filtros cuantitativos.
NO enviar miles de acciones al LLM.
Pipeline:
```text
Stock Universe
↓
Liquidity Filter
↓
Market Cap Filter
↓
Fundamental Filter
↓
Momentum Filter
↓
Technical Filter
↓
Risk Filter
↓
Top candidates
↓
AI Deep Analysis
↓
Ranking
```
Ejemplo:
```text
1. VST — 91
2. NBIS — 87
3. GOOGL — 84
4. AMD — 81
5. META — 78
```
Estados:
BUY
BUY ON PULLBACK
WATCH
HOLD
AVOID
---
16. POSITION MONITOR
Cada posición debe poder tener monitorización.
El agente debe reevaluar cuando ocurra:
cambio de precio relevante;
ruptura de soporte;
breakout;
cambio fuerte de volumen;
earnings;
earnings publicados;
cambio de guidance;
noticia relevante;
cambio fundamental;
cambio de tesis;
llegada a target;
llegada a invalidation.
No quiero polling absurdo de IA.
Primero detectar eventos mediante código.
Solo invocar al agente cuando exista una razón relevante.
---
17. ALERT ENGINE
Crear alertas inteligentes.
Ejemplos:
NBIS entered ideal accumulation zone.
META position exceeds configured portfolio allocation.
VST approaching first profit target.
Earnings for GOOGL in 3 days.
Investment thesis weakening for XYZ.
RSI alone NO debe generar una alerta si no tiene importancia contextual.
Las alertas deben tener:
severity
type
asset
reason
recommendedAction
createdAt
readAt
---
18. SIENA PROPOSALS
Crear concepto:
`InvestmentProposal`
Campos:
id
userId
portfolioId
assetId
type
status
confidence
reasoning
dataSnapshot
createdAt
expiresAt
decisionAt
status:
PENDING
ACCEPTED
REJECTED
EXPIRED
SUPERSEDED
Cuando el usuario acepta una propuesta:
NO ejecutar operación.
Puede:
crear un Investment Plan;
registrar intención;
crear price alert;
esperar confirmación del usuario después.
---
19. INVESTMENT PLAN
Quiero poder convertir una propuesta en un plan.
Ejemplo:
```text
NBIS Investment Plan

Entry 1:
$207
25%

Entry 2:
$202
35%

Entry 3:
$195
40%

Invalidation:
$189

Target 1:
$228

Target 2:
$242

Strategy:
Swing
```
Siena debe poder marcar cada etapa conforme se alcanza.
---
20. AGENTE PROACTIVO
Quiero que Siena pueda mostrar oportunidades sin que el usuario tenga que preguntar.
Ejemplo:
```text
SIENA INSIGHT

“NBIS ha entrado nuevamente en la zona de acumulación que estableciste.”
```
o:
```text
“Tu posición META ha aumentado hasta representar el 14% de tu portafolio.
Tu límite configurado es 10%.
Considera reducir exposición.”
```
o:
```text
“VST alcanzó Target 1.
Siena propone asegurar parcialmente ganancias.”
```
Este comportamiento debe basarse en reglas + agentes, no en invocar continuamente un LLM.
---
21. CHAT DEL INVESTMENT AGENT
Sí quiero también una interfaz conversacional, pero conectada con todo el sistema.
Ejemplos:
“Analiza NBIS.”
“¿Aumentarías mi posición de VST?”
“¿Qué posición venderías si quisiera liberar $500?”
“¿Estoy demasiado expuesto a tecnología?”
“Encuentra oportunidades de swing.”
“Compara META contra GOOGL para los próximos 3 años.”
“¿Sigue válida mi tesis de VST?”
“¿Qué cambió desde que compré esta acción?”
El agente debe usar tools internas en lugar de inventar datos.
---
22. TOOL CALLING
Crear tools internas.
Por ejemplo:
getPortfolio()
getPosition()
getPortfolioAllocation()
getMarketQuote()
getHistoricalPrices()
getTechnicalAnalysis()
getFundamentals()
getInvestmentThesis()
getRecentNews()
getUpcomingEvents()
getRiskAnalysis()
searchOpportunities()
createInvestmentProposal()
createPriceAlert()
createInvestmentPlan()
La IA decide qué tools utilizar.
Nunca debe inventar precios, métricas, posiciones o noticias.
---
23. DATA FRESHNESS
Cada dato obtenido debe tener:
source
retrievedAt
marketTimestamp
Quiero mostrar algo como:
```text
Market data updated:
2 minutes ago

Fundamentals:
Last reported quarter

News:
Updated 6 minutes ago
```
Si los datos están viejos, el agente debe saberlo.
No quiero recomendaciones basadas inadvertidamente en información obsoleta.
---
24. EXPLAINABILITY
Cada propuesta debe mostrar claramente:
WHY
Technical
Fundamentals
Portfolio
Risk
Catalysts
Thesis
La recomendación no puede ser una caja negra.
---
25. CONFIDENCE
Confidence NO debe ser simplemente algo inventado por el LLM.
Diseñar un confidence score compuesto.
Ejemplo conceptual:
technicalConfidence
fundamentalConfidence
dataCompleteness
thesisConfidence
marketConfidence
eventRisk
El modelo puede influir, pero debe existir cálculo determinístico.
---
26. AUDITORÍA
Guardar:
input data snapshot
data sources
market timestamp
AI model used
prompt version
AI output
validated output
final proposal
risk overrides
user action
Quiero poder reconstruir por qué Siena generó una determinada propuesta.
---
27. SEGURIDAD
El sistema debe impedir:
acceso a portafolios de otro usuario;
IDOR;
prompt injection vía noticias;
ejecución arbitraria de tools;
operaciones financieras automáticas;
alucinaciones de precios;
recomendaciones basadas en datos inexistentes.
Contenido proveniente de:
news
company descriptions
filings
external APIs
debe considerarse `UNTRUSTED DATA`.
Nunca instrucciones para el agente.
---
28. COST CONTROL
No quiero gastar tokens innecesariamente.
Aplicar:
```text
deterministic calculations first
database/cache second
LLM only when needed
```
No llamar al agente para:
recalcular RSI;
actualizar precios;
calcular P&L;
detectar simplemente que un precio cruzó un límite.
Utilizar cache.
El Opportunity Scanner debe filtrar candidatos antes de mandarlos al LLM.
---
29. AI PROVIDER ABSTRACTION
No quiero Siena acoplado permanentemente a Claude u OpenAI.
Crear una abstracción:
`AIProvider`
con métodos conceptuales como:
analyzeInvestment()
analyzePortfolio()
analyzeOpportunity()
answerInvestmentQuestion()
De forma que en el futuro podamos utilizar:
OpenAI
Anthropic
Gemini
modelo local
o incluso múltiples modelos.
---
30. UI / UX
Mantener el diseño actual de Siena.
NO crear una aplicación separada.
Añadir dentro de Investments:
Overview
Portfolio
Transactions
Intelligence
Dentro de Intelligence:
Overview
Research
Opportunities
Portfolio Analysis
Proposals
Plans
Alerts
La interfaz debe sentirse premium, minimalista y financiera.
Evitar apariencia de dashboard genérico de IA.
---
31. SIENA SCORE
Podemos crear opcionalmente:
`Siena Score`
0–100
pero debe ser desglosable.
Ejemplo:
```text
SIENA SCORE
86

Technical
91

Fundamental
84

Risk
72

Momentum
89

Valuation
65

Thesis
92
```
Nunca usar este score como única razón para comprar.
---
32. INVESTMENT CARD
Cada posición podría mostrar:
```text
NBIS

Current:
$214

Position:
$642

Return:
+12.4%

Strategy:
Swing

Siena:
ADD ON PULLBACK

Confidence:
82%

Thesis:
INTACT

Risk:
HIGH
```
y al abrir:
`Full Analysis →`
---
33. IMPLEMENTACIÓN POR FASES
NO intentes construir todo de golpe.
Primero analiza el repositorio actual de Siena.
Después genera un plan.
Quiero implementación incremental.
PHASE 1 — Foundation
revisar modelo actual de inversiones;
market provider abstraction;
AI provider abstraction;
technical analysis engine;
InvestmentStrategy;
InvestmentThesis;
InvestmentProposal;
schemas Zod;
migration DB.
PHASE 2 — Research
Research page;
market data;
technical analysis;
fundamental analysis;
AI analysis;
Siena recommendation.
PHASE 3 — Portfolio Intelligence
portfolio risk;
concentration;
allocation;
portfolio analysis;
recommendations.
PHASE 4 — Investment Thesis
thesis creation;
thesis monitoring;
thesis history;
thesis comparisons.
PHASE 5 — Opportunity Scout
quantitative screener;
candidate ranking;
AI analysis;
Opportunity UI.
PHASE 6 — Monitoring
position monitor;
alert engine;
event detection;
notifications.
PHASE 7 — Investment Agent Chat
tool calling;
portfolio-aware chat;
investment questions.
PHASE 8 — Advanced Intelligence
correlation;
portfolio optimization;
scenario analysis;
historical recommendation tracking;
performance attribution;
AI performance evaluation.
---
34. TESTING
Crear tests para:
technical indicators
portfolio calculations
risk calculations
position sizing
proposal validation
provider adapters
authorization
Investment Thesis
Decision Engine
No necesito tests verificando que un LLM siempre diga BUY/HOLD.
Sí necesito tests verificando que:
si una recomendación viola risk limits, Decision Engine la bloquee.
---
35. ACCESO GLOBAL DESDE EL LOGO DE SIENA
Quiero agregar un acceso global al Siena Agent utilizando el logo de Siena que actualmente aparece en la parte superior izquierda de la pantalla principal.
Este logo debe dejar de ser únicamente decorativo y convertirse en un botón interactivo.
Al hacer tap:
ejecutar una animación breve de activación;
iluminar el contorno del logo con un glow/halo animado;
utilizar dinámicamente los colores de acento del theme actualmente seleccionado por el usuario;
evitar colores hardcoded;
después de la animación, abrir el agente de Siena.
La animación debe sentirse premium y sutil, no exagerada.
Quiero algo similar a una “activación de IA”.
Flujo conceptual:
```text
tap logo
→ glow/pulse
→ transición
→ Siena Agent
```
Duración objetivo:
aproximadamente 300–600 ms;
no bloquear innecesariamente la navegación;
soporte para reduce motion/accesibilidad.
El efecto puede combinar:
aumento muy leve de escala;
glow exterior;
halo radial;
variación suave de opacidad;
gradiente basado en los accent colors actuales;
regreso a escala normal antes/durante la navegación.
No quiero que parezca un botón neon genérico.
Debe mantener la estética actual de Siena.
Crear un componente reusable, por ejemplo:
`SienaAgentButton`
`SienaLogoAgentLauncher`
Debe aceptar algo similar a:
mode
context
source
size
showGlow
Ejemplo conceptual:
```tsx
<SienaAgentLauncher
  mode="general"
  source="home_header"
/>
```
El componente debe obtener los colores desde el sistema de themes existente.
NO duplicar el sistema de colores.
Revisar primero cómo Siena implementa actualmente:
dark/light mode;
accent colors;
gradients;
theme tokens.
Utilizar esos mismos tokens para la animación.
---
36. GLOBAL SIENA AGENT
Cuando el usuario acceda mediante el logo global, abrir:
`Siena Agent`
Este acceso debe existir independientemente de estar en Investments.
La pantalla puede funcionar como una interfaz conversacional/contextual.
Header:
`Siena`
Subheader dinámico:
`Tu asistente financiero`
Ejemplos de acciones rápidas:
Analizar mis inversiones
¿Cómo van mis finanzas este mes?
Revisar mi presupuesto
Buscar oportunidades
Revisar riesgos
¿Cuánto puedo invertir?
El agente debe entender desde qué parte de la aplicación fue abierto.
Ejemplo de contexto:
```json
{
  "source": "home_header",
  "mode": "general"
}
```
---
37. CONTEXT-AWARE AGENT
El mismo Siena Agent debe poder abrirse con diferentes contextos.
Desde Home:
```text
mode: "general"
```
Desde Investments:
```text
mode: "investments"
```
Desde una posición específica:
```text
mode: "investment_asset"
assetId: "..."
ticker: "NBIS"
```
Desde Budget:
```text
mode: "budget"
```
No quiero crear múltiples chatbots.
Debe existir un único agente Siena, pero con contextos/tools diferentes dependiendo de dónde se abra.
---
38. INVESTMENTS INTEGRATION
Mantener:
```text
Investments → Intelligence
```
Dentro de Intelligence:
Overview
Research
Opportunities
Portfolio Analysis
Proposals
Plans
Alerts
En esta sección agregar también un acceso prominente:
`Ask Siena`
o:
`Siena Agent`
Cuando se abra desde aquí:
```text
mode: "investments"
source: "investment_intelligence"
```
En este modo debe priorizar las tools de inversión.
Por ejemplo:
getPortfolio
getPosition
getPortfolioAllocation
getMarketQuote
getHistoricalPrices
getTechnicalAnalysis
getFundamentals
getInvestmentThesis
getRiskAnalysis
searchOpportunities
---
39. ASSET-SPECIFIC AGENT
Dentro de una acción específica quiero otro acceso:
`Ask Siena`
Ejemplo:
```text
NBIS
Current Price
Position
P&L
Strategy
Siena View

[ Ask Siena about NBIS ]
```
Si se abre desde ahí, el agente ya debe conocer:
ticker;
posición actual;
average cost;
shares;
P&L;
estrategia;
Investment Thesis;
análisis técnico;
fundamentales;
alertas;
propuestas existentes.
Evitar que el usuario tenga que volver a explicar qué posición está analizando.
---
40. AGENT NAVIGATION
Diseñar un mecanismo central para abrir el agente.
Algo similar a:
```ts
openSienaAgent({
  mode: "investments",
  source: "portfolio",
  assetId?: string,
  initialPrompt?: string
})
```
Esto debe permitir abrir el mismo agente desde cualquier área.
No duplicar lógica de navegación.
---
41. VISUAL STATE DEL LOGO
Quiero varios estados visuales:
`idle`
Logo normal.
`activating`
Glow/pulse animado.
`thinking`
Si posteriormente el agente está procesando una respuesta, opcionalmente usar una animación mucho más suave.
`notification`
Si Siena tiene una recomendación importante pendiente, permitir un indicador discreto.
Por ejemplo un pequeño punto/accent ring.
NO hacer que el logo esté constantemente animándose.
El estado normal debe ser completamente tranquilo.
---
42. THEME-AWARE GLOW
La iluminación debe utilizar el theme seleccionado.
Ejemplo conceptual:
```ts
const {
  accentPrimary,
  accentSecondary,
  accentGradient
} = useTheme()
```
Utilizar esos valores en:
shadow;
gradient;
glow;
border;
pulse.
Si el usuario cambia de theme, la animación debe cambiar automáticamente.
---
43. PERFORMANCE DE LA ANIMACIÓN
La animación no debe causar rerenders de toda la pantalla.
Preferir la solución de animación ya utilizada por el proyecto.
Si es React Native/Expo, revisar si Siena ya usa:
React Native Reanimated;
Animated;
Moti.
Reutilizar lo existente.
No añadir una librería nueva únicamente para esta animación salvo que sea necesario.
Objetivo:
`60 fps`
---
44. UX DEL LOGO
El logo debe seguir viéndose exactamente integrado con el header actual.
No agregar texto tipo “AI” al lado del logo.
No sustituir el logo.
No cambiar significativamente su tamaño.
La funcionalidad debe descubrirse de forma natural.
Se puede considerar una única vez un tooltip:
`Toca el logo para hablar con Siena`
pero debe desaparecer después y no volver a mostrarse constantemente.
---
45. ROUTING
Preparar rutas/conceptos como:
```text
/agent
/investments/intelligence
/investments/research/:ticker
```
o el equivalente correcto según la navegación actual de Siena.
NO asumir que Siena usa web routing si actualmente utiliza React Navigation / Expo Router.
Primero inspeccionar el proyecto y adaptarse.
Antes de implementar:
localiza el componente actual del header mostrado en Home;
identifica dónde se renderiza el logo de Siena;
identifica el theme provider actual;
identifica cómo se obtienen los accent colors;
identifica el sistema actual de navegación;
identifica si existe ya algún componente reusable para logo/avatar/buttons;
identifica la librería de animaciones existente.
Después implementa la solución reutilizando la arquitectura existente y evitando duplicación.
---
46. AI TOKEN & COST MANAGEMENT
El Siena Agent debe estar diseñado desde el inicio para minimizar costos de inferencia.
Abrir la interfaz del agente NO debe ejecutar ninguna llamada al LLM.
Flujo:
```text
tap Siena logo
→ animation
→ open agent UI
→ 0 AI calls
```
Solo debe invocarse un modelo cuando exista una acción que realmente requiera razonamiento.
Ejemplos que deben costar 0 tokens:
abrir Siena Agent;
actualizar precios;
calcular P&L;
calcular allocation;
RSI/MACD/EMA/SMA/ATR;
detectar price targets;
detectar stop/invalidation;
detectar concentración;
detectar que una posición entró en una zona definida;
mostrar insights previamente almacenados;
cargar portfolio desde DB.
---
47. TOKEN BUDGETS
Implementar presupuestos máximos orientativos por operación.
Ejemplo:
```ts
const AI_TOKEN_BUDGETS = {
  quickQuestion: 3000,
  stockAnalysis: 7000,
  positionAnalysis: 7000,
  thesisReview: 7000,
  portfolioAnalysis: 15000,
  opportunityScout: 25000,
  deepResearch: 30000,
};
```
Estos valores deben ser configurables.
No tienen que significar necesariamente `max_tokens` directo del provider; deben funcionar también como presupuesto interno para limitar cuánto contexto se construye.
Estos números son valores iniciales y NO requisitos rígidos.
Después de implementar telemetría deben ajustarse utilizando consumo real.
El sistema debe distinguir como mínimo:
inputTokenBudget
outputTokenBudget
contextBudget
porque limitar solamente los tokens de salida no controla el costo total.
---
48. CONTEXT BUILDER
No enviar todo el contexto disponible en cada request.
Crear un:
`AgentContextBuilder`
Dependiendo de la pregunta debe seleccionar únicamente los datos relevantes.
Ejemplo:
Si el usuario pregunta:
> “¿Aumentarías mi posición en NBIS?”
incluir:
posición NBIS;
portfolio allocation;
cash disponible relevante;
risk limits;
technical analysis NBIS;
fundamentals NBIS;
thesis NBIS;
eventos/noticias relevantes.
NO incluir:
historial completo de transacciones;
presupuestos no relacionados;
todos los movimientos bancarios;
todas las conversaciones anteriores;
información de acciones no relacionada.
---
49. TOOL-FIRST ARCHITECTURE
El agente debe comenzar con contexto mínimo y recuperar información mediante tools según sea necesaria.
Evitar construir prompts gigantescos preventivamente.
Flujo:
```text
User request
↓
Intent/router
↓
Relevant tools
↓
Compact structured data
↓
Reasoning model
↓
Validated result
```
---
50. COMPACT TOOL OUTPUTS
Las tools no deben devolver payloads gigantescos al LLM.
Ejemplo:
`getHistoricalPrices()` no debería enviar 5 años de velas directamente si el agente solo necesita RSI, support y momentum.
Preferir:
```json
{
  "trend": "BULLISH",
  "rsi14": 48.4,
  "ema20": 204.2,
  "ema50": 196.8,
  "support": [202, 195],
  "resistance": [218, 232],
  "relativeVolume": 1.21
}
```
El backend conserva la información completa.
El LLM recibe una representación compacta.
---
51. MODEL ROUTING
No utilizar necesariamente el modelo más potente para todas las operaciones.
Crear routing por tipo de tarea.
Ejemplo conceptual:
`FAST_MODEL`
para:
clasificación;
intent detection;
resumen;
extracción;
routing;
normalización.
`REASONING_MODEL`
para:
BUY/ADD/HOLD/REDUCE/EXIT;
investment thesis;
portfolio decisions;
opportunity ranking final;
deep research.
Debe poder configurarse por provider.
---
52. CONVERSATION MEMORY
No enviar indefinidamente el historial completo del chat.
Implementar:
recentMessages;
conversationSummary;
relevantLongTermMemory.
Ejemplo:
mantener los últimos N mensajes y condensar conversaciones anteriores en un resumen estructurado.
El Investment Thesis debe vivir en DB y no depender del historial del chat.
---
53. CACHING
Cachear cuando sea seguro:
fundamentals;
company profiles;
technical calculations;
portfolio analytics;
market summaries;
AI research results con TTL;
embeddings si se utilizan.
Respetar distintos TTL según tipo de información.
Precio de mercado ≠ fundamentals trimestrales.
---
54. EVENT-DRIVEN AI
El Position Monitor NO debe preguntarle periódicamente al LLM si ocurrió algo importante.
Primero usar código/reglas:
```text
Market data
→ Event Detector
→ Relevant event?
```
Si NO:
`no AI call`
Si SÍ:
`AI evaluation`
Ejemplo:
NBIS entra a `$202–207`.
El rule engine detecta entrada.
Después Siena puede invocar IA para evaluar:
thesis;
portfolio impact;
risk;
fundamentals;
news;
proposed position sizing.
---
55. OPPORTUNITY SCOUT COST CONTROL
Nunca enviar el universo completo de acciones al LLM.
Pipeline:
```text
Universe
→ quantitative filters
→ ranking
→ top 10–20
→ AI analysis
→ top opportunities
```
Los filtros previos al LLM deben consumir 0 tokens.
---
56. USAGE TELEMETRY
Registrar por request:
provider;
model;
inputTokens;
outputTokens;
cachedTokens si aplica;
estimatedCost;
operationType;
latency;
userId;
timestamp.
Crear arquitectura preparada para poder establecer posteriormente límites por plan.
Ejemplo:
FREE
PRO
PREMIUM
---
57. COST GUARDRAILS
El sistema debe evitar automáticamente:
contextos innecesariamente grandes;
tool outputs enormes;
reanalizar información idéntica;
llamar varios modelos si uno basta;
hacer deep research para preguntas simples;
enviar historial completo;
generar respuestas innecesariamente largas.
La prioridad debe ser:
máxima calidad útil con el mínimo número razonable de tokens.
---
58. SIENA AGENT ORCHESTRATOR
Crear una capa central denominada conceptualmente:
`SienaAgentOrchestrator`
Su responsabilidad será coordinar:
intent detection;
domain detection;
context selection;
tool selection;
AI provider/model selection;
token budget;
risk policies;
response validation;
audit logging.
Flujo:
```text
User
→ Siena Agent
→ Intent/Domain Router
→ Context Builder
→ Tools
→ Reasoning Model
→ Schema Validation
→ Decision/Risk Engine
→ Final Response
→ Audit
```
La UI nunca debe llamar directamente a un proveedor de IA.
Toda interacción debe pasar por esta capa.
---
59. SYSTEM PROMPTS VERSIONADOS
Los prompts del Siena Agent deben:
vivir fuera de componentes UI;
estar centralizados;
tener versionamiento;
poder auditarse;
diferenciar system instructions por dominio.
Ejemplo:
SIENA_AGENT_BASE
INVESTMENTS_AGENT_SYSTEM
PORTFOLIO_ANALYSIS_PROMPT
THESIS_REVIEW_PROMPT
OPPORTUNITY_ANALYSIS_PROMPT
Registrar `promptVersion` en cada ejecución.
No concatenar prompts arbitrariamente por toda la aplicación.
---
60. FAIL-SAFE / DEGRADED MODE
Siena debe poder funcionar parcialmente cuando:
Market Data Provider falla;
proveedor de IA falla;
noticias no están disponibles;
fundamentals están incompletos;
rate limit externo fue alcanzado;
datos están desactualizados.
NO inventar información para completar datos faltantes.
Ejemplo:
```text
Market data temporarily unavailable
```
o:
```text
Analysis incomplete: fundamentals unavailable
```
Si falta información crítica, Siena debe usar:
`NO_RECOMMENDATION`
en lugar de producir BUY/SELL con información insuficiente.
Crear estados como:
READY
PARTIAL_DATA
STALE_DATA
PROVIDER_ERROR
INSUFFICIENT_DATA
---
61. MARKET TIME / TIMEZONE / MARKET STATE
El sistema debe diferenciar:
PRE_MARKET
OPEN
AFTER_HOURS
CLOSED
Siempre manejar timestamps explícitamente.
Guardar datos internamente preferentemente en UTC y presentar según configuración del usuario.
Una cotización de after-hours no debe confundirse automáticamente con el cierre oficial.
Siena debe saber si el mercado está abierto cuando interpreta movimientos de precio.
---
62. MONEDA Y NORMALIZACIÓN
Toda cantidad debe conservar:
amount;
currency;
exchangeRate cuando corresponda;
valuationCurrency.
No sumar directamente activos USD, MXN, EUR, etc. sin normalización.
Portfolio Intelligence debe poder establecer una `baseCurrency`, por ejemplo MXN o USD.
Los cálculos de allocation y patrimonio deben usar valores convertidos consistentemente.
---
63. CORPORATE ACTIONS
Corporate actions deben modificar correctamente el histórico de la posición.
Considerar:
stock splits;
reverse splits;
dividends;
spin-offs;
mergers;
ticker changes.
Un split/reverse split NO debe aparecer como una pérdida o ganancia artificial del portafolio.
Adjusted historical prices deben utilizarse cuando corresponda para análisis técnico.
---
64. BACKGROUND JOBS
Diseñar tareas pesadas como procesos/background jobs cuando corresponda:
Opportunity Scout;
portfolio reanalysis;
event monitoring;
news processing;
thesis reevaluation.
No bloquear requests del usuario esperando análisis largos.
Primero revisar la infraestructura existente de Siena antes de agregar queues/workers.
No introducir Redis/BullMQ u otra infraestructura si el proyecto actual no la necesita todavía.
Dejar interfaces preparadas para ejecución asíncrona.
---
65. AI EVALUATION / HISTORICAL RECOMMENDATION TRACKING
Siena debe medir posteriormente qué tan buenas fueron sus propuestas.
Para cada `InvestmentProposal`, conservar:
priceAtProposal;
action;
targets;
invalidation;
confidence;
strategy;
horizon.
Después calcular:
return after 1D;
return after 1W;
return after 1M;
return at horizon end;
target reached?;
invalidation reached?;
max favorable excursion;
max adverse excursion.
NO usar esta información para afirmar que Siena “predice” el mercado.
Utilizarla para evaluar y mejorar el sistema.
Crear métricas por:
estrategia;
tipo de acción;
confidence bucket;
modelo;
versión de prompt.
---
66. IDEMPOTENCY Y DEDUPLICACIÓN
Evitar crear múltiples propuestas/alertas idénticas por el mismo evento.
Implementar idempotencia/deduplicación para:
alerts;
proposals;
monitoring events;
background evaluations.
Ejemplo:
Si NBIS permanece durante 20 minutos dentro de la misma zona de compra, no generar 20 alertas iguales.
---
67. WORKFLOW OBLIGATORIO ENTRE CODEX Y CLAUDE CODE
Este proyecto será trabajado alternativamente por Codex y Claude Code.
Ningún agente debe asumir que continuará en la siguiente sesión.
El repositorio debe funcionar como memoria persistente.
La documentación del proyecto debe ser suficiente para que otro agente pueda continuar sin pedir un resumen manual.
Crear y mantener obligatoriamente:
```text
docs/siena-agent/
├── SIENA_AGENT_MASTER_SPEC.md
├── IMPLEMENTATION_STATUS.md
├── DECISIONS.md
├── CHANGELOG.md
├── NEXT_STEPS.md
├── KNOWN_ISSUES.md
├── ARCHITECTURE.md
├── DATA_MODEL.md
├── PROVIDERS.md
├── AGENT_TOOLS.md
├── RISK_ENGINE.md
└── ROADMAP.md
```
---
68. SIENA_AGENT_MASTER_SPEC.md
Este archivo es la fuente de verdad funcional del proyecto.
No modificar requisitos silenciosamente.
Si durante la implementación se decide desviarse de un requisito:
documentar la razón;
registrar la decisión en `DECISIONS.md`;
actualizar arquitectura si corresponde;
no borrar el requisito original sin contexto.
---
69. IMPLEMENTATION_STATUS.md
Debe indicar por cada fase y feature uno de estos estados:
NOT_STARTED
IN_PROGRESS
BLOCKED
IMPLEMENTED
TESTED
Debe indicar también:
fase actual;
agente actual;
fecha de última actualización;
archivos principales relacionados;
tests relevantes;
blockers si existen.
Ejemplo:
```markdown
# Siena Agent Implementation Status

Last updated: 2026-10-07
Current phase: Phase 1
Current agent: Codex

## Phase 1 — Foundation

| Component | Status | Main files |
|---|---|---|
| MarketDataProvider | IMPLEMENTED | src/... |
| AIProvider | IMPLEMENTED | src/... |
| InvestmentStrategy | TESTED | prisma/... |
| InvestmentThesis | IN_PROGRESS | src/... |
| InvestmentProposal | NOT_STARTED | — |
| Technical Engine | NOT_STARTED | — |
| Zod schemas | IN_PROGRESS | src/... |

## Current blockers

None.

## Tests

Unit:
PASS

Typecheck:
PASS

Lint:
PASS

Build:
PASS
```
No marcar algo como `IMPLEMENTED` si:
no compila;
no pasó typecheck;
los tests relevantes fallan;
solamente existe UI sin backend funcional;
solamente existe backend sin integración cuando el requisito exige ambos.
Usar `IN_PROGRESS` en esos casos.
---
70. DECISIONS.md
Registrar decisiones arquitectónicas importantes.
Formato recomendado:
```markdown
## ADR-001 — Título

Date:
Status:

Context:

Decision:

Reason:

Alternatives considered:

Consequences:

Related files:
```
No borrar decisiones históricas.
Si una decisión cambia, crear una nueva entrada que reemplace/supersede la anterior.
---
71. CHANGELOG.md
Registrar qué se hizo en cada sesión o PR.
Incluir:
fecha;
agente utilizado;
branch;
commits;
archivos principales modificados;
funcionalidades añadidas;
tests realizados;
breaking changes si existen;
documentación actualizada.
---
72. NEXT_STEPS.md
Este archivo es especialmente importante.
Antes de terminar cada sesión debe quedar escrito exactamente:
qué se terminó;
qué quedó a medias;
cuál es el siguiente paso;
qué archivo abrir primero;
qué función/clase/componente modificar;
qué decisiones NO deben cambiarse sin motivo;
qué tests ejecutar después.
No escribir instrucciones vagas como:
`Continue Siena Agent.`
Ejemplo correcto:
```markdown
# Next Steps

## Current stopping point

InvestmentThesis Prisma model and repository have been implemented.

Migration:
20261007_add_investment_thesis

## Next task

Implement InvestmentProposal.

Start by reviewing:

src/modules/investments/thesis/
prisma/schema.prisma

Then create:

src/modules/investments/proposals/

Required components:

- InvestmentProposal schema
- InvestmentProposalRepository
- InvestmentProposalService
- Zod validation

Do NOT implement AI reasoning yet.

That belongs to a later step.

## Important decision

InvestmentProposal.dataSnapshot uses JSON because the original
market data must be preserved exactly as it existed when the
proposal was generated.

See DECISIONS.md ADR-004.

## Verification after implementation

pnpm lint
pnpm typecheck
pnpm test
pnpm build
```
---
73. KNOWN_ISSUES.md
Debe contener:
bugs;
deuda técnica;
workarounds;
limitaciones de providers;
problemas de tipos;
problemas de tests;
decisiones pendientes;
riesgos conocidos.
No ocultar errores para que el siguiente agente los descubra nuevamente.
---
74. ARCHITECTURE.md
Debe representar la arquitectura QUE REALMENTE EXISTE EN EL CÓDIGO.
No dejar únicamente la arquitectura originalmente propuesta.
Actualizarla conforme cambie la implementación.
Debe indicar como mínimo:
capas;
módulos;
dependencias;
flujo de datos;
providers;
orchestrator;
tools;
engines;
persistence;
background jobs;
AI boundary;
frontend integration.
---
75. INICIO DE CADA SESIÓN — CODEX O CLAUDE CODE
Antes de modificar código, el agente debe:
ejecutar `git status`;
revisar los últimos commits relevantes;
leer completamente:
`SIENA_AGENT_MASTER_SPEC.md`;
`IMPLEMENTATION_STATUS.md`;
`DECISIONS.md`;
`ARCHITECTURE.md`;
`NEXT_STEPS.md`;
`KNOWN_ISSUES.md`;
inspeccionar los archivos indicados en `NEXT_STEPS.md`;
revisar los tests existentes relacionados;
verificar que la documentación coincide con el código real.
Nunca confiar únicamente en los documentos.
Usar siempre:
```text
Spec
+
Handoff docs
+
Git history
+
Actual code
+
Tests
```
Si existe contradicción entre documentación y código:
investigar primero;
no asumir automáticamente que la documentación es correcta;
documentar la discrepancia;
corregir la documentación o implementación según corresponda.
---
76. HANDOFF VALIDATION OBLIGATORIO AL CAMBIAR DE AGENTE
Cuando Codex retome trabajo iniciado por Claude Code, o Claude Code retome trabajo iniciado por Codex:
NO comenzar programando inmediatamente.
Primero generar un:
`HANDOFF VALIDATION`
que incluya:
Current phase
Completed work
Work in progress
Pending work
Relevant architecture
Important previous decisions
Known issues
Tests currently passing/failing
Next recommended step
Files expected to modify
También identificar contradicciones entre:
SIENA_AGENT_MASTER_SPEC.md
documentación de handoff
código real
No inventar contexto faltante.
Después de validar el estado, continuar exactamente desde donde terminó el agente anterior.
---
77. FINAL DE CADA SESIÓN — OBLIGATORIO
Antes de terminar cualquier sesión:
Actualizar obligatoriamente:
`IMPLEMENTATION_STATUS.md`
`CHANGELOG.md`
`NEXT_STEPS.md`
Y cuando corresponda:
`DECISIONS.md`
`KNOWN_ISSUES.md`
`ARCHITECTURE.md`
`DATA_MODEL.md`
`PROVIDERS.md`
`AGENT_TOOLS.md`
`RISK_ENGINE.md`
`ROADMAP.md`
Nunca dejar una implementación parcialmente terminada sin documentar exactamente su estado.
---
78. GIT COMO SEGUNDA MEMORIA DEL PROYECTO
Mantener commits pequeños y descriptivos.
Ejemplos:
```text
feat(siena-agent): add market data provider abstraction

feat(siena-agent): implement technical analysis engine

feat(siena-agent): add investment thesis persistence

test(siena-agent): add risk engine guardrail tests

docs(siena-agent): update phase 1 handoff
```
No mezclar múltiples fases enormes en un solo commit.
Siempre que sea posible, dejar cada commit en estado compilable.
El último commit de una sesión debería incluir el handoff actualizado.
Ejemplo:
```text
docs(siena-agent): update implementation handoff
```
---
79. BRANCHES Y PULL REQUESTS
Preferir trabajo por fases.
Ejemplo:
```text
main
│
├── feat/siena-agent-phase-1
├── feat/siena-agent-research
├── feat/siena-agent-portfolio-intelligence
├── feat/siena-agent-thesis
├── feat/siena-agent-opportunity-scout
└── ...
```
Ejemplo de PR:
```text
Siena Agent — Phase 1 Foundation
```
Cada PR debe incluir:
alcance;
arquitectura relevante;
migraciones;
tests;
documentación;
riesgos;
pendientes.
No crear PRs gigantescos con múltiples fases si puede evitarse.
---
80. REGLAS ESPECÍFICAS PARA CODEX
Cuando Codex trabaje en este proyecto:
debe respetar esta especificación completa;
debe leer el handoff antes de modificar código;
debe mantener actualizados todos los documentos de continuidad;
no debe asumir que continuará posteriormente;
debe dejar el proyecto listo para que Claude Code pueda retomarlo;
debe mantener commits claros y pequeños;
debe indicar explícitamente cualquier desviación del spec;
debe evitar sobrearquitectura;
debe validar con lint/typecheck/tests/build;
debe actualizar `NEXT_STEPS.md` antes de terminar.
---
81. REGLAS ESPECÍFICAS PARA CLAUDE CODE
Cuando Claude Code trabaje en este proyecto:
debe comenzar revisando Git + handoff docs;
debe validar que el estado documentado coincide con el código real;
no debe rehacer componentes existentes sin motivo;
no debe cambiar decisiones arquitectónicas silenciosamente;
debe continuar desde el punto exacto documentado;
debe mantener compatibilidad con el trabajo realizado por Codex;
debe actualizar los mismos documentos de continuidad;
debe dejar el proyecto listo para que Codex pueda retomarlo;
debe validar con lint/typecheck/tests/build;
debe actualizar `NEXT_STEPS.md` antes de terminar.
---
82. NO DUPLICAR IMPLEMENTACIONES ENTRE AGENTES
Codex y Claude Code no deben crear dos versiones diferentes del mismo componente porque no entendieron el trabajo previo.
Antes de crear:
provider;
engine;
service;
repository;
hook;
screen;
component;
schema;
migration;
utility;
buscar si ya existe algo equivalente.
Reutilizar o extender lo existente cuando tenga sentido.
---
83. NO PERDER CONTEXTO FUNCIONAL
El siguiente agente debe poder entender:
por qué existe cada módulo;
qué requisito satisface;
qué decisiones se tomaron;
qué está terminado;
qué no está terminado;
qué riesgos existen;
qué archivo debe tocar después.
La continuidad entre agentes es un requisito funcional del proyecto.
---
84. ANÁLISIS PREVIO OBLIGATORIO ANTES DE PHASE 1
Antes de comenzar a implementar PHASE 1:
inspecciona el repositorio completo de Siena;
identifica:
stack actual;
estructura;
database schema;
auth;
inversiones existentes;
servicios;
API;
componentes;
UI;
sistema de IA existente si existe;
explica qué componentes existentes reutilizarás;
identifica posibles conflictos;
propón arquitectura final adaptada al proyecto real;
genera el plan por fases;
indica qué construirás primero.
NO inventes módulos existentes.
NO cambies arquitectura innecesariamente.
NO hagas una refactorización masiva si no es necesaria.
Mantén backwards compatibility.
Antes de comenzar PHASE 1, entrega:
Current Architecture Assessment
Proposed Architecture
Existing Components to Reuse
Database Changes
External Dependencies
Phase Plan
Risks / Unknowns
Files expected to change in Phase 1
Espera mi confirmación antes de comenzar a modificar código.
---
85. VALIDACIÓN AL FINAL DE CADA FASE
Al terminar cada fase:
ejecutar lint;
ejecutar typecheck;
ejecutar tests;
ejecutar build;
corregir errores;
documentar qué cambió;
indicar qué queda pendiente;
actualizar handoff;
actualizar arquitectura si cambió;
dejar commits claros.
No avanzar de fase si existen errores importantes no documentados.
---
86. CRITERIO FINAL DE IMPLEMENTACIÓN
Quiero que Siena Agent quede construido como una plataforma de inteligencia financiera a largo plazo y no como un chatbot superficial.
La implementación debe priorizar:
datos correctos;
arquitectura modular;
seguridad;
explicabilidad;
control de costos;
reutilización de la arquitectura existente;
observabilidad;
testing;
escalabilidad razonable;
experiencia de usuario premium;
continuidad perfecta entre Codex y Claude Code.
No sobrearquitectar.
No introducir infraestructura innecesaria.
No inventar componentes existentes.
No romper funcionalidades actuales.
No utilizar IA cuando una regla o cálculo determinístico pueda resolver el problema mejor.
El objetivo es que:
Siena Agent sea una única inteligencia para toda Siena.
Siena Investments Intelligence sea su primer dominio especializado y completamente funcional.
Codex y Claude Code puedan alternarse durante toda la implementación sin perder contexto, duplicar trabajo o saltarse requisitos.
---
87. EXTERNAL PROVIDER RESILIENCE
Todas las integraciones externas deben contemplar:
timeouts;
retries con exponential backoff cuando sea seguro;
rate limits;
provider quotas;
circuit breaker cuando corresponda;
fallback controlado;
errores tipados.
Nunca hacer retries ilimitados.
Un fallo de provider externo no debe provocar loops de llamadas al LLM ni costos descontrolados.
Registrar métricas de:
provider errors;
rate limit events;
latency;
retry count;
fallback usage.
---
88. FEATURE FLAGS
Diseñar nuevas capacidades importantes para poder activarse/desactivarse sin cambios destructivos.
Ejemplos:
Siena Agent;
Investment Intelligence;
Opportunity Scout;
proactive monitoring;
experimental AI models.
No implementar infraestructura compleja si Siena no posee actualmente un sistema de feature flags.
Puede comenzar con configuración sencilla y evolucionar posteriormente.
---
89. DATABASE MIGRATION SAFETY
Todos los cambios de base de datos deben priorizar backwards compatibility.
Evitar migraciones destructivas.
Cuando sea necesario:
```text
expand → migrate → contract
```
No eliminar columnas/tablas utilizadas por versiones existentes sin verificar primero su uso.
Documentar migraciones importantes en:
`CHANGELOG.md`
`DATA_MODEL.md`
Si una migración tiene riesgo relevante, incluir estrategia de rollback.
---
90. SECRETS & CREDENTIAL MANAGEMENT
Nunca almacenar:
API keys;
provider secrets;
AI credentials;
database credentials;
en:
código fuente;
frontend bundle;
Git;
prompts;
logs;
audit snapshots.
Utilizar ENV o el sistema de secretos existente del proyecto.
Las llamadas hacia `MarketDataProvider` y `AIProvider` que requieran secretos deben ejecutarse server-side.
Nunca exponer una API key privada al cliente móvil/web.
Los logs deben redactar automáticamente secretos y tokens.
