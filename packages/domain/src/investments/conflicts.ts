import type { InvestmentTransaction } from './model';
import { replayPositions, sortInvestmentTransactions } from './engine';

/**
 * FIN-002: operations that cannot all be true at once.
 *
 * Two devices of the same owner can each record a valid sale offline and, put together, sell more than the position
 * holds. Nothing is deleted or adjusted: the history is read in its canonical order (the same on every device) and a
 * sale that would leave the position short is set aside as «in conflict». It counts neither in the position nor in
 * the cash until the person resolves it (delete the duplicate, or correct its quantity), and because the rule only
 * depends on the stored rows, every device reaches the same result without coordinating.
 */
export interface InvestmentConflicts {
  /** What counts: the history without the sales in conflict (never short). */
  readonly effective: InvestmentTransaction[];
  /** The sales set aside, in canonical order. */
  readonly conflicted: InvestmentTransaction[];
}

export function resolveInvestmentConflicts(transactions: readonly InvestmentTransaction[]): InvestmentConflicts {
  const ordered = sortInvestmentTransactions([...transactions]);
  try {
    replayPositions(ordered);
    return { effective: ordered, conflicted: [] };
  } catch {
    // Some sale exceeds its position: find which ones, one operation at a time.
  }
  const effective: InvestmentTransaction[] = [];
  const conflicted: InvestmentTransaction[] = [];
  for (const tx of ordered) {
    if (tx.type !== 'SELL') {
      effective.push(tx);
      continue;
    }
    try {
      replayPositions([...effective, tx]);
      effective.push(tx);
    } catch {
      conflicted.push(tx);
    }
  }
  return { effective, conflicted };
}
