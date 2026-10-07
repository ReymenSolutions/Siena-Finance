# Siena Agent Data Model

Last updated: 2026-10-07
Status: Foundation design; implementation pending.
- Existing Asset is unique by workspace/symbol. Position is derived per brokerage account + asset from investment transactions (FIFO), not a table.
- Portfolio selection: workspace + explicit broker account IDs, with base currency. No Portfolio entity.
- Planned editable InvestmentPositionStrategy and InvestmentThesis: workspace/creator/SyncMetadata, account + asset references, strategy, horizon, risk, target returns/levels.
- Planned server-owned InvestmentProposal / AgentRun: authenticated relay account owner; explicit workspace/brokers; source snapshots, prompt/model version, validated output and decision timestamps. Do not synchronize these as editable client rows.
- Monetary values remain exact decimal strings or bigint minor units/Fixed8; indicator math uses finite numbers and never drives cash ledger calculations directly.
- Next local migration is additive version 14; preserve old migrations and old backup defaults. Test upgrade, repeated migrations and rollback before completion. No production migration is executed by this session.
