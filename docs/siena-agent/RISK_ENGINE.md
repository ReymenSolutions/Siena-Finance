# Risk Engine

Last updated: 2026-10-07
Status: NOT_STARTED. Full portfolio implementation Phase 3; generation guardrails must exist before any Phase 2 recommendations. Foundation establishes proposal contracts and decision-only persistence.

Reuse deterministic cash/FIFO/FX functions. Future policies: max position/sector/high-risk exposure, minimum reserve, tolerance. Unknown or stale critical inputs must yield NO_RECOMMENDATION. Confidence is excluded from model output, but its deterministic calculation is not implemented. Enforce sizing/concentration before exposing any proposal-generating route. No automated execution: current acceptance endpoint records intention only and tests assert unchanged ledger.
