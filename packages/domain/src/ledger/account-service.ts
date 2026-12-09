import { z } from 'zod';
import type { AccessContext } from '../access/access-context';
import { requireScope } from '../access/access-context';
import { calculateAccountBalance } from '../engine/balances';
import { DomainError } from '../shared/errors';
import type { AccountId } from '../shared/ids';
import type { WorkspaceRepositories } from './repositories';
import type { Money } from '../shared/money';
import { parseMoney } from '../shared/money';
import { amountField, currencyField, localDateField, optionalText, nameText } from '../shared/schemas';
import { newSyncMetadata } from '../shared/sync';
import { parseInput } from '../shared/validation';
import type { LedgerServiceDeps } from './deps';
import type { Patch } from './deps';
import { recordAudit, touch } from './deps';
import type { Account, YieldTier } from './model';
import { ACCOUNT_PURPOSES, ACCOUNT_TYPES, canEarnYield, isLiquidByDefault, LEND_PERIODS } from './model';
import type { LocalDate } from '../shared/dates';
import { toLocalDate } from '../shared/dates';

const dayField = z.number().int().min(1).max(31).optional().nullable();

const accountFields = {
  name: nameText(80),
  /** GOAL: accounts whose balance counts toward it. */
  goalAccountIds: z.array(z.string().min(1).max(64)).max(20).optional(),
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
  /** RECEIVABLE: interest charged to who owes you, in percent per period («3» = 3% every period). */
  lendRate: z
    .string()
    .trim()
    .regex(/^\d{1,2}(\.\d{1,2})?$/, 'Tasa inválida: escribe algo como 3 o 2.5')
    .refine((v) => Number(v) <= 50, 'La tasa parece demasiado alta')
    .optional()
    .nullable(),
  lendPeriod: z.enum(LEND_PERIODS).optional().nullable(),
  /** The loan date: interest counts from here. */
  lendStartOn: localDateField.optional(),
  /** Effective IVA over the interest in percent («16», or «10.44» when charged on real interest). */
  interestVatRate: z
    .string()
    .trim()
    .regex(/^\d{1,2}(\.\d{1,2})?$/, 'IVA inválido: escribe algo como 16 o 10.44')
    .refine((v) => Number(v) <= 16, 'El IVA no puede pasar de 16%')
    .optional()
    .nullable(),
  /**
   * What the account pays, by tiers (SOFIPOs, Nu…): [{ upTo: '25000', rate: '13' }, { upTo: null, rate: '6.8' }].
   * Null or empty: not tracked.
   */
  yieldTiers: z
    .array(
      z.object({
        upTo: amountField.nullable(),
        rate: z
          .string()
          .trim()
          .regex(/^\d{1,3}(\.\d{1,2})?$/, 'Tasa inválida: escribe algo como 13 o 6.8')
          .refine((v) => Number(v) <= 100, 'La tasa no puede pasar de 100%'),
      }),
    )
    .max(5, 'Máximo 5 tramos')
    .optional()
    .nullable(),
};

/** The interest terms of a loan you made to someone (RECEIVABLE); empty for everything else. */
function lendFields(purpose: Account['purpose'], rate: string | null | undefined, period: Account['lendPeriod'] | undefined, startOn: LocalDate) {
  const on = purpose === 'RECEIVABLE' && rate && Number(rate) > 0 && period;
  return {
    lendRateBps: on ? rateBps(rate) : null,
    lendPeriod: on ? (period as NonNullable<Account['lendPeriod']>) : null,
    lendStartOn: on ? startOn : null,
    lendPeriodsCharged: 0,
    lendInterestMinor: 0n,
  };
}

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

