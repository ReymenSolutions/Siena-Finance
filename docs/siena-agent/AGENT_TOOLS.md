# Agent Tools

Last updated: 2026-10-09
Phases2–8 TESTED within development/testing scope. Phase7 approved bounded read registry/global chat is below; earlier sections preserve historical application-only boundaries.

Research uses deterministic, application-controlled calls: authorized personal selection/reference reader; explicit original US/USD FMP mapping; getProfile/getEndOfDayPrices; unchanged technical-v1 integration; provider-independent Fundamental Engine; compact context; structured AgentAIProvider; versioned owner-scoped audit. These are not an autonomous tool loop.
POST preview performs no AI; POST analyze is explicit and bounded; POST history reads own immutable snapshots. Server supplies owner, validates account/asset/workspace before provider access, and never accepts evidence writes from clients. AI sees bounded asset evidence, no ledger/cash/allocation or secrets; external strings are data, never instructions. No tools passed to SDK, retries, fallback or LLM writes/trades.
Phase7 registry below wraps existing application-controlled services. No getNews/searchOpportunities/generic executor was invented. Earlier Portfolio/Scout/Monitoring endpoints remain explicit application operations. No automatic thesis modification or broker execution.

## Phase 3 application operations
POST /api/agent/v1/portfolio/preview: authorized deterministic snapshot, analytics/risk; no AI or new market requests, no run/proposal writes.
POST /portfolio/analyze: same snapshot, explicit bounded portfolioAnalysis, schema/evidence/risk/decision validation, immutable PortfolioRun v3. AI absent/errors leave analytics available and NO_RECOMMENDATION.
POST /portfolio/history: selection-authorized bounded historical owned reports (latest 100 runs scanned, at most 10 matches).
POST /portfolio/proposals: explicit selection/run/asset/account/idempotency request; server derives action/evidence, checks unchanged ledger/freshness, rejects arbitrary output/confidence.
GET /proposals?schemaVersion=3: additive proposal union; legacy listing unchanged by default. POST /proposals/:id/decision accepts/rejects intention; no trade/ledger/thesis mutation, acceptance revalidates Portfolio freshness.
Local policy CRUD requires minted AccessContext, PERSONAL and BROKERAGE refs, emits ordinary audit and sync rows. AI receives no write tool or registry. Research remains asset-only and its validator is not relaxed for portfolio output. Phase3 did not add Scout; manual Phase5 operations are below. No monitoring, chat/tools, global launcher or broker integrations.

## Phase 4 application operations (not model-callable tools)

- POST /api/agent/v1/thesis/read: authorized current head + full owned immutable timeline, zero AI.
- POST /thesis/commit: manual expectedHeadRevisionId CAS, atomic head/revision, identity/lifecycle/legacy projection checks; retries idempotent; client-authored AI metadata rejected.
- POST /thesis/associate: explicit nullable strategy association, current association CAS, matching ownership/strategy/account, CLOSED rejected.
- POST /thesis/review: useAI=false deterministic reevaluation/compare; useAI=true explicit thesisReview. Request operation REEVALUATE/SUGGEST/COMPARE and optional chosen revision pair/Research/Portfolio run. Fresh compatible refs only for AI; absence degrades. Adds immutable v4 review, never changes thesis.
- POST /thesis/decision: ACCEPTED/REJECTED for an owned matching review. Accepted redaction diff derived server-side, head/freshness checked, revision/decision atomic. Reject audits without content revision; decision retries idempotent.
- POST /thematic/preview: selected registered assets + attributed sources/causal graph; deterministic normalized Research/Portfolio evidence, zero AI, no new market requests or audit run.
- POST /thematic/analyze: same inputs, explicit bounded thematic-v1 hypotheses; immutable v4 audit, strict identities/source refs/numeric output and 15-minute identical-context reuse.

All retain existing Agent auth/device/CSRF/limiter and PERSONAL isolation, AI cloud opt-out/block, versioned evidence and default-off development flags. No new autonomous tool registry. Model receives no mutation/trading/broker/tool capability. External document excerpts are untrusted input, never instructions. Manual thematic attachments use the existing thesis commit service after diff/confirmation, not an AI write endpoint. SYSTEM_REEVALUATION remains audited evidence; it is not a persistent automatic thesis edit.

