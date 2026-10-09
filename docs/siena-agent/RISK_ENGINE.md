# Risk Engine

Last updated: 2026-10-09 (America/Mexico_City)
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

## Phase 4 thesis and thematic boundaries

Reuse the portfolio Risk/Decision engines. Explicit effectiveThesisId identifies the thesis; latest timestamp never selects it. Zero/one unassociated thesis yields NONE, multiple unassociated AMBIGUOUS. AMBIGUOUS or associated UNDER_REVIEW/WEAKENING/INVALIDATED/CLOSED blocks BUY/ADD conservatively. ACTIVE still requires all existing evidence, policy, reserve, identity, price/FX/sizing constraints. REDUCE/EXIT can reference confirmed weakening/invalidation while retaining quote/FX/proposal guards; CLOSED does not supply active thesis evidence.

Reevaluation separates immutable current lifecycle from assessment. Compatible explicit metric checks may signal INVALIDATION_TRIGGERED; a compatible-condition audit can restrict increases without changing ACTIVE. Missing/stale data is unavailable, not false/not-triggered/unchanged; qualitative catalysts/guidance/management require user review. A price fall or old thesis alone never invalidates it. Targets are manual sourced values; AI can neither invent targets nor override checks. Status/content changes and special reactivation require user confirmation.

Thematic concentration sums each supplied graph-related holding once across sectors using existing exact converted values and complete NAV, not ticker counts or verified thematic revenue weights. Source assumptions, incomplete values, data origin and existing hard rules remain explicit. Missing total leaves allocation null; partial/stale coverage is never a diversification conclusion. Financial-data availability, causal evidence, valuation scenarios and research priority remain separate; no calibrated score/probability or implied buy. News/unverified relationships do not establish material revenue exposure. Optimistic EPS × P/E scenario comparison needs fresh compatible source data and is labeled a manual assumption, not a target/entry zone. Full portfolio risk remains authoritative; no new risk engine or policy edits from thematic AI.

Explicit accepted AI changes are redaction only; they preserve lifecycle/strategy/conditions/targets/portfolio. All analysis actions are read-only for financial ledger; neither acceptance nor rejection executes orders. Fixtures test outcomes only. Live data/AI and commercial licensing remain pending.

Validated current Research metrics may be available even when unrelated section inputs are missing; this does not relax adjusted OHLCV requirements or permit a recommendation with critical gaps. Review evidence comparisons retain unavailable values as null and treat changed periods explicitly. Canonical workspace mapping on restored devices changes transport metadata only, never risk policy, financial values or ownership; cross-device confirmation is tested against the existing authorization boundary.

## Phase 5 — Scout actionability reuses existing boundaries

A category score measures stated evidence on explicit normalization bounds, not upside, probability or permission to spend. Existing position is retained as potential ADD context; no automatic exclusion or portfolio changes. Actionability is exclusively WATCH/RESEARCH_MORE/ELIGIBLE_FOR_PROPOSAL/BLOCKED_BY_RISK/INSUFFICIENT_DATA. Fixed-weight missing scores remain null; UNKNOWN required filters cannot certify a category. Company-only filters on ETFs are NOT_APPLICABLE; corporate financial categories do not become ETF fundamentals.

Existing Portfolio boundary reasons (identity/quote/FX/cash/reserve/position/sector/high-risk/strategy), explicit effective thesis lifecycle/invalidation/ambiguity and strategy mismatch are surfaced. Known no-headroom or unresolved thesis blocks actionability; unknown critical inputs remain gaps and cannot grant eligibility. Complete current compatible real Research, account-bound explicit strategy/target and current deterministic Risk/Decision are necessary for ELIGIBLE_FOR_PROPOSAL. AI sentiment or thematic relevance cannot override them. Original US evidence is not a local executable SIC quote.

