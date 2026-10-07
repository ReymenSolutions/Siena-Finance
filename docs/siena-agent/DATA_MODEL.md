# Siena Agent Data Model

Last updated: 2026-10-07
Status: Phase 1 additive persistence implemented and tested; no production migration.

## Existing and selected identity
Asset remains unique by workspace/symbol. Position remains derived per brokerage account + asset from investment transactions (FIFO), not a table. Portfolio selection is workspace + explicit broker IDs + base currency. No Portfolio entity. Relay ownership is authenticated user_id; device-local workspace/creator identifiers do not identify the relay account.

## Editable local records — migration 14
- investment_strategies: workspace/creator/SyncMetadata, nullable account (WATCHLIST only), asset, strategy enum, JSON horizon/target return, maximum size bps, risk enum. Unique active position (workspace, account or empty watchlist key, asset). Composite workspace/account/asset foreign keys prevent cross-workspace references.
- investment_theses: workspace/creator/SyncMetadata, strategy/account/asset, entry price and exact minor-unit size as TEXT, currency, reasons/cases/risks/invalidation/targets/review events/notes/status. Composite workspace foreign keys; index workspace/asset/status. Multiple theses allowed; revision/history engine is future work.
- Personal-only, BROKERAGE and thesis-position/currency consistency are enforced by services/repositories. SQL additionally enforces references/enums/size/uniqueness; do not claim all business rules are raw SQL constraints.
- investmentStrategies/investmentTheses use existing backup/account sync. Missing arrays in old backups default to []. Restore rehomes local identities, validates references and rolls back failures. New tables require sync capability negotiation.

## Server-owned evidence — additive relay schema
- agent_runs: id, authenticated user_id FK, created_at, encrypted allowlisted AgentRun payload; owner/date index; immutable through repository.
- agent_proposals: id, user_id FK, run_id composite owner/run FK, idempotency_key unique per owner, constrained status, created/expires/decision timestamps, encrypted payload. Owner/status/date and expiry indexes.
- Payload includes selection, source/retrieval/market timestamps, snapshot cursor/price/currency/quantity/cost basis, prompt/provider/model, budgets/tokens/cost/latency/retry, structured candidate/validated output and risk overrides. Arbitrary raw vendor objects and headers are rejected.
- Proposal must match READY run selection/output/snapshot and owned asset currency. Confidence exists only on persisted proposal; model output cannot supply it. Deterministic confidence engine is not implemented.
- Decisions are pending → accepted/rejected, owner-scoped, expiration checked, same decision retry idempotent. No trades. Expiry/supersession sweeper and paginated history/export are future work; current listing is latest 50.
- Erase/delete account removes proposals before runs. Evidence is not an editable sync/backup table.

Monetary strings retain exact precision; technical indicator floating-point math never drives ledger cash calculations. Migrations 1–13 are unchanged. Tests cover upgrade from v13, repeated migrate, atomic persistence rollback and backup compatibility.

## Approved identity scope update — not implemented
See ADR-007. Existing internal assetId/exchange/isin are reusable, but assets_symbol unique workspace/symbol and symbol-based service lookup conflict with multi-market identity. Separate original security/listing from account-held venue/local representation and provider symbol mapping. Portfolio currency, underlying currency and quote/execution currency are distinct. Determine additive fields/mapping relationships and replacement uniqueness, preserving all existing asset IDs and transaction references. No additional schema/migration generated in this documentation update.

Provider composition must key mappings/cache by stable identity, original/local listing, provider, currency, interval, adjustment and range. Preserve dataset provenance and missing-data states; do not merge US and SIC representations from shared ticker. Design pending, no schema change in budget evaluation.

FMP Basic evaluation adds no DB migration/model: rolling quota reservations (≤250 timestamps in 24h) stored in existing server_settings under market.fmp.basic.<key-hash>; API key value never stored there. Atomic reservation shared by adapter instances/processes using this DB. Cache is memory-only. EOD price series has adjustment UNKNOWN and is separate from adjusted OHLCV; raw EOD cannot become technical-engine input by synthetic bars. No SIC/local representation fields added yet.
