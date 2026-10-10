# Siena Agent Changelog

## 2026-10-09 — Datos de otros dispositivos en el agente y carga más rápida

- Relay: las filas personales con el `workspaceId` de otro dispositivo ya entran en los análisis del agente (`inPersonalScope()`); se mantienen los controles de dueño, cuentas, activo y moneda. La prueba que rechazaba un `workspaceId` distinto ahora lo hace con otro dueño, y hay una prueba nueva del caso multi-dispositivo. 317 pruebas del relay pasan.
- Web: gzip para el código de la PWA en nginx (3.3 MB → ~0.9 MB), para que no aparezca «Siena está tardando en abrir».

## 2026-10-09 — Correcciones tras integrar Siena Agent a main

- Sincronización: se quitó el `throw` «Scopes personales inconsistentes» de `applyRows`; con varios dispositivos (varios `workspaceId`) la app ya no queda en «No se pudo sincronizar». El id para el agente lo elige `accountScope()`.
- Scroll en la PWA del iPhone: el `Stack` de `expo-router/js-stack` usa `cardStyle` con `flex: 1` y `overflow: 'hidden'` para que cada pantalla desplace su contenido en vez de delegarlo al `<body>` bloqueado.
- Lecciones para agentes en `AGENTS.md` (raíz). Pendiente del relay en KNOWN_ISSUES («Datos personales con varios workspaceId»).

## 2026-10-08 — Phase8 Advanced Intelligence TESTED (development/testing)

- Added strict adjusted/basis/currency/knowledge-time contracts, deterministic correlation/sample volatility/explicit beta/benchmark, missing-date/FX/SIC guards and actual Decision future-data metamorphic tests. Pairwise matrix is not optimizer covariance.
- Added hypothetical price×FX scenarios/stress with overlapping precedence, exact money reconciliation and existing Risk limits; explicit bounded target heuristic distinguishes feasible/constrained/proven-infeasible/unresolved and requires preserved strategy horizon. No automatic proposals/trades or hypothetical sale funding.
- Added server-only append-only NAV, encrypted immutable v8 Scenario/Optimization/Attribution/Outcome/Counterfactual evidence, paginated resumable history indexes and opt-in fenced daily NAV without backfill/new market/AI calls. Local migrations1–19/sync/backup unchanged.
- Added observed/hypothetical/explicitly linked execution outcomes, partial close MFE/MAE, original-revision thesis evaluation, noncausal gate/model telemetry, uncalibrated legacy/null new confidence and bounded unchanged-ledger attribution/original FIFO counterfactuals. Missing history remains unavailable.
- Added confirmed partial/multiple execution links, aggregate quantity guards, idempotent receipts/stale detection and append-only unlink; intention never means broker execution.
- Added six Advanced UI modules/Scenarios/History navigation with existing charts/theme, NAV/reload, explicit benchmark/targets/shocks, known-at-decision versus observed-afterward detail and descriptive paginated model rows. Opening/calculations zero AI; duplicate reads removed, shared limit/retry retained.
- Added explicit one-call bounded explanation, common AI permissions, Zod/evidence/numeric/action validation, durable rolling quotas/cache and honest nullable unknown telemetry. No AI arithmetic/tool/write path.
- PASS792 tests (397 domain/79 SQLite/316 relay), lint/typecheck/relay build/web export/Chromium fixture-relay E2E; existing migration/backup/sync/auth/legacy regressions retained. Eleven documents updated and small commits made.
- FMP/AI live and native remain separately unvalidated; no keys/models, subscriptions/providers/dependencies/production migration/deploy/PR/push or post-Phase8 trading. STOP after Phase8.

## 2026-10-08 — Phase7 Investment Agent Chat TESTED (development/testing)

