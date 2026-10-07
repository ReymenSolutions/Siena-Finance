# Next Steps

Last updated: 2026-10-07
Branch: feat/siena-agent-phase-1

## Current stopping point
ADR-010 authorizes FMP Basic development/testing and supersedes the prior no-code gate for this scope only. No paid plan contracted or commercial provider chosen. Foundation includes market/AI contracts, technical-v1, strategies/theses, additive migration 14, backup/sync compatibility, server evidence and an isolated FMP Basic evaluation adapter. No Phase 2, public market-data display, generation, tool loop or trading. Agent routes default off.

## Exact next task
1. Run git status; read master spec, IMPLEMENTATION_STATUS, DECISIONS (ADR-010) and PROVIDERS. Reuse existing FmpBasicDevelopmentProvider; do not build a second one.
2. If validating live evaluation data, configure SIENA_MARKET_FMP_KEY securely in server development environment, SIENA_AGENT_MARKET_MODE=development and a non-production NODE_ENV. Use developmentMarketFromEnv(env, store) internally; no public route currently wires it. Key absent in current environment. Verify /stable/profile and /stable/historical-price-eod/light against actual Basic entitlement/docs; contracts are currently mock-tested only. Keep requests within persisted rolling 24h cap (250 maximum) and conservative local 6/minute burst. Reuse fixtures if access fails; premium capability unavailable must not block Foundation.
3. Preserve distinction EOD price series versus full/adjusted OHLCV: current Basic adapter returns price/volume only and adjustment UNKNOWN; getHistoricalSeries rejects UNSUPPORTED without network. Technical Engine continues to use adjusted fixtures. Do not fabricate OHLC or call premium fallbacks. Stale cache is explicitly labeled and cannot support future recommendations without risk/freshness policy.
4. Remaining independent Foundation work: separate live Agent AI adapter/mock-transport checks, stable multi-market identity design preserving existing IDs/ledger/backup, and final Foundation completion review. Do not implement Phase 2 orchestrator/research/UI without authorization. Current dev adapter accepts explicit internal identity/original US listing/USD; it does not use the ambiguous legacy ticker lookup or implement Mexico/SIC mappings.
5. Before Phase 2/commercial display, verify FMP Starter/Premium/Ultimate or additional provider: price/monthly versus annual, real US/BMV/BIVA/SIC mapping/adjustments, rights/retention/cache/display/redistribution and aggregate cost target 100 / ceiling 150 USD/month. Official documents remain proxy-blocked; matrix UNVERIFIED. Free/personal evaluation authorization grants no SaaS rights. No subscription without approval.
6. Twelve Data Basic is optional (user-declared free/800 requests/day/US real-time/FX/indicators). Add only when test need demonstrates value; no second adapter exists now. Update handoff after changes.

## Boundaries / deployment
Personal workspace + explicit BROKERAGE selection; no Portfolio entity. Authenticated relay user_id determines ownership, not local workspaceId/createdBy. Evidence writes remain internal; acceptance changes intention only. Upgrade relay before editable Intelligence sync. Rollback flag off, retain additive tables; no production migration/deployment performed.
Evaluation factory disabled by default and refuses NODE_ENV=production; not linked to existing market routes. Quota persists in existing server_settings; cache does not persist across restart. Dedicated dev key avoids uncounted external usage. Cache TTLs are evaluation implementation choices, not commercial rights.

## Verification and environment
Use existing isolated checkout. Node 24.19.0; pnpm 10.33.0. Before commands:
```bash
export PATH=/workspace/.cache/bin:$PATH COREPACK_HOME=/workspace/.cache/corepack EXPO_NO_TELEMETRY=1
mkdir -p /tmp/claude-0
cd /workspace/Siena-Finance
pnpm check
pnpm --filter @siena/relay build
CI=1 pnpm --filter @siena/mobile web:export
```
Mobile script has no unit tests; no native/browser e2e performed for these changes. FMP test suite uses mock transport and fixture data, no API calls. Latest aggregate validation in CHANGELOG. Logs /tmp/siena-fmp-*.log are temporary. Cloud setup instructions already saved; no draft/network/publication change in this session.
