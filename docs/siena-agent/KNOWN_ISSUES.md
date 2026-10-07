# Known Issues

Last updated: 2026-10-07
- Real OHLCV provider choice pending; official FMP/Twelve Data/Finnhub pages blocked by proxy HTTP 403. Current quotas, prices, adjustment entitlements and commercial redistribution/storage rights are unverified. No adapter implemented.
- AgentAIProvider is a validated contract/unconfigured implementation only; live Agent SDK adapter is pending. Legacy AI remains intact.
- No orchestrator, compact context builder, fundamental/risk/decision/thesis engines, tools, durable jobs/monitoring or Agent UI. Internal persisted fixture evidence does not establish safe recommendation generation.
- Domain local UserId/WorkspaceId differs from relay account identity. PersonalAccountDataSource keys ownership by authenticated relay user_id. Future context must capture sync cursor and freshness; stale offline data must not support recommendations.
- No automatic expired/superseded transition job, paginated evidence history/export or operational dashboards yet. Decision endpoint checks expiry; latest 50 proposals are listed.
- Technical-v1 rejects unadjusted history; incomplete history produces null metrics and PARTIAL_DATA/INSUFFICIENT_DATA. ATH needs explicit fullListingHistory. Caller must evaluate stale data. Trend/pivot/consolidation heuristics are v1 rules, not a recommendation engine.
- Strategy/thesis schema permits large text arrays; existing relay per-row sync size limit may reject unusually large theses. Failed sync retains local data. Bound compact UI inputs or tighten schema before exposing authoring UI.
- Migration 14 is additive; personal/broker/business consistency checks are in services/repositories, not all enforced by raw SQL. No production migration/deployment or native/browser runtime verification was performed.
- Existing docs/architecture.md has older local-first/OPFS descriptions; ADR 0003 and db.web.ts describe current personal sync/sql.js. docs/ai-system.md has older model/default consent/telemetry descriptions; legacy ask prohibits specific investment recommendations.
- Existing relay tests require /tmp/claude-0. Mobile test script has no unit tests. New UI will require runtime/e2e validation.
- Evidence uses existing server-key encryption; development without SIENA_SECRET_KEY follows existing plaintext convention. Do not log credentials, arbitrary request/vendor objects, full news or filings.

- Approved US/Mexico/SIC scope is not implemented yet: current unique workspace/symbol and symbol-only asset lookup can conflate listings. Original market, holding venue, local symbol, quote/underlying/portfolio currencies and provider mapping need separate semantics (ADR-007). Existing exchange/isin fields alone do not solve this. Provider Mexican/SIC coverage remains unverified; budget now defined in ADR-008.

- Data budget now defined: target 100 USD/month, ceiling 150 aggregated. Commercial costs/rights and real US/BMV/BIVA/SIC coverage remain blocked by proxy 403; budget allocations are not vendor quotes. User/instrument/frequency dimensioning pending.

- ADR-009 evidence matrix: all three candidates remain UNVERIFIED across requested capabilities; ten official reads blocked by proxy 403. No current provider ranking justified. Missing public clauses require written commercial evidence; no contact authorized. Code changes paused while provider decision is open.
