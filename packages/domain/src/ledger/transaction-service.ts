import { z } from 'zod';
import type { AccessContext } from '../access/access-context';
import { assertAccessContext, hasScope, requireScope } from '../access/access-context';
import { occurrenceAmountMinor } from '../recurring/engine';
import { calculateAccountBalance } from '../engine/balances';
import type { FxTable } from '../engine/fx';
import { convertBetween, convertMinor, findRate } from '../engine/fx';
import { evaluateBudgetAlerts } from '../budgets/alerts';
import type { RecurringRule } from '../recurring/model';
import type { LocalDate } from '../shared/dates';
import { parts, toLocalDate } from '../shared/dates';
import { formatFixed8, parseFixed8 } from '../shared/decimal';
import { DomainError } from '../shared/errors';
import type { AccountId, CategoryId, RecurringRuleId, TagId, TransactionId } from '../shared/ids';
import { formatMinor, parseMoney } from '../shared/money';
import { amountField, localDateField, optionalText } from '../shared/schemas';
import { newSyncMetadata } from '../shared/sync';
import type { Clock } from '../shared/sync';
import { parseInput } from '../shared/validation';
import type { LedgerServiceDeps } from './deps';
import { loadFx, recordAudit, touch } from './deps';
import type { Account, Category, Transaction, TransactionSource } from './model';
import { TRANSACTION_SOURCES } from './model';
import type { TransactionQuery, WorkspaceRepositories } from './repositories';
import { TagService } from './tag-service';

const whenFields = {
  /** Calendar date in the user's time zone; defaults to today. */
  occurredOn: localDateField.optional(),
  /** Exact instant; defaults to now (today) or local noon (other dates). */
  occurredAt: z.iso.datetime({ offset: true }).optional(),
};

const common = {
  amount: amountField,
  currency: z.string().optional(),
  note: optionalText(500),
  ...whenFields,
  source: z.enum(TRANSACTION_SOURCES).default('MANUAL'),
  /** Tag names ("ViajeCancun" or "#ViajeCancun"); created if missing. */
  tags: z.array(z.string()).max(20).optional(),
  /** Manual rate to the base currency for foreign-currency movements. */
  exchangeRate: z.string().optional(),
};

const flowInput = z.object({
  ...common,
  accountId: z.string(),
  categoryId: z.string().optional().nullable(),
  merchantName: optionalText(120),
});

const transferInput = z.object({
  ...common,
  fromAccountId: z.string(),
  toAccountId: z.string(),
  /** Required when the accounts have different currencies. */
  destinationAmount: amountField.optional(),
});

const adjustmentInput = z.object({
  accountId: z.string(),
  /** The real current balance, signed. */
  newBalance: amountField,
  note: optionalText(500),
  ...whenFields,
});

const updateInput = z
  .object({
    amount: amountField,
    accountId: z.string(),
    destinationAccountId: z.string(),
    destinationAmount: amountField.nullable(),
    categoryId: z.string().nullable(),
    merchantName: optionalText(120),
    note: optionalText(500),
    tags: z.array(z.string()).max(20),
    exchangeRate: z.string().nullable(),
    ...whenFields,
  })
  .partial();

export type FlowInput = z.input<typeof flowInput>;
export type TransferInput = z.input<typeof transferInput>;
export type TransactionUpdate = z.input<typeof updateInput>;

/** Resolves the local date and UTC instant of a movement. */
export function resolveWhen(clock: Clock, occurredOn?: LocalDate, occurredAt?: string): { occurredOn: LocalDate; occurredAt: string } {
  if (occurredAt) {
    const instant = new Date(occurredAt);
    return { occurredOn: occurredOn ?? toLocalDate(instant), occurredAt: instant.toISOString() };
  }
  const now = clock.now();
  if (!occurredOn || occurredOn === toLocalDate(now)) return { occurredOn: occurredOn ?? toLocalDate(now), occurredAt: now.toISOString() };
  const { year, month, day } = parts(occurredOn);
  return { occurredOn, occurredAt: new Date(year, month - 1, day, 12, 0, 0).toISOString() };
}

