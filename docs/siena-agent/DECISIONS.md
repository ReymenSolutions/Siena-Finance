# Siena Agent Decisions

## ADR-001 — Portfolio identity without a Portfolio table

Date: 2026-10-07
Status: ACCEPTED (user)
Context: Existing positions are derived by accountId + assetId; summaries group by currency.
Decision: v1 portfolio identity is workspace + an explicit nonempty selection of BROKERAGE accounts. No persistent Portfolio entity or fake portfolioId.
Reason: Preserve the ledger and avoid redundant identity.
Alternatives considered: New Portfolio table; implicit selection of every broker.
Consequences: Validate each selected account in the authorized workspace; normalize currency explicitly. Position strategy remains account + asset.
Related files: packages/domain/src/investments/engine.ts, investments/intelligence/service.ts, ledger/repositories.ts.

## ADR-002 — Personal workspaces only

Date: 2026-10-07
Status: ACCEPTED (user)
Context: Shared workspaces use E2E envelopes; personal data uses account sync.
Decision: v1 Investments Intelligence is only enabled in PERSONAL workspaces. Shared/E2E workspaces are out of scope. Enforce on services and server, not only UI.
Reason: Do not weaken shared-workspace encryption or infer permissions from client claims.
Alternatives considered: Sending shared snapshots to server.
Consequences: A shared principal must fail before providers or persistence are invoked.
Related files: access/authorize.ts, identity/model.ts, apps/relay/src/app.ts.

## ADR-003 — Separate Siena Agent AI contract

Date: 2026-10-07
Status: ACCEPTED (user)
Decision: Preserve existing quick-entry AIProvider, AiEngine, ClaudeAi and assistant. Add a separately named AgentAIProvider with versioned contracts. No legacy prompt behavior changes.
Reason: Current assistant intentionally does not recommend specific securities.
Alternatives considered: Widening legacy ask / replacing quick-entry.
Consequences: New reasoning operations need their own budgets, authorization, validation and auditing; no automatic trading.
Related files: quick-entry/ai-provider.ts, apps/relay/src/ai.ts.

## ADR-004 — Provider selection remains open

Date: 2026-10-07
Status: ACCEPTED (user requirement); provider choice PENDING
Decision: Compare 2–3 concrete options before selecting or implementing a real OHLCV adapter. See PROVIDERS.md. Keep quote/FX adapters intact.
Reason: Coverage, corporate-action adjustments, fundamentals, quotas and commercial license determine suitability.
Consequences: Continue provider-independent contracts, deterministic calculations and persistence; do not claim live market readiness from fixtures.

## ADR-005 — Editable records versus server evidence

Date: 2026-10-07
Status: ACCEPTED FOR FOUNDATION (approved assessment)
Decision: Strategies/theses use local scoped repositories and account sync. Generated proposals and AgentRun evidence are server-owned, accessible only through authenticated operations; never accepted as editable generic sync rows.
Reason: A client must not forge provider/model evidence. Personal rows are selected by authenticated account, not client userId. Local user/workspace IDs are not relay account IDs.
Consequences: No recommendation generation or tool writes until authorized context and decision/risk pipeline exist. Phase 1 can persist validated evidence through an internal repository; no public generation endpoint.

## ADR-006 — Additive capability negotiation and disabled Agent routes

Date: 2026-10-07
Status: IMPLEMENTED (Foundation implementation choice)
Decision: New editable sync tables require investment-intelligence-v1 capability; legacy pulls exclude them while advancing their original cursor. Upgraded clients recover with one full pull. Client uploads to an older relay fail without losing local rows/watermark. Upgrade relay first.
Reason: Existing older clients cannot decode unknown tables. New server-owned evidence is never an editable table.
Consequences: Existing quote/FX/assistant flows remain intact. Agent list/decision routes default off via SIENA_AGENT_ENABLED; flag is not permission to expose recommendation generation. No automatic trades.
Related files: apps/mobile/src/features/account-sync.ts, apps/relay/src/app.ts, packages/domain/src/sync/account-rows.ts.

## ADR-007 — US, Mexico and SIC scope; stable asset identity

Date: 2026-10-07
Status: ACCEPTED (user); Foundation identity TESTED; live market coverage PENDING
Decision: v1 covers US equities/ETFs (NYSE, Nasdaq, NYSE American), Mexican equities (BMV, BIVA), locally listed ETFs where available, and holdings operated through SIC. SIC is a holding/trading mechanism, not an independent original exchange.
Separate original listing market/ticker, holding venue, local symbol if applicable, quote currency, underlying/base asset currency, portfolio base currency and stable identifiers (internal assetId, ISIN when available). Provider mappings must identify provider + instrument/listing + symbol; ticker alone is never global identity.
Example: Apple underlying AAPL / NASDAQ / USD; holding venue SIC; portfolio MXN. Local quote currency/symbol require explicit evidence; portfolio MXN does not imply a local MXN quote or execution. Never substitute converted US prices for observed local execution prices without labeling the conversion/source.
Consequences: Existing assets already have stable internal id, exchange and isin, but uniqueness/lookup currently use workspace + symbol. This cannot distinguish original/local representations or ticker collisions. Plan a compatible additive identity/mapping design before real provider integration; preserve old IDs, FIFO, transaction currencies, backup and sync. Do not infer mappings, ISIN, historical listing or venue from ticker alone. Existing ambiguous rows remain unresolved until supported by evidence/user confirmation.
Provider requirements: US historical OHLCV (prefer adjusted; current technical engine requires adjusted), fundamentals, earnings, corporate actions and news; pre-market/after-hours and analyst estimates when available. Verify Mexican/local ETF coverage per endpoint, exchange and license, separately from US coverage. Budget answered by ADR-008; FMP Basic evaluation selected by ADR-010, commercial selection remains open.

