import type { Account, Asset } from '@siena/domain';
import { BACKUP_ROW_SCHEMAS, brokerageSelectionSchema, DomainError, fromWire } from '@siena/domain';
import type { z } from 'zod';
import type { RelayStore } from '../store';

/** Personal account ownership comes ONLY from the authenticated relay owner.
 * Row workspaceId/createdBy are local-device identifiers, not authorization.
 */
export class PersonalAccountDataSource {
  constructor(private readonly store: RelayStore, private readonly ownerId: string, private readonly open: (body: string) => string) {}
  private row(table: 'accounts' | 'assets', id: string): Account | Asset {
    const stored = this.store.accountRow(this.ownerId, table, id);
    if (!stored || stored.deleted === 1) throw new DomainError('NOT_FOUND', 'Referencia personal no encontrada');
    const parsed = BACKUP_ROW_SCHEMAS[table].safeParse(fromWire(JSON.parse(this.open(stored.body))));
    if (!parsed.success || parsed.data.id !== id || parsed.data.deletedAt !== null) throw new DomainError('VALIDATION_FAILED', 'Registro personal inválido');
    return parsed.data as Account | Asset;
  }
  validateSelection(selection: z.infer<typeof brokerageSelectionSchema>, assetId?: string): { accounts: Account[]; asset: Asset | null } {
    const input = brokerageSelectionSchema.parse(selection);
    const accounts = input.accountIds.map((id) => {
      const account = this.row('accounts', id) as Account;
      if (account.type !== 'BROKERAGE' || account.archivedAt !== null) throw new DomainError('NOT_FOUND', 'Cuenta de inversión no encontrada');
      return account;
    });
    const asset = assetId === undefined ? null : this.row('assets', assetId) as Asset;
    return { accounts, asset };
  }
}