/** Freezes the base-currency amount at registration (spec §58). */
export function freezeBaseAmount(
  fx: FxTable,
  amountMinor: bigint,
  currency: string,
  on: LocalDate,
  manualRate?: string | null,
): { exchangeRate: string | null; baseAmountMinor: bigint | null } {
  if (currency === fx.baseCurrency) return { exchangeRate: null, baseAmountMinor: amountMinor };
  const rate = manualRate ? formatFixed8(parseFixed8(manualRate, 'Tipo de cambio')) : findRate(fx, currency, on)?.rate ?? null;
  if (!rate) return { exchangeRate: null, baseAmountMinor: null };
  return { exchangeRate: rate, baseAmountMinor: convertMinor(amountMinor, currency, fx.baseCurrency, rate) };
}

/**
 * Records ledger movements (spec §14, §27, §29). The owning workspace and
 * author always come from the AccessContext; referenced accounts, categories
 * and tags are resolved through workspace-scoped repositories, so ids from
 * another workspace simply do not resolve.
 */
export class TransactionService {
  private readonly tags: TagService;

  constructor(private readonly deps: LedgerServiceDeps) {
    this.tags = new TagService(deps);
  }

  recordExpense(ctx: AccessContext, input: FlowInput): Promise<Transaction> {
    return this.recordFlow(ctx, 'EXPENSE', input);
  }

  recordIncome(ctx: AccessContext, input: FlowInput): Promise<Transaction> {
    return this.recordFlow(ctx, 'INCOME', input);
  }

  /** Money returned for an earlier purchase: reduces spending in its category. */
  recordRefund(ctx: AccessContext, input: FlowInput): Promise<Transaction> {
    return this.recordFlow(ctx, 'REFUND', input);
  }

  async recordTransfer(ctx: AccessContext, input: TransferInput): Promise<Transaction> {
    requireScope(ctx, 'transactions:write');
    const data = parseInput(transferInput, input);
    const repos = this.deps.store.forWorkspace(ctx);
    const from = await requireAccount(repos, data.fromAccountId);
    const to = await requireAccount(repos, data.toAccountId);
    const tx = await this.build(ctx, repos, {
      type: 'TRANSFER',
      account: from,
      destination: to,
      destinationAmount: data.destinationAmount,
      category: null,
      merchantName: null,
      amount: data.amount,
      currency: data.currency,
      note: data.note,
      occurredOn: data.occurredOn,
      occurredAt: data.occurredAt,
      source: data.source,
      tags: data.tags,
      exchangeRate: data.exchangeRate,
    });
    return this.insert(ctx, repos, tx);
  }

  /**
   * "Ajustar saldo": records the difference between the computed balance and
   * the real one as an ADJUSTMENT, so history is never rewritten.
   */
  async recordAdjustment(ctx: AccessContext, input: z.input<typeof adjustmentInput>): Promise<Transaction | null> {
    requireScope(ctx, 'transactions:write');
    const data = parseInput(adjustmentInput, input);
    const repos = this.deps.store.forWorkspace(ctx);
    const account = await requireAccount(repos, data.accountId);
    const text = String(data.newBalance).trim();
    const negative = text.startsWith('-');
    const target = (negative ? -1n : 1n) * parseMoney(negative ? text.slice(1) : text, account.currency).amountMinor;
    const [txs, inv] = await Promise.all([repos.transactions.query({ accountId: account.id }), repos.investmentTransactions.list()]);
    const current = calculateAccountBalance(account, txs, inv);
    const diff = target - current;
    if (diff === 0n) return null;
    const when = resolveWhen(this.deps.clock, data.occurredOn, data.occurredAt);
    const fx = await loadFx(this.deps, ctx, repos);
    const amount = diff < 0n ? -diff : diff;
    const tx: Transaction = {
      id: this.deps.ids.next() as TransactionId,
      workspaceId: ctx.workspaceId,
      createdBy: ctx.userId,
      type: 'ADJUSTMENT',
      amountMinor: amount,
      currency: account.currency,
      accountId: account.id,
      destinationAccountId: null,
      destinationAmountMinor: null,
      categoryId: null,
      tagIds: [],
      adjustmentDirection: diff > 0n ? 'INCREASE' : 'DECREASE',
      merchantName: null,
      note: data.note ?? 'Ajuste de saldo',
      ...when,
      source: 'MANUAL',
      ...freezeBaseAmount(fx, amount, account.currency, when.occurredOn),
      recurringRuleId: null,
      recurrenceOn: null,
      ...newSyncMetadata(this.deps.clock),
    };
    return this.insert(ctx, repos, tx);
  }

