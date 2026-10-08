# Next Steps

Last updated: 2026-10-08 (America/Mexico_City)
Branch: feat/siena-agent-phase-1
Current phase: Phase5 TESTED / COMPLETED within development/testing scope. Stop before Phase6.

## Exact stopping point

Opportunity Scout v1 is manual: “Scout sobre universo configurado y evidencia disponible”. Select registered assets from known assets, actual open holdings, existing WATCHLIST strategies/saved WATCHING states, manual selection or attached curated thematic Research. No complete market scan. All twelve categories expose required capabilities and honest AVAILABLE/PARTIAL/UNAVAILABLE results. Deterministic screening consumes zero AI tokens. UNKNOWN is neither PASS nor FAIL; absent/incompatible/stale metrics remain null. Fixed-weight scout-ranking-v1 is disclosed by dimension and compatible cohort; missing dimensions keep total/rank null, without weight renormalization or expected-return claims.

Explicit enrichment collects only existing profile/EOD capabilities; at most10 assets, with bounded exploratory collection when no category yet ranks. Explicit “Analizar con Siena” uses at most5 deterministically shortlisted candidates and authorized evidence. AI cannot discover the universe, calculate/filter/rank, execute tools, change policy or elevate provenance. Manual thematic sources remain USER_REPORTED; hypotheses never become confirmed facts automatically. No runtime fixtures or fabricated fundamentals/adjusted technicals.

SavedOpportunity is separate portable mutable metadata with SAVED/WATCHING/DISMISSED/SNOOZED/IRRELEVANT and reversible state. Snooze only affects manual visibility. Saving does not create a thesis, strategy, proposal, notification or job. Server OpportunityRun v5 remains immutable encrypted audit outside editable backup/sync; the latest device-local report is KV convenience, not portable evidence.

An explicit candidate handoff rechecks category evidence, current real Research, account/strategy, fresh Portfolio and existing Risk/Decision. It creates a real validated PortfolioRun only when eligible; the separate “Confirmar Crear propuesta” uses the existing intention-only proposal path. No automatic proposal, execution, ledger or thesis modification. Complete evidence is generally unavailable under current Basic capabilities, and actionability stays conservatively blocked/partial.

## Development setup and use

No new dependencies, provider, paid plan or onboarding configuration required. Existing Node/Corepack/Chromium setup works. Flags remain off by default and evaluation factories reject production:

- SIENA_AGENT_ENABLED=1 for authenticated personal Agent routes.
- SIENA_AGENT_SCOUT_MODE=development for Scout relay routes.
- SIENA_AGENT_RESEARCH_MODE / SIENA_AGENT_PORTFOLIO_MODE / SIENA_AGENT_THESIS_MODE=development retain previous flows; enable Portfolio mode for the separate existing proposal route.
- SIENA_AGENT_MARKET_MODE=development plus secure FMP_API_KEY or SIENA_MARKET_FMP_KEY for profile/EOD enrichment.
- SIENA_AGENT_AI_KEY and SIENA_AGENT_AI_MODEL configure the separate explicit AI transport; legacy ClaudeAi/quick-entry unchanged.

Use Investments → Intelligence → Opportunities. Opening reads local state and uses zero tokens. Select BROKERAGE accounts/universe/categories/strategy/horizon and optional unit-aware filters/ranking dimensions. Exceeding100 assets requires reducing selection, never silent truncation. Local sessions screen/save without a relay. Connected sessions require synced account/asset/strategy dependencies; network errors do not silently change a remote action into a local confirmation. Research and Thesis links use stable asset IDs.

Limits configurable downward within server caps: universe100, shortlist30, enriched10, AI5, returned20. AI per candidate context2500/input3500/output700; total input17500/output3500/run, <=2 AI runs/user/24h. Relay screening <=10/user/24h. Scout FMP <=20 dispatch reservations/user/24h within existing shared global250 and burst guards. Cache TTL15min; persistent claims/counters prevent duplicate fresh inference and survive restart. Corrupted counters/clock rollback fail closed. Failed dispatches count conservatively. Unknown estimatedCostUsd stays null, including cache/zero-token runs; no USD hard limit until verified pricing.

## Persistence and recovery

Upgrade relay for sync investment-intelligence-v5 before new clients. Migration18 adds SavedOpportunity only; historical1–17 unchanged. Backup accepts older missing arrays, validates refs atomically and restores IDs idempotently. v1–v4 receive compatible subsets/cursor progress and cannot push saved rows; v4 retains managed thesis support. Thesis revision/head CAS, immutable authorship and restored-workspace alias behavior remain intact. Disable feature flags for operational rollback and retain additive data/history; no destructive downgrade or production migration applied.

Interrupted action with the same key returns conflict rather than repeating inference. Concurrent equivalent candidate inference may temporarily degrade until completed cache is available; failed claims expire after15min. Review the owned run by known ID/new explicit action as appropriate; no automatic retry. Saved state/note sync uses existing timestamps and can select one concurrent edit; immutable thesis ancestry is separate. Existing Portfolio/thesis latest100 evidence lookup can conservatively omit older Research; Scout itself fails explicitly above5000 owned runs instead of truncating.

## Validation

Final PASS:626 tests (323 domain,77 SQLite,226 relay), lint/typecheck, relay build, web export and Chromium151 local browser E2E. Detailed scope/limits in IMPLEMENTATION_STATUS.md. Commands:

```bash
export PATH=/workspace/.cache/bin:$PATH COREPACK_HOME=/workspace/.cache/corepack EXPO_NO_TELEMETRY=1
cd /workspace/Siena-Finance
pnpm check
pnpm --filter @siena/relay build
pnpm --filter @siena/mobile web:export
```

Browser: e2e/opportunity-scout.mjs includes the existing thesis/thematic flow, local conservative Scout states, reversible save/visibility and reload persistence, with zero automatic AI calls. Domain/SQLite/real relay suites cover filters/cohort ranking/SIC grouping/thematic provenance, migration17→18/rollback/legacy preservation, backup/syncv1–v5, auth/isolation, budgets/cache/concurrency/idempotency, explicit positive fixture-only handoff and stale rejection, and unchanged ledger. Mobile unit script contains no tests and is not counted. Temporary logs/screenshots under /tmp/siena-phase5-*.

## External validation and next authorization

FMP_API_KEY / SIENA_MARKET_FMP_KEY / SIENA_AGENT_AI_KEY / MODEL remain ABSENT. Live FMP and AI NOT VALIDATED. When securely configured, perform only one original-listing profile and one EOD smoke within existing quota/cache; AI smoke must be an explicit bounded action with compatible evidence and sanitized usage/result logging. Do not infer live success from fixture tests.

Native iOS/Android and connected multi-device browser/recovery remain unrun. Commercial provider prices/coverage/retention/display/redistribution rights remain UNVERIFIED; free/personal plans are not assumed SaaS licensed. No new provider or plan. Data target $100/hard ceiling $150 monthly does not authorize purchase.

Stop after Phase5. Phase6 monitoring/scheduled scans/events/alerts, Agent Chat/tools, global launcher, broker integration/trading, source retrieval/verification, new providers/plans and production deployment require separate authorization. Do not begin automatically.
