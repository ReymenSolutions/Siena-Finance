import { z } from 'zod';
import { nameText } from '../shared/schemas';
import type { AccessContext } from '../access/access-context';
import { requireScope } from '../access/access-context';
import { DomainError } from '../shared/errors';
import type { CategoryId } from '../shared/ids';
import { newSyncMetadata } from '../shared/sync';
import { parseInput } from '../shared/validation';
import { DEFAULT_CATEGORIES } from './defaults';
import type { LedgerServiceDeps } from './deps';
import type { Patch } from './deps';
import { recordAudit, touch } from './deps';
import type { Category } from './model';
import type { DuplicateGroup } from './category-duplicates';
import { findDuplicateCategories, removalOrder } from './category-duplicates';

const colorField = z.string().regex(/^#[0-9A-Fa-f]{6}$/, 'Color inválido');

const createCategoryInput = z.object({
  name: nameText(60),
  kind: z.enum(['EXPENSE', 'INCOME']),
  parentId: z.string().optional().nullable(),
  icon: z.string().trim().min(1).max(8).default('•'),
  color: colorField.default('#ADB5BD'),
});

const updateCategoryInput = z
  .object({
    name: nameText(60),
    parentId: z.string().nullable(),
    icon: z.string().trim().min(1).max(8),
    color: colorField,
  })
  .partial();

export class CategoryService {
  constructor(private readonly deps: LedgerServiceDeps) {}

  async createCategory(ctx: AccessContext, input: z.input<typeof createCategoryInput>): Promise<Category> {
    requireScope(ctx, 'categories:write');
    const data = parseInput(createCategoryInput, input);
    const repos = this.deps.store.forWorkspace(ctx);
    const parentId = data.parentId ? await this.validParent(ctx, data.parentId as CategoryId, data.kind, null) : null;
    const siblings = (await repos.categories.list()).filter((c) => c.parentId === parentId);
    const category: Category = {
      id: this.deps.ids.next() as CategoryId,
      workspaceId: ctx.workspaceId,
      createdBy: ctx.userId,
      name: data.name,
      kind: data.kind,
      parentId,
      icon: data.icon,
      color: data.color,
      sortOrder: siblings.length,
      ...newSyncMetadata(this.deps.clock),
    };
    await repos.categories.save(category);
    await recordAudit(this.deps, ctx, repos, 'CREATE', 'category', category.id);
    return category;
  }

  async updateCategory(ctx: AccessContext, id: CategoryId, input: z.input<typeof updateCategoryInput>): Promise<Category> {
    requireScope(ctx, 'categories:write');
    const data = parseInput(updateCategoryInput, input);
    const repos = this.deps.store.forWorkspace(ctx);
    const category = await this.require(ctx, id);
    const patch: Patch<Category> = {};
    if (data.name !== undefined) patch.name = data.name;
    if (data.icon !== undefined) patch.icon = data.icon;
    if (data.color !== undefined) patch.color = data.color;
    if (data.parentId !== undefined) {
      patch.parentId = data.parentId ? await this.validParent(ctx, data.parentId as CategoryId, category.kind, id) : null;
    }
    const updated = touch(category, this.deps.clock, patch);
    await repos.categories.save(updated);
    await recordAudit(this.deps, ctx, repos, 'UPDATE', 'category', id);
    return updated;
  }

  /**
   * Soft-deletes a category. Its movements keep the reference (history stays
   * intact) and show as "Sin categoría"; subcategories move up one level.
   */
  async deleteCategory(ctx: AccessContext, id: CategoryId): Promise<void> {
    requireScope(ctx, 'categories:write');
    const repos = this.deps.store.forWorkspace(ctx);
    const category = await this.require(ctx, id);
    for (const child of (await repos.categories.list()).filter((c) => c.parentId === id && c.deletedAt === null)) {
      await repos.categories.save(touch(child, this.deps.clock, { parentId: category.parentId }));
    }
    await repos.categories.save(touch(category, this.deps.clock, { deletedAt: this.deps.clock.now().toISOString() }));
    await recordAudit(this.deps, ctx, repos, 'DELETE', 'category', id);
  }

  async listCategories(ctx: AccessContext, { includeDeleted = false } = {}): Promise<Category[]> {
    requireScope(ctx, 'categories:read');
    const all = await this.deps.store.forWorkspace(ctx).categories.list();
    return all
      .filter((c) => includeDeleted || c.deletedAt === null)
      .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name));
  }

  /**
   * Duplicated categories whose extra copies nobody uses (what a second «start from scratch» leaves behind).
   * Read-only: nothing is deleted here.
   */
  async duplicates(ctx: AccessContext): Promise<DuplicateGroup[]> {
    requireScope(ctx, 'categories:read');
    const repos = this.deps.store.forWorkspace(ctx);
    const uses = new Map<string, number>();
    const add = (id: string | null | undefined) => id && uses.set(id, (uses.get(id) ?? 0) + 1);
    // Deleted movements count too: a copy that any movement still points at is never removed.
    for (const t of await repos.transactions.query({ includeDeleted: true })) add(t.categoryId);
    for (const b of await repos.budgets.list()) b.categoryIds.forEach(add);
    for (const r of await repos.recurringRules.list()) add(r.categoryId);
    for (const r of await repos.merchantRules.list()) add(r.categoryId);
    for (const id of (await repos.settings.get())?.budgetPlan?.businessCategoryIds ?? []) add(id);
    return findDuplicateCategories(await repos.categories.list(), uses);
  }

  /** Removes the unused extra copies (soft delete, like any category). Recomputes first: only what is still safe goes. */
  async removeDuplicates(ctx: AccessContext, ids?: readonly string[]): Promise<number> {
    requireScope(ctx, 'categories:write');
    const groups = await this.duplicates(ctx);
    const all = await this.deps.store.forWorkspace(ctx).categories.list();
    const wanted = ids ? new Set(ids) : null;
    let removed = 0;
    for (const c of removalOrder(groups, all)) {
      if (wanted && !wanted.has(c.id)) continue;
      await this.deleteCategory(ctx, c.id);
      removed++;
    }
    return removed;
  }

  /** Seeds the initial category tree (spec §30) if the workspace has none. */
  async seedDefaults(ctx: AccessContext): Promise<number> {
    requireScope(ctx, 'categories:write');
    if ((await this.listCategories(ctx, { includeDeleted: true })).length > 0) return 0;
    let count = 0;
    for (const def of DEFAULT_CATEGORIES) {
      const parent = await this.createCategory(ctx, { name: def.name, kind: def.kind, icon: def.icon, color: def.color });
      count++;
      for (const child of def.children ?? []) {
        await this.createCategory(ctx, { name: child.name, kind: def.kind, icon: child.icon, color: child.color, parentId: parent.id });
        count++;
      }
    }
    return count;
  }

  private async require(ctx: AccessContext, id: CategoryId): Promise<Category> {
    const category = await this.deps.store.forWorkspace(ctx).categories.get(id);
    if (!category || category.deletedAt !== null) throw new DomainError('NOT_FOUND', 'Categoría no encontrada');
    return category;
  }

  private async validParent(ctx: AccessContext, parentId: CategoryId, kind: Category['kind'], selfId: CategoryId | null): Promise<CategoryId> {
    const parent = await this.require(ctx, parentId);
    if (parent.kind !== kind) throw new DomainError('VALIDATION_FAILED', 'La subcategoría debe ser del mismo tipo');
    if (parent.parentId !== null) throw new DomainError('VALIDATION_FAILED', 'Solo se admite un nivel de subcategorías');
    if (selfId !== null && parent.id === selfId) throw new DomainError('VALIDATION_FAILED', 'Una categoría no puede ser su propia subcategoría');
    return parent.id;
  }
}
