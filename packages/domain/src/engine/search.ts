import type { Account, Category, Tag, Transaction, TransactionType } from '../ledger/model';
import type { LocalDate } from '../shared/dates';
import { addDays } from '../shared/dates';
import type { AccountId, CategoryId, TagId } from '../shared/ids';
import { formatMinor } from '../shared/money';
import { expandCategories } from '../budgets/engine';
import { normalizeMerchant } from './stats';

export interface TransactionFilter {
  /** Free text: merchant, note, category, tag (#tag), account or amount. */
  readonly text?: string;
  readonly types?: readonly TransactionType[];
  readonly accountIds?: readonly AccountId[];
  /** Includes subcategories. */
  readonly categoryIds?: readonly CategoryId[];
  readonly tagIds?: readonly TagId[];
  readonly from?: LocalDate;
  readonly to?: LocalDate;
  readonly minAmountMinor?: bigint;
  readonly maxAmountMinor?: bigint;
}

export interface SearchLookups {
  readonly accounts: readonly Account[];
  readonly categories: readonly Category[];
  readonly tags: readonly Tag[];
}

/** Global search and combinable filters (spec §45, §46). Newest first. */
export function filterTransactions(
  transactions: readonly Transaction[],
  filter: TransactionFilter,
  lookups: SearchLookups,
): Transaction[] {
  const categoryById = new Map(lookups.categories.map((c) => [c.id, c]));
  const tagById = new Map(lookups.tags.map((t) => [t.id, t]));
  const accountById = new Map(lookups.accounts.map((a) => [a.id, a]));
  const categorySet = filter.categoryIds?.length ? expandCategories(filter.categoryIds, lookups.categories) : null;
  const text = filter.text?.trim() ? normalizeMerchant(filter.text) : null;

  return transactions
    .filter((tx) => {
      if (tx.deletedAt !== null) return false;
      if (filter.types?.length && !filter.types.includes(tx.type)) return false;
      if (filter.accountIds?.length && !filter.accountIds.includes(tx.accountId) && !(tx.destinationAccountId && filter.accountIds.includes(tx.destinationAccountId))) return false;
      if (categorySet && (tx.categoryId === null || !categorySet.has(tx.categoryId))) return false;
      if (filter.tagIds?.length && !filter.tagIds.some((t) => tx.tagIds.includes(t))) return false;
      if (filter.from && tx.occurredOn < filter.from) return false;
      if (filter.to && tx.occurredOn > filter.to) return false;
      if (filter.minAmountMinor !== undefined && tx.amountMinor < filter.minAmountMinor) return false;
      if (filter.maxAmountMinor !== undefined && tx.amountMinor > filter.maxAmountMinor) return false;
      if (text) {
        const haystack: string[] = [];
        if (tx.merchantName) haystack.push(tx.merchantName);
        if (tx.note) haystack.push(tx.note);
        const category = tx.categoryId ? categoryById.get(tx.categoryId) : undefined;
        if (category) haystack.push(category.name);
        for (const id of tx.tagIds) {
          const tag = tagById.get(id);
          if (tag) haystack.push(`#${tag.name}`);
        }
        const account = accountById.get(tx.accountId);
        if (account) haystack.push(account.name);
        const amount = formatMinor(tx.amountMinor, tx.currency);
        haystack.push(amount, amount.replace(/\.00$/, ''));
        const normalized = haystack.map(normalizeMerchant);
        if (!normalized.some((h) => h.includes(text))) return false;
      }
      return true;
    })
    .sort((a, b) => b.occurredOn.localeCompare(a.occurredOn) || b.occurredAt.localeCompare(a.occurredAt) || b.id.localeCompare(a.id));
}

export interface DuplicateCandidate {
  readonly type: TransactionType;
  readonly amountMinor: bigint;
  readonly accountId: AccountId;
  readonly occurredOn: LocalDate;
  readonly merchantName: string | null;
}

/**
 * Possible duplicates: same type, amount, account, date and merchant (spec §157).
 * Only a suggestion — nothing is removed automatically.
 */
export function findPossibleDuplicates(candidate: DuplicateCandidate, existing: readonly Transaction[]): Transaction[] {
  const merchant = candidate.merchantName ? normalizeMerchant(candidate.merchantName) : null;
  return existing.filter(
    (tx) =>
      tx.deletedAt === null &&
      tx.type === candidate.type &&
      tx.amountMinor === candidate.amountMinor &&
      tx.accountId === candidate.accountId &&
      tx.occurredOn === candidate.occurredOn &&
      (tx.merchantName ? normalizeMerchant(tx.merchantName) : null) === merchant,
  );
}

