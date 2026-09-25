import type { Backup } from '@siena/domain';
import { serializeBackup } from '@siena/domain';
import type { Session } from '../data/session';
import { shareTextFile } from './share-file';

/** Exports the whole workspace as a versioned JSON file and records when. */
export async function exportBackup(session: Session & { ctx: NonNullable<Session['ctx']> }): Promise<void> {
  const backup = await session.services.backup.createBackup(session.ctx, { app: 'Siena Alpha 0.1', schemaVersion: 2 });
  const stamp = backup.exportedAt.slice(0, 16).replace(/[-:T]/g, '');
  await shareTextFile(`siena-backup-${stamp}.json`, serializeBackup(backup), 'application/json');
  session.setPref('lastBackupAt', backup.exportedAt);
}

export function describeBackup(backup: Backup): string {
  const d = backup.data;
  const active = <T extends { deletedAt: string | null }>(rows: readonly T[]) => rows.filter((r) => r.deletedAt === null).length;
  return [
    `${active(d.transactions)} movimientos`,
    `${active(d.accounts)} cuentas`,
    `${active(d.investmentTransactions)} operaciones de inversión`,
    `${active(d.budgets)} presupuestos`,
    `${active(d.recurringRules)} recurrentes`,
  ].join(' · ');
}

export function daysSince(iso: string | null, now = new Date()): number | null {
  if (!iso) return null;
  return Math.floor((now.getTime() - new Date(iso).getTime()) / 86_400_000);
}
