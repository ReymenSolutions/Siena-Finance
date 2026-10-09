# Next Steps

Last updated: 2026-10-08 (America/Mexico_City)
Branch: feat/siena-agent-phase-1
Current phase: Phase7 — Investment Agent Chat TESTED / COMPLETED (development/testing). STOP before Phase8.

## Exact stopping point

/agent is the single global chat. HOME/INVESTMENTS/ASSET/RESEARCH/PORTFOLIO/THESIS/OPPORTUNITY/MONITORING_EVENT use central openSienaAgent. Launcher, initialPrompt drafts, quick actions, history and resume consume zero AI tokens. Static actions prepare a prompt/navigation/preview; sending is explicit. Legacy /assistant and ClaudeAi/quick-entry remain separate.

Deterministic reads remain useful without AI. Explicit analysis delegates to existing Research/Portfolio/Thesis/Monitoring engines. Recommendations pass existing Risk/Decision; missing evidence gives NO_RECOMMENDATION, never HOLD. Free-form financial actions cannot bypass structured decisions. Scout screening/AI remains its existing bounded explicit workflow, not an unbounded chat market scan.

Write confirmation binds type, normalized parameters, context/version/head/cursor/evidence, hash,15-minute expiry and idempotency. Existing services and pending receipt share one transaction. Changed/expired previews require a new preview. Proposal means intention only; no orders/transfers/automatic ledger or thesis/policy changes. Chat read after a reference is archived may show historical messages; new turns/tools revalidate active financial scope.

## Development configuration

Reuse installed Node24/Corepack/pnpm/Chromium. No package/setup changes or dependencies installed. Factories remain default off and reject NODE_ENV=production.

- SIENA_AGENT_ENABLED=1 + SIENA_AGENT_CHAT_MODE=development enables chat.
- SIENA_AGENT_AI_KEY stays server-only. SIENA_AGENT_FAST_MODEL configures FAST explicitly; absent FAST never falls back to REASONING.
- SIENA_AGENT_REASONING_MODEL configures reasoning; existing explicit SIENA_AGENT_AI_MODEL is its compatibility alias. Domain calls reuse existing provider/SDK and budgets.
- SIENA_AGENT_CHAT_DAILY_TURNS default20/max20; SIENA_AGENT_CHAT_DAILY_REASONING default5/max5 per owner/rolling24h, lowerable. Reservations survive restart and count unknown failed attempts conservatively. These are separate from legacy assistant quotas.
- SIENA_AGENT_CHAT_RETENTION_DAYS default90, configurable1–365. Conversation retention does not remove mandatory AgentRun audit.
- Existing RESEARCH/PORTFOLIO/THESIS/SCOUT/MONITORING_MODE=development flags retain their dedicated destination APIs. Monitoring scheduling/push remain separately controlled; no automatic AI from scheduler/notifications.
- Existing SIENA_AGENT_MARKET_MODE=development + FMP_API_KEY/alias enables only approved original US profile/EOD development data. Shared FMP250 quota remains unchanged; no Twelve Data or paid/premium fallback.

Global AI cloud opt-out, admin block, disabled account and pause are checked by the common enforcement helper at dispatch for every Agent route. They prohibit routing/reasoning/generation while preserving authorized deterministic reads. UI privacy hides content and disables acceptance when preview cannot be reviewed.

## Recovery, persistence and rollback

Server owns agent_conversations/messages/pending_actions. Open/list/read/delete/cancel/turn/prepare/confirm use dedicated owner-scoped APIs, never generic financial sync. Conversation CAS prevents simultaneous active turns; persistent95s lease recovers after90s turn timeout. Same conversation+turn+message retry resumes rather than redispatching; conflicting payload conflicts. Interrupted usage is null/unknown, never fabricated zero. Local cached history/drafts are account-scoped and bounded10 contexts; offline navigation can use existing local screens, but server-confirmed writes require reconnection/revalidation.

Relay DDL is additive; local migration20 was unnecessary and not generated. Existing migrations1–19/syncv6/financial backup remain unchanged. Delete conversation removes editable history/cache/pending previews only, leaving finances and immutable audit. Account erasure removes personal chat and its budgets along with existing owned data. Disable chat flag to roll back operationally; retain additive tables and audit. Do not destructively downgrade financial schema or rewrite evidence.

## Reproduce validation

Final PASS:715 tests (348 domain/79 SQLite/288 relay), lint/typecheck, relay build, web export and browser E2E. Mobile unit script has no tests. Temporary evidence is listed in IMPLEMENTATION_STATUS.md.

```bash
export PATH=/workspace/.cache/bin:$PATH COREPACK_HOME=/workspace/.cache/corepack EXPO_NO_TELEMETRY=1
cd /workspace/Siena-Finance
pnpm check
pnpm --filter @siena/relay build
pnpm --filter @siena/mobile web:export
pnpm --filter @siena/relay exec esbuild test/chat-browser-server.ts --bundle --platform=node --format=esm --target=node24 --outfile=/tmp/siena-phase7-browser-server.mjs --external:node:sqlite
NODE_ENV=test SIENA_CHAT_BROWSER_TEST=1 SIENA_CHAT_BROWSER_PORT=8091 node /tmp/siena-phase7-browser-server.mjs
```

With that test-only loopback server running, run the existing Playwright/Chromium runner against http://127.0.0.1:8091 with apps/mobile/e2e/agent-chat.mjs. This workspace uses NODE_PATH=/opt/codex/runtimes/cua/lib/node_modules and NODE_OPTIONS=--require=/workspace/.cache/siena-browser.cjs to select installed Chromium. The browser flow includes prior Thesis/thematic/Scout/Monitoring flows, then zero-token launcher/draft/resume, deterministic chat, alert reject/confirm and deletion. The bridge deliberately uses local-only onboarding plus an isolated relay fixture owner/device, not a production auth session. Real HTTP isolation/CAS tests separately verify normal auth paths.

## Pending external checks and next authorization

FMP_API_KEY/alias, SIENA_AGENT_AI_KEY/MODEL/FAST_MODEL/REASONING_MODEL ABSENT. FMP live and AI live NOT VALIDATED. When securely configured, perform one original-listing profile/reference + historical EOD smoke within shared cache/quota, and one explicitly approved bounded role-specific AI smoke with compatible real evidence. Do not log keys or certify live behavior from fixtures.

Native iOS/Android, actual push delivery and live connected multi-device/browser recovery remain UNRUN. SaaS caching/display/redistribution/exchange rights and commercial costs UNVERIFIED; free/personal plans are not assumed SaaS licensed. Target$100/hard ceiling$150 does not authorize purchase. Monthly AI USD spend guarantee remains deferred; enforced limits are tokens/calls/rolling daily reservations. Expo57 docs fetch remains proxy403; installed APIs were checked by types/export.

Stop after Phase7. Before Phase8, request its assessment/approval; do not begin advanced scenarios/optimization/attribution, broker integration/trading, new providers/plans or production deployment automatically.


## Phase8 authorized execution

ADR-025 supersedes the prior STOP-before-Phase8 gate. Execute historical contracts/temporal guards → deterministic engines/tests → relay persistence/auth/history → Advanced/Scenarios UI → explicit explanation → optional deterministic jobs → required full checks. Baseline running; no Phase8 TESTED claim yet. No local migration/provider/plan or post-Phase8 work.
