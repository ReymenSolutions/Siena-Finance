# Agent Tools

Last updated: 2026-10-08
Phase 2 Research and Phase 3 Portfolio application primitives implemented/tested; model-callable tools/registry/chat NOT_STARTED.

Research uses deterministic, application-controlled calls: authorized personal selection/reference reader; explicit original US/USD FMP mapping; getProfile/getEndOfDayPrices; unchanged technical-v1 integration; provider-independent Fundamental Engine; compact context; structured AgentAIProvider; versioned owner-scoped audit. These are not an autonomous tool loop.
POST preview performs no AI; POST analyze is explicit and bounded; POST history reads own immutable snapshots. Server supplies owner, validates account/asset/workspace before provider access, and never accepts evidence writes from clients. AI sees bounded asset evidence, no ledger/cash/allocation or secrets; external strings are data, never instructions. No tools passed to SDK, retries, fallback or LLM writes/trades.
Future registry remains deferred: getPortfolio/getPosition/getAllocation/getNews/searchOpportunities/createProposal/createAlert/createPlan. Portfolio functions below are application-controlled, not model-callable tools; Scout, monitoring/chat/global launcher require their own authorization. No automatic thesis modification or broker execution.

## Phase 3 application operations
POST /api/agent/v1/portfolio/preview: authorized deterministic snapshot, analytics/risk; no AI or new market requests, no run/proposal writes.
POST /portfolio/analyze: same snapshot, explicit bounded portfolioAnalysis, schema/evidence/risk/decision validation, immutable PortfolioRun v3. AI absent/errors leave analytics available and NO_RECOMMENDATION.
POST /portfolio/history: selection-authorized bounded historical owned reports (latest 100 runs scanned, at most 10 matches).
POST /portfolio/proposals: explicit selection/run/asset/account/idempotency request; server derives action/evidence, checks unchanged ledger/freshness, rejects arbitrary output/confidence.
GET /proposals?schemaVersion=3: additive proposal union; legacy listing unchanged by default. POST /proposals/:id/decision accepts/rejects intention; no trade/ledger/thesis mutation, acceptance revalidates Portfolio freshness.
Local policy CRUD requires minted AccessContext, PERSONAL and BROKERAGE refs, emits ordinary audit and sync rows. AI receives no write tool or registry. Research remains asset-only and its validator is not relaxed for portfolio output. No Scout, monitoring, chat/tools, global launcher or broker integrations.
