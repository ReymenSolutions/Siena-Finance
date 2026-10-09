import { z } from 'zod';
import type { AccessContext } from '../access/access-context';
import { requireScope } from '../access/access-context';
import { rememberedCategory } from '../engine/search';
import { toLocalDate } from '../shared/dates';
import { DomainError } from '../shared/errors';
import type { CategoryId } from '../shared/ids';
import { formatMoneyLabel } from '../shared/money';
import { amountField, localDateField, optionalText } from '../shared/schemas';
import { parseInput } from '../shared/validation';
import type { LedgerServiceDeps } from './deps';
import type { Account, Category, Transaction } from './model';
import { TransactionService } from './transaction-service';

/** What a quick income needs: how much and where it came from; the account it lands in is optional. */
export const quickIncomeInput = z.object({
  amount: amountField,
  concept: z.string().trim().min(1, 'Escribe de dónde viene').max(120),
  /** Account id or name (case-insensitive). Default: the account chosen for quick income. */
  account: z.string().trim().min(1).optional(),
  category: z.string().trim().min(1).optional(),
  date: localDateField.optional(),
  note: optionalText(500),
});
export type QuickIncomeInput = z.input<typeof quickIncomeInput>;

export interface QuickIncomeResult {
  readonly transaction: Transaction;
  readonly account: Account;
  readonly category: Category | null;
  readonly message: string;
  readonly detail: string;
}

const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toLowerCase();

/**
 * «Ingreso rápido»: amount → where it came from → saved in the chosen account. Like the quick expense it only
 * resolves defaults; TransactionService.recordIncome writes it, so balances, budgets and projections follow.
 */
export class QuickIncomeService {
  private readonly transactions: TransactionService;

  constructor(private readonly deps: LedgerServiceDeps) {
    this.transactions = new TransactionService(deps);
  }

  /** Where quick income lands when none is given: the account chosen for it, else the default account, else the first everyday one. */
  async defaultAccount(ctx: AccessContext): Promise<Account | null> {
    const repos = this.deps.store.forWorkspace(ctx);
    const [accounts, settings] = await Promise.all([repos.accounts.list(), repos.settings.get()]);
    const usable = accounts.filter((a) => a.deletedAt === null && a.archivedAt === null && a.type !== 'CREDIT_CARD' && a.type !== 'BROKERAGE' && a.type !== 'INVESTMENT' && a.purpose === null);
    return usable.find((a) => a.id === settings?.quickAccounts?.incomeAccountId) ?? usable.find((a) => a.id === settings?.defaultAccountId) ?? usable.find((a) => a.includeInLiquidity) ?? usable[0] ?? null;
  }

  async record(ctx: AccessContext, input: QuickIncomeInput): Promise<QuickIncomeResult> {
    requireScope(ctx, 'transactions:write');
    const data = parseInput(quickIncomeInput, input);
    const repos = this.deps.store.forWorkspace(ctx);
    const [accounts, categories] = await Promise.all([repos.accounts.list(), repos.categories.list()]);

    let account: Account | null;
    if (data.account) {
      const wanted = fold(data.account);
      account = accounts.find((a) => a.deletedAt === null && (a.id === data.account || fold(a.name) === wanted)) ?? null;
      if (!account) throw new DomainError('NOT_FOUND', `No encontramos la cuenta «${data.account}»`);
    } else {
      account = await this.defaultAccount(ctx);
      if (!account) throw new DomainError('VALIDATION_FAILED', 'Primero agrega una cuenta en Siena');
    }

    let categoryId: CategoryId | null = null;
    if (data.category) {
      const wanted = fold(data.category);
      const found = categories.find((c) => c.deletedAt === null && c.kind === 'INCOME' && (c.id === data.category || fold(c.name) === wanted));
      if (!found) throw new DomainError('NOT_FOUND', `No encontramos la categoría de ingreso «${data.category}»`);
      categoryId = found.id;
    } else {
      // The category last used with that source («Nómina»), when it is an income category.
      const remembered = rememberedCategory(data.concept, await repos.transactions.query({}));
      const usable = remembered ? categories.find((c) => c.id === remembered && c.deletedAt === null && c.kind === 'INCOME') : undefined;
      categoryId = usable?.id ?? null;
    }

    const transaction = await this.transactions.recordIncome(ctx, {
      accountId: account.id,
      categoryId,
      merchantName: data.concept,
      amount: data.amount,
      currency: account.currency,
      occurredOn: data.date ?? toLocalDate(this.deps.clock.now()),
      note: data.note,
      source: 'QUICK_ENTRY',
    });
    return {
      transaction,
      account,
      category: categories.find((c) => c.id === categoryId) ?? null,
      message: 'Ingreso registrado correctamente',
      detail: `${formatMoneyLabel(transaction.amountMinor, transaction.currency)} · ${data.concept}`,
    };
  }
}