## ADR-008 — Market data budget and composition

Date: 2026-10-07
Status: ACCEPTED (user); provider selection PENDING
Decision: target ≤100 USD/month, initial hard ceiling ≤150 USD/month aggregated market-data cost. Avoid expensive institutional plans. Priority: US exchanges → BMV/BIVA → correct SIC mapping → historical OHLCV → adjusted OHLCV/corporate actions → fundamentals → earnings → USD/MXN FX → news → analyst estimates → extended hours → cost-justified streaming.
Two providers may be proposed if verified coverage requires them; preserve desacoupled provider contracts and capability/identity-aware composition/fallback. Never conflate original/local SIC quotes or mix incompatible adjustments. No selection, purchase or real adapter until the user sees verified comparison, estimated monthly cost, real coverage, license restrictions, gaps, technical recommendation and alternative, and approves provider/plan.
Consequences: PROVIDERS.md contains conditional architecture and planning allocations, not verified subscription prices. Official sites remain proxy-blocked; approval evidence incomplete. Monthly budget is now answered; user/instrument/request volume still unknown. No scope expansion to Phase 2.

## ADR-009 — Evidence status gate while provider decision is open

Date: 2026-10-07
Status: ACCEPTED (user)
Decision: retain FMP, Twelve Data and Finnhub. A fourth candidate requires demonstrated advantage for Mexico/SIC. For every requested capability, label CONFIRMED, PARTIAL, UNVERIFIED or NOT SUPPORTED based on inspectable official evidence; missing/inaccessible public documentation stays UNVERIFIED, without inference. Verify current plans/prices, individual US/Mexican exchanges, SIC mapping, historical/adjusted OHLCV, corporate actions, research, FX, quotas, storage/cache, SaaS display and redistribution fees/rights.
Consequences: no code changes or real adapters while decision is open. Current matrix is entirely UNVERIFIED because all ten official reads were proxy-blocked. Prior vendor recommendations are suspended as unverified hypotheses; composition remains only a technical design. Obtain provider/plan approval after evidence presentation. No contact with vendors or purchase authorized.

## ADR-010 — FMP Basic development/testing, no paid subscription

Date: 2026-10-07
Status: ACCEPTED (user); evaluation adapter IMPLEMENTED
Supersedes: ADR-009 no-code gate and ADR-004/008/009 no-real-adapter gate **for Phase 1 development/testing only**. Commercial provider/plan selection remains open; no paid plan purchase authorized.
Decision: FMP Basic is initial evaluation provider. User-declared limits/capabilities: 250 API calls/day, end-of-day historical data, profile/reference, evaluation/development use. These statements are user-supplied evidence, not newly verified official documentation or SaaS permission. Do not require premium features for Foundation; unavailable capabilities use fixtures/mocks, without blocking completion of provider-independent foundations.
Optional Twelve Data Basic secondary test provider: free, 800 requests/day, real-time US equities/ETFs, forex and indicators per user declaration. Not implemented: no necessary incremental value for current EOD/profile foundation. No plan contracted or signed up in this session.
Implementation: FmpBasicDevelopmentProvider plus explicit development factory. Only EOD price series and profile methods enabled; Basic EOD alone does not prove full/adjusted OHLCV. All premium/unproven capabilities are unavailable, with runtime denial detection. No fabricated OHLC bars or converted SIC local quotes. Caller supplies internal assetId and explicitly mapped original US listing/symbol/currency; legacy symbol-only resolution is not invoked.
Limits: persistent rolling 24h ≤250 reservation in existing relay server_settings; all dispatched requests including failures count. Conservative local ≤6/minute burst (not a claimed provider quota), bounded cache/coalescing, sanitized typed errors, cancellation/timeouts and labeled stale fallback. Dedicated dev key recommended; external usage of the same key is outside this local counter.
Restrictions: no public route/display, no legacy quote-chain integration or recommendation generation. Factory off by default and rejects NODE_ENV=production. Free/personal plans are not presumed licensed for SaaS display/redistribution/storage. Cache implementation is for isolated evaluation, not evidence of licensed commercial retention.
Historical provider gate, superseded for Phase 2 evaluation by ADR-012: reevaluate FMP Starter/Premium/Ultimate or an additional provider with verified cost, exchange/SIC coverage, adjusted data, rights, quotas and missing features. Commercial budget remains target 100 / ceiling 150 USD/month. Live endpoint verification pending credentials/access, not a premium dependency of mocked Foundation tests.

