# Agent Tools

Last updated: 2026-10-07
Phase 1: provider/schema/authorized mapping resolution and internal evidence contracts TESTED. Live tool registry/runtime NOT_STARTED; no generation endpoint.

Implemented primitives: investmentIntelligence.selectPortfolio resolves explicit owned brokers; resolveMarketInstrument uses authorized assetId and explicit original/local mapping; technical-v1 deterministic calculations; FMP Basic dev EOD/profile; separate structured Anthropic Agent transport; owner-only proposal read/decision. These are not autonomous model-callable tools; no writes/trades from an LLM.

Future registry: getPortfolio/getPosition/getPortfolioAllocation/getMarketQuote/getHistoricalPrices/getTechnicalAnalysis/getFundamentals/getInvestmentThesis/getRecentNews/getUpcomingEvents/getRiskAnalysis/searchOpportunities/createInvestmentProposal/createPriceAlert/createInvestmentPlan. Require personal authorization, bounded schemas/payloads/calls/cost/timeouts and write reauthorization; never trust userId/workspaceId or external news/filings as instructions. No arbitrary code or BUY/SELL execution. Internal evidence insertion remains unavailable to generic sync and models. Phase 2+ needs explicit approval.
