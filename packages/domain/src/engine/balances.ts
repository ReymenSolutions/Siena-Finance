import type { InvestmentTransaction } from '../investments/model';
import type { Account, Transaction } from '../ledger/model';
import type { AccountId } from '../shared/ids';

/**
 * Deterministic balance engine (spec §19, §122). Pure functions over ledger
 * rows: no I/O, no floats, no AI.
 */

/** Signed effect of one ledger transaction on one account, in that account's minor units. */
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
      if (tx.destinationAccountId === accountId) delta += tx.destinationAmountMinor ?? tx.amountMinor;
      return delta;
    }
    case 'ADJUSTMENT':
      if (tx.accountId !== accountId) return 0n;
      return tx.adjustmentDirection === 'DECREASE' ? -tx.amountMinor : tx.amountMinor;
  }
}

/**
 * Cash effect of an investment operation on its brokerage account (spec §60):
 * buying converts cash into a position; it is not an expense.
 */
export function investmentCashDelta(tx: InvestmentTransaction, accountId: AccountId): bigint {
  if (tx.deletedAt !== null || tx.accountId !== accountId) return 0n;
  switch (tx.type) {
    case 'BUY':
      return -(tx.grossAmountMinor + tx.feesMinor);
    case 'SELL':
      return tx.grossAmountMinor - tx.feesMinor;
    case 'DIVIDEND':
      return tx.grossAmountMinor - tx.feesMinor;
    case 'FEE':
      return -tx.feesMinor;
    case 'STOCK_SPLIT':
    case 'REVERSE_SPLIT':
      return 0n;
  }
}

/** Cash balance of an account (for brokerage accounts: the uninvested cash). */
export function calculateAccountBalance(
  account: Account,
  transactions: readonly Transaction[],
  investmentTransactions: readonly InvestmentTransaction[] = [],
): bigint {
  let balance = account.openingBalanceMinor;
  for (const tx of transactions) balance += balanceDelta(tx, account.id);
  for (const tx of investmentTransactions) balance += investmentCashDelta(tx, account.id);
  return balance;
}