Handoff rebuilds and rechecks category eligibility, Research effective/retrieval dates (4d price/technicals,180d fundamentals/earnings, report<=4d, no future/mock evidence), strategy and actual Portfolio context. Existing Decision Engine enforces action/size/combined cash limits. A true PortfolioRun then enables separate explicit proposal creation with existing15min snapshot/cursor and conservative price/FX guards. No duplicate Risk Engine, new policy, price target, fake zero holding or automatic proposal/trade. The zero-holding strategy schema correction aligns with the existing builder and leaves trade quantities positive (ADR-019).

## Phase 6 — Monitoring reuses deterministic boundaries

No new Risk Engine, sizing policy or automatic Decision action. Portfolio Monitoring composes current ledger, explicit selection and compatible persisted Research/EOD observations, then existing PortfolioOrchestrator/evaluatePortfolioRisk. Requires complete NAV/fresh compatible valuation and relevant sector/high-risk/FX inputs. Known subtotal or unknown classifications cannot certify a cleared limit. CASH_RESERVE checks existing configured/default accounting reserve, not broker buying power. Event context preserves effective policy, exact cash/NAV and hard-rule reasons.

Thesis Monitoring reuses evaluateThesis through read-only review: useAI=false, persist=false. Conditions reference current confirmed head and structured threshold; missing/stale never becomes false. Qualitative invalidation requires user review. Confirmed lifecycle/catalyst states are explicitly user-reported/local evidence, not independently detected news. Price decline only signals explicit compatible price condition, never generic thesis invalidation. Targets and revisions remain unchanged.

Severity is deterministic from confirmed rule config, with INFO for resolution and at most WATCH for stale-data events. AI cannot change severity/actionability. TRIGGERED/still/resolved/retrigger episodes depend on fresh compatible evidence; unknown/stale preserves prior state. Manual event resolution is user state, not proof the condition resolved. First matching EOD is “condition observed”, not an exact crossing.

Cooldown/mute/snooze/daily cap suppress delivery only; event evidence remains immutable. Critical severity does not bypass AI automation prohibition or quota. Explicit interpretation explains dated evidence; it is not a trade recommendation or policy/thesis mutation. All tests retain unchanged financial ledger and existing risk/decision guards.

## Phase7 — chat cannot grant financial permission

Chat delegates recommendations to existing Research or Portfolio Decision/Risk engines; it adds no risk/sizing calculator or policy. getPortfolioRisk is a read of the existing deterministic report. A requested BUY/ADD may be blocked by identity/price/FX/strategy/target/fundamental/thesis/head/cursor constraints exactly as before. Missing evidence returns NO_RECOMMENDATION and explanation, never HOLD. Tests verify blocked ADD overrides persist in v7 audit and no proposal appears.

Free-form chat steps cannot emit financial actions, targets/confidence or unsupported numbers. Even a schema-valid underlying domain summary that says BUY cannot smuggle a blocked action into chat prose; it is suppressed in favor of validated structured Decision evidence. Eligible proposal still requires exact preview/explicit confirmation and fresh existing15-minute/cursor/listing guards. Accepting proposal records intention only. Confirmed price alerts observe original EOD; SIC currency/venue mismatches are rejected instead of inventing executable MXN quotes.

Accepted thesis suggestion reuses validated redaction-only/head-CAS service; lifecycle/targets/conditions/strategy/ledger are preserved. Reject has no thesis revision. Monitoring config requires explicit rule preview/CAS and changes no financial threshold silently. Scoped tools, current ledger validation, immutable evidence, common AI enforcement and bounded daily/turn budgets are controls, not calibrated investment confidence or a production monetary spend guarantee. No automatic trade/broker/transfer or Phase8 optimization.

## Phase8 methodology and gates

Correlation/beta require at least60 aligned same-start/end returns; preferred252 and rolling60. Volatility requires20 returns and sample standard deviation (n−1); beta cov(asset,benchmark)/var(benchmark) needs an explicit compatible benchmark. Missing dates are not interpolated/zero-filled; pairwise samples remain separate and the matrix is never optimizer covariance. PRICE_RETURN and TOTAL_RETURN, listing/venue, FX and adjustment contexts cannot be mixed. Unknown corporate context/adjustment or future mappings fail closed.

