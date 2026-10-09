# Next Steps

Last updated: 2026-10-09 (America/Mexico_City)
Branch: feat/siena-agent-phase-1
Current phase: Phase8 — Advanced Intelligence TESTED / COMPLETED (development/testing). STOP after Phase8.

## Exact stopping point

Advanced / Scenarios / Recommendation History are completed within approved development/testing scope. All arithmetic and opening/history are deterministic and zero AI; explanation is explicit. FMP Basic missing-compatible-history states remain honest. Read the Phase8 methodology/limitations below and ARCHITECTURE/RISK_ENGINE/KNOWN_ISSUES before any future change. No autonomous trading/broker phase is authorized.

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

Final Phase8 PASS:792 tests (397 domain/79 SQLite/316 relay), lint/typecheck, relay build, web export and browser E2E. Mobile unit script has no tests. Temporary evidence is listed in IMPLEMENTATION_STATUS.md.

```bash
export PATH=/workspace/.cache/bin:$PATH COREPACK_HOME=/workspace/.cache/corepack EXPO_NO_TELEMETRY=1
cd /workspace/Siena-Finance
pnpm check
pnpm --filter @siena/relay build
pnpm --filter @siena/mobile web:export
pnpm --filter @siena/relay exec esbuild test/chat-browser-server.ts --bundle --platform=node --format=esm --target=node24 --outfile=/tmp/siena-phase8-browser-server.mjs --external:node:sqlite
NODE_ENV=test SIENA_CHAT_BROWSER_TEST=1 SIENA_CHAT_BROWSER_PORT=8919 node /tmp/siena-phase8-browser-server.mjs
```

With that test-only loopback server running, run the existing Playwright/Chromium runner against http://127.0.0.1:8919 with apps/mobile/e2e/advanced.mjs. This workspace uses NODE_PATH=/opt/codex/runtimes/cua/lib/node_modules and NODE_OPTIONS=--require=/workspace/.cache/siena-browser.cjs to select installed Chromium. The browser flow includes prior Thesis/thematic/Scout/Monitoring/Chat flows, then all six Advanced modules, NAV/reload/base-selection isolation, temporal history/model comparison and explicit unavailable explanation. It respects the common30/min Agent limit without disabling it. The bridge deliberately uses local-only onboarding plus an isolated relay fixture owner/device, not a production auth session. Real HTTP isolation/CAS tests separately verify normal auth paths.

## Pending external checks and next authorization

FMP_API_KEY/alias, SIENA_AGENT_AI_KEY/MODEL/FAST_MODEL/REASONING_MODEL ABSENT. FMP live and AI live NOT VALIDATED. When securely configured, perform one original-listing profile/reference + historical EOD smoke within shared cache/quota, and one explicitly approved bounded role-specific AI smoke with compatible real evidence. Do not log keys or certify live behavior from fixtures.

Native iOS/Android, actual push delivery and live connected multi-device/browser recovery remain UNRUN. SaaS caching/display/redistribution/exchange rights and commercial costs UNVERIFIED; free/personal plans are not assumed SaaS licensed. Target$100/hard ceiling$150 does not authorize purchase. Monthly AI USD spend guarantee remains deferred; enforced limits are tokens/calls/rolling daily reservations. Expo57 docs fetch remains proxy403; installed APIs were checked by types/export.

Stop after Phase8. Request separate assessment/authorization for any follow-up scope. No automatic broker integration/trading, provider/plan purchase or production deployment.


## Phase8 authorized execution

ADR-025 superseded the historical STOP-before-Phase8 gate. All approved blocks and required checks are completed/TESTED. Baseline715 → final792 tests. No local migration/provider/plan or post-Phase8 work.

## Phase8 configuration, recovery and pending authorization

SIENA_AGENT_ENABLED=1 + SIENA_AGENT_ADVANCED_MODE=development enables Advanced. The factory rejects production mode. Existing FMP/AI flags/keys/models remain server-only; absence does not block deterministic reports. Explanation max5 attempts/rolling24h, compact7k input/5k context/1.2k output, one30s generation and15min fingerprint cache; unknown failures count conservatively. Global cloud opt-out/admin block/pause retain deterministic authorized reads.

Daily NAV capture requires explicit opt-in per canonical sorted selection/base. SQLite batch20/lease120s and atomic fenced capture/completion ensure no lost-day backfill or superseded commits. Only current existing quotes/FX are used; incomplete/stale results remain labeled. Deactivate explicitly or disable the Advanced flag to stop workers; retain tables/audit. No automatic horizon evaluation, model comparison, thesis update, notification or market request was enabled.

