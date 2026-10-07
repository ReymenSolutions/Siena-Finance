# Siena Agent Architecture

Last updated: 2026-10-07

## Existing architecture
packages/domain holds pure deterministic calculations, Zod, AccessContext authorization and workspace-scoped persistence ports. packages/storage-sqlite implements local data and migrations. apps/mobile uses Expo Router, SessionProvider, usePalette and React Native Animated. Native uses expo-sqlite; web uses sql.js + IndexedDB.
apps/relay uses Node HTTP and node:sqlite for accounts/devices, account_rows, encrypted shared envelopes, providers and AI. Personal account_rows are server authoritative. PostgreSQL is a future schema, not the deployed backend.

## Implemented Foundation
- domain market/intelligence-provider.ts: additive adjusted OHLCV/capabilities/typed errors. Legacy market/provider.ts and quote/FX adapters are unchanged.
- domain agent/ai-provider.ts: separate structured AgentAIProvider with version/budgets/usage and unconfigured failure. Legacy quick-entry/ClaudeAi are unchanged. No live AI adapter yet.
- domain investments/intelligence/: schemas, models, deterministic technical-v1, personal-only CRUD/explicit brokerage selection. Wired through createServices.investmentIntelligence. No persistent Portfolio.
- storage-sqlite migration 14, scoped repositories and memory repository parity. Backup defaults preserve old files; atomic restore validates references and currency.
- account-sync negotiates investment-intelligence-v1. Relay hides new editable tables from legacy clients while advancing the raw cursor. Upgraded clients pull from zero once to recover hidden records. A new client preserves local data and fails sync against an old server when Intelligence rows need uploading.
- relay agent/account-data-source.ts reads authenticated owner's account_rows; workspaceId/createdBy are device-local, never authorization. Explicit accounts must be live unarchived BROKERAGE; asset/currency checked for proposals.
- relay agent/repository.ts persists server-owned runs and proposals with allowlisted snapshots. Run insertion is immutable, proposal insertion idempotent and tied to matching READY evidence. Public routes only list proposals and accept/reject; no evidence writes via generic sync or generation route.
- GET /api/agent/v1/proposals and POST /api/agent/v1/proposals/:id/decision use existing session/device authentication, personal scope, strict body and rate limiting. SIENA_AGENT_ENABLED defaults off. Acceptance records intention, without calling InvestmentService or a broker.
- Existing sealSecret/openSecret encrypt payloads with SIENA_SECRET_KEY. Without that key the existing development plaintext convention applies. Erase/delete account removes Agent evidence.

## Planned, not implemented
SienaAgentOrchestrator → authorized compact AgentContextBuilder → bounded tools/providers → deterministic fundamental/risk/thesis engines → model reasoning → Zod → Decision Engine → persisted evidence → frontend. Internal evidence insertion must not be exposed until these guardrails exist. No jobs, Redis or vector DB added. Frontend launcher/chat belongs to later phases.

## Rollback and deployment
Upgrade relay before writing Intelligence rows from a new client. Disable SIENA_AGENT_ENABLED to stop public Agent routes. Additive tables may remain unused; do not drop populated tables or rewrite migrations 1–13 to roll back. No deployment was performed. Native builds and browser runtime/e2e for these changes remain unrun; typecheck and web export cover compilation, not those runtimes.

## Market identity prerequisite
ADR-007 expands v1 to US, Mexico and SIC holdings. Before real provider integration, replace ticker-only resolution with explicit stable identity/listing/provider mapping and account-specific holding venue semantics. SIC does not overwrite original exchange. This architecture change is approved in principle but not implemented; current ticker-based lookups remain a documented blocker.

## Approved composition constraint — design only
ADR-008 permits one or two providers within target 100 / ceiling 150 USD/month aggregate. Keep legacy MarketDataProvider and IntelligenceMarketDataProvider vendor-neutral; future relay composition routes by capability and verified identity/listing/venue/currency. Fallback must preserve source, interval and adjustment coherence; underlying USD + FX is not observed SIC MXN. Provider composition is not yet implemented; exact commercial plan approval precedes real adapters.

## FMP Basic evaluation adapter (ADR-010)
apps/relay/src/market-data/fmp-basic.ts implements isolated development EOD prices and reference profiles with explicit original US identity. getHistoricalSeries remains UNSUPPORTED (full/adjusted OHLCV not established). No legacy-chain/public-route integration. developmentMarketFromEnv rejects production and defaults off. Persistent rolling 24h quota uses existing server_settings, no new migration; bounded memory cache, typed errors, runtime capability denial and explicitly stale degraded results. Paid/commercial choice remains open; no free-plan SaaS inference. Twelve Data adapter not added.
