import { z } from 'zod';
import type { AccessContext } from '../access/access-context';
import { requireScope } from '../access/access-context';
import { calculateAccountBalance } from '../engine/balances';
import { DomainError } from '../shared/errors';
import type { AccountId } from '../shared/ids';
import type { Money } from '../shared/money';
import { parseMoney } from '../shared/money';
import { amountField, currencyField, localDateField, optionalText, nameText } from '../shared/schemas';
import { newSyncMetadata } from '../shared/sync';
import { parseInput } from '../shared/validation';
import type { LedgerServiceDeps } from './deps';
import type { Patch } from './deps';
import { recordAudit, touch } from './deps';
import type { Account } from './model';
import { ACCOUNT_PURPOSES, ACCOUNT_TYPES, isLiquidByDefault } from './model';

const dayField = z.number().int().min(1).max(31).optional().nullable();

const accountFields = {
  name: nameText(80),
  includeInLiquidity: z.boolean().optional(),
  institution: optionalText(80),
  last4: z
    .string()
    .regex(/^\d{4}$/, 'Solo los últimos 4 dígitos')
    .optional()
    .nullable(),
  creditLimit: amountField.optional().nullable(),
  statementDay: dayField,
  paymentDueDay: dayField,
  notes: optionalText(500),
  target: amountField.optional().nullable(),
  dueOn: localDateField.optional().nullable(),
  installment: amountField.optional().nullable(),
  /** Annual rate in percent, e.g. "15.49". */
  interestRate: z
    .string()
    .trim()
    .regex(/^\d{1,3}(\.\d{1,2})?$/, 'Tasa inválida: escribe algo como 15.49')
    .refine((v) => Number(v) <= 200, 'La tasa parece demasiado alta')
    .optional()
    .nullable(),
  interestVat: z.boolean().optional(),
  /** Effective IVA over the interest in percent («16», or «10.44» when charged on real interest). */
  interestVatRate: z
    .string()
    .trim()
    .regex(/^\d{1,2}(\.\d{1,2})?$/, 'IVA inválido: escribe algo como 16 o 10.44')
    .refine((v) => Number(v) <= 16, 'El IVA no puede pasar de 16%')
    .optional()
    .nullable(),
};

/** "15.49" → 1549. */
const rateBps = (v: string | null | undefined): number | null => (v ? Math.round(Number(v) * 100) : null);

const createAccountInput = z.object({
  ...accountFields,
  type: z.enum(ACCOUNT_TYPES),
  currency: currencyField,
  purpose: z.enum(ACCOUNT_PURPOSES).optional().nullable(),
  /** Decimal string; may be prefixed with "-" for liabilities. */
  openingBalance: amountField.default('0'),
});

const updateAccountInput = z.object({ ...accountFields }).partial();

/** Parses a possibly negative decimal ("-12,300.50") into signed minor units. */
export function parseSignedMoney(value: string | number, currency: string): bigint {
  const text = String(value).trim();
  const negative = text.startsWith('-');
  const magnitude = parseMoney(negative ? text.slice(1) : text, currency).amountMinor;
  return negative ? -magnitude : magnitude;
}

function positiveOrNull(value: string | number | null | undefined, currency: string): bigint | null {
  if (value === null || value === undefined || value === '') return null;
  const minor = parseMoney(value, currency).amountMinor;
  if (minor <= 0n) throw new DomainError('VALIDATION_FAILED', 'El monto debe ser mayor a cero');
  return minor;
}

export class AccountService {
  constructor(private readonly deps: LedgerServiceDeps) {}

  async createAccount(ctx: AccessContext, input: z.input<typeof createAccountInput>): Promise<Account> {
    requireScope(ctx, 'accounts:write');
    const data = parseInput(createAccountInput, input);
    const purpose = data.purpose ?? null;
    let opening = parseSignedMoney(data.openingBalance, data.currency);
    // A credit card or loan balance entered as a positive "owed" amount is a liability.
    if ((data.type === 'CREDIT_CARD' || purpose === 'LOAN') && opening > 0n) opening = -opening;
    if (purpose === 'RECEIVABLE' && opening < 0n) throw new DomainError('VALIDATION_FAILED', 'Lo que te deben no puede ser negativo');
    const account: Account = {
      id: this.deps.ids.next() as AccountId,
      workspaceId: ctx.workspaceId,
      createdBy: ctx.userId,
      name: data.name,
      type: data.type,
      currency: data.currency,
      openingBalanceMinor: opening,
      // Debts, loans and goals are never everyday spending money.
      includeInLiquidity: purpose ? false : data.includeInLiquidity ?? isLiquidByDefault(data.type),
      institution: data.institution,
      last4: data.last4 ?? null,
      creditLimitMinor: data.creditLimit != null ? parseMoney(data.creditLimit, data.currency).amountMinor : null,
      statementDay: data.statementDay ?? null,
      paymentDueDay: data.paymentDueDay ?? null,
      notes: data.notes,
      archivedAt: null,
      purpose,
      targetMinor: positiveOrNull(data.target, data.currency),
      dueOn: data.dueOn ?? null,
      installmentMinor: positiveOrNull(data.installment, data.currency),
      interestRateBps: purpose === 'LOAN' ? rateBps(data.interestRate) : null,
      interestVat: purpose === 'LOAN' ? data.interestVat ?? false : false,
      interestVatBps: purpose === 'LOAN' && data.interestVat ? rateBps(data.interestVatRate) : null,
      ...newSyncMetadata(this.deps.clock),
    };
    const repos = this.deps.store.forWorkspace(ctx);
    await repos.accounts.save(account);
    await recordAudit(this.deps, ctx, repos, 'CREATE', 'account', account.id);
    return account;
  }