## ADR-011 — Foundation identity, AI and completion boundaries

Date: 2026-10-07
Status: IMPLEMENTED / TESTED (user-authorized Phase 1)
Decision: extend existing Asset with optional nullable validated identity JSON, original listing/underlying currency/ISIN, explicit provider mappings and account-specific venues/local quote metadata. Preserve internal IDs/FIFO, leave unresolved legacy rows null. Migration 15 adds metadata and replaces ticker-only uniqueness with listing/currency uniqueness; original migration SQL unchanged. Explicit assetId additive on operations; ambiguous ticker fails instead of guessing. Enriched assetId cannot be silently reassigned to another underlying ticker/currency or lose a known ISIN. No Portfolio or new identity database infrastructure.
Compatibility: backup defaults null, embedded account refs checked atomically; sync v2 protects multi-listing data, metadata loss and old clients. v1 strategy/thesis compatibility retained; relay-first upgrade, one recovery pull, no enriched-data binary downgrade. JSON refs are repository/restore rules, not SQL foreign keys. Existing symbol UI stays unchanged, ID-aware authoring deferred.
AI: separate installed-SDK Anthropic Agent transport with explicit key/model, exact context/input preflight, output budget/Zod/usage, no retries/fallback/models/tools and sanitized errors. Legacy ClaudeAi/quick-entry untouched. Failed AgentRun telemetry can retain over-budget counts; only compliant READY evidence may generate an internal proposal. No orchestration/public generation or automatic audit hookup in Foundation.
Completion: Phase 1 complete within approved mock/development scope after checks. FMP_API_KEY and alias absent, live validation pending, no invented success. Basic premium capabilities unavailable/fixtures do not block Foundation. No Twelve Data or paid plan; commercial coverage/cost/rights remain UNVERIFIED. Phases 2–8 require separate authorization.

## ADR-012 — Phase 2 asset Research, provenance and constrained evaluation

Date: 2026-10-07
Status: ACCEPTED (user); IMPLEMENTED / TESTED (development/testing)
Supersedes: historical statements requiring paid-provider reevaluation before starting Phase 2 development. Commercial rights/selection gate remains.
Decision: implement personal Asset Research, not portfolio decisions. Keep workspace + explicit BROKERAGE selection, stable assetId, FMP Basic only; no new providers/subscriptions. Profile/EOD unavailable without key is valid degraded runtime, not a blocker. Fundamental Engine accepts normalized provider-independent inputs; complete calculations tested with fixtures. Technical Engine requirements unchanged; EOD light never becomes adjusted OHLCV.
Provenance: every dataset carries LIVE_DATA, CACHED_LIVE_DATA, MOCK_TEST_DATA or UNAVAILABLE plus section status/freshness. Local records identify Siena as source. Normal runtime imports no fixtures, AI blocks mock-backed reasoning, and frontend rejects mock reports. UI remains useful with local identity/strategy/thesis and no AI; opening/preview never invokes AI. Analyze is explicit.
Evidence: add ResearchRun schemaVersion 2/kind ASSET_RESEARCH in existing immutable encrypted agent_runs; retain legacy AgentRun decoder. No invented price/position/snapshot to satisfy legacy constraints; Research cannot be a legacy proposal. Unknown failure token usage is null, known unconfigured/cache calls zero. Compatible successful reasoning may be reused for 15 minutes by owner/selection/context/prompt/model/budget.
Boundaries: structured AI assessment with summary/positives/risks/technical/fundamental/valuation/catalysts/cases/thesis impact/recommendation/reason/gaps/quality and evidence references. Missing critical data always NO_RECOMMENDATION. No target price, confidence, capital/sizing/rebalance/allocation decisions or automatic thesis writes. Asset stance, when sufficient evidence someday exists, is FAVORABLE/MIXED/UNFAVORABLE, never an execution instruction.
Runtime: flags default off; Research factory blocked in production. Free/personal plans not assumed valid for SaaS. FMP and AI live validation pending separately. No portfolio engine, Scout, monitoring, tools/chat, global launcher, Redis/queues/embeddings or new migration.

## ADR-013 — Phase 3 Portfolio Intelligence, conservative accounting decisions