Scenarios and stress are HYPOTHETICAL, never forecasts/probabilities/VaR. Each verified economic group receives one price shock with precedence POSITION > SECTOR > HIGH_RISK > EQUITIES, multiplied once by the quote-to-analysis-base FX shock. Same-priority conflicting selectors are rejected. Cash receives only its foreign currency shock. USD/MXN+10 preset explicitly requires MXN base; shocking the analysis base against itself is invalid. Unknown baseline/classification leaves total impact null and known subtotal separate. Existing Risk Engine evaluates post-shock constraint breaches; projected quotes are non-executable.

Allocation v1 uses explicit target/min/max/frozen positions, current accounting cash, contemporaneous stored strategy/horizon, policy sector/high-risk/reserve limits and turnover cap/penalty. Unspecified targets are frozen. A bounded deterministic coordinate heuristic makes no global-optimality or expected-return claim. FEASIBLE/CONSTRAINED distinguish targets reached from validated constrained allocations. NO_FEASIBLE_SOLUTION requires a provable minimum/maximum/reserve/frozen/aggregate contradiction; bounded search failure is UNAVAILABLE. Desired deltas are separate from current Risk/PositionSizing/Decision-validated suggestions; hypothetical sales never fund purchases. Missing complete Research still blocks BUY/ADD.

NAV performance requires distinct compatible complete valuations, ready quote/FX coverage and classified flows. Internal selected-account transfers are internal, boundary transfers external, ambiguous ordinary movements UNKNOWN. External/unknown-flow intervals without pre/post-flow valuations leave TWR/drawdown null. No-flow NAV return/drawdown can be deterministic; old Phase3 static drawdown remains null. Attribution is currently bounded to unchanged-ledger complete NAV intervals with matching quantities and exact monetary reconciliation: price, FX, rounding/interaction, asset/sector/currency, cash and explicit zero interval dividends/fees/realized; changed-ledger attribution is unavailable.

Recommendation outcomes use original decision reference separately from normalized adjusted outcome evidence, exact calendar 1D/1W/1M endpoints without holiday substitution, explicit horizon when retained, close-based MFE/MAE PARTIAL and compatible targets only. Mature missing endpoints are UNAVAILABLE, immature PENDING. SELL/REDUCE/EXIT are avoided exposure, not short P&L. ACCEPTED intention is not execution; only explicit recorded links yield separately labeled partial FIFO outcomes, not broker-certified performance.

Original thesis revision/conditions/targets are fixed at decisionAsOf; later evidence/status observations are cut at evaluationAsOf. Age/price alone cannot invalidate or modify a thesis. Counterfactuals require explicit dated source evidence of no interval corporate actions (adjusted series alone is insufficient), original FIFO ordering, actual terminal quote/currency and declared proceeds-held-as-cash assumptions; later account/corporate/flow operations or missing historical FX prevent blind replay. Confidence stays null; legacy is REPORTED_UNCALIBRATED. Future >=200 independent evaluable real outcomes plus sufficient bins is only a prerequisite for separately approved calibration, not automatic permission; fixtures never count.

## 2026-10-09 — Availability correction boundaries

HTTP availability repair does not weaken Technical/Risk/Decision contracts. No adjusted OHLCV, fundamentals, verified identity, freshness, capital, concentration or portfolio evidence is fabricated. Missing financial inputs still produce unavailable/partial analysis and NO_RECOMMENDATION. A relay route404 is not financial insufficiency, and enabling a module does not grant FMP entitlement. Agent actions still require online server validation and exact user confirmation; failed connections preserve drafts/local accounting, never trigger automatic retries of paid turns or mutations.


## 2026-10-09 — Unheld candidates

Adding a research candidate changes no portfolio position, cash, concentration, strategy or thesis. Existing Scout/Risk/Decision behavior is reused; missing evidence means null ranking, no top candidates and NO_RECOMMENDATION. Registration does not authorize a BUY or proposal. The unavailable global discovery UI cannot bypass evidence, risk or licensed-provider gates.
