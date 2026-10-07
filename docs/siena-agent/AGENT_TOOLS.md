# Agent Tools

Last updated: 2026-10-07
Status: NOT_STARTED (runtime). Foundation has separate operation/provider contracts and internal evidence persistence; no live tool loop or generation endpoint.

Future registry: getPortfolio, getPosition, getPortfolioAllocation, getMarketQuote, getHistoricalPrices, getTechnicalAnalysis, getFundamentals, getInvestmentThesis, getRecentNews, getUpcomingEvents, getRiskAnalysis, searchOpportunities, createInvestmentProposal, createPriceAlert, createInvestmentPlan.
Require authenticated personal context; tools never accept raw ownership, execute arbitrary code or record BUY/SELL. Validate arguments/results, bound payloads/calls/timeouts, reauthorize writes and treat external text as untrusted. Tool schemas and runtime require later-phase approval. AgentEvidenceRepository is an internal repository, not a model-callable tool.