export interface FrequentTemplate {
  readonly key: string;
  readonly type: 'EXPENSE' | 'INCOME';
  readonly amountMinor: bigint;
  readonly currency: string;
  readonly accountId: AccountId;
  readonly categoryId: CategoryId | null;
  readonly merchantName: string | null;
  readonly count: number;
  readonly lastOn: LocalDate;
}

/**
 * "Frecuentes" (spec §38): what you buy again. Repeats are grouped by
 * merchant (or category when there is no merchant) and account — not by exact
 * amount, since the same coffee can cost $45 one day and $50 the next. The
 * suggested amount is the most recent one. Categories in `byCategory` (fuel)
 * group by category instead, across stations and accounts: a full tank at
 * Pemex with Nu and at Shell with Banorte is one frecuente.
 */
export function frequentTemplates(
  transactions: readonly Transaction[],
  today: LocalDate,
  { windowDays = 120, minCount = 2, limit = 8, byCategory = new Set<CategoryId>() }: { windowDays?: number; minCount?: number; limit?: number; byCategory?: ReadonlySet<CategoryId> } = {},
): FrequentTemplate[] {
  const since = addDays(today, -windowDays);
  const groups = new Map<string, FrequentTemplate & { lastAt: string }>();
  for (const tx of transactions) {
    if (tx.deletedAt !== null || tx.occurredOn < since || tx.occurredOn > today || (tx.type !== 'EXPENSE' && tx.type !== 'INCOME')) continue;
    const perCategory = tx.categoryId !== null && byCategory.has(tx.categoryId);
    const who = tx.merchantName && !perCategory ? normalizeMerchant(tx.merchantName) : `cat:${tx.categoryId ?? '-'}`;
    if (who === 'cat:-') continue; // nothing to recognise it by
    // Fuel is one frecuente whatever the card: the account follows the latest tank.
    const key = perCategory ? `${tx.type}|${who}` : `${tx.type}|${tx.accountId}|${who}`;
    const g = groups.get(key);
    const newer = !g || tx.occurredAt > g.lastAt;
    groups.set(key, {
      key,
      type: tx.type,
      // Amount, account, category and name follow the most recent occurrence.
      amountMinor: newer ? tx.amountMinor : g.amountMinor,
      currency: newer ? tx.currency : g.currency,
      accountId: newer ? tx.accountId : g.accountId,
      categoryId: newer ? tx.categoryId ?? g?.categoryId ?? null : g.categoryId ?? tx.categoryId,
      // Grouped by category, no station is named (it is registered as «Gasolina», not «Pemex»).
      merchantName: perCategory ? null : newer ? tx.merchantName ?? g?.merchantName ?? null : g.merchantName ?? tx.merchantName,
      count: (g?.count ?? 0) + 1,
      lastOn: g && g.lastOn > tx.occurredOn ? g.lastOn : tx.occurredOn,
      lastAt: newer ? tx.occurredAt : g.lastAt,
    });
  }
  return [...groups.values()]
    .filter((g) => g.count >= minCount)
    .sort((a, b) => b.count - a.count || b.lastOn.localeCompare(a.lastOn))
    .slice(0, limit)
    .map(({ lastAt: _lastAt, ...template }) => template);
}

/** Fuel categories («Gasolina», «Combustible», «Gas»): their frecuentes group by category, not by station. */
export function fuelCategoryIds(categories: readonly Category[]): Set<CategoryId> {
  return new Set(categories.filter((c) => c.deletedAt === null && c.kind === 'EXPENSE' && /^(gasolina|combustible|gas|diesel)$/.test(normalizeMerchant(c.name))).map((c) => c.id));
}

/** Merchant memory (spec §24): the category most recently used with this merchant. */
export function rememberedCategory(merchantName: string, transactions: readonly Transaction[]): CategoryId | null {
  const key = normalizeMerchant(merchantName);
  let best: Transaction | null = null;
  for (const tx of transactions) {
    if (tx.deletedAt !== null || !tx.merchantName || tx.categoryId === null) continue;
    if (normalizeMerchant(tx.merchantName) !== key) continue;
    if (!best || tx.occurredAt > best.occurredAt) best = tx;
  }
  return best?.categoryId ?? null;
}
