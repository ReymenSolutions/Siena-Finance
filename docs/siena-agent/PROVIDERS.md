# Siena Agent Providers

Last reviewed: 2026-10-07
Selection: PENDING. No real OHLCV adapter authorized/selected yet.

| Option | Coverage | Adjusted OHLCV | Fundamentals | Rate limits / cost |
|---|---|---|---|---|
| Financial Modeling Prep | Equity-focused; exchange coverage depends on subscription | Historical EOD and adjusted-price datasets; must verify all OHLCV fields, split vs dividend basis and entitlement | Integrated financial statements, ratios, earnings and profiles | Free/paid tiers; current calls/minute/day, price and multiuser redistribution license NOT VERIFIED |
| Twelve Data | Multimarket/multiasset time series | Time-series adjustment options; verify asset/endpoint-specific split/dividend and volume semantics | Endpoint/plan-dependent financial data | Credit-weighted endpoints, minute/daily quotas; current paid/commercial price NOT VERIFIED |
| Finnhub | Existing Siena quotes adapter; equity/other market data by entitlement | Candles access and adjustment semantics require verification; do not infer from existing quote access | Profiles, financials, earnings and news by subscription | Free/premium quotas and candle entitlement; current price and multiuser license NOT VERIFIED |

Provisional preference: FMP for integrated equities + fundamentals, conditional on verified adjusted series, market coverage and license. Twelve Data is an alternative if global coverage dominates. Finnhub reduces quote-provider integration but existing quote support does not establish historical access.

Official sources to verify before decision:
- https://financialmodelingprep.com/developer/docs/pricing
- https://financialmodelingprep.com/developer/docs
- https://twelvedata.com/pricing
- https://twelvedata.com/docs
- https://finnhub.io/pricing
- https://finnhub.io/docs/api

Evidence: attempted pricing downloads on 2026-10-07 returned proxy 403 (tunnel forbidden). No numeric costs/limits represented as current facts. Need commercial SaaS license, storage/redistribution rights, monthly budget, requested exchanges, OHLCV adjustment examples, timezone and live entitlement smoke test. Do not close provider decision from unverified marketing assumptions.

Existing adapters unchanged: Finnhub → Yahoo → Stooq quote chain; Frankfurter FX; CachedMarket TTL. Yahoo/Stooq are not adequate evidence of licensed adjusted research data.

AI: reuse installed Anthropic SDK behind a separate AgentAIProvider; no live paid calls in Foundation. No embeddings required. Cache is in-process/SQLite where justified; durable jobs deferred.

Implemented: IntelligenceMarketDataProvider + validated HistoricalSeries and typed errors in packages/domain/src/market/intelligence-provider.ts; no live adapter. AgentAIProvider in packages/domain/src/agent/ai-provider.ts has operation/prompt version, context/input/output budgets, structured Zod output and usage contract; UnconfiguredAgentAIProvider fails closed. A live Agent SDK adapter remains pending.

Phase 1 requires adjusted OHLCV access only for real adapter validation, plus an AI provider implementation for separate Agent transport. Fundamentals/news enrich Research in Phase 2, with plan-specific endpoint verification; no news/fundamental integration installed now. Embeddings and durable jobs are future, not Foundation requirements. Redis/vector storage are unnecessary for current foundations.

Selection questions pending: monthly data budget; exchanges/assets are now specified below. Confirm sample corporate-action normalization and commercial rights before approving a provider; successful quote calls alone do not meet that requirement.

## Approved v1 coverage and acceptance matrix

US: NYSE, Nasdaq, NYSE American equities/ETFs; historical OHLCV, preferably adjusted; fundamentals, earnings, corporate actions and news. Extended hours and analyst estimates are conditional on provider availability/entitlement. Mexico: BMV/BIVA equities and locally listed ETFs where supported. SIC support requires verified mapping to original securities and separate holding/local quote semantics; it is not a third exchange coverage checkbox.

For each of FMP, Twelve Data and Finnhub, all of the following remain UNVERIFIED under current access: exchange-specific US/BMV/BIVA symbol coverage; local ETFs/SIC mappings; ISIN/original listing identifiers; adjusted OHLCV price AND volume semantics; local versus original currencies; extended-hours timestamps/delay; fundamentals/earnings/corporate actions/news/estimates endpoint entitlements; quotas, current cost and SaaS rights. Prior provisional FMP preference is insufficient to select under the expanded Mexican/SIC scope.

Require representative verified instruments from each market, plus Apple NASDAQ underlying with SIC holding metadata, a locally listed ETF and ticker-collision cases. Original-market research may support an SIC holding only through an explicit verified mapping, retaining original source/currency and distinguishing FX-converted reference values from local observed quotes. Missing local data must remain missing, not fabricated. A second market-data source should be considered only if verified coverage proves one provider insufficient.
