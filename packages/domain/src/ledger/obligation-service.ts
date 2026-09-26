import { z } from 'zod';
import type { AccessContext } from '../access/access-context';
import { requireScope } from '../access/access-context';
import { calculateAccountBalance } from '../engine/balances';
import { DomainError } from '../shared/errors';
import { formatMinor, parseMoney } from '../shared/money';
import { amountField, localDateField, optionalText } from '../shared/schemas';
import { parseInput } from '../shared/validation';
import type { LedgerServiceDeps } from './deps';
import type { Transaction } from './model';
import { TransactionService } from './transaction-service';

const changeInput = z.object({
  accountId: z.string(),
  amount: amountField,
  note: optionalText(500),
  occurredOn: localDateField.optional(),
});

/**
 * Changes to «Me deben» / «Debo» that move no money between your accounts:
 * someone now owes you for something you paid in cash earlier, interest added
 * to a loan, or a debt written off. Money that does move (lending, being paid
 * back, paying a loan) is a normal transfer.
 */
export class ObligationService {
  private readonly transactions: TransactionService;

  constructor(private readonly deps: LedgerServiceDeps) {
    this.transactions = new TransactionService(deps);
  }

  /** RECEIVABLE: they owe you more. LOAN: you owe more (interest, charges). */
  async addOwed(ctx: AccessContext, input: z.input<typeof changeInput>): Promise<Transaction> {
    return this.change(ctx, input, 'MORE');
  }

  /** RECEIVABLE: forgive («condonar») part or all. LOAN: the lender forgave part. */
  async writeOff(ctx: AccessContext, input: z.input<typeof changeInput>): Promise<Transaction> {
    return this.change(ctx, input, 'LESS');
  }

  private async change(ctx: AccessContext, input: z.input<typeof changeInput>, kind: 'MORE' | 'LESS'): Promise<Transaction> {
    requireScope(ctx, 'transactions:write');
    const data = parseInput(changeInput, input);
    const repos = this.deps.store.forWorkspace(ctx);
    const account = await repos.accounts.get(data.accountId as never);
    if (!account || account.deletedAt !== null) throw new DomainError('NOT_FOUND', 'Cuenta no encontrada');
    if (account.purpose !== 'RECEIVABLE' && account.purpose !== 'LOAN') throw new DomainError('VALIDATION_FAILED', 'Solo aplica a «Me deben» y «Debo»');
    const amount = parseMoney(data.amount, account.currency).amountMinor;
    if (amount <= 0n) throw new DomainError('VALIDATION_FAILED', 'El monto debe ser mayor a cero');
    const [txs, inv] = await Promise.all([repos.transactions.query({ accountId: account.id }), repos.investmentTransactions.list()]);
    const balance = calculateAccountBalance(account, txs, inv);
    // Receivables are positive (they owe you); loans negative (you owe).
    const owed = account.purpose === 'RECEIVABLE' ? balance : -balance;
    if (kind === 'LESS' && amount > owed) throw new DomainError('VALIDATION_FAILED', `El monto supera lo pendiente (${formatMinor(owed > 0n ? owed : 0n, account.currency)})`);
    const nextOwed = kind === 'MORE' ? owed + amount : owed - amount;
    const newBalance = account.purpose === 'RECEIVABLE' ? nextOwed : -nextOwed;
    const note = data.note ?? (kind === 'MORE' ? (account.purpose === 'RECEIVABLE' ? 'Te debe más' : 'Cargo o interés') : 'Condonado');
    const tx = await this.transactions.recordAdjustment(ctx, {
      accountId: account.id,
      newBalance: formatMinor(newBalance, account.currency),
      note,
      ...(data.occurredOn ? { occurredOn: data.occurredOn } : {}),
    });
    if (!tx) throw new DomainError('VALIDATION_FAILED', 'Sin cambios');
    return tx;
  }
}
