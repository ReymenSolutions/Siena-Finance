# Siena Agent Changelog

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
