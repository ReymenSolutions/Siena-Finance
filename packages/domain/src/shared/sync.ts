import type { DeviceId, UserId, WorkspaceId } from './ids';

/**
 * Metadata carried by every synchronisable record (spec §202).
 * Timestamps are ISO-8601 UTC strings.
 */
export interface SyncMetadata {
  readonly createdAt: string;
  readonly updatedAt: string;
  /** Monotonic per-record version, incremented on each change. */
  readonly version: number;
  /** Soft-delete marker (spec §155). */
  readonly deletedAt: string | null;
  readonly originDeviceId: DeviceId | null;
}

/**
 * Every financial entity belongs to exactly one workspace — the tenant and
 * ownership boundary — and remembers which user created it (for audit and
 * future shared spaces). The workspace, never the user, owns the ledger.
 */
export interface WorkspaceOwned {
  readonly workspaceId: WorkspaceId;
  readonly createdBy: UserId;
}

export interface Clock {
  now(): Date;
}

export const systemClock: Clock = { now: () => new Date() };

export function newSyncMetadata(clock: Clock, originDeviceId: DeviceId | null = null): SyncMetadata {
  const now = clock.now().toISOString();
  return { createdAt: now, updatedAt: now, version: 1, deletedAt: null, originDeviceId };
}
