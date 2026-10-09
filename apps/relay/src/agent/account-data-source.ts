import type { PortfolioInput, BackupData } from '@siena/domain';
import type { Account, Asset } from '@siena/domain';
import { BACKUP_ROW_SCHEMAS, brokerageSelectionSchema, DomainError, fromWire } from '@siena/domain';
import type { z } from 'zod';
import type { RelayStore } from '../store';

/** Personal account ownership comes ONLY from the authenticated relay owner.
 * Row workspaceId/createdBy are local-device identifiers, not authorization.
 */

/**
 * Every personal row of the owner belongs to the one personal scope the client selected.
 * Rows synced before Siena Agent keep the workspaceId of the device that created them, so
 * an account used on several devices has several ids: never filter personal rows by it
 * (that silently drops the data entered on the other devices); re-home them instead.
 * Ownership (the authenticated owner), accountIds, asset and currency checks still apply.
 */
export function inPersonalScope<T extends { workspaceId: string }>(row: T, workspaceId: string): T {
  return row.workspaceId === workspaceId ? row : { ...row, workspaceId };
}

export class PersonalAccountDataSource {
  constructor(private readonly store: RelayStore, private readonly ownerId: string, private readonly open: (body: string) => string) {}
  assets(workspaceId: string): Asset[] {
    const rows = this.store.accountAssets(this.ownerId);
    if (rows.length > 500) throw new DomainError('VALIDATION_FAILED', 'Reduce el catálogo de activos');
    return rows.flatMap(r => {
      const parsed = BACKUP_ROW_SCHEMAS.assets.safeParse(fromWire(JSON.parse(this.open(r.body))));
      return parsed.success && parsed.data.id === r.row_id && !parsed.data.deletedAt ? [inPersonalScope(parsed.data as Asset, workspaceId)] : [];
    });
  }
  private row(table: 'accounts' | 'assets', id: string): Account | Asset {
    const stored = this.store.accountRow(this.ownerId, table, id);
    if (!stored || stored.deleted === 1) throw new DomainError('NOT_FOUND', 'Referencia personal no encontrada');
    const parsed = BACKUP_ROW_SCHEMAS[table].safeParse(fromWire(JSON.parse(this.open(stored.body))));
    if (!parsed.success || parsed.data.id !== id || parsed.data.deletedAt !== null) throw new DomainError('VALIDATION_FAILED', 'Registro personal inválido');
    return parsed.data as Account | Asset;
  }
  researchReferences(selection: z.infer<typeof brokerageSelectionSchema>, assetId: string) {
    this.validateSelection(selection, assetId);
    const read = (table: 'investmentStrategies' | 'investmentTheses') => {
      const rows = this.store.accountResearchRows(this.ownerId, table);
      if (rows.length > 500) throw new DomainError('VALIDATION_FAILED', 'Demasiadas referencias para Research');
      return rows.flatMap((r) => {
        const parsed = BACKUP_ROW_SCHEMAS[table].safeParse(fromWire(JSON.parse(this.open(r.body))));
        if (!parsed.success || parsed.data.id !== r.row_id) throw new DomainError('VALIDATION_FAILED', 'Referencia inválida');
        const value = parsed.data;
        return value.deletedAt === null && value.assetId === assetId && (value.accountId === null || selection.accountIds.includes(value.accountId)) ? [inPersonalScope(value, selection.workspaceId)] : [];
      });
    };
    return { strategies: read('investmentStrategies'), theses: read('investmentTheses') };
  }
  portfolioInput(selection: z.infer<typeof brokerageSelectionSchema>, id: string, at: string): PortfolioInput {
    this.validateSelection(selection);
    const snapshot = this.store.accountPortfolioSnapshot(this.ownerId);
    const data: Record<string, unknown[]> = {};
    let baseCurrency: string | null = null;
    for (const row of snapshot.rows) {
      const raw = fromWire(JSON.parse(this.open(row.body)));
      if (row.tbl === 'profile') { const p = raw as { id?: string; baseCurrency?: string }; if (!row.deleted && p.id === 'profile' && p.baseCurrency) baseCurrency = p.baseCurrency; continue; }
      const key = row.tbl as keyof typeof BACKUP_ROW_SCHEMAS;
      const schema = BACKUP_ROW_SCHEMAS[key];
      if (!schema) throw new DomainError('VALIDATION_FAILED', 'Tabla portfolio desconocida');
      const parsed = schema.safeParse(raw);
      if (!parsed.success) throw new DomainError('VALIDATION_FAILED', 'Ledger portfolio inválido');
      const value = parsed.data as { id: string; workspaceId: string; deletedAt: string | null };
      if (value.id !== row.row_id || (value.deletedAt !== null) !== !!row.deleted) throw new DomainError('VALIDATION_FAILED', 'Metadata de sync inconsistente');
      (data[row.tbl] ??= []).push(inPersonalScope(value, selection.workspaceId));
    }
    if (!baseCurrency) throw new DomainError('VALIDATION_FAILED', 'Perfil FX no sincronizado');
    const list = <K extends keyof BackupData>(key: K) => (data[key] ?? []) as unknown as BackupData[K];
    return { selection, id, at, cursor: snapshot.cursor, fx: { baseCurrency, rates: list('exchangeRates') }, accounts: list('accounts'), transactions: list('transactions'), investmentTransactions: list('investmentTransactions'), assets: list('assets'), snapshots: list('priceSnapshots'), strategies: list('investmentStrategies'), theses: list('investmentTheses'), policies: list('investmentRiskPolicies') };
  }
  validateSelection(selection: z.infer<typeof brokerageSelectionSchema>, assetId?: string): { accounts: Account[]; asset: Asset | null } {
    const input = brokerageSelectionSchema.parse(selection);
    const accounts = input.accountIds.map((id) => {
      const account = inPersonalScope(this.row('accounts', id) as Account, input.workspaceId);
      if (account.type !== 'BROKERAGE' || account.archivedAt !== null) throw new DomainError('NOT_FOUND', 'Cuenta de inversión no encontrada');
      return account;
    });
    const asset = assetId === undefined ? null : inPersonalScope(this.row('assets', assetId) as Asset, input.workspaceId);
    return { accounts, asset };
  }
}
