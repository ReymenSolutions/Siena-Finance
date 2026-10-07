# Siena Agent Decisions

## ADR-001 — Portfolio identity without a Portfolio table

Date: 2026-10-07
Status: ACCEPTED (user)
Context: Existing positions are derived by accountId + assetId; summaries group by currency.
Decision: v1 portfolio identity is workspace + an explicit nonempty selection of BROKERAGE accounts. No persistent Portfolio entity or fake portfolioId.
Reason: Preserve the ledger and avoid redundant identity.
Alternatives considered: New Portfolio table; implicit selection of every broker.
Consequences: Validate each selected account in the authorized workspace; normalize currency explicitly. Position strategy remains account + asset.
Related files: packages/domain/src/investments/engine.ts, investments/intelligence/service.ts, ledger/repositories.ts.

## ADR-002 — Personal workspaces only

Date: 2026-10-07
Status: ACCEPTED (user)
Context: Shared workspaces use E2E envelopes; personal data uses account sync.
Decision: v1 Investments Intelligence is only enabled in PERSONAL workspaces. Shared/E2E workspaces are out of scope. Enforce on services and server, not only UI.
Reason: Do not weaken shared-workspace encryption or infer permissions from client claims.
Alternatives considered: Sending shared snapshots to server.
Consequences: A shared principal must fail before providers or persistence are invoked.
Related files: access/authorize.ts, identity/model.ts, apps/relay/src/app.ts.

## ADR-003 — Separate Siena Agent AI contract

Date: 2026-10-07
Status: ACCEPTED (user)
Decision: Preserve existing quick-entry AIProvider, AiEngine, ClaudeAi and assistant. Add a separately named AgentAIProvider with versioned contracts. No legacy prompt behavior changes.
Reason: Current assistant intentionally does not recommend specific securities.
Alternatives considered: Widening legacy ask / replacing quick-entry.
Consequences: New reasoning operations need their own budgets, authorization, validation and auditing; no automatic trading.
Related files: quick-entry/ai-provider.ts, apps/relay/src/ai.ts.

## ADR-004 — Provider selection remains open

Date: 2026-10-07
Status: ACCEPTED (user requirement); provider choice PENDING
Decision: Compare 2–3 concrete options before selecting or implementing a real OHLCV adapter. See PROVIDERS.md. Keep quote/FX adapters intact.
Reason: Coverage, corporate-action adjustments, fundamentals, quotas and commercial license determine suitability.
Consequences: Continue provider-independent contracts, deterministic calculations and persistence; do not claim live market readiness from fixtures.

## ADR-005 — Editable records versus server evidence

Date: 2026-10-07
Status: ACCEPTED FOR FOUNDATION (approved assessment)
Decision: Strategies/theses use local scoped repositories and account sync. Generated proposals and AgentRun evidence are server-owned, accessible only through authenticated operations; never accepted as editable generic sync rows.
Reason: A client must not forge provider/model evidence. Personal rows are selected by authenticated account, not client userId. Local user/workspace IDs are not relay account IDs.
Consequences: No recommendation generation or tool writes until authorized context and decision/risk pipeline exist. Phase 1 can persist validated evidence through an internal repository; no public generation endpoint.

## ADR-006 — Additive capability negotiation and disabled Agent routes

Date: 2026-10-07
Status: IMPLEMENTED (Foundation implementation choice)
Decision: New editable sync tables require investment-intelligence-v1 capability; legacy pulls exclude them while advancing their original cursor. Upgraded clients recover with one full pull. Client uploads to an older relay fail without losing local rows/watermark. Upgrade relay first.
Reason: Existing older clients cannot decode unknown tables. New server-owned evidence is never an editable table.
Consequences: Existing quote/FX/assistant flows remain intact. Agent list/decision routes default off via SIENA_AGENT_ENABLED; flag is not permission to expose recommendation generation. No automatic trades.
Related files: apps/mobile/src/features/account-sync.ts, apps/relay/src/app.ts, packages/domain/src/sync/account-rows.ts.
