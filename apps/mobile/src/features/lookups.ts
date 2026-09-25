import type { Account, Asset, Category, Tag } from '@siena/domain';
import { toLocalDate } from '@siena/domain';

export function today() {
  return toLocalDate(new Date());
}

export interface Lookups {
  accounts: Map<string, Account>;
  categories: Map<string, Category>;
  tags: Map<string, Tag>;
  assets: Map<string, Asset>;
}

export function buildLookups(s: { accounts: readonly Account[]; categories: readonly Category[]; tags: readonly Tag[]; assets: readonly Asset[] }): Lookups {
  return {
    accounts: new Map(s.accounts.map((a) => [a.id, a])),
    categories: new Map(s.categories.map((c) => [c.id, c])),
    tags: new Map(s.tags.map((t) => [t.id, t])),
    assets: new Map(s.assets.map((a) => [a.id, a])),
  };
}

export function categoryLabel(id: string | null, l: Lookups): string {
  if (!id) return 'Sin categoría';
  const c = l.categories.get(id);
  if (!c) return 'Sin categoría';
  const parent = c.parentId ? l.categories.get(c.parentId) : undefined;
  return parent ? `${parent.name} / ${c.name}` : c.name;
}