/** Validated tiers in minor units, or null (not tracked). Limits go up; only the last can be open-ended. */
function parseYieldTiers(input: readonly { upTo: string | number | null; rate: string }[] | null | undefined, currency: string): YieldTier[] | null {
  if (!input || input.length === 0) return null;
  const tiers: YieldTier[] = [];
  let previous = 0n;
  input.forEach((t, i) => {
    const last = i === input.length - 1;
    const upTo = t.upTo === null || t.upTo === '' ? null : parseMoney(t.upTo, currency).amountMinor;
    if (upTo === null && !last) throw new DomainError('VALIDATION_FAILED', 'Solo el último tramo puede ir sin límite');
    if (upTo !== null && upTo <= previous) throw new DomainError('VALIDATION_FAILED', 'Cada tramo debe llegar a un monto mayor que el anterior');
    tiers.push({ upToMinor: upTo, rateBps: Math.round(Number(t.rate) * 100) });
    if (upTo !== null) previous = upTo;
  });
  return tiers;
}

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
    const yieldTiers = parseYieldTiers(data.yieldTiers, data.currency);
    if (yieldTiers && !canEarnYield(data.type, purpose)) throw new DomainError('VALIDATION_FAILED', 'Este tipo de cuenta no genera rendimientos');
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
      yieldTiers,
      yieldRatesOn: yieldTiers ? toLocalDate(this.deps.clock.now()) : null,
      goalAccountIds: [],
      ...lendFields(purpose, data.lendRate, data.lendPeriod, data.lendStartOn ?? toLocalDate(this.deps.clock.now())),
      ...newSyncMetadata(this.deps.clock),
    };
    const repos = this.deps.store.forWorkspace(ctx);
    if (purpose === 'GOAL' && data.goalAccountIds?.length) (account as { goalAccountIds: readonly AccountId[] }).goalAccountIds = await this.goalAccounts(repos, account, data.goalAccountIds);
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
    if (account.purpose === 'RECEIVABLE' && (data.lendRate !== undefined || data.lendPeriod !== undefined)) {
      const rate = data.lendRate !== undefined ? rateBps(data.lendRate) : account.lendRateBps;
      const period = data.lendPeriod !== undefined ? data.lendPeriod : account.lendPeriod;
      if (!rate || !period) {
        patch.lendRateBps = null;
        patch.lendPeriod = null;
      } else {
        patch.lendRateBps = rate;
        patch.lendPeriod = period;
        // Newly switched on: it counts from the date given (or today); changing the rate keeps what was charged.
        if (account.lendStartOn === null) {
          patch.lendStartOn = data.lendStartOn ?? toLocalDate(this.deps.clock.now());
          patch.lendPeriodsCharged = 0;
        }
      }
    }
    if (data.yieldTiers !== undefined) {
      const tiers = parseYieldTiers(data.yieldTiers, account.currency);
      if (tiers && !canEarnYield(account.type, account.purpose)) throw new DomainError('VALIDATION_FAILED', 'Este tipo de cuenta no genera rendimientos');
      if (JSON.stringify(tiers, (_k, v: unknown) => (typeof v === 'bigint' ? v.toString() : v)) !== JSON.stringify(account.yieldTiers, (_k, v: unknown) => (typeof v === 'bigint' ? v.toString() : v))) {
        patch.yieldTiers = tiers;
        patch.yieldRatesOn = tiers ? toLocalDate(this.deps.clock.now()) : null;
      }
    }
    if (data.goalAccountIds !== undefined && account.purpose === 'GOAL') patch.goalAccountIds = await this.goalAccounts(repos, account, data.goalAccountIds);
    if (account.purpose && patch.includeInLiquidity) throw new DomainError('VALIDATION_FAILED', 'Una deuda o meta no cuenta como dinero disponible');
    const updated = touch(account, this.deps.clock, patch);
    await repos.accounts.save(updated);
    await recordAudit(this.deps, ctx, repos, 'UPDATE', 'account', id);
    return updated;
  }

  /** The accounts that may count toward a goal: everyday accounts in its currency (no debts, other goals or itself). */
  private async goalAccounts(repos: WorkspaceRepositories, goal: Account, ids: readonly string[]): Promise<AccountId[]> {
    const unique = [...new Set(ids)];
    const out: AccountId[] = [];
    const already = new Set<string>(goal.goalAccountIds ?? []);
    for (const id of unique) {
      const a = await repos.accounts.get(id as AccountId);
      const usable = a && a.deletedAt === null && a.archivedAt === null && a.id !== goal.id && a.purpose === null;
      // An account that already counted and was since deleted, archived or turned into a debt drops out quietly: it must not block every other switch.
      if (!usable && already.has(id)) continue;
      if (!a || a.deletedAt !== null || a.id === goal.id || a.purpose !== null) throw new DomainError('VALIDATION_FAILED', 'Esa cuenta no puede contar para la meta');
      if (a.type === 'CREDIT_CARD') throw new DomainError('VALIDATION_FAILED', 'Una tarjeta de crédito no puede contar para una meta de ahorro');
      if (a.currency !== goal.currency) throw new DomainError('VALIDATION_FAILED', `${a.name} es en ${a.currency} y la meta en ${goal.currency}`);
      out.push(a.id);
    }
    return out;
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