- Corrected common AI opt-out/admin-block/global-pause enforcement for all Agent routes and delayed dispatch; deterministic reads and legacy assistant retained.
- Added one global routed chat with authorized handles, strict read registry, bounded two-round tool loop/context/memory, explicit FAST/REASONING roles and persistent daily reservations. Missing evidence stays NO_RECOMMENDATION; Risk/Decision remains authority, free-form action prose suppressed.
- Added server conversation/messages/pending authority, atomic CAS/leases/restart/recovery,90-day configurable retention and additive immutable AgentRun v7 with honest unknown usage/cost. No local migration20 or financial sync/backup changes.
- Added exact expiring previews and explicit server revalidation/atomic existing services for proposals, price alerts, Monitoring config, saved candidates and validated thesis redaction. No automatic trades/ledger/thesis/policy changes.
- Added /agent, central eight-source openSienaAgent,44px reduced-motion logo launcher, zero-token drafts/quick actions/history/resume, structured evidence/previews, progress-only SSE, cancel/retry/offline cache. Legacy /assistant unchanged.
- PASS715 tests (348 domain/79 SQLite/288 relay), lint/typecheck/relay build/web export/Chromium E2E; new routing/tool/security/budget/confirmation/migration/restart tests and Phase1–6/legacy regressions. All eleven continuity docs updated.
- FMP/AI live and native/production-connected sessions remain unvalidated; test-only loopback relay is fixture-backed. No new dependencies/providers/plans/deploy/PR/push. STOP before Phase8.

## 2026-10-08 — Phase6 Monitoring TESTED (development/testing)

- Implemented fifteen structured rule contracts, deterministic capability/freshness/identity/adjustment guards and trigger/still/resolved/retrigger episodes. First matching EOD is condition observed. Missing/stale cannot resolve; no guessed adjusted data, premium fundamentals or earnings.
- Added relay-owned SQLite jobs/leases/fencing/retry/current-state recovery, persisted instrument observations/claims and shared FMP250 quota plus Monitoring20global/10owner ceilings. Manual/foreground/scheduled modes; provider events unavailable. Zero automatic AI, including critical triggers.
- Reused evaluateThesis without run/content writes and existing Portfolio/RiskPolicy with compatible persisted prices. SavedOpportunity pulse uses confirmed metadata/evidence. No automatic lifecycle/target/revision/proposal/ledger changes.
- Added immutable versioned event/rule/evidence/context snapshots, separate user state CAS, canonical in-app notification linkage, suppression-preserving history,24h cooldown/max10/day/mute/snooze and optional durable discreet Expo outbox. Acceptance != delivery; external ambiguous push retry may duplicate, documented separately.
- Added additive local migration19/config backup/syncv6, compatible v1–v5, guarded generic sync/CAS and dependency ordering. Operational state excluded from editable restore; explicit new-rule clone for unmatched restored versions. Migrations1–18 unchanged.
- Added Intelligence → Alerts / Monitoring editor/history/digest/evidence/current-state UI, foreground zero-AI checks and explicit validated monitoring-v1 interpretation / AgentRun v6. LOCAL evaluations never produce/promote global events. Existing theme/navigation/notification center reused.
- Final PASS:662 tests (338 domain,79 SQLite,245 relay), lint/typecheck, relay build, web export and Chromium151 local E2E. Required migration rollback, backup/sync/auth, restart/lease/dedupe/cooldown/episodes/quota, zero automatic AI, read-only Thesis/Portfolio/Saved monitoring and ledger/linkage checks passed. No skipped tests; no mobile unit coverage claim.
- Commits:0a3662c domain,753c8df persistence,bfe47a9 evidence/audit,e9ad6b0 relay/scheduler,cd99527 UI/sync/E2E. Continuity closure committed separately.
- Eleven continuity documents updated. FMP/AI keys/model absent; live NOT VALIDATED. Native push/E2E/connected browser and commercial rights pending separately. No dependencies/providers/paid plans/production migration/deploy/PR/push/trading/Phase7; master spec unchanged.

## 2026-10-08 — Phase5 Opportunity Scout (user approved)

