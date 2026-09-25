import type { NotificationId, UserId } from '../shared/ids';
import type { SyncMetadata, WorkspaceOwned } from '../shared/sync';

/**
 * What a notification is about. Budgets are the first producer; the rest are
 * reserved so other modules can publish through the same pipeline.
 */
export const NOTIFICATION_TYPES = [
  'BUDGET_THRESHOLD',
  'BUDGET_EXCEEDED',
  'RECURRING_DUE',
  'PAYMENT_OVERDUE',
  'SAVINGS_GOAL',
  'LARGE_TRANSACTION',
  'TRANSACTION_IMPORTED',
  'INVESTMENT',
  'NET_WORTH',
  'REMINDER',
  'SYSTEM',
] as const;
export type NotificationType = (typeof NOTIFICATION_TYPES)[number];

export const NOTIFICATION_TYPE_LABELS: Readonly<Record<NotificationType, string>> = {
  BUDGET_THRESHOLD: 'Presupuesto',
  BUDGET_EXCEEDED: 'Presupuesto excedido',
  RECURRING_DUE: 'Pago próximo',
  PAYMENT_OVERDUE: 'Pago vencido',
  SAVINGS_GOAL: 'Meta de ahorro',
  LARGE_TRANSACTION: 'Movimiento importante',
  TRANSACTION_IMPORTED: 'Compra detectada',
  INVESTMENT: 'Inversiones',
  NET_WORTH: 'Patrimonio',
  REMINDER: 'Recordatorio',
  SYSTEM: 'Siena',
};

export type NotificationMetadata = Readonly<Record<string, string | number | boolean | null>>;

/**
 * One message for one person. It lives in the workspace that produced it (so
 * workspace isolation applies) and is addressed to a member; read state is per
 * recipient. `isRead` is derived from `readAt`, and unread counts are always
 * computed from the rows, never stored.
 */
export interface Notification extends SyncMetadata, WorkspaceOwned {
  readonly id: NotificationId;
  readonly recipientUserId: UserId;
  readonly type: NotificationType;
  readonly title: string;
  readonly message: string;
  readonly readAt: string | null;
  /** e.g. 'budget' + budget id, to open the related screen. */
  readonly relatedEntityType: string | null;
  readonly relatedEntityId: string | null;
  readonly metadata: NotificationMetadata;
  /**
   * Stable key of the event this notification reports (for budgets:
   * `budget:<id>:<periodStart>:<threshold>`). A recipient gets at most one
   * notification per key, which is what keeps alerts from repeating.
   */
  readonly dedupeKey: string | null;
}

export function isRead(notification: Notification): boolean {
  return notification.readAt !== null;
}

/** Workspace-scoped; every query is also filtered by recipient. */
export interface NotificationRepository {
  get(id: NotificationId): Promise<Notification | null>;
  /** Newest first. */
  listFor(recipient: UserId, options?: { limit?: number; unreadOnly?: boolean }): Promise<Notification[]>;
  countUnread(recipient: UserId): Promise<number>;
  /** Every notification in the workspace (backups). */
  list(): Promise<Notification[]>;
  save(notification: Notification): Promise<void>;
  /**
   * Inserts unless the recipient already has a notification with the same
   * `dedupeKey`. Returns whether it was inserted. Must be atomic (a unique
   * constraint), not check-then-insert.
   */
  insertOnce(notification: Notification): Promise<boolean>;
}