Date: 2026-10-08 (America/Mexico_City)
Status: ACCEPTED (user); TESTED within development/testing scope
Decision: personal workspace + explicit live BROKERAGE selection + analysis base currency, no persistent Portfolio. Preserve per-account/asset FIFO positions and verified underlying exposure groups; never merge by ticker or replace local SIC execution quotes with converted US prices.
Defaults are system defaults, not inferred preferences: max single position 25%, sector 40%, high risk 20%, cash reserve 5%, riskTolerance MODERATE. DEFAULT_POLICY is an ephemeral effective policy; explicit save creates/updates USER_CONFIGURED, selection-scoped InvestmentRiskPolicy. AI cannot edit it. Percent reserve is the only v1 editing mode; FIXED/currency variant reserved in the model for future support, independent of WorkspaceSettings.protectedReserveMinor.
Cash is ACCOUNTING_CASH only. SETTLED_CASH/BUYING_POWER/margin/orders/settlement/transfers unavailable. Sizing is a nominal conservative upper bound, not broker-certified execution capacity or a recommended amount. Target allocation must be explicit; no Kelly or inferred suggested range. Future commissions are not certified by the ledger; no order execution.
UNKNOWN != SAFE: block the affected increase if valuation/FX/identity/strategy/sector hard rules cannot be evaluated. Keep unrelated analytics visible. No renormalizing known holdings to 100%; expose complete total, known subtotal and missing valuation. Portfolio drawdown deferred until NAV/cash-flow history exists. EOD turnover, when at least 20 compatible observations exist, is indicative PARTIAL liquidity only, not depth or a new Technical Engine contract.
Preview/opening is deterministic, zero AI tokens and zero new market calls. Portfolio uses previously audited Research EOD evidence or clearly labeled local/legacy references, never runtime fixtures. Explicit portfolioAnalysis sends compact authorized summaries; candidates pass Risk Engine/Decision Engine before visible final actions. Complete asset Research required for increases/HOLD; verified concentration breach or invalidated thesis can justify REDUCE/EXIT. Unknown confidence remains null; no targets or automatic thesis edits.
Proposal creation is a separate user action. PortfolioRun v3 and PortfolioProposal v3 extend existing evidence additively; legacy and Research v2 remain readable. Require matching immutable run/action, unchanged owner ledger cursor, <=15min snapshot, compatible verified quote and required FX <=36h. The 36h policy is conservative timestamp-based evaluation, not intraday/session certification. REDUCE/EXIT analysis can remain visible with stale valuation, but cannot create actionable stale proposals. Acceptance only changes intention; no ledger/thesis/order writes.
Real inconsistencies corrected: shared cross-currency FX helper previously rounded an intermediate base amount (1 JPY could become zero MXN); now one final half-even rounding. ExchangeRate gains optional explicit baseCurrency; old null base stays unverified, mismatched bases excluded from Portfolio FX. No massive refactor or provider changes.
Migration 16 is additive: risk policy table/index, optional strategy target, nullable exchange-rate base. Backup defaults absent policy arrays to []; sync v3 exposes policies/target/base, keeps v1/v2 subsets and rejects metadata loss (426). Relay-first upgrades; disable development flags rather than dropping data. Legacy proposal listing remains legacy by default; schemaVersion=3 explicitly requests the additive union.
FMP Basic remains sole evaluation provider; no premium assumptions/subscriptions/new providers. Live FMP/AI absent, NOT VALIDATED. Browser local/degraded Portfolio tested with Chromium; native and connected-browser/live-vendor integration not certified. Stop after Phase 3; Phase 4/Scout/monitoring/chat/global/broker/trading remain unauthorized.


## ADR-014 — Phase 4 Investment Thesis and curated thematic research
Date: 2026-10-08 (America/Mexico_City)
Status: USER APPROVED; IMPLEMENTED / TESTED (development/testing)
Thesis lifecycle and accepted assessment are separate from legacy THESIS_* and sync version. expectedHeadRevisionId is mandatory for confirmed edits/AI acceptance; append-only history, legacy baseline first-known state, explicit effective association. No latest-thesis heuristic, no LWW for managed thesis content. Deterministic checks and AI produce suggestions only; user confirms persistent changes. Scope stays PERSONAL, FMP Basic only, no jobs/tools/trades or Phase 5.
User expanded Phase 4 during implementation: thematic/value-chain/picks-and-shovels/second-third-order/bottleneck research on explicitly selected registered assets fits Research + thesis evidence. Universe discovery, automated screening/ranking and continuous thematic monitoring require future approved Scout/Monitoring work. No new providers or automatic external-document ingestion. Existing Basic profile/EOD cannot verify thematic revenues, customer contracts, supply capacity or financial valuation: those stay unavailable; user-supplied primary-source references remain explicitly attributed and not independently verified. Causal hypotheses never become facts; financial quality, valuation, evidence quality and causal confidence remain separate. Candidate priority is research coverage/missing evidence, not upside probability or BUY. Save/update uses explicit thesis revision CAS and preserves the thematic snapshot; opening remains zero tokens. Runtime fixtures forbidden.

## ADR-015 — Phase 4 thesis lifecycle, immutable revisions and confirmation