- Implemented manual configured-universe Scout across all12 categories, required capability gaps, numeric/unit-aware PASS/FAIL/UNKNOWN/NOT_APPLICABLE filters, fixed-weight scout-ranking-v1 dimensions and compatible cohort ranks. Missing values/scores remain null; no implicit renormalization or return prediction. Verified underlying/SIC representations are grouped without inventing local quotes or merging holdings; existing positions remain potential ADD context.
- Extended existing Research technical output with optional actual engine metrics, without relaxing adjusted dataset contracts. Reused curated thematic sources/relations/bottlenecks, with manual/AI hypotheses distinct from verified facts; resolved bottlenecks cannot create an advantage. Runtime fixtures rejected.
- Added separate SavedOpportunity mutable states, scoped audit and migration18 with active uniqueness/scoped asset FK/visibility index. Existing1–17 SQL unchanged. Older backups default[], restore is atomic/idempotent, syncv5 retains compatible v1–v4 subsets and managed thesis protections.
- Added authenticated default-off development Scout routes and immutable OpportunityRun v5. Explicit enrichment stays profile/EOD only, max10 assets and20/user/24h reservations within shared global250. Persistent screening/AI quotas, action/inference claims, cancellation and15min fingerprint cache prevent repeated fresh dispatch. Input/context/output budgets are enforced, no tool loop or paid fallback. Unknown cost remains null, including zero-token/cache runs; no USD hard limit without verified pricing.
- Explicit handoff revalidates fresh Research/category/strategy and actual Portfolio/Risk/Decision, then produces a real PortfolioRun for the separate intention-only proposal action. No automatic proposals, ledger or thesis changes. Corrected a real Phase3 schema inconsistency that rejected legitimate zero-holding strategy positions (ADR-019); trade quantities/prices remain positive.
- Added Intelligence → Opportunities with local zero-token screen/filter/gap/risk/provenance display, explicit enrichment/AI, reversible save/dismiss/snooze, Research/Thesis links and separate proposal confirmation. Browser flow includes retained Phase4 thesis/thematic behavior and reload persistence.
- Final PASS:626 tests (323 domain,77 SQLite,226 relay). Required tests cover migration17→18/rollback/populated legacy, backup/sync, auth/isolation, ranking/filter, token/rate/cache/concurrency/idempotency, explicit positive fixture-only handoff and stale rejection, and unchanged ledger. Lint/typecheck, relay build, web export and Chromium151 local browser E2E passed. No skipped/disabled tests; mobile unit script has no tests. Scope and limits in IMPLEMENTATION_STATUS.md.
- Commits: b1deacf (zero-holding contract), f5ae612 (Scout domain/ranking), a8ea0e5 (saved persistence/recovery), b3c0688 (relay/audit/budgets/handoff), ae29b75 (Opportunities UI/E2E),51691d8 (unknown allocation remains null). Documentation closure follows separately.
- Updated all11 continuity docs; FMP/AI keys/model absent, live NOT VALIDATED. Native/connected multi-device browser and commercial entitlement remain pending separately. No dependencies, new provider, subscription, production migration/deploy/push/PR, monitoring/chat/launcher/broker/trading or Phase6.


## 2026-10-08 — Codex — Phase 4 Investment Thesis + curated thematic Research TESTED

- Added additive thesis content/lifecycle/assessment, immutable ordinal revisions, original baseline preservation, structured conditions/targets/evidence and explicit effective association. Removed latest-thesis guessing and timestamp overwrite for managed history; strengthened backup ancestry and remote atomic CAS.
- Added migration 17 without changing migrations 1–16; SQLite revision immutability, backup/defaults/sync v4 and old-client guards. Manual editor drafts/reasons survive conflicts; local and connected confirmation paths are distinct.
- Added deterministic normalized reevaluation, missing/stale/qualitative states, explicit bounded thesis-v1 AI redaction diffs, versioned v4 audit and accept/reject decisions. AI never automatically edits status/targets/conditions/strategy/ledger.
- Research links current/new thesis; Portfolio uses explicit association/lifecycle/critical compatible-condition assessment with existing Risk/Decision/sizing guards. No automatic execution.
- Added curated thematic Research: attributed primary sources, structural/cyclical/speculative trend, payer/payee causal chain, second/third-order hypotheses/substitution, bottlenecks, catalysts/conditions, financial/peer metrics, explicit compatible valuation scenarios and cross-sector holding exposure. Research priority is evidence coverage; missing inputs retain NO_RECOMMENDATION. No discovery/Scout/provider/crawler.
- Added deterministic evidence diff and confirmed attachment/new thematic thesis through existing revision history, with traceable USER_REPORTED sources. Opening is zero AI; explicit thematic reasoning/cache/audit uses the separate installed AI transport.
- Final PASS: pnpm check — 598 tests (domain 310, SQLite 74, relay 214), lint/typecheck; relay build; web export; Chromium 151 local thesis/thematic flow, persistence and zero automatic AI calls. Migration compatibility, backup/sync, concurrent head conflicts, ownership/isolation and mock AI acceptance/rejection covered. No disabled/skipped tests; mobile unit script has no tests.
- Corrected restored-device canonical workspace mapping at the sync/Agent boundary; preserved immutable revision and managed-thesis authorship. A real HTTP test restores a second device and confirms an edit against the canonical head. Native/connected browser recovery remains unrun (ADR-017).
- Implementation commits: 2c1f547 (domain), e65dba7 (storage/recovery), c7efa5b (portfolio guards), 54875a2 (relay/audit), cb1cd6a (restored-device scope/provenance), 43854b8 (UI/browser).
- Evidence: /tmp/siena-phase4-check.log, /tmp/siena-phase4-relay-build.log, /tmp/siena-phase4-web-export.log, /tmp/siena-phase4-browser-final.log; screenshots /tmp/siena-phase4-browser-final/.
- Eleven continuity documents updated; Phase 4 closed as TESTED within development/testing scope. Live FMP/AI remain pending absent credentials/model. No packages/plans/providers, production migration/deployment, PR/push or Phase 5.

