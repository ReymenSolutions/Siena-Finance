# Agent Tools

Status: NOT_STARTED (runtime), Phase 1 contracts planned.
Future registry: getPortfolio, getPosition, getPortfolioAllocation, getMarketQuote, getHistoricalPrices, getTechnicalAnalysis, getFundamentals, getInvestmentThesis, getRecentNews, getUpcomingEvents, getRiskAnalysis, searchOpportunities, createInvestmentProposal, createPriceAlert, createInvestmentPlan.
Require authenticated personal context; tools never accept raw user ownership, execute arbitrary code or record BUY/SELL. Schema validate arguments/results, bound payloads/calls/timeouts, reauthorize writes, treat external text as untrusted. Phase 1 must not expose a live tool loop or public AI generation endpoint.
