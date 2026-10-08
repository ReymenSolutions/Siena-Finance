# Next Steps

Last updated: 2026-10-08 (America/Mexico_City)
Branch: feat/siena-agent-phase-1
Current phase: Phase 3 TESTED / COMPLETED (development/testing). Stop before Phase 4.

## Exact stopping point
Personal portfolio analytics, editable risk policy, deterministic Risk/Decision/Position Sizing engines, versioned portfolio audit/proposal intent, migration 16, backup/sync v3 and Portfolio UI are complete. No persistent Portfolio, Scout, monitoring, chat/tools, launcher, trading or automatic thesis writes.

Opening Portfolio or Research consumes zero AI tokens. Portfolio preview reads synchronized ledger and existing audited Research/cache; it does not silently fetch market data. Explicit analysis may use configured AI, but all final actions pass deterministic guards. Missing critical evidence remains NO_RECOMMENDATION. Basic cannot supply complete fundamental/adjusted technical evidence; no fixture substitution at runtime.

## Development setup
Use the saved cloud toolchain; no dependency installation required. Flags off by default:
- SIENA_AGENT_ENABLED=1 enables existing Agent routes.
- SIENA_AGENT_RESEARCH_MODE=development enables Research outside production.
- SIENA_AGENT_PORTFOLIO_MODE=development enables Portfolio outside production.
- SIENA_AGENT_MARKET_MODE=development enables the existing FMP Basic factory when a secure FMP_API_KEY or SIENA_MARKET_FMP_KEY exists.
- SIENA_AGENT_AI_KEY plus SIENA_AGENT_AI_MODEL configure the separate Agent AI contract; legacy quick-entry remains separate.

Sync owned personal assets/accounts/transactions/settings first. Select live BROKERAGE accounts explicitly and analysis currency; configure original/local identity and compatible listing quotes explicitly. Local UI works without paired relay. Policy edits need sync before relay analysis. Unknown identity/sector/FX or stale quotes do not become safe inputs.

## Pending live validation — not a development completion blocker
Keys remain absent. FMP profile/reference and EOD live smoke NOT RUN. When securely configured, perform at most one profile and one EOD request for an explicit original listing; respect quota/cache, no premium probes or unnecessary retries; record real results without secrets.
AI live structured output/token counts remain NOT VALIDATED. Future smoke requires an explicit bounded action and secure key/model. Native and connected-relay browser scenarios also remain unrun.
Commercial prices, market coverage and cache/display/redistribution rights remain UNVERIFIED. No subscription/provider addition; target $100 and hard ceiling $150/month, and no assumption that free/personal plans allow SaaS redistribution.

## Verification
```bash
export PATH=/workspace/.cache/bin:$PATH COREPACK_HOME=/workspace/.cache/corepack EXPO_NO_TELEMETRY=1
cd /workspace/Siena-Finance
pnpm check
pnpm --filter @siena/relay build
CI=1 pnpm --filter @siena/mobile web:export
```
PASS: 547 tests (280 domain, 66 SQLite, 201 relay), lint/typecheck, builds/export. Chromium 151 local browser flow passed, including persisted USER_CONFIGURED policy and zero AI requests on opening/navigation. Existing browser harness uses /usr/bin/chromium; start scripts/serve-web.mjs with dist-web on 8088 and run e2e/run.mjs with e2e/portfolio-intelligence.mjs. Temporary evidence paths in IMPLEMENTATION_STATUS.md.

## Compatibility / rollback / next authorization
Migration 16 is additive; migrations 1–15 unchanged. Disable evaluation flags to stop runtime evaluation; retain existing and v3 evidence/policies rather than destructive rollback. Legacy clients use sync v2/v1 subsets and cannot silently erase target/FX-base fields. Versioned proposals are opt-in via schemaVersion=3; legacy endpoint clients retain legacy results. Proposal acceptance is intention only.
Phase 4 or expanded providers/execution require separate approval. Do not continue automatically.