## 2026-10-08 — Codex — Phase 3 Portfolio Intelligence TESTED

- Implemented personal explicit account/base-currency selection without persistent Portfolio; deterministic FIFO/cash/NAV/exposures, verified underlying grouping and explicit partial coverage.
- Added editable DEFAULT_POLICY / USER_CONFIGURED, risk/headroom/sizing/aggregate decision guards; no guessed targets/confidence, no execution or automatic thesis changes. Accounting cash remains distinct from settled buying power.
- Added migration 16 (risk policies, optional strategy target and FX base), atomic backup/restore and sync v3 compatibility. Migrations 1–15 unchanged. Corrected existing cross-currency conversion to round once; JPY/USD/MXN regression tests pass.
- Added explicit bounded portfolio reasoning, v3 audit evidence and proposal intention with fresh quotes/FX, snapshot/ledger revalidation, idempotence and owner isolation. Legacy Agent/Research/quick-entry compatibility retained.
- Added Investments → Intelligence → Portfolio, policy editor, availability/provenance, Research navigation and explicit AI/proposal actions. Opening/navigation consumes zero tokens.
- Final PASS: pnpm check — 547 tests (domain 280, SQLite 66, relay 201), lint/typecheck; relay build; web export. Includes migration compatibility/rollback, backup/sync, authorization/isolation, risk/decision and multicurrency scenarios. No disabled/skipped tests.
- Chromium 151 local browser flow passed: explicit accounts, accounting cash, DEFAULT_POLICY → USER_CONFIGURED persistence, Research link and zero automatic AI calls. Native/connected live workflows unrun. Initial harness forced reload before deferred IndexedDB flush; corrected test timing without app persistence changes.
- Keys absent: FMP live profile/EOD and AI live NOT VALIDATED. Runtime retains unavailable/degraded mode; Basic only, no premium or fixture recommendations. Commercial rights remain UNVERIFIED.
- Implementation commits: 4759b69 (FX), 0d1cfed (contracts/engines), 773c5aa (risk/currency tests), 5693fc1 (persistence/recovery), 89a230d (relay/evidence), 9630813 (UI/browser).
- Updated all eleven continuity documents; master unchanged. Small descriptive commits; no dependency/provider/subscription, production migration, push, PR or deploy. Stop before Phase 4.
- Temporary evidence: /tmp/siena-phase3-check.log, /tmp/siena-phase3-relay-build.log, /tmp/siena-phase3-web-export.log, /tmp/siena-phase3-browser-final.log.

## 2026-10-07 — Codex — Phase 1 start

