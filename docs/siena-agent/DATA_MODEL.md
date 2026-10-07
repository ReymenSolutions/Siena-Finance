# Siena Agent Data Model

Last updated: 2026-10-07
Status: Phase 1 persistence TESTED; no production migration.

## Identity and portfolio
No Portfolio table. Selection contains authorized workspace, explicit brokerage IDs and base currency. Relay owner user_id derives from session/device; local workspaceId/createdBy are not relay identity. Position stays derived by accountId + assetId/FIFO. Exact monetary values retain bigint/Fixed8 or decimal minor-unit strings; indicators use floats only for analysis.

Asset id remains internal stable listing/quote identity. Existing symbol/currency/exchange/isin reused. Optional Asset.identity (nullable JSON column in migration 15): originalMarket/originalTicker/underlyingCurrency/isin; providerMappings[provider,symbol,ORIGINAL|LOCAL,market,currency,verifiedAt,evidence]; holdings[accountId,DIRECT|SIC|OTHER,localSymbol,quoteCurrency]. Portfolio currency is workspace base, quote currency is Asset.currency, underlying currency is independent. Same underlying ISIN may exist across quote representations; ISIN alone is not a unique listing key. SIC never original exchange. Original mappings must match original market/currency; LOCAL must match quote currency. Account holdings must be owned BROKERAGE with matching quote currency.

Migration 15 adds identity TEXT, leaves legacy rows null and preserves all IDs/references. It replaces assets_symbol with active uniqueness (workspace,symbol,IFNULL(exchange,''),currency). Legacy unresolved rows are not automatically mapped or rewritten. Updates cannot silently change resolved underlying ticker/currency or discard/change a known ISIN. Explicit resolution can enrich a unique legacy null-exchange listing while preserving id. Ambiguous symbol-only operations fail CONFLICT; explicit assetId is additive on trades/dividends/fees/splits/manual prices. Embedded references/JSON business rules validated in repositories/services/restore, not full raw SQL constraints.

## Editable strategy/thesis — migration 14
investment_strategies: workspace/creator/SyncMetadata, account nullable for WATCHLIST only, asset, strategy enum, JSON horizon/target returns, max size bps/risk. Active unique workspace/account/asset; composite workspace/account/asset FKs.
investment_theses: strategy/account/asset refs, exact entry/size TEXT, currency, reasons/cases/risks/invalidation/targets/reviews/notes/status and SyncMetadata. Multiple theses allowed; revision engine later. Composite workspace FKs and workspace/asset/status index. Personal-only/broker/currency consistency in repositories/services. Atomic CRUD audit; no cash writes.

## Server-owned evidence
agent_runs: id, user_id FK, created_at, encrypted allowlisted payload, owner/date index; immutable internal insertion. Payload: selection, operation/state/prompt/provider/model/budgets, source/cursor/price/currency/quantity/cost-basis snapshot, structured candidate/validated output, overrides, token/cache/cost/latency/retry. Failed state may retain budget-overrun counts; only READY has validated recommendation and must respect budget.
agent_proposals: id/user_id/run_id composite owner/run FK, idempotency key unique per owner, constrained status, created/expires/decision timestamps/encrypted payload; owner/status/date + expiry indexes. Matching READY evidence required. Model output excludes confidence; future deterministic engine supplies persisted confidence. Decisions pending→accepted/rejected, expiry checked, retries idempotent, no trades. Account erase/delete removes proposal then run. No client editable sync/evidence writes. Automatic AgentRun recording awaits later orchestration; current repository contract tested internally.

## Backup/sync/quota
Old backup arrays default []; missing asset identity defaults null. Atomic restore rehomes local ownership, checks venue/asset/strategy/currency refs and preserves exact money/IDs. Sync v2 protects identity and older clients; upgrade server first. Partial older-client visibility is deliberate; recovery pull restores v2 records. Raw provider data not archived indiscriminately.
FMP quota uses existing server_settings under market.fmp.basic.<key-hash>, max 250 timestamps/rolling24h; atomic before dispatch, persisted across processes/restart. No key values stored. Bounded memory cache, no DB cache migration. Tests cover v13→14/15, populated v14→15, failed index/column upgrade rollback, repeated migrate, FK integrity, backup identity and atomic failed references. Migrations 1–14 SQL unchanged.