  /**
   * Interest charged by a loan (it now owes more). Deterministic `id` so two
   * synced devices charging the same period record the same movement.
   */
  async recordLoanInterest(ctx: AccessContext, accountId: string, amountMinor: bigint, on: LocalDate, id: TransactionId, note: string): Promise<Transaction> {
    requireScope(ctx, 'transactions:write');
    const repos = this.deps.store.forWorkspace(ctx);
    const account = await requireAccount(repos, accountId);
    if (account.purpose !== 'LOAN') throw new DomainError('VALIDATION_FAILED', 'Solo aplica a créditos');
    const when = resolveWhen(this.deps.clock, on);
    const fx = await loadFx(this.deps, ctx, repos);
    const tx: Transaction = {
      id,
      workspaceId: ctx.workspaceId,
      createdBy: ctx.userId,
      type: 'ADJUSTMENT',
      amountMinor,
      currency: account.currency,
      accountId: account.id,
      destinationAccountId: null,
      destinationAmountMinor: null,
      categoryId: null,
      tagIds: [],
      adjustmentDirection: 'DECREASE',
      merchantName: null,
      note,
      ...when,
      source: 'RECURRING',
      ...freezeBaseAmount(fx, amountMinor, account.currency, when.occurredOn),
      recurringRuleId: null,
      recurrenceOn: null,
      ...newSyncMetadata(this.deps.clock),
    };
    return this.insert(ctx, repos, tx);
  }

  /** Registers one scheduled occurrence of a recurring rule (spec §35). */
  async recordOccurrence(
    ctx: AccessContext,
    rule: RecurringRule,
    on: LocalDate,
    overrides: { amount?: string; destinationAmount?: string; id?: TransactionId; note?: string } = {},
  ): Promise<Transaction> {
    requireScope(ctx, 'transactions:write');
    const repos = this.deps.store.forWorkspace(ctx);
    const existing = (await repos.transactions.query({ from: on, to: on })).find(
      (t) => t.recurringRuleId === rule.id && t.recurrenceOn === on,
    );
    if (existing) throw new DomainError('CONFLICT', 'Esta ocurrencia ya fue registrada');
    const account = await requireAccount(repos, rule.accountId);
    const destination = rule.destinationAccountId ? await requireAccount(repos, rule.destinationAccountId) : null;
    const category = rule.categoryId ? await repos.categories.get(rule.categoryId) : null;
    // Between currencies: what arrives is converted with the exchange rate of that day (or the latest).
    let destinationAmount = overrides.destinationAmount;
    if (destination && destination.currency !== rule.currency && destinationAmount === undefined) {
      const fx = await loadFx(this.deps, ctx, repos);
      const sent = overrides.amount === undefined ? occurrenceAmountMinor(rule, on) : parseMoney(overrides.amount, rule.currency).amountMinor;
      const received = convertBetween(fx, sent, rule.currency, destination.currency, on) ?? convertBetween(fx, sent, rule.currency, destination.currency);
      if (received === null) {
        throw new DomainError('CURRENCY_MISMATCH', `Agrega el tipo de cambio de ${rule.currency === fx.baseCurrency ? destination.currency : rule.currency} para registrar ${rule.name}`);
      }
      destinationAmount = formatMinor(received, destination.currency);
    }
    const tx = await this.build(ctx, repos, {
      type: rule.type,
      account,
      destination,
      destinationAmount,
      category: category && category.deletedAt === null ? category : null,
      merchantName: rule.merchantName ?? rule.name,
      amount: overrides.amount ?? '0',
      amountMinorOverride: overrides.amount === undefined ? occurrenceAmountMinor(rule, on) : undefined,
      currency: rule.currency,
      note: overrides.note ?? null,
      occurredOn: on,
      occurredAt: undefined,
      source: 'RECURRING',
      tags: undefined,
      exchangeRate: undefined,
      recurringRuleId: rule.id,
      recurrenceOn: on,
      ...(overrides.id ? { id: overrides.id } : {}),
    });
    return this.insert(ctx, repos, tx);
  }

