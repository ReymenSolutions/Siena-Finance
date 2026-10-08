# Next Steps

Last updated: 2026-10-08 (America/Mexico_City)
Branch: feat/siena-agent-phase-1
Current phase: Phase 4 TESTED / COMPLETED within development/testing scope. Stop before Phase 5.

## Exact stopping point

Investment Thesis now uses independent content/head versions, immutable full-content revisions, explicit association, legacy baseline import, structured conditions/targets, deterministic diff/reevaluation and explicit validated AI redaction suggestions. User confirmation is required for persistent changes; AI/system evaluation never edits lifecycle, targets, conditions, strategy or ledger. CAS conflicts preserve draft/reason; no LWW history or invented legacy revisions.

Curated thematic Research covers selected registered assets, trend/source/value-chain hypotheses, payer/payee, second/third order, substitutes/bottlenecks, catalysts/conditions, available normalized fundamentals/peer medians, explicit compatible valuation scenarios and related portfolio value/risk constraints. Evidence diff precedes confirmed thesis attachment. Broad company discovery/screening/ranking remains Opportunity Scout and is not implemented. Sources supplied manually are USER_REPORTED, not independently verified; no revenue exposure inference, fabricated contracts or targets. Missing data retains NO_RECOMMENDATION.

Opening Thesis/Research/Portfolio, history and deterministic comparison consumes zero tokens. Explicit “Reevaluar tesis con Siena”, “Sugerir actualización”, AI comparison summary or “Analizar temática con Siena” may invoke the separate AI transport under caps. Local sessions can author/review/save without a relay. Connected confirmations require the canonical server head; an offline network error retains a draft rather than silently accepting locally. Research links to thesis; Portfolio reuses explicit lifecycle/association and the existing risk/decision boundaries. Redaction cannot clear a known critical invalidation; a later fresh compatible clear review can.

## Development setup

No dependency installation required. Saved Corepack/Node/Chromium environment remains usable. Flags off by default:

- SIENA_AGENT_ENABLED=1 enables existing personal Agent routes.
- SIENA_AGENT_THESIS_MODE=development enables thesis/thematic evaluation outside production.
- SIENA_AGENT_RESEARCH_MODE=development and SIENA_AGENT_PORTFOLIO_MODE=development retain previous routes.
- SIENA_AGENT_MARKET_MODE=development enables existing FMP Basic only when FMP_API_KEY or SIENA_MARKET_FMP_KEY is securely present.
- SIENA_AGENT_AI_KEY plus SIENA_AGENT_AI_MODEL configure the separate transport, preserving legacy quick-entry.
- SIENA_AGENT_THESIS_INPUT_TOKENS / CONTEXT_TOKENS / OUTPUT_TOKENS may lower default/max 7000/5000/2000. Thematic successful identical-context cache TTL is 15 minutes; per-call/action bounds do not imply a monthly spending cap.

Use Investments → Intelligence → Thesis for creation/edit/history/review. Research → Research temático requires a trend/horizon, explicit assets, sources and any relationships/bottlenecks/conditions. “Preparar Research sin AI” computes only known evidence; “Analizar temática con Siena” is explicit. Preview changed evidence, then confirm attachment or review a new thesis in the normal editor. Source/financial gaps remain visible; no market-wide discovery.

Sync personal accounts/assets/strategies before remote confirmation. Upgrade relay to sync v4 before new clients. Revision/head confirmations precede final explicit associations; generic row writes cannot update managed heads/revisions. Migration 17 is additive; 1–16 unchanged. Backup/restore validates head/parent/content/original and association references before writes. Disable flags for rollback while retaining historical data; no destructive downgrade.

## Validation and limits

Final PASS: 598 tests (310 domain, 74 SQLite, 214 relay), lint/typecheck, relay build, web export and the local Chromium thesis/thematic flow. Required checks:

```bash
export PATH=/workspace/.cache/bin:$PATH COREPACK_HOME=/workspace/.cache/corepack EXPO_NO_TELEMETRY=1
cd /workspace/Siena-Finance
pnpm check
pnpm --filter @siena/relay build
CI=1 pnpm --filter @siena/mobile web:export
```

Browser helper uses installed Chromium 151/Playwright, existing static server and e2e/investment-thesis.mjs. It checks local creation/edit/association/revisions/diff/reload, thematic citations/hypotheses/NO_RECOMMENDATION, explicit attachment via revision and zero automatic AI calls. Domain/SQLite/real relay tests cover migration upgrade/rollback/populated legacy, backup/sync/CAS/concurrency/owner/shared isolation, structured AI validation/accept/reject and Research/Portfolio integration. Mobile unit script contains no tests; browser does not certify native or connected multi-device flows.

## External pending validation — not a development completion blocker

FMP_API_KEY / SIENA_MARKET_FMP_KEY and SIENA_AGENT_AI_KEY / MODEL remain ABSENT; live FMP and AI NOT VALIDATED. When securely configured, at most one original-listing profile and one EOD smoke request; respect quota/cache, no premium probes/retries. AI smoke requires an explicit bounded action, compatible evidence, secure key/model and real usage/result logging without secrets. Record verified outcomes separately from tests.

FMP Basic cannot supply adjusted technicals or complete financial/customer/concentration/dilution/capital/earnings/news/estimates inputs. No runtime fixture fallback. Commercial price/coverage/retention/display/redistribution rights remain UNVERIFIED, data budget target $100/hard ceiling $150 monthly. No plan contracted, no new provider. Native iOS/Android, connected multi-device browser/network recovery and older large-run lookup limits remain explicit in KNOWN_ISSUES.md.

## Next authorization

Stop after Phase 4. Phase 5 Opportunity Scout, source retrieval/verification, new providers/plans, monitoring/jobs, Agent Chat, global launcher, broker integration/trading and production deployment require separate authorization. Do not begin them automatically.

Recovery follow-up: canonical workspace aliasing and original managed authorship are tested through second-device restore plus real HTTP CAS confirmation. Run connected-browser/native recovery before claiming those environments validated. Mixed canonical scopes and divergent committed revision branches require explicit reconciliation. Preserve IDs/history; do not use timestamp overwrite or replace the author with the restoring user.
