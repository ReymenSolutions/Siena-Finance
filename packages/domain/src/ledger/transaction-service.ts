import { z } from 'zod';
import type { AccessContext } from '../access/access-context';
import { requireScope } from '../access/access-context';
import { DomainError } from '../shared/errors';
import type { AccountId, CategoryId, TransactionId } from '../shared/ids';
import { parseMoney } from '../shared/money';
import { newSyncMetadata } from '../shared/sync';
import { parseInput } from '../shared/validation';
import type { LedgerServiceDeps } from './deps';
import type { Account, Category, Transaction, TransactionSource } from './model';
import { TRANSACTION_SOURCES } from './model';
import type { TransactionQuery, WorkspaceRepositories } from './repositories';

const amountInput = z.union([z.string(), z.number()]);
const common = {
  amount: amountInput,
  currency: z.string().optional(),
  note: z.string().trim().max(500).optional(),
  occurredAt: z.iso.datetime({ offset: true }).optional(),
  source: z.enum(TRANSACTION_SOURCES).default('MANUAL'),
};

const flowInput = z.object({
  ...common,
  accountId: z.string(),
  categoryId: z.string().optional(),
  merchantName: z.string().trim().min(1).max(120).optional(),
});

const transferInput = z.object({
  ...common,
  fromAccountId: z.string(),
  toAccountId: z.string(),
});

type FlowInput = z.input<typeof flowInput>;
type TransferInput = z.input<typeof transferInput>;

/**
 * Records ledger movements. The owning workspace and author always come from
 * the AccessContext; referenced accounts/categories are resolved through the
 * workspace-scoped repositories, so ids belonging to another workspace simply
 * do not resolve.
 */
export class TransactionService {
  constructor(private readonly deps: LedgerServiceDeps) {}

  recordExpense(ctx: AccessContext, input: FlowInput): Promise<Transaction> {
    return this.recordFlow(ctx, 'EXPENSE', input);
  }

  recordIncome(ctx: AccessContext, input: FlowInput): Promise<Transaction> {
    return this.recordFlow(ctx, 'INCOME', input);
  }

  async recordTransfer(ctx: AccessContext, input: TransferInput): Promise<Transaction> {
    requireScope(ctx, 'transactions:write');
    const data = parseInput(transferInput, input);
    if (data.fromAccountId === data.toAccountId) {
      throw new DomainError('INVALID_TRANSFER', 'La cuenta origen y destino deben ser distintas');
    }
    const repos = this.deps.store.forWorkspace(ctx);
    const from = await this.requireAccount(repos, data.fromAccountId);
    const to = await this.requireAccount(repos, data.toAccountId);
    if (from.currency !== to.currency) {
      // Cross-currency transfers need an exchange-rate snapshot; not in this phase.
      throw new DomainError('CURRENCY_MISMATCH', 'Las cuentas tienen monedas distintas');
    }
    return this.persist(ctx, repos, {
      ...data,
      type: 'TRANSFER',
      account: from,
      destinationAccountId: to.id,
      category: null,
      merchantName: null,
    });
  }

  async listTransactions(ctx: AccessContext, query: TransactionQuery = {}): Promise<Transaction[]> {
    requireScope(ctx, 'transactions:read');
    return this.deps.store.forWorkspace(ctx).transactions.query(query);
  }

  async deleteTransaction(ctx: AccessContext, id: TransactionId): Promise<void> {
    requireScope(ctx, 'transactions:write');
    const repos = this.deps.store.forWorkspace(ctx);
    const tx = await repos.transactions.get(id);
    if (!tx || tx.deletedAt !== null) {
      throw new DomainError('NOT_FOUND', 'Movimiento no encontrado');
    }
    const now = this.deps.clock.now().toISOString();
    await repos.transactions.save({ ...tx, deletedAt: now, updatedAt: now, version: tx.version + 1 });
  }

  private async recordFlow(ctx: AccessContext, type: 'EXPENSE' | 'INCOME', input: FlowInput): Promise<Transaction> {
    requireScope(ctx, 'transactions:write');
    const data = parseInput(flowInput, input);
    const repos = this.deps.store.forWorkspace(ctx);
    const account = await this.requireAccount(repos, data.accountId);
    let category: Category | null = null;
    if (data.categoryId !== undefined) {
      category = await repos.categories.get(data.categoryId as CategoryId);
      if (!category || category.deletedAt !== null) {
        throw new DomainError('NOT_FOUND', 'Categoría no encontrada');
      }
    }
    return this.persist(ctx, repos, {
      ...data,
      type,
      account,
      destinationAccountId: null,
      category,
      merchantName: data.merchantName ?? null,
    });
  }

  private async requireAccount(repos: WorkspaceRepositories, id: string): Promise<Account> {
    const account = await repos.accounts.get(id as AccountId);
    if (!account || account.deletedAt !== null || account.archivedAt !== null) {
      throw new DomainError('NOT_FOUND', 'Cuenta no encontrada');
    }
    return account;
  }

  private async persist(
    ctx: AccessContext,
    repos: WorkspaceRepositories,
    data: {
      type: Transaction['type'];
      account: Account;
      destinationAccountId: AccountId | null;
      category: Category | null;
      merchantName: string | null;
      amount: string | number;
      currency?: string | undefined;
      note?: string | undefined;
      occurredAt?: string | undefined;
      source: TransactionSource;
    },
  ): Promise<Transaction> {
    const currency = data.currency ?? data.account.currency;
    if (currency !== data.account.currency) {
      throw new DomainError('CURRENCY_MISMATCH', 'La moneda no coincide con la de la cuenta');
    }
    const { amountMinor } = parseMoney(data.amount, currency);
    if (amountMinor <= 0n) {
      throw new DomainError('VALIDATION_FAILED', 'El monto debe ser mayor a cero');
    }
    const meta = newSyncMetadata(this.deps.clock);
    const tx: Transaction = {
      id: this.deps.ids.next() as TransactionId,
      workspaceId: ctx.workspaceId,
      createdBy: ctx.userId,
      type: data.type,
      amountMinor,
      currency,
      accountId: data.account.id,
      destinationAccountId: data.destinationAccountId,
      categoryId: data.category?.id ?? null,
      adjustmentDirection: null,
      merchantName: data.merchantName,
      note: data.note ?? null,
      occurredAt: data.occurredAt ? new Date(data.occurredAt).toISOString() : meta.createdAt,
      source: data.source,
      ...meta,
    };
    await repos.transactions.save(tx);
    return tx;
  }
}