  async updateTransaction(ctx: AccessContext, id: TransactionId, input: TransactionUpdate): Promise<Transaction> {
    requireScope(ctx, 'transactions:write');
    const data = parseInput(updateInput, input);
    const repos = this.deps.store.forWorkspace(ctx);
    const existing = await repos.transactions.get(id);
    if (!existing || existing.deletedAt !== null) throw new DomainError('NOT_FOUND', 'Movimiento no encontrado');
    if (existing.type === 'ADJUSTMENT') {
      throw new DomainError('VALIDATION_FAILED', 'Los ajustes no se editan; registra un nuevo ajuste de saldo');
    }
    const account = await requireAccount(repos, data.accountId ?? existing.accountId);
    const destination =
      existing.type === 'TRANSFER' ? await requireAccount(repos, data.destinationAccountId ?? existing.destinationAccountId!) : null;
    let category: Category | null = null;
    const categoryId = data.categoryId === undefined ? existing.categoryId : data.categoryId;
    if (categoryId) category = await requireCategory(repos, categoryId);
    const tagNames =
      data.tags ??
      (await repos.tags.list()).filter((t) => existing.tagIds.includes(t.id)).map((t) => t.name);

    const rebuilt = await this.build(ctx, repos, {
      type: existing.type,
      account,
      destination,
      destinationAmount:
        data.destinationAmount === undefined
          ? existing.destinationAmountMinor !== null && existing.destinationAmountMinor !== existing.amountMinor && destination
            ? minorToString(existing.destinationAmountMinor, destination.currency)
            : undefined
          : data.destinationAmount ?? undefined,
      category,
      merchantName: data.merchantName === undefined ? existing.merchantName : data.merchantName,
      amount: data.amount ?? minorToString(existing.amountMinor, existing.currency),
      currency: account.currency,
      note: data.note === undefined ? existing.note : data.note,
      occurredOn: data.occurredOn ?? (data.occurredAt ? undefined : existing.occurredOn),
      occurredAt: data.occurredAt ?? (data.occurredOn && data.occurredOn !== existing.occurredOn ? undefined : existing.occurredAt),
      source: existing.source,
      tags: tagNames,
      exchangeRate: data.exchangeRate === undefined ? existing.exchangeRate : data.exchangeRate,
      recurringRuleId: existing.recurringRuleId,
      recurrenceOn: existing.recurrenceOn,
    });
    const updated: Transaction = {
      ...rebuilt,
      id: existing.id,
      createdAt: existing.createdAt,
      createdBy: existing.createdBy,
      originDeviceId: existing.originDeviceId,
      version: existing.version + 1,
      updatedAt: this.deps.clock.now().toISOString(),
    };
    return this.deps.store.atomically(async () => {
      await repos.transactions.save(updated);
      await recordAudit(this.deps, ctx, repos, 'UPDATE', 'transaction', id);
      await this.afterChange(ctx, repos, [existing, updated]);
      return updated;
    });
  }

  async getTransaction(ctx: AccessContext, id: TransactionId): Promise<Transaction | null> {
    requireScope(ctx, 'transactions:read');
    const tx = await this.deps.store.forWorkspace(ctx).transactions.get(id);
    return tx && tx.deletedAt === null ? tx : null;
  }

  async listTransactions(ctx: AccessContext, query: TransactionQuery = {}): Promise<Transaction[]> {
    requireScope(ctx, 'transactions:read');
    return this.deps.store.forWorkspace(ctx).transactions.query(query);
  }

  /** Soft delete (spec §155); reversible with `restoreTransaction` (Undo). */
  async deleteTransaction(ctx: AccessContext, id: TransactionId): Promise<void> {
    requireScope(ctx, 'transactions:write');
    const repos = this.deps.store.forWorkspace(ctx);
    const tx = await repos.transactions.get(id);
    if (!tx || tx.deletedAt !== null) throw new DomainError('NOT_FOUND', 'Movimiento no encontrado');
    await this.deps.store.atomically(async () => {
      await repos.transactions.save(touch(tx, this.deps.clock, { deletedAt: this.deps.clock.now().toISOString() }));
      await recordAudit(this.deps, ctx, repos, 'DELETE', 'transaction', id);
      await this.afterChange(ctx, repos, [tx]);
    });
  }

