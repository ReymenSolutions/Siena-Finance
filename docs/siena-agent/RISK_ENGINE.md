# Risk Engine

Last updated: 2026-10-08 (America/Mexico_City)
Phase 2 asset-research policies retained. Phase 3 deterministic portfolio Risk/Decision/Position Sizing engines TESTED within development scope.

## Research boundary
Research evaluates asset evidence only. Technical-v1 unchanged; incompatible unadjusted FMP Basic history cannot feed indicators. Missing critical data gives NO_RECOMMENDATION; no invented target/confidence/catalysts or portfolio sizing. Provenance LIVE_DATA / CACHED_LIVE_DATA / MOCK_TEST_DATA / UNAVAILABLE and section READY / PARTIAL / UNAVAILABLE / STALE remain explicit. Runtime mocks rejected.

## Selection and policy
PERSONAL workspace + explicit active BROKERAGE accounts + analysis base currency. No persistent Portfolio. DEFAULT_POLICY: maxSinglePosition 25%, maxSector 40%, maxHighRisk 20%, minCashReserve 5%, riskTolerance MODERATE. USER_CONFIGURED is saved per canonical selection, independently from WorkspaceSettings. System/model never modifies it. Percent reserve implemented; FIXED schema reserved for future, rejected by current service.

## Analytics and constraints
Existing exact-money, FIFO, cash ledger and rational cross-currency conversion reused. Complete NAV, known subtotal and missing valuations remain distinct. Unknown values do not normalize allocations to known-only totals. Economic exposure groups only verified underlying identity while account/venue remain distinct. No portfolio drawdown without a time series.
ACCOUNTING_CASH is not settled cash or margin buying power. Reserve rounds conservatively upward. Risk checks position/verified economic group, sector, high-risk, global reserve and selected account cash. Strategy max allocation further constrains position limits. Unknown relevant identity/sector/valuation/FX blocks increased exposure; unrelated descriptive analytics survive. Unknown risk class blocks actions that require classifying increased high-risk exposure. No calibrated confidence/risk probability.

## Position sizing
Maximum is the minimum of compatible account cash, global reserve headroom, economic-position, sector, high-risk and strategy headroom. Exact integers used; no Kelly, assumed transfers or projected sale proceeds. Explicit strategy target is required to derive suggested allocation; missing target leaves suggested size null. Candidate amount cannot exceed target gap or deterministic boundary. Combined actions recheck shared cash/sector/group/risk headroom; individually legal actions cannot jointly exceed caps.

## Decision guard
AI is explicit and advisory: strict Zod candidate, owned positions, recognized evidence references, bounded numeric assertions and no model-generated target/confidence. BUY/ADD/HOLD require complete current real Research evidence; BUY versus ADD must match existing quantity. Model action passes deterministic risk, sizing and aggregate checks. Invalid evidence, missing critical inputs or unsupported actions are blocked and explained; final NO_RECOMMENDATION does not become HOLD. Confidence remains null; thesis status copied, never edited.
REDUCE/EXIT can remain analytical when supported by verified concentration breach or invalidated thesis even if sizing quote is stale. Creating executable-looking proposal intent still requires compatible fresh quote and current snapshot; no trades are performed.

## Freshness and proposal intent
Preview EOD uses four calendar days; this is not a validated exchange calendar. Proposal: run/snapshot <=15min, selected listing quote and required verifiable FX <=36h, owner-scoped ledger cursor unchanged, identity/venue compatible. LAST_TRADE/reference/US quote translated to SIC do not certify execution. Acceptance revalidates snapshot and records intention only; rejection can remain available after ledger changes. Expiry/idempotence enforced. No ledger, order or thesis mutation.

## Scope and tests
Tests cover partial NAV, defaults/configuration, missing/stale FX, USD/MXN/SIC holdings, reserve, strategy/high-risk caps, combined sector actions, wrong owners/shared workspaces, stale snapshots and proposal nonexecution. Fixtures only tests. FMP/AI live unvalidated; no commercial redistribution assumption. Advanced correlation/optimization/attribution, monitoring and future phases remain out of scope.
