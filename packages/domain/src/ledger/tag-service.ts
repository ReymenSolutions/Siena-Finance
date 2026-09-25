import { z } from 'zod';
import type { AccessContext } from '../access/access-context';
import { requireScope } from '../access/access-context';
import { DomainError } from '../shared/errors';
import type { TagId } from '../shared/ids';
import { newSyncMetadata } from '../shared/sync';
import { parseInput } from '../shared/validation';
import type { LedgerServiceDeps } from './deps';
import { recordAudit, touch } from './deps';
import type { Tag } from './model';

const tagName = z
  .string()
  .trim()
  .transform((v) => v.replace(/^#+/, '').replace(/\s+/g, ''))
  .pipe(z.string().min(1).max(40));

export class TagService {
  constructor(private readonly deps: LedgerServiceDeps) {}

  async listTags(ctx: AccessContext): Promise<Tag[]> {
    requireScope(ctx, 'transactions:read');
    const all = await this.deps.store.forWorkspace(ctx).tags.list();
    return all.filter((t) => t.deletedAt === null).sort((a, b) => a.name.localeCompare(b.name));
  }

  /** Returns existing tags by name (case-insensitive), creating the missing ones. */
  async ensureTags(ctx: AccessContext, names: readonly string[]): Promise<Tag[]> {
    requireScope(ctx, 'transactions:write');
    const repos = this.deps.store.forWorkspace(ctx);
    const existing = await this.listTags(ctx);
    const result: Tag[] = [];
    for (const raw of names) {
      const name = parseInput(tagName, raw);
      let tag = existing.find((t) => t.name.toLowerCase() === name.toLowerCase());
      if (!tag) {
        tag = {
          id: this.deps.ids.next() as TagId,
          workspaceId: ctx.workspaceId,
          createdBy: ctx.userId,
          name,
          color: null,
          ...newSyncMetadata(this.deps.clock),
        };
        await repos.tags.save(tag);
        await recordAudit(this.deps, ctx, repos, 'CREATE', 'tag', tag.id);
        existing.push(tag);
      }
      if (!result.some((t) => t.id === tag!.id)) result.push(tag);
    }
    return result;
  }

  async renameTag(ctx: AccessContext, id: TagId, name: string): Promise<Tag> {
    requireScope(ctx, 'transactions:write');
    const clean = parseInput(tagName, name);
    const repos = this.deps.store.forWorkspace(ctx);
    const tag = await repos.tags.get(id);
    if (!tag || tag.deletedAt !== null) throw new DomainError('NOT_FOUND', 'Etiqueta no encontrada');
    const clash = (await this.listTags(ctx)).find((t) => t.id !== id && t.name.toLowerCase() === clean.toLowerCase());
    if (clash) throw new DomainError('CONFLICT', 'Ya existe una etiqueta con ese nombre');
    const updated = touch(tag, this.deps.clock, { name: clean });
    await repos.tags.save(updated);
    await recordAudit(this.deps, ctx, repos, 'UPDATE', 'tag', id);
    return updated;
  }

  async deleteTag(ctx: AccessContext, id: TagId): Promise<void> {
    requireScope(ctx, 'transactions:write');
    const repos = this.deps.store.forWorkspace(ctx);
    const tag = await repos.tags.get(id);
    if (!tag || tag.deletedAt !== null) throw new DomainError('NOT_FOUND', 'Etiqueta no encontrada');
    await repos.tags.save(touch(tag, this.deps.clock, { deletedAt: this.deps.clock.now().toISOString() }));
    await recordAudit(this.deps, ctx, repos, 'DELETE', 'tag', id);
  }
}