Date: 2026-10-08
Status: ACCEPTED (user); IMPLEMENTED / TESTED (development/testing)
Decision: preserve InvestmentThesis, InvestmentStrategy and existing IDs. Add schemaVersion 4 thesisDetails and independent contentVersion/headRevisionId. Existing SyncMetadata.version is not a revision counter. ACTIVE / UNDER_REVIEW / WEAKENING / INVALIDATED / CLOSED are lifecycle states; accepted assessment is separate. New manual theses start ACTIVE without assessment. Legacy rows remain readable; explicit LEGACY_IMPORT captures the first known state, never a fabricated past.
Every manual/accepted AI edit appends a revision and atomically compares expectedHeadRevisionId with the current head. History cannot be overwritten or merged by timestamp. Conflict preserves drafts for comparison/reconciliation; explicit reactivation is required to leave INVALIDATED or CLOSED. effectiveThesisId is explicit and nullable on strategy: no latest-thesis heuristic, no implicit creation association, CLOSED cannot become effective. Multiple unassociated theses are AMBIGUOUS; zero/one unassociated is NONE.
Deterministic/AI reevaluation never persists lifecycle/content automatically. Missing inputs produce INSUFFICIENT_EVIDENCE and null assessment, not UNCHANGED. Invalidation follows explicit compatible metric/unit/currency/period/listing/confirmation checks; qualitative events require user review. A price decline or thesis age alone never invalidates it. REVIEW_RECOMMENDED is a signal, not a status mutation.
Explicit AI suggestions are validated redaction diffs only, with fresh evidence references and versioned prompt/model/usage. Acceptance rechecks head and 15-minute freshness, and commits revision/head/decision atomically; rejection records an immutable decision without a content revision. AI cannot create numeric targets, alter invalidations or modify the ledger. Legacy AI/quick-entry remains unchanged.
Migration 17, backup ancestry validation and sync investment-intelligence-v4 are additive. Ordinary sync cannot rewrite managed thesis heads/revisions; older capability clients receive compatible subsets and cannot erase associations. Rollback disables flags and retains history; no destructive schema downgrade.

## ADR-016 — Thematic evidence and financial/portfolio reuse

Date: 2026-10-08
Status: ACCEPTED (user scope extension); IMPLEMENTED / TESTED (development/testing)
Decision: curated themes accept explicitly selected registered assets, primary-source citations, drivers/horizon/reversal risks, payer/payee value-chain links, second/third-order mechanisms, negative effects/substitutes, capacity/bottleneck assumptions, catalysts and structured thesis conditions. Source data date and consultation date are distinct. Manual citations remain USER_REPORTED; this phase neither downloads nor independently verifies documents. REPORTED_FACT/material-revenue exposure needs compatible verified primary evidence in the domain; HTTP clients cannot manufacture that verification. News is context only.
Separate evidence quality, causal confidence, availability of financial analysis and valuation. Priority denotes research coverage, not expected return or probability. Reuse normalized Fundamental Engine metrics/peer medians and Portfolio Intelligence accounting values/risk constraints; no duplicate calculator, classification/discovery or guessed commercial exposure. Optional explicit EPS × P/E scenario is USER_SCENARIO_EPS_MULTIPLE_V1, not a price target; comparison requires compatible fresh currency/listing/fundamental/EOD evidence. Missing/stale data keeps NO_RECOMMENDATION. Dilution/customer concentration/capital-investment evidence is explicitly missing when absent.
Opening/preview/history/deterministic comparisons consume zero AI tokens. Explicit thematic reasoning proposes HYPOTHESIS links only, with existing asset/source refs and null invented revenue exposure. Versioned immutable audit and a 15-minute owner/selection/context/prompt/model cache reuse the existing AI transport. Per-call budgets can be lowered by environment configuration; no tools/retries/providers or monthly budget subsystem added.
Saving thematic evidence is an explicit USER_EDIT through existing CAS/revision/backup/sync mechanics. Show deterministic source/relation/bottleneck/catalyst/condition/scenario changes before attachment; conclusion remains NO_RECOMMENDATION and lifecycle/targets do not change. A new thematic thesis is still reviewed in the normal editor before confirmation. Universe-wide candidate discovery remains future Opportunity Scout (ADR-014), requiring separate approval.

## ADR-017 — Canonical workspace on restored devices and immutable authorship

Date: 2026-10-08
Status: IMPLEMENTED / TESTED (development/testing); correction of an observed recovery inconsistency
Existing personal restore creates a new local workspace while the relay retains the original canonical workspace. Preserve this recovery behavior and add an account-scoped local-to-canonical workspace alias learned only after authenticated, validated account rows restore successfully. Translate only workspaceId metadata on sync/Agent transport and map responses back locally; stable asset/account/thesis/revision IDs, financial values and text are unchanged. Mixed canonical scopes fail instead of being merged or inferred. Server ownership, personal-workspace and selection authorization remain authoritative; legacy quick-entry is unchanged.
Immutable revisions and managed thesis creators retain their original actor IDs during restore, even if that actor is not locally resolvable; do not rewrite history to the current device user. Legacy records retain their existing restoration behavior. Domain mapping tests and a real relay test restore a second device, edit its local thesis and confirm against the canonical server head. This does not certify connected multi-device browser/native recovery. No new Portfolio entity or financial architecture is introduced.