Branch: feat/siena-agent-phase-1. Starting commit: f3d77fa.
- Read master spec completely; inspected current code and recent commits; initial git status clean.
- User approved personal-workspace scope, workspace + explicit brokers, separate legacy AI contract, and provider comparison before real adapter.
- Added eleven continuity documents. No modifications to master spec.
- Baseline: pnpm check PASS (410 tests: domain 215, SQLite 50, relay 145); lint/typecheck PASS; relay build PASS; web export PASS. Mobile script has zero unit tests.
- Contracts and technical engine: 11 targeted tests PASS; domain and workspace typecheck PASS. Provider selection still pending. No live AI/market request.
- Provider pricing/docs fetches failed with proxy HTTP 403; current prices/entitlements remain unverified.
- No breaking changes, Phase 2 work, dependencies installed, or provider requests with credentials.

## 2026-10-07 — Codex — Provider-independent Foundation

- Added personal-only InvestmentIntelligenceService, strategy/thesis repositories, additive local migration 14, precise monetary strings, audits and atomic backup/sync restore. Migrations 1–13 unchanged; upgrade/idempotency and memory/SQLite contracts tested.
- Added allowlisted AgentRun/proposal schemas and owner-scoped encrypted relay evidence; immutable runs, proposal idempotency, matching evidence and accept/reject decision semantics. No public evidence creation or generation endpoint. Account erasure removes evidence; acceptance leaves ledger unchanged.
- Added sync capability negotiation for legacy-client compatibility and one full recovery pull on upgrade. New clients retain local data when an old relay cannot accept new tables.
- Added SIENA_AGENT_ENABLED=0 deployment example; no production migration or deployment performed.
- Final pnpm check PASS: 437 tests (domain 231, SQLite 56, relay 150), lint and all workspace typechecks PASS. Relay build and web export PASS. Mobile has no unit tests; native/browser runtime/e2e for this change not run.
- Initial new relay fixtures failed due to wrong device ID format/missing erase timestamp; corrected and rerun. A test listener lint issue was corrected; final aggregate check passed with no disabled tests.
- Logs: /tmp/siena-agent-final-check.log, /tmp/siena-agent-final-build.log, /tmp/siena-agent-final-web.log. Baseline: 410 tests; delta: 27 tests.
- Provider comparison is provisional: current price/quota/license verification blocked by proxy 403. No real OHLCV or live Agent AI adapter; Phase 1 stays IN_PROGRESS, Phases 2–8 NOT_STARTED.
- Commits: 8fdcc42 (decisions/handoff), dd6a1b6 (contracts/technicals), bf816ec (local persistence), e325c8a (relay evidence/sync). Final handoff follows as a separate documentation commit. No push or PR.

## 2026-10-07 — Approved market scope update

- Recorded US NYSE/Nasdaq/NYSE American, Mexican BMV/BIVA and SIC holdings scope in ADR-007 and provider acceptance criteria.
- Distinguished original listing, holding venue, symbols, quote/underlying/portfolio currencies, stable assetId/ISIN and provider mapping. Identified current ticker uniqueness/lookup as incompatible; migration/design remains pending.
- Documentation-only update: no runtime, migration, dependencies or provider selection changes. Prior 437-test validation remains applicable to unchanged code; no new tests required.

## 2026-10-07 — Data budget and provider evaluation gate

- Recorded target 100 USD/month, ceiling 150 USD/month and exact data priority in ADR-008.
- Updated FMP/Twelve Data/Finnhub comparison, one/two-provider planning allocations, conditional principal/alternative, license/coverage gaps and composition/fallback semantics. No current plan prices or real exchange coverage claimed.
- Rechecked official pricing, coverage, terms and FX endpoint; all returned proxy tunnel 403. Commercial verification remains blocked; no provider selected, subscribed or adapter implemented.
- Documentation-only; git diff --check passed. Prior 437-test validation applies to unchanged runtime; no dependencies, migrations, network settings or Phase 2 work.

## 2026-10-07 — Explicit provider evidence matrix

- Added capability-by-provider matrix with CONFIRMED/PARTIAL/UNVERIFIED/NOT SUPPORTED definitions and source access register. All cells UNVERIFIED; ten official pricing/docs/exchanges/terms reads returned proxy tunnel 403. No prices/coverage/rights inferred; no fourth candidate.
- Suspended earlier provider preference pending evidence; recorded ADR-009 and no-code gate. Updated NEXT_STEPS/status/issues. Documentation only; git diff --check passed; no runtime tests rerun because code unchanged. Prior 437-test result unchanged.

## 2026-10-07 — FMP Basic development/testing (ADR-010)

