import type { Account, Transaction } from '../ledger/model';
import type { AccountId } from '../shared/ids';

/**
 * Deterministic balance engine (spec §19, §122). Pure functions over ledger
 * rows: no I/O, no floats, no AI.
 */

/** Signed effect of one transaction on one account, in minor units. */
export function balanceDelta(tx: Transaction, accountId: AccountId): bigint {
  if (tx.deletedAt !== null) return 0n;
  switch (tx.type) {
    case 'EXPENSE':
      return tx.accountId === accountId ? -tx.amountMinor : 0n;
    case 'INCOME':
    case 'REFUND':
      return tx.accountId === accountId ? tx.amountMinor : 0n;
    case 'TRANSFER': {
      let delta = 0n;
      if (tx.accountId === accountId) delta -= tx.amountMinor;
      if (tx.destinationAccountId === accountId) delta += tx.amountMinor;
      return delta;
    }
    case 'ADJUSTMENT':
      if (tx.accountId !== accountId) return 0n;
      return tx.adjustmentDirection === 'DECREASE' ? -tx.amountMinor : tx.amountMinor;
  }
}

export function calculateAccountBalance(account: Account, transactions: readonly Transaction[]): bigint {
  return transactions.reduce((sum, tx) => sum + balanceDelta(tx, account.id), account.openingBalanceMinor);
}