History pages100 and index rebuild200 expose next/progress. Continue filtered cursors even if a page returns no matches. Model outcomes reflect only the disclosed page/cohort; not causal/calibrated. Changed linked trades become STALE_RECORD; exact confirmed UNLINK appends correction. Server Advanced evidence is not portable local financial backup/sync data. Local migrations remain1–19.

Next permissible checks, once separately authorized/configured: minimal original-US profile+EOD FMP smoke; explicit bounded live reasoning smoke; native/connected multi-device E2E; provider commercial retention/display/redistribution evidence. No live certification from fixtures. Further historical FX/corporate-action/flow inputs, archived-selection history UX, exchange calendar conventions, changed-ledger attribution or calibration need separately scoped work/approval. Preserve confidence:null, legacy uncalibrated label and >=200 real independent-outcome future gate.

STOP: Phase8 complete. No broker, execution, autonomous trading/management, new provider/paid plan or post-Phase8 work.

## 2026-10-09 — Apply and verify the availability fix

1. Integrate fix/agent-relay-availability, then use deploy/siena/README.md “Siena Agent: resolver rutas y disponibilidad”. Preserve the existing deploy/siena/.env and SIENA_SECRET_KEY; reconcile any legacy root env/shell values before update.sh uses the explicit file.
2. Set SIENA_AGENT_ENABLED=1 plus RESEARCH/PORTFOLIO/CHAT/ADVANCED_MODE=production in that file as needed. Keep market mode off. Other modules opt in individually; do not assume development flags enable production.
3. Run update.sh to rebuild web+relay together; nginx -t; healthz; the three unauthenticated route probes must reach relay401 JSON, not nginx404 HTML. Never put session/device secrets in shared commands or logs.
4. In the updated iOS/PWA client, reauthenticate if needed, sync selected PERSONAL BROKERAGE accounts, and test Agent cached history/draft/retry, Scenarios dashboard/scenario, Research local profile/identity and honest financial gaps. Native UI changes need a compatible build/OTA; updating VPS alone is insufficient for a native binary.
5. Resolve IONQ's original listing/currency/provider mapping with verified evidence, retaining SIC venue distinctions. This is independent of the relay404. No inferred ticker mapping or relaxed technical contracts.
6. FMP Basic live smoke remains development-only when a key exists. Agent AI live validation requires explicit key/model and paid action approval as applicable; neither was present or called here. An approved commercially licensed market provider remains necessary for SaaS financial display. Public URL could not be reached from this workspace (CONNECT proxy403), so VPS and native validation are pending.

Reproduce new checks: pnpm check; relay build; mobile web:export; existing loopback browser bridge followed by e2e/run.mjs e2e/agent-availability.mjs. The availability flow includes prior phase regressions plus deliberate HTTP failures and recovery; no production mocks.


## 2026-10-09 — Candidates and remaining VPS checks

1. Activate SCOUT_MODE=production; optionally THESIS_MODE and MONITORING_MODE=production in the existing deploy/siena/.env, preserving the encryption key and market mode off. Recreate via the existing update script.
2. Inspect only module values and presence of Agent AI key/model/role config in the running container; never print key values. Recover the authenticated Agent conversation and collect the precise Spanish error/Request ID if it fails. Public401 is not session validation.
3. Candidate UI must be deployed with the updated web export (and native app/OTA if applicable). Register original listing/currency without trades, select MANUAL/KNOWN_ASSETS, sync, then explicitly screen. No top evidence-backed candidates means Analyze stays disabled.
4. Global discovery remains BLOCKED: close provider/capability/license/cost evidence and approval before adding real discovery. No purchase or provider activation authorized by this follow-up.
5. Live AI, live provider, native runtime and production-authenticated flows are still pending. User-reported public probes do not close those checks.

New regression: apps/mobile/e2e/research-candidates.mjs verifies duplicate/legacy preservation, no fictional purchases/prices, listing separation, cancel/reload/backup, honest unavailable states and zero external/Agent/model calls. Relay Scout integration covers backup restore, sync, no holdings, HTTP owner/shared isolation and no ledger writes.


Reconciliation with main d1e9d86: preserve existing watchlist/stock pages, chart/study/export/navigation changes and migrations. Research/Opportunities link to the existing /watchlist. WatchItem currently stores symbol/currency/targets without original exchange or assetId: do not infer a registered asset or SIC underlying from ticker alone, or duplicate its list/service. Candidate entry registers the explicit catalog identity only; no automatic watchlist conversion or alert target generation.
