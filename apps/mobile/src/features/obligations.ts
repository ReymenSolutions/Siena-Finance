import type { Account } from '@siena/domain';

/** Where an account opens: debts and goals have their own screens. */
export function routeForAccount(account: Pick<Account, 'id' | 'purpose'>): string {
  if (account.purpose === 'RECEIVABLE' || account.purpose === 'LOAN') return `/debts/${account.id}`;
  if (account.purpose === 'GOAL') return `/goals/${account.id}`;
  return `/accounts/${account.id}`;
}

/** First letters for a person avatar: «Juan Pérez» → «JP». */
export function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  return (words.length > 1 ? words[0]![0]! + words[1]![0]! : (words[0] ?? '?').slice(0, 2)).toUpperCase();
}