- User selected FMP Basic for evaluation only: 250 calls/day, EOD historical and reference/profile; no plan contracted. Prior no-code/provider gate lifted for Phase 1 testing, not commercial display.
- Implemented isolated FmpBasicDevelopmentProvider: validated EOD price series (not fabricated OHLCV), profile, explicit internal/original US identity, capability detection/runtime denial, bounded cache/coalescing, sanitized typed errors, cancellation/timeout, labeled bounded stale fallback.
- Persistent rolling 24h quota uses existing server_settings with atomic reservation across restarts; max 250 or lower. Failed dispatches count; storage corruption/rollback fails closed. Conservative local 6/minute burst, no automatic retry/paid fallback.
- Development factory off by default and refuses production; no public route or legacy quote-chain changes. Updated env example with development-only mode/key. No dependencies, production migrations, paid features or live API calls. Key absent; endpoint/entitlement live validation remains UNVERIFIED.
- Twelve Data Basic is optional and not implemented; no needed incremental value now. Adjusted technical fixtures keep Foundation independent of premium entitlement. Commercial license/caching/display/redistribution evidence remains unresolved and must be reevaluated before Phase 2.
- Validation PASS: pnpm check (449 tests: domain 231, SQLite 56, relay 162), lint, all typechecks; relay build PASS; git diff --check PASS. New 12 relay adapter tests use mock upstream. Fixture future-date and regex lint issue corrected before final passing checks. No skipped/disabled tests. Web/native/e2e not rerun (no UI changes); prior web export passed.
- Logs: /tmp/siena-fmp-final-check.log, /tmp/siena-fmp-final-build.log, /tmp/siena-fmp-tests.log. Code commit d7fbf8b. Separate handoff commit follows; no push/PR.

## 2026-10-07 — Phase 1 Foundation completed (development/testing)

- Implemented stable Asset.identity: original ticker/market/underlying currency/ISIN, explicit provider mappings and account-specific holding venues. SIC distinct from original exchange, quote/portfolio/underlying currencies separate. Stable IDs/FIFO preserved; duplicate tickers require explicit assetId. Guard prevents resolved subyacente reassignment or loss/change of known ISIN. Legacy null identities remain unresolved, no inference.
- Added migration 15 nullable identity JSON and listing/currency unique index. Original migrations 1–14 untouched. Tested populated v14 upgrade, failed migration column/index rollback, repeatability and FK integrity; memory/SQLite backup round trip and atomic missing references.
- Added sync v2 capability negotiation: old clients skip identified assets/dependents while cursor progresses, server rejects metadata loss, new client checks server support and performs recovery pull. v1 strategy/thesis requests remain compatible. Owner isolation tests added.
- Completed separate Anthropic Agent SDK transport: explicit key/model, exact context/full prompt token preflight, output budget/Zod/usage/cache token accounting, typed refusal/truncation/cancel/failure, no automatic retries/fallback. Legacy ClaudeAi and quick-entry unchanged; no paid AI requests or generation route.
- Failed AgentRun can preserve over-budget usage for audit, without READY recommendation/proposal. Acceptance remains intention only; unchanged-ledger tests retained.
- FMP Basic remains dev/testing provider; canonical FMP_API_KEY alias supported, ORIGINAL identity accepted, LOCAL/mismatched mappings rejected. FMP_API_KEY and SIENA_MARKET_FMP_KEY presence checks both absent: live profile/EOD NOT RUN, no fabricated result. Premium capabilities fixtures, no Foundation blocker. No Twelve Data/paid plan/Phase 2.
- Corrected nullable target-return SQLite codec; regression assertion preserves null in memory/SQLite.
- Final checks PASS: 467 tests (domain 235, SQLite 62, relay 170), lint/typecheck, relay build, web export, migration and authorization/isolation tests. Mobile unit script has no tests; native/browser e2e unrun. No tests disabled/skipped. New sync auth fixture password corrected; final runs passed.
- All eleven continuity docs updated. Phase 1 complete within mocked/development scope; live FMP/AI certification, commercial licensing and future Research remain pending explicitly. No dependencies, production migration/deploy, push or PR.
- Commits: c78f903 (identity/migration), db2ca11 (sync v2), 6aca9a1 (AI/audit). 97ac8a9 (identity guard/nullable target codec). Final handoff follows separately.
- Logs: /tmp/siena-phase1-completion-check.log, /tmp/siena-phase1-final-build.log, /tmp/siena-phase1-final-web.log, /tmp/siena-phase1-migration-isolation.log and /tmp/siena-phase1-provider-audit.log (temporary). Stop here; next phase needs user authorization.