  async restoreTransaction(ctx: AccessContext, id: TransactionId): Promise<void> {
    requireScope(ctx, 'transactions:write');
    const repos = this.deps.store.forWorkspace(ctx);
    const tx = await repos.transactions.get(id);
    if (!tx || tx.deletedAt === null) throw new DomainError('NOT_FOUND', 'Movimiento no encontrado');
    await this.deps.store.atomically(async () => {
      await repos.transactions.save(touch(tx, this.deps.clock, { deletedAt: null }));
      await recordAudit(this.deps, ctx, repos, 'RESTORE', 'transaction', id);
      await this.afterChange(ctx, repos, [tx]);
    });
  }

  /**
   * Expense created by an import (iOS Shortcuts). Allowed with the narrow
   * `shortcuts:import` scope, which permits nothing else: a Shortcut token can
   * create purchases through its integration but not read, edit or delete.
   */
  importExpense(ctx: AccessContext, input: FlowInput): Promise<Transaction> {
    assertAccessContext(ctx);
    if (!hasScope(ctx, 'transactions:write') && !hasScope(ctx, 'shortcuts:import')) {
      throw new DomainError('FORBIDDEN', 'No tienes permiso para realizar esta acción');
    }
    return this.recordFlow(ctx, 'EXPENSE', { ...input, source: 'SHORTCUT' }, true);
  }

  /**
   * A row of an imported bank statement, with a deterministic id so importing
   * the same file twice finds it instead of duplicating it.
   */
  importStatementRow(ctx: AccessContext, type: 'EXPENSE' | 'INCOME' | 'REFUND', input: FlowInput, id: TransactionId): Promise<Transaction> {
    return this.recordFlow(ctx, type, { ...input, source: 'IMPORT' }, false, id);
  }

  private async recordFlow(ctx: AccessContext, type: 'EXPENSE' | 'INCOME' | 'REFUND', input: FlowInput, scopeChecked = false, id?: TransactionId): Promise<Transaction> {
    if (!scopeChecked) requireScope(ctx, 'transactions:write');
    const data = parseInput(flowInput, input);
    const repos = this.deps.store.forWorkspace(ctx);
    const account = await requireAccount(repos, data.accountId);
    const category = data.categoryId ? await requireCategory(repos, data.categoryId) : null;
    if (category && type !== 'REFUND' && category.kind !== (type === 'INCOME' ? 'INCOME' : 'EXPENSE')) {
      throw new DomainError('VALIDATION_FAILED', type === 'INCOME' ? 'Elige una categoría de ingreso' : 'Elige una categoría de gasto');
    }
    const tx = await this.build(ctx, repos, {
      type,
      account,
      destination: null,
      destinationAmount: undefined,
      category,
      merchantName: data.merchantName,
      amount: data.amount,
      currency: data.currency,
      note: data.note,
      occurredOn: data.occurredOn,
      occurredAt: data.occurredAt,
      source: data.source,
      tags: data.tags,
      exchangeRate: data.exchangeRate,
      ...(id ? { id } : {}),
    });
    return this.insert(ctx, repos, tx);
  }

  private async insert(ctx: AccessContext, repos: WorkspaceRepositories, tx: Transaction): Promise<Transaction> {
    return this.deps.store.atomically(async () => {
      await repos.transactions.save(tx);
      await recordAudit(this.deps, ctx, repos, 'CREATE', 'transaction', tx.id);
      await this.afterChange(ctx, repos, [tx]);
      return tx;
    });
  }

  /**
   * Single hook after every ledger write (app form, Gasto rápido, Shortcuts,
   * recurring occurrences): budget alerts for the periods the movement was
   * and is in. Runs inside the same atomic unit as the write.
   */
  private async afterChange(ctx: AccessContext, repos: WorkspaceRepositories, versions: readonly Transaction[]): Promise<void> {
    const counted = versions.filter((t) => t.type === 'EXPENSE' || t.type === 'REFUND');
    if (counted.length > 0) await evaluateBudgetAlerts(this.deps, ctx, repos, counted.map((t) => t.occurredOn));
  }

