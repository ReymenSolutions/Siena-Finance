# Known Issues

Last updated: 2026-10-07
- Real OHLCV provider selection pending; official FMP/Twelve Data/Finnhub pages blocked by proxy HTTP 403. Current quotas, pricing and redistribution license unverified.
- Domain local UserId/WorkspaceId differs from relay account identity. Never authorize server data from client IDs.
- Personal sync may lag offline edits; future context must capture server cursor/freshness.
- Legacy market history contract has close only and no implemented historical adapter.
- Current docs/architecture.md has older local-first/OPFS descriptions; ADR 0003 and db.web.ts describe current personal account sync/sql.js behavior.
- docs/ai-system.md has older model, default-consent and telemetry descriptions. Legacy ask explicitly prohibits specific investment recommendations.
- No durable jobs/monitoring, fundamental engine, risk/decision engine, tool runtime, or Agent UI yet.
- Current tests require /tmp/claude-0. Create it locally before relay tests; do not disable the test.
- Mobile test command does not execute unit tests; use e2e for future UI validation.
- Snapshots must not contain credentials, arbitrary request bodies, full news/filings or secrets.