## ADR-018 — Phase 5 manual configured-universe Scout
Date: 2026-10-08 (America/Mexico_City)
Status: USER APPROVED; IMPLEMENTED / TESTED (development/testing)
Phase5 approval supersedes earlier phase stopping points; existing identity, personal scope, provider/licensing and explicit-confirmation decisions remain intact. Configured registered assets only; no full-market scan, new provider, monitoring or Phase 6. Limits 100 universe /30 shortlisted /10 enriched /5 AI /20 returned. UNKNOWN neither passes nor fails. Comparable cohort ranking exposes fixed configured weights and null scores/ranks on required gaps, without renormalization. Thematic hypotheses and USER_REPORTED sources never become verified facts or expected returns. Existing Portfolio/Risk/Decision and explicit effective thesis remain authoritative.
SavedOpportunity is separate from strategy/thesis/proposal; reversible SAVED/WATCHING/DISMISSED/SNOOZED/IRRELEVANT, manual visibility only. Migration 18 and sync v5 additive; 1–17 untouched. OpportunityRun v5 server evidence remains outside editable sync/backup. Explicit handoff creates real validated PortfolioRun before existing proposal creation, never a synthetic legacy snapshot or trade.
Approved token caps per candidate 2500 context/3500 input/700 output, <=5 candidates, <=2 AI runs/24h and <=10 screening runs/24h. Scout <=20 dispatched FMP requests/user/24h within shared global250, no premium. Monetary hard limits disabled until verified pricing/model configured; estimatedCostUsd unknown remains null, including zero-token runs. Cache-hit tokens zero, no invented costs. No paid plans or dependencies.

## ADR-019 — zero-holding Portfolio quantity contract consistency

Date: 2026-10-08
Status: IMPLEMENTED / TESTED (development/testing)
A positive Scout handoff test found that Phase3 buildPortfolioReport deliberately creates quantity='0' from an existing explicit account/asset strategy without holdings, while its position schema required a positive market decimal. Closed positions have the same legitimate value. Permit only canonical literal '0' in Portfolio position quantity, preserving the existing positive decimal alternative. Trade/order quantities and market/quote prices remain positive; no fake position, FIFO refactor or new Portfolio entity. Regression tests cover a real zero-holding explicit strategy, accounting cash/value and existing deterministic BUY bounds. This narrowly reconciles code/schema rather than changing approved risk architecture.

## ADR-020 — Phase 6 Monitoring approved (2026-10-08)
Monitoring is deterministic and functional without AI. Manual, foreground and SQLite relay scheduling are authorized; provider events remain unavailable. ZERO automatic AI, including critical triggers. User interpretation only. Server-authoritative immutable events, separate user state, rule CAS and server-owned episodes/jobs/delivery. Missing/stale data never resolves a trigger. FMP shared250/rolling24h; Monitoring global20/owner10 dispatches. EOD cooldown24h; max10 notified/user/day, suppression preserves history. Expo push optional/discreet; accepted request is not final delivery. Additive migration19/syncv6; editable backup cannot restore leases/delivery or certify global events. PERSONAL only, no new providers/trading/Phase7.

## ADR-021 — Monitoring persistence, evidence and delivery boundaries

Date: 2026-10-08
Status: IMPLEMENTED / TESTED (development/testing)
Phase6 authorization supersedes earlier phase stopping points only. Existing PERSONAL identity/SIC, portfolio selection, provider/licensing and explicit-change decisions stand. Migration19 stores portable rule configuration locally; relay owns operational tables/evidence. CAS controls rule edits and fences leases on version changes; editable backup/sync cannot restore episodes/jobs/delivery. A restored rule with an unmatched server version is a retained draft until explicit clone/reconciliation, never automatic LWW.

Event preserves full historical rule version, actual dated evidence and minimal existing deterministic policy/head/condition/target context. User read/ack/dismiss/manual resolution is separate. UNKNOWN/stale/unavailable cannot resolve. No history invented on restart. Version change resets baseline for the changed condition; previous history/cooldown remains. No-op counters/results replace AgentRun spam.

Initial delivery: default24h rule cooldown,10 notified/owner/local day, rule/asset mute and snooze; grouped in-app history/digest. Optional Expo per-device outbox acceptance != delivery. Retry may duplicate an ambiguous external push; canonical in-app event/notification remains uniquely deduped. Quiet hours/receipts/complex queue deferred. No new infrastructure.

Monitoring cap20global/10owner supplements FMP shared250 rolling24h. Persistent normalized original instrument observation first; daily EOD reuse, no corporate-adjustment inference, streaming or commercial license assumption. Explicit interpretation only, versioned monitoring-v1 audit and guarded budgets. Zero automatic AI includes every scheduler/foreground/critical path. Stop after Phase6; Phase7 NOT_STARTED.

## ADR-022 — Phase7 single global Agent and common AI enforcement

Date: 2026-10-08 (America/Mexico_City)
Status: USER APPROVED; IMPLEMENTED / TESTED (development/testing)
Research cloud opt-out had an inconsistent guard. Common agentAIAllowed/enforceAgentAI now checks actual user cloud/block/disabled flags and global pause before every Agent provider dispatch, including routing and delayed calls. All Research/Portfolio/Thesis/thematic/Scout/Monitoring/Chat routes use it. Deterministic reads stay available. Legacy AI contract and quotas are preserved.

ONE global chat uses deterministic routing first across nine approved domains. FAST is explicitly configured and used only for ambiguity/light responses; absence never selects REASONING silently. REASONING delegates to existing engines. Education defaults to no personal tools. Classification gives no authorization. All external/history/notes/evidence text is untrusted input. No new provider, subscription, tools for SQL/HTTP/code/trading or deepResearch.

## ADR-023 — Server conversation authority, bounded memory and audit

