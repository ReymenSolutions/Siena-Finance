import type { AuditEventId, UserId, WorkspaceId } from '../shared/ids';

/** Basic traceability (spec §126, §209). Never stores secrets or full payloads. */
export interface AuditEvent {
  readonly id: AuditEventId;
  readonly workspaceId: WorkspaceId;
  readonly actorUserId: UserId;
  readonly action: 'CREATE' | 'UPDATE' | 'DELETE' | 'RESTORE';
  readonly entityType: string;
  readonly entityId: string;
  readonly principalKind: string;
  readonly at: string;
}
