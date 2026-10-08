# Next Steps

Last updated: 2026-10-08 (America/Mexico_City)
Branch: feat/siena-agent-phase-1
Current phase: Phase6 — Monitoring TESTED / COMPLETED (development/testing). STOP before Phase7.

## Exact stopping point

Investments → Intelligence → Alerts / Monitoring is implemented: fifteen structured rule contracts, explicit confirmation/CAS, server-authoritative deterministic episodes/history, optional discreet notifications, rule/asset mute/snooze/cooldown, grouped/filterable history/digest and explicit interpretation links. Opening, foreground polling, scheduled checks and notifications consume ZERO AI tokens. AI runs only through an explicit explanation or existing Thesis/Portfolio analysis action. No tools, automatic thesis/target/revision edits, proposals, financial writes, trading, Agent Chat or Global Launcher.

Rules cover price above/below, explicit variation/drawdown, target/invalidation, review due/weakening, concentration/risk/reserve, saved-opportunity changes, earnings, catalysts and dated price staleness. Required capabilities are honest: earnings/provider events UNAVAILABLE; Basic unadjusted prices cannot certify adjusted returns/drawdown or technical invalidation. Qualitative conditions require user review, user-confirmed catalysts are USER_REPORTED. Missing/stale evidence never resolves episodes. First matching EOD is condition observed, not exact intraday crossing. Current immutable rule version/context/evidence remain visible separately from current operational state.

## Development environment and flags

Existing Node24/Corepack/pnpm/Chromium setup reused; no dependencies installed or setup configuration changed. Server flags default off and evaluation factories reject production:

- SIENA_AGENT_ENABLED=1 plus SIENA_AGENT_MONITORING_MODE=development enables Monitoring routes and SQLite scheduler.
- Existing SIENA_AGENT_RESEARCH_MODE / PORTFOLIO_MODE / THESIS_MODE / SCOUT_MODE=development retains approved earlier flows; enable respective routes for explicit destination actions.
- SIENA_AGENT_MARKET_MODE=development and secure FMP_API_KEY (alias SIENA_MARKET_FMP_KEY) enable original US/USD profile/EOD only. No Twelve Data or paid plan.
- SIENA_AGENT_AI_KEY + SIENA_AGENT_AI_MODEL configure explicit separate reasoning; existing cloud opt-out/block remains effective. Legacy ClaudeAi/quick-entry untouched.

Manual checks may fetch after persisted evidence/cache. Foreground checks never fetch vendors; scheduled checks may fetch compatible EOD within budgets. Daily instrument reuse (UTC), durable claims and failures backed off one hour. Monitoring caps20 global/10 owner per rolling24h are subordinate to shared FMP250 and burst6/min; rejected later reservations count conservatively. No second allocation of250. Price references retain effective/retrieval dates and origin; no fabricated success on missing keys.

Scheduler wake60s, batch20 due jobs, lease120s, daily fallback, one-hour unavailable/stale retry; ledger/policy/confirmed Research changes debounce2.5s. Priority is manual action path, then critical/thesis, portfolio, watchlist and optional saved opportunities. Restart reclaims expired work and evaluates present state, never invented downtime history. Disabled/deleted rules park without starving active work. Configure existing SIENA_TIMEZONE (default America/Mexico_City) for local-day max10 notified/user cap. Cooldown default24h; suppression retains history. No quiet-hours subsystem.

## Persistence, sync and rollback

Relay-first upgrade to sync investment-intelligence-v6; v1–v5 keep compatible subsets/cursor progress, v5 still receives SavedOpportunity. Local migration19 adds rule configuration only; migrations1–18 unchanged. Rules commit with expectedVersion CAS, not generic LWW. Ordinary sync cannot create/modify rule operational fields. Push dependencies, managed thesis confirmations/associations, then rules. Rule edit resets evaluation baseline/fences old workers, preserves historical event snapshots/cooldown.

Backups include portable configuration, exclude server events/jobs/leasing/episodes/delivery/preferences. A restore on a fresh relay with unmatched version>1 remains pending CAS; use explicit “Crear como regla nueva” or reconcile against current server state. No automatic version reset or promotion of LOCAL results. Network failures retain drafts; connected confirmation never silently falls back to local acceptance. Rule editor currently chooses one BROKERAGE account; API/contracts support explicit multi-account selection. Existing restored-workspace alias applies to nested selection and canonical server metadata.

Operational rollback: disable Monitoring flag/stop worker, retain additive tables/history. Injected migration DDL failure rolls back and is retryable; do not destructively downgrade/drop19 or rewrite1–18. Global event body has an immutability trigger; user state remains separate CAS. Read != acknowledged != condition resolution. Local history is bounded500 in KV, server pages100 via time+ID. Account erasure removes personal operational rows.

## Optional push

Default disabled; register existing Expo device token and explicitly enable Monitoring preference. Persist per-device outbox before sending, discreet lock-screen body, durable leases and bounded retry. ACCEPTED_NOT_CONFIRMED does not certify receipt/delivery. Ambiguous network retries can duplicate external push; canonical in-app notification/event remains deduplicated. Push/native limitations do not block approved development scope. No notification secrets or unnecessary financial lock-screen details.

## Validation and evidence

Final PASS:662 tests (338 domain,79 SQLite,245 relay), lint/typecheck, relay build, web export and Chromium151 local browser E2E. No skipped/disabled tests. Mobile unit script has no tests and is not coverage. See IMPLEMENTATION_STATUS.md for boundaries and /tmp/siena-phase6-final-* logs/screenshots.

```bash
export PATH=/workspace/.cache/bin:$PATH COREPACK_HOME=/workspace/.cache/corepack EXPO_NO_TELEMETRY=1
cd /workspace/Siena-Finance
pnpm check
pnpm --filter @siena/relay build
pnpm --filter @siena/mobile web:export
```

Browser flow apps/mobile/e2e/monitoring.mjs retains Phase4/5 flows, then creates a structured alert, evaluates LOCAL missing data without fabricating a price, pauses/mutes/snoozes, reloads and checks zero automatic AI calls. Current browser harness requires Chromium and existing Playwright; owned static server used port8089. Relay tests separately exercise actual HTTP/SQLite with fixtures for owner isolation/CAS/sync subsets, scheduler restart/fencing, quota/coalescing, immutable episodes, suppression, explicit AI validation, thesis no-change, existing portfolio cash reserve and saved metadata changes. These do not certify live market input, connected native or commercial redistribution.

## Pending external validation and next authorization

FMP_API_KEY/alias and SIENA_AGENT_AI_KEY/MODEL ABSENT. FMP live and AI live NOT VALIDATED. If secure key becomes available, one original-listing profile/reference + one historical EOD smoke within shared quota/cache; never log key. AI smoke only explicit bounded action with compatible real evidence, sanitized usage/result. No premium assumption or fixture/live mixing.

Native iOS/Android E2E, actual Expo push and connected multi-device browser/recovery UNRUN. Commercial provider prices/exchange coverage/cache/retention/display/redistribution UNVERIFIED. Free/personal plans are not SaaS licenses by assumption. Target$100/hard ceiling$150 does not authorize purchase. Monthly AI monetary allowance remains deferred; interpretation HTTP two/day limiter is in-process, not durable spend certification.

Phase7 requires separate assessment/approval. Stop now. Do not begin Agent Chat/tools/global launcher, broker integration/trading, new providers/plans or production deployment automatically.
