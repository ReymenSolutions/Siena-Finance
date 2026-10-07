# Next Steps

Last updated: 2026-10-07 (America/Mexico_City)
Branch: feat/siena-agent-phase-1
Current phase: Phase 2 TESTED / COMPLETED (development/testing). Stop before Phase 3.

## Exact stopping point
Research contracts, provider-independent Fundamental Engine, unchanged Technical Engine integration, personal context/orchestrator, explicit AI reasoning, versioned evidence, development endpoints and assetId UI implemented. Runtime FMP Basic remains profile/EOD only. No fixture fallback, portfolio sizing/risk, Scout, monitoring, tools/chat, global launcher or automatic thesis writes. No new providers or paid plans.

## Evaluation setup
Use the existing cloud toolchain and installed dependencies. Server flags are off by default:
- SIENA_AGENT_ENABLED=1 enables existing Agent routes.
- SIENA_AGENT_RESEARCH_MODE=development enables preview/analyze/history only outside NODE_ENV=production.
- SIENA_AGENT_MARKET_MODE=development activates existing FMP Basic factory. Missing FMP_API_KEY / SIENA_MARKET_FMP_KEY leaves capabilities unavailable.
- Optional SIENA_AGENT_AI_KEY + SIENA_AGENT_AI_MODEL configure separate reasoning. Legacy Anthropic/quick-entry settings are not reused.

Without relay access, the UI still shows local identity/strategy/thesis. Server-side Research requires synced owned asset/accounts. Select BROKERAGE accounts explicitly; resolve identity/mapping explicitly before market retrieval. No automatic identity authoring or symbol lookup is added. Normal clients reject MOCK_TEST_DATA reports.

## Live follow-up — not a completion blocker for mocked Research
FMP keys absent: profile/EOD live validation NOT RUN. When credentials exist securely, run at most one profile and one EOD request for an explicit original US/USD mapping, preserve quota/cache, no premium probes/retries; record actual outcomes. Never place keys in chat/logs.
Agent AI key/model absent: live token count/structured response not certified. Future smoke needs bounded explicit reasoning and configured credentials; do not label mocks live.
Commercial prices, per-exchange coverage, retention/cache/display/redistribution rights remain UNVERIFIED. Evaluation flags do not grant a SaaS license. No subscriptions or Twelve Data until separately approved; data budget target 100 / ceiling 150 USD/month.

## Verification
```bash
export PATH=/workspace/.cache/bin:$PATH COREPACK_HOME=/workspace/.cache/corepack EXPO_NO_TELEMETRY=1
mkdir -p /tmp/claude-0
cd /workspace/Siena-Finance
pnpm check
pnpm --filter @siena/relay build
CI=1 pnpm --filter @siena/mobile web:export
```
Final PASS: 500 tests (domain 251, SQLite 62, relay 187), lint/typecheck, relay build and web export; includes migration compatibility/backup and authorization/isolation suites. Outcomes recorded in IMPLEMENTATION_STATUS.md and CHANGELOG.md. Chromium executable absent; browser/native runtime e2e unrun, not implied by web export.

## Compatibility and next phase
Migrations 1–15 unchanged in Phase 2; Research version 2 lives in existing encrypted server agent_runs. Legacy AgentRun remains unchanged and cannot be confused with Research evidence or used to fabricate a proposal. No new local/sync tables. Existing relay-first sync v2/backup rules remain.
Any Phase 3 work requires approval: portfolio risk/cash/concentration/allocation/position sizing. Do not advance merely because Research is complete. Disable flags to stop evaluation; retain data, no destructive rollback.
