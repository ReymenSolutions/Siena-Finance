import { z } from 'zod';
import type { AccessContext } from '../access/access-context';
import { requireScope } from '../access/access-context';
import { DomainError } from '../shared/errors';
import type { CategoryId } from '../shared/ids';
import { newSyncMetadata } from '../shared/sync';
import { parseInput } from '../shared/validation';
import type { LedgerServiceDeps } from './deps';
import type { Category } from './model';

const createCategoryInput = z.object({
  name: z.string().trim().min(1).max(60),
  kind: z.enum(['EXPENSE', 'INCOME']),
  parentId: z.string().optional(),
});

export class CategoryService {
  constructor(private readonly deps: LedgerServiceDeps) {}

  async createCategory(ctx: AccessContext, input: z.input<typeof createCategoryInput>): Promise<Category> {
    requireScope(ctx, 'categories:write');
    const data = parseInput(createCategoryInput, input);
    const repos = this.deps.store.forWorkspace(ctx);
    let parentId: CategoryId | null = null;
    if (data.parentId !== undefined) {
      const parent = await repos.categories.get(data.parentId as CategoryId);
      if (!parent || parent.deletedAt !== null) {
        throw new DomainError('NOT_FOUND', 'Categoría padre no encontrada');
      }
      parentId = parent.id;
    }
    const category: Category = {
      id: this.deps.ids.next() as CategoryId,
      workspaceId: ctx.workspaceId,
      createdBy: ctx.userId,
      name: data.name,
      kind: data.kind,
      parentId,
      ...newSyncMetadata(this.deps.clock),
    };
    await repos.categories.save(category);
    return category;
  }

  async listCategories(ctx: AccessContext): Promise<Category[]> {
    requireScope(ctx, 'categories:read');
    return this.deps.store.forWorkspace(ctx).categories.list();
  }
}
