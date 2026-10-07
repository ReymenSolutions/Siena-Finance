# Next Steps

Last updated: 2026-10-07
Branch: feat/siena-agent-phase-1

## Current stopping point
Phase 1 Foundation implemented independently of external providers: separate market/AI contracts, technical-v1, editable strategies/theses, additive local migration 14, backup/sync compatibility and server-owned proposal/run persistence. No Phase 2 work, UI, live AI calls, live OHLCV adapter, recommendation generation or deployment. SIENA_AGENT_ENABLED remains off by default.

## Exact next task
1. Code changes are paused by ADR-009 while provider selection is open. Run git status and read IMPLEMENTATION_STATUS.md, DECISIONS.md, PROVIDERS.md (final evidence matrix) and this file. Do not recreate existing modules.
2. Read ADR-007: exchanges/assets are specified (US, Mexico, SIC holdings). Before real adapters, design compatible stable identity/listing/holding-venue/provider mapping; inspect investments/model.ts, service.ts symbol lookup and assets_symbol index. Preserve existing IDs/FIFO/currencies and explicitly handle ambiguous legacy assets. Read ADR-008: target ≤100 USD/month, ceiling ≤150 aggregated, approved priority order; budget is resolved. Dimension users/instruments/request cadence; verify current official FMP/Twelve Data/Finnhub quotas, adjusted OHLCV/volume semantics, fundamentals coverage and commercial SaaS storage/redistribution rights. Proxy currently rejects official pricing/docs domains with 403; enable those domains in environment settings or supply authoritative plan documentation. Do not request secret values in chat.
3. Stop at the provider approval gate: complete PROVIDERS.md with verified commercial plan cost, real exchange coverage, license limitations, missing data and principal/alternative. Current planning allocations are not prices. Obtain explicit provider/plan approval before a real adapter or subscription. Preserve capability/identity-aware composition and compatible fallback; no assumed Mexican coverage. Existing comparison is provisional and intentionally contains no unverified numeric price/quota.
4. Only after explicit provider/plan approval, implement the selected provider behind packages/domain/src/market/intelligence-provider.ts in the relay. Test normalized adjusted OHLCV, corporate actions, currency/dates, missing/stale data, rate limits, timeouts and sanitized errors. Keep quote/FX fallbacks unchanged.
5. Only after the no-code provider gate is cleared, complete separate live Agent AI adapter against the installed SDK with mock transport tests for structured output, token limits, usage, cancellation and sanitized failures. Keep ClaudeAi/quick-entry unchanged. Do not expose generation or tool writes; authorized context/risk/decision pipeline belongs to Phase 2+ and is not approved yet.
6. Revalidate Foundation and update all continuity documents. Only then assess whether Phase 1 meets completion; obtain approval before Phase 2.

## Important boundaries
No persistent Portfolio. Personal workspace + explicit BROKERAGE accounts. Never authorize relay account data from client workspaceId/createdBy. AgentEvidenceRepository insertion is internal and must remain unavailable to generic client sync. Accept/reject only records intention.
Upgrade relay before clients upload new Intelligence rows. Feature rollback is flag off, not deleting tables. Old backups restore safely; legacy clients skip new tables; upgraded clients do a full recovery pull once. No production migration has been executed.

## Verification and environment
Use existing isolated checkout; no worktree needed. Node 24.19.0 and pinned pnpm 10.33.0 are available. Before commands:
```bash
export PATH=/workspace/.cache/bin:$PATH COREPACK_HOME=/workspace/.cache/corepack EXPO_NO_TELEMETRY=1
mkdir -p /tmp/claude-0
cd /workspace/Siena-Finance
pnpm check
pnpm --filter @siena/relay build
CI=1 pnpm --filter @siena/mobile web:export
```
No root pnpm build script exists. Mobile test script has zero unit tests; native runtime/browser e2e were not executed for this change. Baseline and final counts are in CHANGELOG.md. Logs live under /tmp/siena-agent-{baseline,final}-*.log and may not persist. Existing saved cloud install/start instructions already cover the pinned toolchain, service startup and smoke workflow; no config draft change or publication was made in this session.

## Latest evidence stopping point
ADR-009: retain only FMP/Twelve Data/Finnhub; fourth candidate needs verified Mexico/SIC advantage. Ten official reads failed with proxy tunnel 403; matrix is entirely UNVERIFIED. Do not infer prices/coverage/licenses or ask for approval of an unverified purchase. Next work is documentary verification via accessible official sources or supplied current documentation, followed by explicit provider approval. No code changes until decision closes.