  async updateAccount(ctx: AccessContext, id: AccountId, input: z.input<typeof updateAccountInput>): Promise<Account> {
    requireScope(ctx, 'accounts:write');
    const data = parseInput(updateAccountInput, input);
    const repos = this.deps.store.forWorkspace(ctx);
    const account = await this.require(repos.accounts.get(id));
    const patch: Patch<Account> = {};
    if (data.name !== undefined) patch.name = data.name;
    if (data.includeInLiquidity !== undefined) patch.includeInLiquidity = data.includeInLiquidity;
    if (data.institution !== undefined) patch.institution = data.institution;
    if (data.last4 !== undefined) patch.last4 = data.last4;
    if (data.creditLimit !== undefined) {
      patch.creditLimitMinor = data.creditLimit === null ? null : parseMoney(data.creditLimit, account.currency).amountMinor;
    }
    if (data.statementDay !== undefined) patch.statementDay = data.statementDay;
    if (data.paymentDueDay !== undefined) patch.paymentDueDay = data.paymentDueDay;
    if (data.notes !== undefined) patch.notes = data.notes;
    if (data.target !== undefined) patch.targetMinor = positiveOrNull(data.target, account.currency);
    if (data.dueOn !== undefined) patch.dueOn = data.dueOn;
    if (data.installment !== undefined) patch.installmentMinor = positiveOrNull(data.installment, account.currency);
    if (data.interestRate !== undefined && account.purpose === 'LOAN') patch.interestRateBps = rateBps(data.interestRate);
    if (data.interestVat !== undefined && account.purpose === 'LOAN') patch.interestVat = data.interestVat;
    if (data.interestVatRate !== undefined && account.purpose === 'LOAN') patch.interestVatBps = rateBps(data.interestVatRate);
    if (account.purpose && patch.includeInLiquidity) throw new DomainError('VALIDATION_FAILED', 'Una deuda o meta no cuenta como dinero disponible');
    const updated = touch(account, this.deps.clock, patch);
    await repos.accounts.save(updated);
    await recordAudit(this.deps, ctx, repos, 'UPDATE', 'account', id);
    return updated;
  }

  /** Archived accounts keep their history but disappear from pickers and totals. */
  async setArchived(ctx: AccessContext, id: AccountId, archived: boolean): Promise<Account> {
    requireScope(ctx, 'accounts:write');
    const repos = this.deps.store.forWorkspace(ctx);
    const account = await this.require(repos.accounts.get(id));
    const updated = touch(account, this.deps.clock, { archivedAt: archived ? this.deps.clock.now().toISOString() : null });
    await repos.accounts.save(updated);
    await recordAudit(this.deps, ctx, repos, 'UPDATE', 'account', id);
    return updated;
  }

  /**
   * Soft-deletes an account. Refused while it still has active movements, so
   * balances elsewhere (e.g. transfer counterparts) never change silently.
   */
  async deleteAccount(ctx: AccessContext, id: AccountId): Promise<void> {
    requireScope(ctx, 'accounts:write');
    const repos = this.deps.store.forWorkspace(ctx);
    const account = await this.require(repos.accounts.get(id));
    const [txs, inv] = await Promise.all([repos.transactions.query({ accountId: id }), repos.investmentTransactions.list()]);
    if (txs.length > 0 || inv.some((t) => t.accountId === id && t.deletedAt === null)) {
      throw new DomainError('CONFLICT', 'La cuenta tiene movimientos. Archívala o elimina primero sus movimientos.');
    }
    const now = this.deps.clock.now().toISOString();
    await repos.accounts.save(touch(account, this.deps.clock, { deletedAt: now }));
    await recordAudit(this.deps, ctx, repos, 'DELETE', 'account', id);
  }

  async listAccounts(ctx: AccessContext, { includeArchived = false } = {}): Promise<Account[]> {
    requireScope(ctx, 'accounts:read');
    const all = await this.deps.store.forWorkspace(ctx).accounts.list();
    return all.filter((a) => a.deletedAt === null && (includeArchived || a.archivedAt === null));
  }

  async getBalance(ctx: AccessContext, accountId: AccountId): Promise<Money> {
    requireScope(ctx, 'accounts:read');
    const repos = this.deps.store.forWorkspace(ctx);
    const account = await this.require(repos.accounts.get(accountId));
    const [transactions, investments] = await Promise.all([
      repos.transactions.query({ accountId }),
      repos.investmentTransactions.list(),
    ]);
    return { amountMinor: calculateAccountBalance(account, transactions, investments), currency: account.currency };
  }

  private async require(promise: Promise<Account | null>): Promise<Account> {
    const account = await promise;
    if (!account || account.deletedAt !== null) throw new DomainError('NOT_FOUND', 'Cuenta no encontrada');
    return account;
  }
}