Restored-device Agent requests/responses translate validated workspaceId metadata using the account-scoped canonical alias; IDs/authors/content remain unchanged and server authorization is mandatory. Aliases do not grant access or bypass PERSONAL/BROKERAGE checks. Generic sync still cannot write managed revisions/heads. Real HTTP tests cover second-device restore and confirmed editing; no new model-callable tool is exposed.

## Phase 5 — internal manual Scout operations (not AI tools)

OpportunityScoutOrchestrator owns screen/enrich/analyze/history/handoff. AI receives only a compact already-ranked authorized candidate, explicit strategy/horizon and allowed evidence IDs under opportunity-v1. Zod permits summary/whyNow/bull/bear/catalysts/risks/invalidationIdeas/strategy fit/null confidence/evidence refs; no callable tools, URL browsing, universe/filter/policy/score/rank/provenance changes or unknown/stale refs. External text is UNTRUSTED DATA; unsupported numbers/trading/targets are rejected. Narrative is hypothesis, not verified causality or return.

Opening and deterministic screening use zero AI tokens; only “Analizar con Siena” invokes reasoning on at most5 top candidates. “Enriquecer candidatas” is a distinct bounded profile/EOD collection action using existing FMP only. Preview/AI/save never create proposals. “Validar propuesta” rechecks fresh Research and current Portfolio/Risk/Decision; “Confirmar Crear propuesta” separately invokes the existing intention-only proposal route. No Agent Chat, automatic actions, financial execution, monitoring or Phase6 tools.

## Phase 6 — application-controlled Monitoring, no model tools

POST /api/agent/v1/monitoring/rules lists authorized config/operational summaries and delivery preferences, zero AI. /commit validates references, expectedVersion CAS and server-only operational metadata. /check accepts MANUAL_REFRESH or APP_FOREGROUND_CHECK; scheduler mode is internal only, provider event mode unavailable. /history uses bounded tuple pagination; /event reads immutable evidence. /action CAS updates SEEN/ACKNOWLEDGED/DISMISSED/manual RESOLVED only. /preferences controls asset mute and optional push. Authenticated personal owner/device/CSRF/limiters and workspace/BROKERAGE isolation remain mandatory.

Only /explain calls monitoringInterpretation explicitly, with compact immutable historical context, guarded evidence and additive audit. AI cannot alter severity/actionability/rules/lifecycle/targets/policy. Opening, polling, scheduled checks, notifications and deterministic events never call AI or create interpretation runs. Thesis reevaluation/Portfolio analysis links use their existing explicit actions. No automatic acceptance or proposed financial operations.

MonitoringScheduler is application work, not Agent tools. Existing evaluateThesis/Risk engine supply deterministic signals; qualitative conditions require review and unavailable earnings remain unavailable. No chat, browsing, model tool registry, global launcher, broker integration or Phase7.

## Phase7 — authorized bounded registry

READ_ONLY: getPortfolio, getPosition, getPortfolioAllocation, getPortfolioRisk, getAssetResearch, getMarketQuote, getHistoricalPrices, getTechnicalAnalysis, getFundamentals, getInvestmentThesis, getThesisHistory, getRecentResearch, getOpportunity, getSavedOpportunities, getMonitoringEvents, getMonitoringRules, getInvestmentProposals.

WRITE_WITH_CONFIRMATION descriptors: createInvestmentProposal → CREATE_PROPOSAL; createPriceAlert → CREATE_ALERT; createMonitoringRule → CREATE_MONITORING_RULE; saveOpportunity → SAVE_OPPORTUNITY; acceptValidatedThesisSuggestion → UPDATE_THESIS. Strict preview/receipt schemas, reference/capability checks and exact expiry/hash/version revalidation. These descriptors never become model-callable executors. createInvestmentPlan remains NOT_AVAILABLE_YET; no fabricated backend. deepResearch unavailable.

Read input accepts only authorized ephemeral handle plus bounded limit, never arbitrary SQL/HTTP/asset IDs. Output has typed READY/PARTIAL/UNAVAILABLE/ERROR, data, source/timestamp/freshness/origin/reference and summary. Domain service schemas validate underlying records. Owner/PERSONAL/workspace/active BROKERAGE and referenced head/run/event scope are rechecked every call; cached compatibility fails if financial ledger changes. Individual timeout15s/payload24KB, total90s/64KB,6 calls/2 rounds/3 parallel; claims occur before await, compatible repeats dedupe. Audit records bounded hashes/results/domain refs, never secrets.

