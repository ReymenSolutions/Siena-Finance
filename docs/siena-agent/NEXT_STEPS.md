# Next Steps

## Current stopping point
Phase 1 started. Approved decisions/handoff and baseline complete. New provider contracts and technical engine have 11 passing targeted tests. Persistence is being integrated; it is not yet a completed feature.

## Next task
Open packages/domain/src/market/provider.ts and DECISIONS.md. Implement separate adjusted OHLCV/capability contracts without changing legacy HistoricalPrice or quote/FX behavior. Then technical-engine and separate AgentAIProvider contracts, followed by strategy/thesis persistence and server-owned proposal evidence.

Do not choose or implement real OHLCV provider before showing comparison; current provider pages are blocked. Do not advance to Phase 2. Preserve personal-only scope and explicit brokers. Do not replace ClaudeAi or quick-entry.

## Verification
Use pinned pnpm via PATH=/workspace/.cache/bin:$PATH and COREPACK_HOME=/workspace/.cache/corepack. mkdir -p /tmp/claude-0 for existing relay migration test. Run pnpm check, pnpm --filter @siena/relay build, and EXPO_NO_TELEMETRY=1 CI=1 pnpm --filter @siena/mobile web:export. No root pnpm build exists.
