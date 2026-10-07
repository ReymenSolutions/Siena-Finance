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