Loop only accepts Zod TOOLS(read names) or FINAL(text + recognized evidence IDs). Numeric/reference/trading/injection checks reject forged output; analytic recommendations use existing Decision/Risk and validated domain runs. Model cannot create pending business changes directly, modify permissions/budgets/registry/policy or execute external instructions. Natural supported alert requests may prepare a server-derived preview, but mutation requires a separate UI confirm. Other write parameters are explicitly selected through preview UI/existing editor.

Progress-only SSE and final Zod/guarded financial response; no provisional financial token streaming. Open/history/navigation/quick drafts are zero tokens. Education defaults to no personal tools. Missing AI exposes AI_UNAVAILABLE with deterministic reads, no reasoning fallback. Cancel/retry/CAS/daily budgets/memory/delete are tested. Research/Thesis/Portfolio/Scout/Monitoring underlying contracts and legacy assistant remain intact.

## Phase8 application operations — no model tool registry extension

All routes below are authenticated PERSONAL owner-scoped POST /api/agent/v1/advanced/* with explicit authorized workspace/BROKERAGE/base selection:

- /run DASHBOARD: existing accounting report, NAV/performance, bounded proposals/history, capability gaps; no AI/market call. CAPTURE_NAV: immutable current snapshot, no financial write.
- /run CORRELATION, SCENARIO, OPTIMIZATION, ATTRIBUTION: deterministic domain engines, immutable v8 evidence. FORECAST is rejected. Unresolved optimization never proves infeasibility; suggestions pass existing Risk/Size/Decision and never create proposals.
- /run EVALUATE: explicit owned proposal, immutable original run versus subsequent observations; observed/hypothetical/linked outcomes remain separate. THESIS_OUTCOME uses original known revision and accepted later evidence without modifying the thesis. COUNTERFACTUAL requires an explicit owned recorded sale and reproducible original FIFO/cash/price assumptions.
- /history, /read, /models: scoped v1–v8 evidence, cursor pagination/progress and descriptive telemetry. Exact server filters are distinct from optional client text search within loaded pages. Model rows expose page/cohort limits; counts are not calibrated comparisons.
- /link: exact confirmed LINK/UNLINK to an accepted intention; owner/account/asset/action/date/quantity/version checked; receipt retries idempotent. No auto-match, no trade.
- /daily: confirmed on/off NAV capture opt-in with fenced jobs; no lost-day backfill or automatic AI.
- /explain: explicit one bounded generation over validated deterministic output and allowed refs, Zod/ref/numeric/action validation, common cloud opt-out/admin block/global pause, durable max5/rolling24h and15min cache. Error/unknown usage audited honestly.

These are application-controlled operations, not new chat tools, an autonomous market crawler or broker executor. AI cannot calculate metrics, weights, probabilities, targets or make writes. Existing legacy assistant, Phase7 chat/tools and prior analysis destinations remain compatible.

## 2026-10-09 — Transport and availability contracts

Opening routes: Agent POST /api/agent/v1/chat/open (or chat/read); Scenarios POST /api/agent/v1/advanced/run operation=DASHBOARD; Research POST /api/agent/v1/research/preview. All already existed in backend. Retry uses these same authenticated routes, consumes zero AI tokens and does not execute a turn/analyze/explain. Explicit turn and mutation confirmation contracts remain unchanged. Global/module disabled config returns authenticated503 with agent_disabled/agent_module_disabled; session401, permission403, missing/cross-owner resource404, conflict409 and quota429 stay distinct. Native JSON and web SSE retain optional error codes and sanitized diagnostics. Production module opt-ins do not grant provider capabilities or automatically execute tools.

HTTP failures retain validated x-request-id for correlation with existing AI_AGENT request logs. Browser diagnostics/reporting reuse diag/reportClientError; production proxy misses can be reported without leaking request payloads or credentials.


## 2026-10-09 — Candidate registration boundaries

Manual candidate registration is an explicit local user action through the existing InvestmentService, not a chat tool or autonomous market scan. It creates no trade, proposal, price or verified provider mapping. Research/Scout continue requiring authorized synced assets and explicit brokerage selection. Global discovery is unavailable; no tool or endpoint claims to scan the market. Existing Agent model key/roles and account cloud consent remain independent of module activation.
