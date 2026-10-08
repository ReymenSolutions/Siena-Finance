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
