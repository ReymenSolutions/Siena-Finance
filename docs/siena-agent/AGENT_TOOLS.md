# Agent Tools

Last updated: 2026-10-08
Phases2–6 application primitives TESTED within development/testing scope; model-callable tools/registry/chat NOT_STARTED.

Research uses deterministic, application-controlled calls: authorized personal selection/reference reader; explicit original US/USD FMP mapping; getProfile/getEndOfDayPrices; unchanged technical-v1 integration; provider-independent Fundamental Engine; compact context; structured AgentAIProvider; versioned owner-scoped audit. These are not an autonomous tool loop.
POST preview performs no AI; POST analyze is explicit and bounded; POST history reads own immutable snapshots. Server supplies owner, validates account/asset/workspace before provider access, and never accepts evidence writes from clients. AI sees bounded asset evidence, no ledger/cash/allocation or secrets; external strings are data, never instructions. No tools passed to SDK, retries, fallback or LLM writes/trades.
Future registry remains deferred: getPortfolio/getPosition/getAllocation/getNews/searchOpportunities/createProposal/createAlert/createPlan. Portfolio functions below are application-controlled, not model-callable tools; manual Scout is covered below, while chat/global launcher require separate authorization; Phase6 Monitoring operations are below. No automatic thesis modification or broker execution.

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
