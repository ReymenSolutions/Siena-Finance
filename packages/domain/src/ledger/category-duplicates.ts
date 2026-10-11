import type { Category } from './model';

/** One set of categories that are the same thing (same kind, same place in the tree, same name). */
export interface DuplicateGroup {
  readonly name: string;
  readonly kind: Category['kind'];
  /** The one to keep: the most used, else the oldest. */
  readonly keep: Category;
  /** Copies nobody uses (no movements, budgets, rules, subcategories): safe to remove. */
  readonly removable: readonly Category[];
  /** Copies that are in use too: never touched. */
  readonly inUse: readonly Category[];
}

const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toLowerCase();

/**
 * Finds duplicated categories (what a second «start from scratch» seeding leaves behind) and which copies can go.
 * `uses` is how many things point at a category (movements, budgets, recurring rules, rules, settings). A copy is only
 * removable when nothing uses it and every subcategory under it is removable too; the one that stays is never listed.
 * Pure: it deletes nothing.
 */
export function findDuplicateCategories(categories: readonly Category[], uses: ReadonlyMap<string, number>): DuplicateGroup[] {
  const live = categories.filter((c) => c.deletedAt === null);
  const byId = new Map(live.map((c) => [c.id as string, c]));
  const children = new Map<string, Category[]>();
  for (const c of live) if (c.parentId && byId.has(c.parentId)) children.set(c.parentId, [...(children.get(c.parentId) ?? []), c]);
  const subtreeUse = (id: string): number => (uses.get(id) ?? 0) + (children.get(id) ?? []).reduce((n, k) => n + subtreeUse(k.id), 0);
  const depthOf = (c: Category): number => (c.parentId && byId.get(c.parentId) ? 1 + depthOf(byId.get(c.parentId)!) : 0);

  // Level by level, parents first: a category's group is its kind, the group its parent belongs to and its name, so the
  // subcategories of two copies of the same parent fall into one group. `canon` maps each category to the one that stays.
  const canon = new Map<string, string>();
  const groups: { keep: Category; members: Category[] }[] = [];
  const levels = new Map<number, Category[]>();
  for (const c of live) levels.set(depthOf(c), [...(levels.get(depthOf(c)) ?? []), c]);
  for (const depth of [...levels.keys()].sort((a, b) => a - b)) {
    const byKey = new Map<string, Category[]>();
    for (const c of levels.get(depth)!) {
      const parent = c.parentId && byId.has(c.parentId) ? (canon.get(c.parentId) ?? c.parentId) : '';
      const key = `${c.kind}|${parent}|${norm(c.name)}`;
      byKey.set(key, [...(byKey.get(key) ?? []), c]);
    }
    for (const list of byKey.values()) {
      // Most used first; then the one under the parent that stays; then the oldest.
      const underKeptParent = (c: Category) => (c.parentId ? canon.get(c.parentId) === c.parentId : true);
      const ranked = [...list].sort((a, b) => subtreeUse(b.id) - subtreeUse(a.id) || Number(underKeptParent(b)) - Number(underKeptParent(a)) || a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
      for (const m of ranked) canon.set(m.id, ranked[0]!.id);
      if (ranked.length > 1) groups.push({ keep: ranked[0]!, members: ranked });
    }
  }

  // Copies nobody uses are candidates; a copy goes only if everything under it goes too, so a subcategory that stays is
  // never stranded (or silently deleted) with its parent.
  const candidates = new Set<string>();
  for (const g of groups) for (const c of g.members) if (c.id !== g.keep.id && subtreeUse(c.id) === 0) candidates.add(c.id);
  for (let changed = true; changed; ) {
    changed = false;
    for (const id of [...candidates]) {
      if ((children.get(id) ?? []).some((k) => !candidates.has(k.id))) {
        candidates.delete(id);
        changed = true;
      }
    }
  }
  const out: DuplicateGroup[] = [];
  for (const { keep, members } of groups) {
    const rest = members.filter((c) => c.id !== keep.id);
    const removable = rest.filter((c) => candidates.has(c.id));
    if (removable.length > 0) out.push({ name: keep.name, kind: keep.kind, keep, removable, inUse: rest.filter((c) => !candidates.has(c.id)) });
  }
  return out.sort((a, b) => a.kind.localeCompare(b.kind) || a.name.localeCompare(b.name));
}

/** Deepest first, so a parent goes only after its (removable) subcategories. */
export function removalOrder(groups: readonly DuplicateGroup[], categories: readonly Category[]): Category[] {
  const byId = new Map(categories.map((c) => [c.id as string, c]));
  const depth = (c: Category): number => (c.parentId && byId.get(c.parentId) ? 1 + depth(byId.get(c.parentId)!) : 0);
  return groups.flatMap((g) => g.removable).sort((a, b) => depth(b) - depth(a));
}
