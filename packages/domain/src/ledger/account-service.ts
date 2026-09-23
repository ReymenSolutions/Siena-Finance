import { z } from 'zod';
import type { AccessContext } from '../access/access-context';
import { requireScope } from '../access/access-context';
import { calculateAccountBalance } from '../engine/balances';
import { DomainError } from '../shared/errors';
import type { AccountId } from '../shared/ids';
import type { Money } from '../shared/money';
import { isSupportedCurrency, parseMoney } from '../shared/money';
import { newSyncMetadata } from '../shared/sync';
import { parseInput } from '../shared/validation';
import type { LedgerServiceDeps } from './deps';
import type { Account } from './model';
import { ACCOUNT_TYPES } from './model';

const createAccountInput = z.object({
  name: z.string().trim().min(1).max(80),
  type: z.enum(ACCOUNT_TYPES),
  currency: z.string().refine(isSupportedCurrency, 'Moneda no soportada'),
  /** Decimal string; may be prefixed with "-" for liabilities. */
  openingBalance: z.union([z.string(), z.number()]).default('0'),
});

export class AccountService {
  constructor(private readonly deps: LedgerServiceDeps) {}

  async createAccount(ctx: AccessContext, input: z.input<typeof createAccountInput>): Promise<Account> {
    requireScope(ctx, 'accounts:write');
    const data = parseInput(createAccountInput, input);
    const text = String(data.openingBalance).trim();
    const negative = text.startsWith('-');
    const magnitude = parseMoney(negative ? text.slice(1) : text, data.currency).amountMinor;
    const account: Account = {
      id: this.deps.ids.next() as AccountId,
      workspaceId: ctx.workspaceId,
      createdBy: ctx.userId,
      name: data.name,
      type: data.type,
      currency: data.currency,
      openingBalanceMinor: negative ? -magnitude : magnitude,
      archivedAt: null,
      ...newSyncMetadata(this.deps.clock),
    };
    await this.deps.store.forWorkspace(ctx).accounts.save(account);
    return account;
  }

  async listAccounts(ctx: AccessContext): Promise<Account[]> {
    requireScope(ctx, 'accounts:read');
    return this.deps.store.forWorkspace(ctx).accounts.list();
  }

  async getBalance(ctx: AccessContext, accountId: AccountId): Promise<Money> {
    requireScope(ctx, 'accounts:read');
    const repos = this.deps.store.forWorkspace(ctx);
    const account = await repos.accounts.get(accountId);
    if (!account || account.deletedAt !== null) {
      throw new DomainError('NOT_FOUND', 'Cuenta no encontrada');
    }
    const transactions = await repos.transactions.query({ accountId });
    return { amountMinor: calculateAccountBalance(account, transactions), currency: account.currency };
  }
}
