import { z } from 'zod';
import type { AccessContext } from '../access/access-context';
import { requireScope } from '../access/access-context';
import { rememberedCategory } from '../engine/search';
import { findUserRule, merchantKey } from '../imports/merchant';
import type { MerchantRule } from '../imports/model';
import { LocalRuleProvider } from '../quick-entry/local-parser';
import type { LocalDate } from '../shared/dates';
import { toLocalDate } from '../shared/dates';
import { DomainError } from '../shared/errors';
import type { CategoryId } from '../shared/ids';
import { formatMoneyLabel } from '../shared/money';
import { amountField, localDateField, optionalText } from '../shared/schemas';
import { parseInput } from '../shared/validation';
import type { LedgerServiceDeps } from './deps';
import { loadFx } from './deps';
import type { Account, Category, Transaction } from './model';
import { TransactionService } from './transaction-service';

const rules = new LocalRuleProvider();

/**
 * What a quick expense needs: how much and what for. Everything else is
 * optional and falls back to sensible defaults. The same shape is accepted
 * from the app, an Apple Shortcut (deep link today, authenticated API later)
 * and any future integration.
 */
export const quickExpenseInput = z.object({
  amount: amountField,
  concept: z.string().trim().min(1, 'Escribe qué compraste').max(120),
  /** Account id or name (case-insensitive). Default: the default account. */
  account: z.string().trim().min(1).optional(),
  /** Category id or name. Default: suggested from the concept, else none. */
  category: z.string().trim().min(1).optional(),
  /** Must match the account's currency when given. */
  currency: z.string().trim().length(3).optional(),
  date: localDateField.optional(),
  note: optionalText(500),
  source: z.enum(['QUICK_ENTRY', 'SHORTCUT']).default('QUICK_ENTRY'),
});
export type QuickExpenseInput = z.input<typeof quickExpenseInput>;

export interface QuickExpenseResult {
  readonly transaction: Transaction;
  readonly account: Account;
  readonly category: Category | null;
  /** Short reply a Shortcut can show: "Gasto registrado correctamente". */
  readonly message: string;
  /** "$250.00 MXN · Gasolina". */
  readonly detail: string;
}

/**
 * Category for a concept: the one last used with it (merchant memory, spec
 * §24), else Siena's keyword rules (Starbucks → Cafetería, Uber → Transporte),
 * else none. Shared by the expense form and Gasto rápido.
 */
export function suggestExpenseCategory(
  concept: string,
  data: { readonly transactions: readonly Transaction[]; readonly categories: readonly Category[]; readonly merchantRules?: readonly MerchantRule[] },
  context: { readonly today: LocalDate; readonly baseCurrency: string },
): CategoryId | null {
  if (concept.trim().length < 2) return null;
  const usable = (id: string | null) => {
    const c = id ? data.categories.find((x) => x.id === id) : undefined;
    return c && c.deletedAt === null && c.kind === 'EXPENSE' ? c.id : null;
  };
  // The person's own rules always win.
  const ruled = usable(findUserRule(merchantKey(concept), data.merchantRules ?? [])?.categoryId ?? null);
  if (ruled) return ruled;
  const remembered = usable(rememberedCategory(concept, data.transactions));
  if (remembered) return remembered;
  const [entry] = rules.parse(`1 ${concept}`, {
    today: context.today,
    baseCurrency: context.baseCurrency,
    categories: data.categories.filter((c) => c.deletedAt === null).map((c) => ({ id: c.id, name: c.name, kind: c.kind })),
    assets: [],
  }).entries;
  return entry?.kind === 'transaction' && entry.type === 'EXPENSE' ? usable(entry.categoryId) : null;
}

const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toLowerCase();

/**
 * "Gasto rápido": amount → concept → saved. It only resolves defaults; the
 * movement itself is written by TransactionService.recordExpense, the single
 * write path, so balances, budgets, alerts, safe-to-spend and projections all
 * update exactly as for any other expense.
 */
export class QuickExpenseService {
  private readonly transactions: TransactionService;

  constructor(private readonly deps: LedgerServiceDeps) {
    this.transactions = new TransactionService(deps);
  }

  /** The account a quick expense goes to when none is given. */
  async defaultAccount(ctx: AccessContext): Promise<Account | null> {
    const repos = this.deps.store.forWorkspace(ctx);
    const [accounts, settings] = await Promise.all([repos.accounts.list(), repos.settings.get()]);
    const usable = accounts.filter((a) => a.deletedAt === null && a.archivedAt === null && a.type !== 'BROKERAGE' && a.type !== 'INVESTMENT');
    return usable.find((a) => a.id === settings?.quickAccounts?.expenseAccountId) ?? usable.find((a) => a.id === settings?.defaultAccountId) ?? usable.find((a) => a.includeInLiquidity) ?? usable[0] ?? null;
  }

  async record(ctx: AccessContext, input: QuickExpenseInput): Promise<QuickExpenseResult> {
    requireScope(ctx, 'transactions:write');
    const data = parseInput(quickExpenseInput, input);
    const repos = this.deps.store.forWorkspace(ctx);
    const [accounts, categories, fx] = await Promise.all([repos.accounts.list(), repos.categories.list(), loadFx(this.deps, ctx, repos)]);

    let account: Account | null;
    if (data.account) {
      const wanted = fold(data.account);
      account = accounts.find((a) => a.deletedAt === null && (a.id === data.account || fold(a.name) === wanted)) ?? null;
      if (!account) throw new DomainError('NOT_FOUND', `No encontramos la cuenta «${data.account}»`);
    } else {
      account = await this.defaultAccount(ctx);
      if (!account) throw new DomainError('VALIDATION_FAILED', 'Primero agrega una cuenta en Siena');
    }
    if (data.currency && data.currency.toUpperCase() !== account.currency) {
      throw new DomainError('VALIDATION_FAILED', `La cuenta ${account.name} es en ${account.currency}, no en ${data.currency.toUpperCase()}`);
    }

    let categoryId: CategoryId | null;
    if (data.category) {
      const wanted = fold(data.category);
      const found = categories.find((c) => c.deletedAt === null && c.kind === 'EXPENSE' && (c.id === data.category || fold(c.name) === wanted));
      if (!found) throw new DomainError('NOT_FOUND', `No encontramos la categoría de gasto «${data.category}»`);
      categoryId = found.id;
    } else {
      const [transactions, merchantRules] = await Promise.all([repos.transactions.query({}), repos.merchantRules.list()]);
      categoryId = suggestExpenseCategory(data.concept, { transactions, categories, merchantRules }, { today: data.date ?? toLocalDate(this.deps.clock.now()), baseCurrency: fx.baseCurrency });
    }

    const transaction = await this.transactions.recordExpense(ctx, {
      accountId: account.id,
      categoryId,
      merchantName: data.concept,
      amount: data.amount,
      currency: account.currency,
      occurredOn: data.date,
      note: data.note,
      source: data.source,
    });
    return {
      transaction,
      account,
      category: categories.find((c) => c.id === categoryId) ?? null,
      message: 'Gasto registrado correctamente',
      detail: `${formatMoneyLabel(transaction.amountMinor, transaction.currency)} · ${data.concept}`,
    };
  }
}