## 2026-10-07 — Phase 2 Research (user approved)

- Added ResearchReport origins/status/freshness and structured nullable AI assessments; no target/confidence/sizing fields. Missing critical evidence enforces NO_RECOMMENDATION, without changing legacy proposal contracts.
- Added provider-independent deterministic Fundamental Engine: normalized periods, annual/TTM, revenue/EPS YoY/QoQ/acceleration, margins/FCF/debt/cash/ratios/ROE/ROIC, guidance, earnings surprises and industry/currency peer medians. Fixtures strictly test-only; Technical Engine unchanged and integration rejects EOD/unadjusted input.
- Added personal context/orchestrator, separate versioned Spanish prompt, strict owner/workspace/account/asset boundary, profile/EOD capabilities/freshness/provenance and degraded runtime. Explicit AI only; compatible successful reasoning cache 15min with zero new tokens on reuse.
- Added additive ResearchRun v2 in existing encrypted agent_runs; no fabricated price/position, legacy decoder retained, immutable own history and unknown failed usage nullable. No new SQL migration or editable sync table.
- Added authenticated development preview/analyze/history routes, default-off Research flag/production factory gate and 3/min analysis limit. Existing ClaudeAi/quick-entry/quotes unaffected; no providers/dependencies/plans or tool loop.
- Added Investments → Intelligence → Research → assetId UI, explicit brokerage selection/local catalog, identity/listing/currency/venue, profile/EOD chart/status, unavailable sections/local strategy/thesis fallback, explicit Analyze. Normal frontend rejects mock-origin reports.
- FMP and Agent AI env names absent; no live requests, paid calls or certification. Commercial provider matrix remains UNVERIFIED. Expo docs blocked 403; installed declarations/patterns checked. Browser executable absent, native/browser runtime tests unrun.
- Final checks PASS: 500 tests (domain 251, SQLite 62, relay 187), lint/typecheck, relay build, web export; includes existing migration upgrade/rollback/repeatability/backup and authorization/isolation suites. No tests disabled/skipped; mobile unit script has no tests. Browser/native runtime unrun.
- Commits: 5aa51b6 (contracts/fundamentals), 3efdf08 (integration/versioned evidence), 071db8f (authorized orchestration/audit), 62b007f (Research UI); final documentation handoff committed separately.
- Logs: /tmp/siena-phase2-completion-check.log, /tmp/siena-phase2-final-relay-build.log, /tmp/siena-phase2-final-web-export.log (temporary). All eleven continuity documents updated. Phase 2 TESTED / COMPLETED within approved development/testing scope; stop before Phase 3. No dependencies/subscriptions/new providers/migrations/deployment/push/PR.

## 2026-10-09 — Agent relay routing/configuration and error recovery

- Added existing-relay nginx forwarding for /api/agent/ with rate/body/time limits and unbuffered SSE; generic unknown API remains404.
- update.sh passes deploy/siena/.env to Compose. Allowlisted module modes and separate Agent AI settings reach relay only. Explicit production opt-ins reuse existing services; development flags and FMP Basic remain blocked in production. Require existing encryption key when production Agent is enabled.
- Distinguish authenticated disabled global/module503 codes from real404/auth401/403/quota/conflict. Preserve exported RelayError identity and existing HTTP client; retain safe diagnostics and handle malformed/non-JSON error responses.
- Spanish availability/loading/retry in Agent, Scenarios and Asset Research; no implicit AI on retry. Preserve local accounting, cached conversation and drafts through proxy404; clear recovered errors. Research distinguishes missing original mapping and unavailable provider without invented data or relaxed indicators.
- Added production-mode HTTP/contract/owner/account/shared tests, deployment wrapper/Compose/proxy checks, typed-error tests and browser regressions for404/401/503/502 with real relay recovery. No migrations/dependencies/providers/trades or live certification.