  private async build(
    ctx: AccessContext,
    repos: WorkspaceRepositories,
    data: {
      type: Transaction['type'];
      account: Account;
      destination: Account | null;
      destinationAmount: string | number | undefined;
      category: Category | null;
      merchantName: string | null;
      amount: string | number;
      amountMinorOverride?: bigint | undefined;
      currency: string | undefined;
      note: string | null;
      occurredOn: LocalDate | undefined;
      occurredAt: string | undefined;
      source: TransactionSource;
      tags: readonly string[] | undefined;
      exchangeRate: string | null | undefined;
      recurringRuleId?: RecurringRuleId | null;
      recurrenceOn?: LocalDate | null;
      /** Deterministic id (automatic occurrences), so two devices create the same row. */
      id?: TransactionId;
    },
  ): Promise<Transaction> {
    const currency = data.currency ?? data.account.currency;
    if (currency !== data.account.currency) {
      throw new DomainError('CURRENCY_MISMATCH', `La cuenta ${data.account.name} está en ${data.account.currency}`);
    }
    const amountMinor = data.amountMinorOverride ?? parseMoney(data.amount, currency).amountMinor;
    if (amountMinor <= 0n) throw new DomainError('VALIDATION_FAILED', 'El monto debe ser mayor a cero');

    let destinationAmountMinor: bigint | null = null;
    if (data.type === 'TRANSFER') {
      const destination = data.destination!;
      if (destination.id === data.account.id) {
        throw new DomainError('INVALID_TRANSFER', 'La cuenta origen y destino deben ser distintas');
      }
      if (destination.currency === currency) {
        destinationAmountMinor = amountMinor;
      } else {
        if (data.destinationAmount === undefined) {
          throw new DomainError('CURRENCY_MISMATCH', `Indica cuánto llegó a ${destination.name} en ${destination.currency}`);
        }
        destinationAmountMinor = parseMoney(data.destinationAmount, destination.currency).amountMinor;
        if (destinationAmountMinor <= 0n) throw new DomainError('VALIDATION_FAILED', 'El monto recibido debe ser mayor a cero');
      }
    }

    const when = resolveWhen(this.deps.clock, data.occurredOn, data.occurredAt);
    const fx = await loadFx(this.deps, ctx, repos);
    const tagIds: TagId[] = data.tags?.length ? (await this.tags.ensureTags(ctx, data.tags)).map((t) => t.id) : [];

    return {
      id: data.id ?? (this.deps.ids.next() as TransactionId),
      workspaceId: ctx.workspaceId,
      createdBy: ctx.userId,
      type: data.type,
      amountMinor,
      currency,
      accountId: data.account.id,
      destinationAccountId: data.destination?.id ?? null,
      destinationAmountMinor,
      categoryId: data.category?.id ?? null,
      tagIds,
      adjustmentDirection: null,
      merchantName: data.merchantName,
      note: data.note,
      ...when,
      source: data.source,
      ...freezeBaseAmount(fx, amountMinor, currency, when.occurredOn, data.exchangeRate),
      recurringRuleId: data.recurringRuleId ?? null,
      recurrenceOn: data.recurrenceOn ?? null,
      ...newSyncMetadata(this.deps.clock),
    };
  }
}

const minorToString = formatMinor;

export async function requireAccount(repos: WorkspaceRepositories, id: string): Promise<Account> {
  const account = await repos.accounts.get(id as AccountId);
  if (!account || account.deletedAt !== null || account.archivedAt !== null) {
    throw new DomainError('NOT_FOUND', 'Cuenta no encontrada');
  }
  return account;
}

export async function requireCategory(repos: WorkspaceRepositories, id: string): Promise<Category> {
  const category = await repos.categories.get(id as CategoryId);
  if (!category || category.deletedAt !== null) throw new DomainError('NOT_FOUND', 'Categoría no encontrada');
  return category;
}
