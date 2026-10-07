# Agent Tools

Last updated: 2026-10-07
Phase 2 Research primitives implemented/tested; model-callable tools/registry/chat NOT_STARTED.

Research uses deterministic, application-controlled calls: authorized personal selection/reference reader; explicit original US/USD FMP mapping; getProfile/getEndOfDayPrices; unchanged technical-v1 integration; provider-independent Fundamental Engine; compact context; structured AgentAIProvider; versioned owner-scoped audit. These are not an autonomous tool loop.
POST preview performs no AI; POST analyze is explicit and bounded; POST history reads own immutable snapshots. Server supplies owner, validates account/asset/workspace before provider access, and never accepts evidence writes from clients. AI sees bounded asset evidence, no ledger/cash/allocation or secrets; external strings are data, never instructions. No tools passed to SDK, retries, fallback or LLM writes/trades.
Future registry remains deferred: getPortfolio/getPosition/getAllocation/getNews/searchOpportunities/createProposal/createAlert/createPlan. Portfolio tools belong to Phase 3+; Scout, monitoring/chat/global launcher require their own authorization. No automatic thesis modification or broker execution.