Date: 2026-10-08
Status: USER APPROVED; IMPLEMENTED / TESTED (development/testing)
Relay additive conversation/messages/pending tables and dedicated APIs are authority. Existing account-scoped KV stores bounded caches/drafts; no local migration20 or chat in financial backup/sync. Version CAS plus active-turn lease governs multi-device turns; qualified conversation+turn idempotency keys prevent reuse across conversations from bypassing AI quotas. Persistent20 AI turns/5 reasoning per owner/rolling24h are development maxima, separate from legacy quotas.

Recent8 eligible messages; topic-only deterministic summary above16 messages or approximately2000 history tokens; <=1800 characters (~600 tokens), never current financial facts. General context has conservative10500-character preflight and exact3500-token provider check. Every financial turn reloads services and rejects changed ledger inputs. No AI summarization is needed. Per turn6 tools,2 sequential rounds,3 parallel reads,90s,24KB/tool64KB aggregate,14k input4k output,2 FAST1 reasoning incl routing. Role-specific domain budgets stay approved.

AgentRun v7 CHAT_TURN is an additive immutable audit without fabricated legacy snapshots. Audit records hashes/domain references/model/prompt/known or nullable unknown usage/errors/cancellation/final validated response and Risk overrides. Terminal message and audit insert atomically. Interrupted inference cannot be replayed implicitly or labeled zero-token success. Conversation retention default90 days/configurable1–365; delete/prune leaves financial data and mandatory audit intact. Audit retention is the existing separate policy/account-erasure behavior, not a new90-day promise.

## ADR-024 — Exact explicit write confirmation and UI

Date: 2026-10-08
Status: USER APPROVED; IMPLEMENTED / TESTED (development/testing)
Model loop exposes only approved read schemas and authorized ephemeral handles. Write registry descriptors identify server preview operations; the model receives no executor. Five approved actions reuse existing proposal/Monitoring/Scout/thesis services. PendingAction binds normalized params/type/version/head/evidence/cursor/hash/expiry/idempotency; confirmation revalidates current ownership and dependencies. Service mutation and receipt are atomic using nested savepoints; rejection never performs the business write. Saved candidate upserts existing asset/category metadata; accepted thesis suggestion is validated redaction only. No automatic ledger/trading/targets/policy changes.

Central openSienaAgent supports eight entry sources; initialPrompt stays draft. Home logo keeps44px position/size,450ms subtle palette animation and reduced-motion. /agent shows structured evidence/data quality, deterministic unavailable states, previews, progress/cancel/retry/history. SSE exposes progress only, financial final after validation; JSON/recovery fallback retained. Free-form model prose cannot smuggle a financial action rejected by Risk/Decision. Legacy /assistant stays separate. Native/live credentials/licensing remain separate verification, not a blocker for approved testing scope. Stop after Phase7.


## ADR-025 — Phase 8 deterministic Advanced Intelligence

Date: 2026-10-08
Status: USER APPROVED; implemented and TESTED (development/testing)

Approved methodology: correlation/beta minimum60 aligned returns, preferred252, rolling60; volatility minimum20 sample standard deviation; explicit benchmark/frequency/annualization/PRICE_RETURN or TOTAL_RETURN. UNKNOWN adjustments, missing FX/NAV/benchmark/corporate context never certify compatible metrics. No interpolation, zero-filled gaps or future inputs. DecisionAsOf and evaluationAsOf are separate; metamorphic future-data tests mandatory. SIC economic grouping requires verified identity and never merges local/original/converted price series.

Scenarios/stress are HYPOTHETICAL, multiplicative price×FX with explicit overlapping precedence; no forecast/probability/VaR/liquidity haircut. Allocation v1 uses explicit targets/constraints and bounded deterministic heuristic, without solver/mean-variance/risk parity. Unresolved != proven infeasible. Actual actions reuse Risk/PositionSizing/Decision; no automatic proposals, sale proceeds, transfers or trading.

Server-authoritative append-only NAV (on-demand first; daily opt-in only if implemented), v8 Advanced evidence, outcomes and explicit confirmed ProposalExecutionLink/events. Local migrations remain1–19 unless a real portable-config requirement arises; no reserved21. Historical NAV never backfilled with today's ledger/prices. Outcomes separate observed asset, hypothetical recommendation and linked recorded execution; ACCEPTED != execution; close MFE/MAE PARTIAL. Thesis outcomes reference original revisions.

Confidence stays null; legacy REPORTED_UNCALIBRATED. Future >=200 independent evaluable outcomes plus adequate bins does not automatically enable calibration. Model comparisons descriptive, per-call telemetry additive and legacy gaps explicit; no chat/domain double counting. AI only explains deterministic validated reports through explicit bounded action and common permissions/durable limits. No new providers/plans/premium probes/brokers/dependencies/autonomous management. PERSONAL owner/explicit accounts retained. All eleven continuity documents and full validation required before TESTED closure.

## ADR-026 — Phase8 bounded history, execution and recovery details

Date: 2026-10-08
Status: IMPLEMENTED / TESTED; technical consequences of ADR-025, no provider/methodology decision reopened

