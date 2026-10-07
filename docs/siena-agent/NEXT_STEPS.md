# Next Steps

Last updated: 2026-10-07
Branch: feat/siena-agent-phase-1
Current phase: Phase 1 COMPLETED (development/testing); Phase 2 NOT_STARTED.

## Exact stopping point
Foundation closed with stable listing identity, market/AI contracts, FMP Basic evaluation, separate bounded Anthropic Agent transport, strategy/thesis/proposal/run persistence, technical-v1, migrations 14/15, backup/sync v2, authorization and audit tests. No provider subscription, Twelve Data adapter, Research UI, generation endpoint, orchestrator/context builder, risk/decision/fundamental engines, tools/jobs or production deploy. Existing ClaudeAi/quick-entry/quote flows untouched for unambiguous assets. Stop here and obtain authorization before Phase 2.

## If user authorizes follow-up
1. git status and read master spec + all continuity docs. Reuse existing modules; no second asset identity or FMP/AI implementation.
2. Optional live FMP smoke: FMP_API_KEY and SIENA_MARKET_FMP_KEY absent in this run. Configure key securely in server environment; do not send values in chat. Use internal developmentMarketFromEnv with SIENA_AGENT_MARKET_MODE=development, non-production NODE_ENV, explicit ORIGINAL US asset/provider mapping. At most one profile and one EOD request for a single instrument, reuse cache/quota, sanitize output and report actual outcome. No premium probes/retries/quota waste. Keep live status pending without key/access. Endpoint contracts are mocked; live Basic entitlement not certified.
3. Separate Agent AI factory requires explicit SIENA_AGENT_AI_KEY and MODEL, no implicit legacy config. Transport has two exact token-count requests before one bounded generation, retries 0. Paid network calls were not executed. Future live tests need explicit authorized purpose/credentials; mocked Foundation already passes.
4. Before Phase 2/commercial provider decision, verify current FMP Starter/Premium/Ultimate or complement costs/US/BMV/BIVA/SIC mapping/adjusted OHLCV/research/quotas/rights. Target ≤100 / ceiling ≤150 USD/month aggregate. Public matrix remains UNVERIFIED; free/personal evaluation is not SaaS permission. No paid plan or Twelve Data until separately authorized.
5. Proposed Phase 2 only after approval: scoped compact context + identity-aware UI/market access, fundamental research, risk/freshness/decision validation and orchestrator before any recommendation. Never expose internal evidence writes or pass external untrusted text as instructions. Composite confidence later; acceptance never trades.

## Compatibility to preserve
No Portfolio; personal + explicit BROKERAGE selection. Stable assetId/ledger/FIFO preserved; legacy identity null stays unresolved. Duplicate tickers need explicit assetId in domain APIs, current UI is symbol-only and unchanged. Do not enable duplicate-listing authoring in existing UI before ID-aware integration.
Sync v2 filters identified assets/dependents for old clients, rejects metadata loss, new client pulls from zero once and refuses old-server identity uploads without losing local rows. Upgrade relay first; do not downgrade client binary on enriched data. Rollback flag off, retain migration/data, no destructive drops. Embedded venue/provider mapping validation is application-level. FMP original prices + FX are not observed local SIC quotes.

## Verification
```bash
export PATH=/workspace/.cache/bin:$PATH COREPACK_HOME=/workspace/.cache/corepack EXPO_NO_TELEMETRY=1
mkdir -p /tmp/claude-0
cd /workspace/Siena-Finance
pnpm check
pnpm --filter @siena/relay build
CI=1 pnpm --filter @siena/mobile web:export
```
Final: 467 tests (domain 235, SQLite 62, relay 170), lint/typecheck/relay build/web export PASS. Includes migration upgrade/rollback/repeatability, memory/SQLite authorization/backup and relay isolation/legacy compatibility. Mobile has no unit tests; native/browser e2e not run. Logs /tmp/siena-phase1-completion-check.log, /tmp/siena-phase1-final-build.log, /tmp/siena-phase1-final-web.log, /tmp/siena-phase1-migration-isolation.log, /tmp/siena-phase1-provider-audit.log are temporary. Existing cloud toolchain/start instructions already saved; no new environment draft/network/publication change.
