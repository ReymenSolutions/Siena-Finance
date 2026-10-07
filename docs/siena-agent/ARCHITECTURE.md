# Siena Agent Architecture

Last updated: 2026-10-07

## Existing architecture
packages/domain holds pure deterministic calculations, Zod, AccessContext authorization and workspace-scoped persistence ports. packages/storage-sqlite implements local data and migrations. apps/mobile uses Expo Router, SessionProvider, usePalette and React Native Animated. Native uses expo-sqlite; web uses sql.js + IndexedDB.
apps/relay uses Node HTTP and node:sqlite for accounts/devices, account_rows, encrypted shared envelopes, providers and AI. Personal account_rows are server authoritative. PostgreSQL is a future schema, not the deployed backend.

## Foundation implementation
At session start no Siena Agent modules exist. This document must be updated to list only modules actually implemented as work completes.

## Approved boundaries
No Portfolio table; explicit brokerage selection in PERSONAL workspace. Editable strategies/theses travel via scoped ledger/backup/account sync. Proposals and execution evidence are server-owned. Separate AgentAIProvider; existing assistant and quick-entry remain unchanged.

## Planned, not implemented
SienaAgentOrchestrator → authorized compact AgentContextBuilder → bounded tools/providers → deterministic technical/fundamental/risk/thesis engines → model reasoning → Zod → Decision Engine → persisted evidence → frontend. No UI-to-provider secrets, no automatic execution. No jobs, Redis or vector DB introduced for Foundation. Frontend launcher/chat belongs to later phases.