- Original immutable run/revision is decision context. Current mutable ledger is never substituted for missing legacy strategy horizon, price, target, policy or thesis history. Outcome-adjusted reference normalization is observed-afterward only. Exact calendar endpoints leave holidays/missing mature dates unavailable; immature horizons pending. Compatible targets are mandatory before target/invalidation crossing calculations.
- Allocation receives contemporaneous stored strategy/horizon. Unspecified targets are frozen; current UI edits one target and API accepts bounded multiple targets. FX shocks are foreign-quote-to-analysis-base changes; USD/MXN preset requires explicit MXN base, never silently converts a USD-base scenario.
- NAV capture and lease completion share one transaction, preventing an obsolete worker committing after opt-out/reclaim. No automatic backfill. Duplicate/reversed valuation cuts cannot certify performance.
- Explicit execution confirmation IDs provide idempotent receipts. Quantity aggregation spans proposals; unlink appends the historical correction even when the recorded transaction became stale. Accepted is intention, not trade; partial linked FIFO/native currency P&L is not broker-certified performance.
- Server history pages100, index rebuild200 with explicit progress and cursor-based continuation. Additional exact filters scan bounded decoded server pages; an empty filtered page is not end-of-history when next exists. Model comparisons disclose current page/max500 proposal references per run and deduplicated recommendation maturity, not independent/calibrated outcomes. Unknown legacy role/model/latency stays null.
- Attribution deliberately bounded to unchanged-ledger/matched-position NAV intervals; external-flow TWR lacks boundary valuations. Counterfactual reproduces only an explicit same-currency no-later-operations branch using existing FIFO and actual terminal quote plus dated explicit absence-of-corporate-actions evidence; adjusted prices alone never prove no splits/dividends. Missing inputs/later cash effects yield UNAVAILABLE. Temporal cuts compare parsed instants, including timezone offsets. This follows approved historical honesty, not fabricated full accounting or forecasts.
- All Advanced persistence is relay authority outside local editable backup/sync; migrations remain1–19. Immutable audit is retained independently of chat and removed by existing account erasure. No generic Monitoring queue, provider, dependency or local migration added.
- Confidence:null; >=200 real independent evaluable outcomes and sufficient bins is a future prerequisite only. No calibration implemented; fixtures not empirical evidence.

## ADR-027 — Separate relay availability from market-provider entitlements

Date:2026-10-09. Status:IMPLEMENTED / TESTED locally; VPS validation pending.

Evidence: deployed nginx template omitted /api/agent/ and generic /api/ returned404; Compose omitted module flags/Agent AI settings; update.sh required deploy/siena/.env but did not pass it to Compose; every module factory rejected NODE_ENV=production. Frontend paths already matched backend handlers.

Decision: reuse the existing proxy, relay, credentials, orchestrators and stores. Modules remain off by default; development opt-in is accepted only outside production, production opt-in only in production. Production Agent requires the existing SIENA_SECRET_KEY to encrypt evidence/history. Pass module flags and separate AI settings only to relay. No new providers or auth client. Preserve FMP Basic's production rejection and omit its key/mode from VPS Compose. Empty optional reasoning model uses the explicitly configured Agent model; FAST never inherits it. Disabled settings return503 agent_disabled/agent_module_disabled after authentication; personal resource misses remain404.

This supersedes only historical blanket production rejection of Agent module factories in earlier phase notes. It does not supersede development-only FMP Basic, licensing restrictions, explicit AI actions/confirmations, personal workspace scope, account isolation, risk/decision rules, or phase closure scope. No commercial provider selected or live certification granted. A proxy404 must not erase cached history; replace cache only after server opening succeeds.

Reconciled with main4be70f2 before final validation: preserve personal scope re-homing by authenticated owner (AGENTS.md §1), existing centralized logging/Request IDs and quick-account/contingency migrations. Report sanitized Agent failures through existing diag/reportClientError, with no recursive reporting for log endpoint failures.


## ADR-028 — Research candidates independent of holdings; global discovery gated

Date: 2026-10-09. User requested both manual candidates without purchases and discovery beyond the owned portfolio.

Reuse InvestmentService.upsertAsset, the existing asset catalog, audit, backup and sync. Add a shared personal-workspace registration form to Research and Opportunities. Require original ticker/listing/currency; ISIN is optional. Provider mappings and account holdings remain empty; user-declared identity is not provider-verified financial evidence. Reject an already registered matching listing (including unresolved legacy matches) without rewriting it. Original listings with different market/currency retain separate stable assetIds. SIC is not accepted as an original exchange.

Global discovery is requested but BLOCKED, not implemented or tested: no approved SaaS-licensed discovery provider exists in this deployment. Keep FMP Basic development-only and market mode off in production. Show explicit unavailable state rather than a simulated scan, fabricated ranking or provider purchase. No new providers, dependencies, migrations, broker integration or automatic AI.


Reconciliation with main d1e9d86: preserve existing watchlist/stock pages, chart/study/export/navigation changes and migrations. Research/Opportunities link to the existing /watchlist. WatchItem currently stores symbol/currency/targets without original exchange or assetId: do not infer a registered asset or SIC underlying from ticker alone, or duplicate its list/service. Candidate entry registers the explicit catalog identity only; no automatic watchlist conversion or alert target generation.
