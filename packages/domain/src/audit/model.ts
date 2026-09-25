import type { AuditEventId, UserId, WorkspaceId } from '../shared/ids';

export type AuditAction =
  | 'CREATE'
  | 'UPDATE'
  | 'DELETE'
  | 'RESTORE'
  // iOS Shortcuts integration (never with tokens, headers or payloads).
  | 'SHORTCUT_CONNECTED'
  | 'SHORTCUT_TOKEN_CREATED'
  | 'SHORTCUT_TOKEN_REVOKED'
  | 'SHORTCUT_TRANSACTION_RECEIVED'
  | 'SHORTCUT_TRANSACTION_DUPLICATE'
  | 'SHORTCUT_TRANSACTION_REJECTED'
  | 'SHORTCUT_TEST_RECEIVED';

/** Basic traceability (spec §126, §209). Never stores secrets or full payloads. */
export interface AuditEvent {
  readonly id: AuditEventId;
  readonly workspaceId: WorkspaceId;
  readonly actorUserId: UserId;
  readonly action: AuditAction;
  readonly entityType: string;
  readonly entityId: string;
  readonly principalKind: string;
  readonly at: string;
}