Reconciled with latest main4be70f2: retain multi-device personal scope/sync, gzip/static transitions, central redacted logs and migrations20–21. Client diagnostics reuse existing diag/reportClientError with safe Request IDs.


## 2026-10-09 — Register Scout/Research candidates without purchases

- Shared personal-workspace candidate form in Research and Opportunities; explicit original listing/currency, optional ISIN and stock/ETF. Reuses InvestmentService, auditing, sync and backup. No provider mapping inferred or position/price recorded.
- Preserve existing and unresolved legacy assets; separate original listing/currency; reject SIC as original exchange. Newly registered Opportunity candidate is selected for MANUAL screening.
- Explicit global-discovery unavailable state pending capable SaaS-licensed provider, plus explanation for screening/session/evidence restrictions on Analyze.
- Added browser no-trade/price/AI, duplicate/cancel/listing/reload/backup regressions and relay backup/sync/auth-isolation regression. No dependencies, contracts, migrations or new providers.


Reconciliation with main d1e9d86: preserve existing watchlist/stock pages, chart/study/export/navigation changes and migrations. Research/Opportunities link to the existing /watchlist. WatchItem currently stores symbol/currency/targets without original exchange or assetId: do not infer a registered asset or SIC underlying from ticker alone, or duplicate its list/service. Candidate entry registers the explicit catalog identity only; no automatic watchlist conversion or alert target generation.


Validation on reconciled main d1e9d86: pnpm check PASS (871 tests:418 domain/79 SQLite/374 relay), lint/typecheck, relay build and web export. New browser research-candidates flow PASS: registration/cancellation/duplicate protection, original listing separation, no changes to ledger/quotes/strategy/thesis/proposals, reload and backup, local Scout with honest missing data, no Agent/AI/market calls. HTTP regression includes restored backup, synced candidate without position, owner/shared isolation and unchanged ledger cursor. No native/live AI/live market or production authenticated validation claimed. Evidence: /tmp/siena-candidates-{check,relay-build,export,e2e}.log; screenshots:/tmp/siena-candidates-e2e. Initial sandbox blocked loopback listeners; rerun with permitted local test execution passed.

Existing opportunity-scout browser regression also PASS on updated main, including thesis creation/immutable revisions, thematic evidence, conservative filters/null rankings, reversible saves, reload and zero automatic AI. Evidence:/tmp/siena-candidates-scout-regression.log.

## 2026-10-10 — Rediseño de la interfaz de Siena Agent (solo presentación)

Sin cambios de lógica, rutas, esquemas ni servidor. El logo de Inicio sigue abriendo `/agent` (`SienaAgentLauncher`).

- `/agent`: chat con burbujas, sugerencias como chips (no envían solas), compositor fijo abajo («Mensaje para Siena» / «Enviar a Siena» conservan su nombre accesible), estados en español (`features/agent-ui.tsx`: `DATA_QUALITY`, `AI_STATE`, `RECOMMENDATION`), evidencia plegada («Ver de dónde salió») y opciones secundarias en «Más opciones».
- `/investment/intelligence` ahora se llama «Herramientas de inversión»: nueve herramientas agrupadas por lo que la persona quiere hacer.
- «Ask Siena» → «Preguntar a Siena» en todas las pantallas; títulos de pantallas de inversión en español.
- Selectores de e2e actualizados (`agent-chat`, `agent-availability`, `advanced`, `investment-thesis`, `portfolio-intelligence`): `IA no disponible`, `Preparar alerta`, `Reintentar conexión` y `Más opciones` (abrir antes de `Eliminar conversación` / `Ver portafolio local`), `Mi portafolio`, `Mis tesis`, `Análisis avanzado`, `Investigar una acción`, `Historial de revisiones`.
- **No se ejecutaron** las cadenas e2e largas tras este cambio (solo capturas con el servidor de pruebas). Correr `agent-chat.mjs` y `agent-availability.mjs` antes de dar por cerrado.
- Pendiente (segunda etapa): códigos en inglés visibles en Oportunidades, Alertas, Tesis y Portafolio (`UNKNOWN`, `WATCHING`, `PRICE_BELOW`, «0 tokens»…); traducirlos exige actualizar los e2e que los verifican.
