import type { Transaction } from '@siena/domain';
import { formatMinor } from '@siena/domain';
import { router } from 'expo-router';
import type { Session } from '../data/session';
import { errorMessage } from '../data/errors';

type Ready = Session & { ctx: NonNullable<Session['ctx']> };
type Toast = (t: { message: string; action?: { label: string; onPress: () => void } }) => void;

export function canEdit(tx: Transaction): boolean {
  return tx.type === 'EXPENSE' || tx.type === 'INCOME' || tx.type === 'REFUND';
}

export function canDuplicate(tx: Transaction): boolean {
  return tx.type === 'EXPENSE' || tx.type === 'INCOME';
}

export function canMakeRecurring(tx: Transaction): boolean {
  return (tx.type === 'EXPENSE' || tx.type === 'INCOME' || tx.type === 'TRANSFER') && tx.recurringRuleId === null;
}

/** Soft delete with Undo (spec §112, §155). */
export async function deleteWithUndo(session: Ready, toast: Toast, tx: Transaction): Promise<void> {
  try {
    await session.services.transactions.deleteTransaction(session.ctx, tx.id);
    session.refresh();
    toast({
      message: 'Movimiento eliminado',
      action: { label: 'Deshacer', onPress: () => void session.services.transactions.restoreTransaction(session.ctx, tx.id).then(session.refresh) },
    });
  } catch (e) {
    toast({ message: errorMessage(e) });
  }
}

export function openEdit(tx: Transaction): void {
  router.push({ pathname: '/transaction/[id]', params: { id: tx.id, ...(canEdit(tx) ? { edit: '1' } : {}) } } as never);
}

export function openDuplicate(tx: Transaction): void {
  router.push({
    pathname: tx.type === 'INCOME' ? '/income/new' : '/expense/new',
    params: { amount: formatMinor(tx.amountMinor, tx.currency), merchant: tx.merchantName ?? '', categoryId: tx.categoryId ?? '', accountId: tx.accountId },
  } as never);
}

export function openMakeRecurring(tx: Transaction): void {
  router.push({ pathname: '/recurring/new', params: { fromTransaction: tx.id } } as never);
}
