import type { AccessContext } from '../access/access-context';
import { requireScope } from '../access/access-context';
import type { LedgerServiceDeps } from '../ledger/deps';
import { touch } from '../ledger/deps';
import type { WorkspaceRepositories } from '../ledger/repositories';
import { DomainError } from '../shared/errors';
import type { NotificationId, UserId } from '../shared/ids';
import { newSyncMetadata } from '../shared/sync';
import type { Notification, NotificationMetadata, NotificationType } from './model';

export interface NotificationInput {
  readonly type: NotificationType;
  readonly title: string;
  readonly message: string;
  readonly relatedEntityType?: string | null;
  readonly relatedEntityId?: string | null;
  readonly metadata?: NotificationMetadata;
  readonly dedupeKey?: string | null;
}

/**
 * Publishes a notification to every member of the workspace. With a
 * `dedupeKey`, a member who already got that event gets nothing new. Returns
 * the notifications actually created. Producers call this from inside their
 * own write, so the event and the notification commit together.
 */
export async function publishNotification(
  deps: LedgerServiceDeps,
  ctx: AccessContext,
  repos: WorkspaceRepositories,
  input: NotificationInput,
): Promise<Notification[]> {
  const members = await deps.identity.listMembers(ctx.workspaceId);
  // authorize() only mints contexts for members, so the actor is always among them.
  const recipients = [...new Set(members.filter((m) => m.status === 'ACTIVE').map((m) => m.userId))];
  const created: Notification[] = [];
  for (const recipientUserId of recipients) {
    const notification: Notification = {
      id: deps.ids.next() as NotificationId,
      workspaceId: ctx.workspaceId,
      createdBy: ctx.userId,
      recipientUserId,
      type: input.type,
      title: input.title,
      message: input.message,
      readAt: null,
      relatedEntityType: input.relatedEntityType ?? null,
      relatedEntityId: input.relatedEntityId ?? null,
      metadata: input.metadata ?? {},
      dedupeKey: input.dedupeKey ?? null,
      ...newSyncMetadata(deps.clock),
    };
    if (notification.dedupeKey === null) {
      await repos.notifications.save(notification);
      created.push(notification);
    } else if (await repos.notifications.insertOnce(notification)) {
      created.push(notification);
    }
  }
  return created;
}

/**
 * The notification center. Everyone reads only their own notifications; a
 * narrow token (e.g. an iOS Shortcut's) cannot read any.
 */
export class NotificationService {
  constructor(private readonly deps: LedgerServiceDeps) {}

  /**
   * Security alert from the owner's server (new sign-in, new device, lockout…).
   * `dedupeKey` (the server's event id) makes repeated polling harmless.
   */
  /** `event` is the server's event name (e.g. ACCESS_REQUESTED): the app opens the screen to act on it. */
  async securityAlert(ctx: AccessContext, input: { title: string; message: string; dedupeKey: string; event?: string }): Promise<Notification[]> {
    requireScope(ctx, 'workspace:manage');
    const title = input.title.trim().slice(0, 120);
    const message = input.message.trim().slice(0, 300);
    if (!title || !input.dedupeKey) throw new DomainError('VALIDATION_FAILED', 'Alerta inválida');
    return publishNotification(this.deps, ctx, this.deps.store.forWorkspace(ctx), {
      type: 'SYSTEM',
      title,
      message,
      dedupeKey: `security:${input.dedupeKey.slice(0, 80)}`,
      metadata: { security: true },
      ...(input.event && /^[A-Z_]{1,40}$/.test(input.event) ? { relatedEntityType: 'security', relatedEntityId: input.event } : {}),
    });
  }

  async list(ctx: AccessContext, options: { limit?: number; unreadOnly?: boolean } = {}): Promise<Notification[]> {
    requireScope(ctx, 'transactions:read');
    return this.deps.store.forWorkspace(ctx).notifications.listFor(ctx.userId, options);
  }

  async unreadCount(ctx: AccessContext): Promise<number> {
    requireScope(ctx, 'transactions:read');
    return this.deps.store.forWorkspace(ctx).notifications.countUnread(ctx.userId);
  }

  async markRead(ctx: AccessContext, id: NotificationId): Promise<Notification> {
    return this.setRead(ctx, id, true);
  }

  async markUnread(ctx: AccessContext, id: NotificationId): Promise<Notification> {
    return this.setRead(ctx, id, false);
  }

  async markAllRead(ctx: AccessContext): Promise<number> {
    requireScope(ctx, 'transactions:read');
    const repos = this.deps.store.forWorkspace(ctx);
    return this.deps.store.atomically(async () => {
      const unread = await repos.notifications.listFor(ctx.userId, { unreadOnly: true });
      const now = this.deps.clock.now().toISOString();
      for (const n of unread) await repos.notifications.save(touch(n, this.deps.clock, { readAt: now }));
      return unread.length;
    });
  }

  /** Marks several of your notifications read (or unread); returns how many changed. */
  async setReadMany(ctx: AccessContext, ids: readonly NotificationId[], read: boolean): Promise<number> {
    requireScope(ctx, 'transactions:read');
    const repos = this.deps.store.forWorkspace(ctx);
    return this.deps.store.atomically(async () => {
      let changed = 0;
      const now = this.deps.clock.now().toISOString();
      for (const id of new Set(ids)) {
        const n = await repos.notifications.get(id);
        if (!n || n.deletedAt !== null || n.recipientUserId !== (ctx.userId as UserId) || (n.readAt !== null) === read) continue;
        await repos.notifications.save(touch(n, this.deps.clock, { readAt: read ? now : null }));
        changed += 1;
      }
      return changed;
    });
  }

  /**
   * Deletes your notifications (all if `ids` is omitted, or only the read ones with `readOnly`).
   * They leave the bell and the history on every device; an alert already sent is not sent again.
   */
  async remove(ctx: AccessContext, options: { ids?: readonly NotificationId[]; readOnly?: boolean } = {}): Promise<number> {
    requireScope(ctx, 'transactions:read');
    const repos = this.deps.store.forWorkspace(ctx);
    return this.deps.store.atomically(async () => {
      const wanted = options.ids ? new Set(options.ids as readonly string[]) : null;
      const mine = await repos.notifications.listFor(ctx.userId);
      const now = this.deps.clock.now().toISOString();
      let removed = 0;
      for (const n of mine) {
        if (wanted && !wanted.has(n.id)) continue;
        if (options.readOnly && n.readAt === null) continue;
        await repos.notifications.save(touch(n, this.deps.clock, { deletedAt: now }));
        removed += 1;
      }
      return removed;
    });
  }

  private async setRead(ctx: AccessContext, id: NotificationId, read: boolean): Promise<Notification> {
    requireScope(ctx, 'transactions:read');
    const repos = this.deps.store.forWorkspace(ctx);
    const n = await repos.notifications.get(id);
    if (!n || n.deletedAt !== null || n.recipientUserId !== (ctx.userId as UserId)) throw new DomainError('NOT_FOUND', 'Notificación no encontrada');
    if ((n.readAt !== null) === read) return n;
    const updated = touch(n, this.deps.clock, { readAt: read ? this.deps.clock.now().toISOString() : null });
    await repos.notifications.save(updated);
    return updated;
  }
}
