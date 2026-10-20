import type { MonitoringRule } from '../investments/intelligence/monitoring-schemas';
import type { InvestmentThesis } from '../investments/intelligence/model';
import type { InvestmentThesisRevision } from '../investments/intelligence/thesis-schemas';
import type { Asset } from '../investments/model';
import { newSyncMetadata } from '../shared/sync';
import type { AccessContext } from '../access/access-context';
import { requireScope } from '../access/access-context';
import type { LedgerServiceDeps } from '../ledger/deps';
import { loadFx, recordAudit } from '../ledger/deps';
import type { ScopedRepository, WorkspaceRepositories } from '../ledger/repositories';
import type { Notification } from '../notifications/model';
import { DomainError } from '../shared/errors';
import type { UserId } from '../shared/ids';
import type { Backup, BackupData } from './format';
import { BACKUP_FORMAT, BACKUP_FORMAT_VERSION } from './format';

type Row = { id: string; workspaceId: string; createdBy?: string; updatedAt: string };

export interface RestoreTableSummary {
  readonly inserted: number;
  readonly updated: number;
  readonly unchanged: number;
  /** Rows kept as they are on this device because they were edited more recently here. */
  readonly keptNewer: number;
}

export interface RestoreSummary {
  readonly tables: Readonly<Record<keyof BackupData, RestoreTableSummary>>;
  readonly totalWritten: number;
}

const TABLES = [
  'accounts',
  'categories',
  'tags',
  'recurringRules',
  'transactions',
  'budgets',
  'exchangeRates',
  'assets',
  'investmentTransactions',
  'priceSnapshots',
  'investmentStrategies',
  'investmentTheses',
  'investmentThesisRevisions',
  'investmentRiskPolicies',
  'monitoringRules',
  'savedOpportunities',
  'notifications',
  'merchantRules',
  'transactionImports',
  'shortcutIntegrations',
] as const satisfies readonly Exclude<keyof BackupData, 'settings'>[];

/**
 * Backup and restore (spec §56).
 *
 * Restore merges by id into the current workspace, so restoring twice — or on
 * a device that already has part of the data — never duplicates anything.
 * When both sides have a row, the most recently updated one wins; soft
 * deletions travel with the backup. The whole restore is atomic.
 */
export class BackupService {
  constructor(private readonly deps: LedgerServiceDeps) {}

  async createBackup(ctx: AccessContext, options: { app?: string; schemaVersion?: number } = {}): Promise<Backup> {
    requireScope(ctx, 'workspace:manage');
    const repos = this.deps.store.forWorkspace(ctx);
    const [workspace, user] = await Promise.all([this.deps.identity.getWorkspace(ctx.workspaceId), this.deps.identity.getUser(ctx.userId)]);
    if (!workspace) throw new DomainError('NOT_FOUND', 'Espacio no encontrado');
    const data: BackupData = {
      accounts: await repos.accounts.list(),
      categories: await repos.categories.list(),
      tags: await repos.tags.list(),
      transactions: await repos.transactions.query({ includeDeleted: true }),
      budgets: await repos.budgets.list(),
      recurringRules: await repos.recurringRules.list(),
      exchangeRates: await repos.exchangeRates.list(),
      assets: await repos.assets.list(),
      investmentTransactions: await repos.investmentTransactions.list(),
      priceSnapshots: await repos.priceSnapshots.list(),
      investmentStrategies: await repos.investmentStrategies.list(),
      investmentTheses: await repos.investmentTheses.list(),
      investmentThesisRevisions: await repos.investmentThesisRevisions.list(),
      monitoringRules: await repos.monitoringRules.list(),
      savedOpportunities: await repos.savedOpportunities.list(),
      investmentRiskPolicies: await repos.investmentRiskPolicies.list(),
      notifications: await repos.notifications.list(),
      merchantRules: await repos.merchantRules.list(),
      transactionImports: await repos.transactionImports.list(),
      shortcutIntegrations: await repos.shortcutIntegrations.list(),
      settings: await repos.settings.get(),
    };
    return {
      format: BACKUP_FORMAT,
      formatVersion: BACKUP_FORMAT_VERSION,
      schemaVersion: options.schemaVersion ?? 2,
      exportedAt: this.deps.clock.now().toISOString(),
      app: options.app ?? 'Siena',
      source: { workspaceId: workspace.id, workspaceName: workspace.name, displayName: user?.displayName ?? '' },
      baseCurrency: workspace.baseCurrency,
      authors: await this.authorsOf(data),
      data,
    };
  }

  private async authorsOf(data: BackupData): Promise<{ id: string; displayName: string }[]> {
    const ids = new Set<string>();
    for (const rows of Object.values(data)) {
      if (!Array.isArray(rows)) continue;
      for (const r of rows as { createdBy?: string }[]) if (r.createdBy) ids.add(r.createdBy);
    }
    const users = await Promise.all([...ids].map((id) => this.deps.identity.getUser(id as UserId)));
    return users.filter((u) => u !== null).map((u) => ({ id: u.id, displayName: u.displayName }));
  }

  /**
   * `adoptAuthors` (sync of shared spaces): people who created rows on other
   * devices are registered locally, so their rows keep their author.
   */
  async restoreBackup(ctx: AccessContext, backup: Backup, options: { adoptAuthors?: boolean } = {}): Promise<RestoreSummary> {
    requireScope(ctx, 'workspace:manage');
    if (options.adoptAuthors) {
      for (const a of backup.authors ?? []) {
        if (await this.deps.identity.getUser(a.id as UserId)) continue;
        await this.deps.identity.saveUser({ id: a.id as UserId, displayName: a.displayName || 'Otra persona', identityKind: 'LINKED', ...newSyncMetadata(this.deps.clock) });
      }
    }
    const repos = this.deps.store.forWorkspace(ctx);
    const fx = await loadFx(this.deps, ctx, repos);
    if (backup.baseCurrency !== fx.baseCurrency) {
      throw new DomainError(
        'CURRENCY_MISMATCH',
        `El backup usa ${backup.baseCurrency} como moneda principal y este espacio usa ${fx.baseCurrency}. Restáuralo en un espacio con la misma moneda.`,
      );
    }

    // Rows are re-homed into this workspace. The author is kept when that user
    // exists here; otherwise the restoring user becomes the author.
    const knownAuthors = new Map<string, boolean>();
    const authorFor = async (createdBy: string | undefined): Promise<string> => {
      if (!createdBy) return ctx.userId;
      if (!knownAuthors.has(createdBy)) knownAuthors.set(createdBy, !!(await this.deps.identity.getUser(createdBy as UserId)));
      return knownAuthors.get(createdBy) ? createdBy : ctx.userId;
    };
    const rehome = async <T extends Row>(rows: readonly T[]): Promise<T[]> =>
      Promise.all(rows.map(async (r) => ({ ...r, workspaceId: ctx.workspaceId, createdBy: await authorFor(r.createdBy) })));

    const incoming = {
      accounts: await rehome(backup.data.accounts),
      // Parents before children so category references always resolve.
      categories: await rehome([...backup.data.categories].sort((a, b) => Number(a.parentId !== null) - Number(b.parentId !== null))),
      tags: await rehome(backup.data.tags),
      recurringRules: await rehome(backup.data.recurringRules),
      transactions: await rehome(backup.data.transactions),
      budgets: await rehome(backup.data.budgets),
      exchangeRates: await rehome(backup.data.exchangeRates),
      assets: await rehome(backup.data.assets),
      investmentTransactions: await rehome(backup.data.investmentTransactions),
      priceSnapshots: await rehome(backup.data.priceSnapshots),
      investmentStrategies: await rehome(backup.data.investmentStrategies ?? []),
      investmentTheses:await Promise.all((backup.data.investmentTheses??[]).map(async(r)=>r.thesisDetails?{...r,workspaceId:ctx.workspaceId}:{...r,workspaceId:ctx.workspaceId,createdBy:await authorFor(r.createdBy)})),
      // Revision authors are historical evidence, even when unknown on the restoring device.
      investmentThesisRevisions:(backup.data.investmentThesisRevisions??[]).map((r)=>({...r,workspaceId:ctx.workspaceId})),
      monitoringRules: (await rehome(backup.data.monitoringRules ?? [])).map(r=>({...r,selection:{...r.selection,workspaceId:ctx.workspaceId}})),
      savedOpportunities: await rehome(backup.data.savedOpportunities ?? []),
      investmentRiskPolicies: await rehome(backup.data.investmentRiskPolicies ?? []),
      notifications: await this.rehomeNotifications(ctx, repos, await rehome(backup.data.notifications)),
      merchantRules: await rehome(backup.data.merchantRules),
      transactionImports: await rehome(backup.data.transactionImports),
      shortcutIntegrations: await rehome(backup.data.shortcutIntegrations ?? []),
    };

    const existing = {
      accounts: await repos.accounts.list(),
      categories: await repos.categories.list(),
      tags: await repos.tags.list(),
      recurringRules: await repos.recurringRules.list(),
      transactions: await repos.transactions.query({ includeDeleted: true }),
      budgets: await repos.budgets.list(),
      exchangeRates: await repos.exchangeRates.list(),
      assets: await repos.assets.list(),
      investmentTransactions: await repos.investmentTransactions.list(),
      priceSnapshots: await repos.priceSnapshots.list(),
      investmentStrategies: await repos.investmentStrategies.list(),
      investmentTheses: await repos.investmentTheses.list(),
      investmentThesisRevisions: await repos.investmentThesisRevisions.list(),
      monitoringRules: await repos.monitoringRules.list(),
      savedOpportunities: await repos.savedOpportunities.list(),
      investmentRiskPolicies: await repos.investmentRiskPolicies.list(),
      notifications: await repos.notifications.list(),
      merchantRules: await repos.merchantRules.list(),
      transactionImports: await repos.transactionImports.list(),
      shortcutIntegrations: await repos.shortcutIntegrations.list(),
    };

    // Decide the winner per id, then validate the merged result before writing.
    const plans = {} as Record<(typeof TABLES)[number], { write: Row[]; summary: RestoreTableSummary }>;
    const merged = {} as Record<(typeof TABLES)[number], Map<string, Row>>;
    for (const table of TABLES) {
      const current = new Map<string, Row>((existing[table] as Row[]).map((r) => [r.id, r]));
      const result = new Map(current);
      const write: Row[] = [];
      let inserted = 0;
      let updated = 0;
      let unchanged = 0;
      let keptNewer = 0;
      for (const row of incoming[table] as Row[]) {
        const here = current.get(row.id);
        if(here && table==='monitoringRules' && JSON.stringify(here)!==JSON.stringify(row) && (row as unknown as {version:number}).version<=(here as unknown as {version:number}).version) throw new DomainError('CONFLICT','Monitoring rule version conflict; preserve draft');
        if (here && table === 'investmentThesisRevisions' && JSON.stringify(here) !== JSON.stringify(row)) throw new DomainError('CONFLICT', 'El backup intenta reescribir revisión inmutable');
        let confirmedHeadAdvance=false;
        if (here && table === 'investmentTheses') {
          const a=(here as unknown as {thesisDetails?:{headRevisionId:string}}).thesisDetails,b=(row as unknown as {thesisDetails?:{headRevisionId:string}}).thesisDetails;
          if(a&&a.headRevisionId!==b?.headRevisionId){
            const chain=new Map([...existing.investmentThesisRevisions,...incoming.investmentThesisRevisions].map((r)=>[r.id,r]));
            const descends=(head:string,ancestor:string)=>{const seen=new Set<string>();let next:string|null=head;while(next&&!seen.has(next)){if(next===ancestor)return true;seen.add(next);next=chain.get(next)?.parentRevisionId??null;}return false;};
            if(b&&descends(b.headRevisionId,a.headRevisionId))confirmedHeadAdvance=true;
            else if(b&&descends(a.headRevisionId,b.headRevisionId)){keptNewer++;continue;}
            else throw new DomainError('CONFLICT','Head divergente; conserva borrador y reconcilia');
          }
        }
        if (!here) {
          inserted++;
          write.push(row);
          result.set(row.id, row);
        } else if (!confirmedHeadAdvance && here.updatedAt > row.updatedAt) {
          keptNewer++;
        } else if (!confirmedHeadAdvance && here.updatedAt === row.updatedAt) {
          unchanged++;
        } else {
          updated++;
          write.push(row);
          result.set(row.id, row);
        }
      }
      plans[table] = { write, summary: { inserted, updated, unchanged, keptNewer } };
      merged[table] = result;
    }
    this.validateReferences(merged);
    const revisions=merged.investmentThesisRevisions;
    for(const raw of merged.investmentTheses.values()){
      const thesis=raw as unknown as InvestmentThesis;
      if(!thesis.thesisDetails)continue;
      const head=revisions.get(thesis.thesisDetails.headRevisionId) as unknown as InvestmentThesisRevision|undefined;
      if(!head||head.thesisId!==thesis.id||head.newVersion!==thesis.thesisDetails.contentVersion||JSON.stringify(head.newContent)!==JSON.stringify(thesis.thesisDetails.content))throw new DomainError('CONFLICT','Head/revisión de tesis inconsistente');
      const seen=new Set<string>();let current=head;
      while(current.parentRevisionId){
        if(seen.has(current.id))throw new DomainError('CONFLICT','Ciclo en historial de tesis');seen.add(current.id);
        const parent=revisions.get(current.parentRevisionId) as unknown as typeof head;
        if(!parent||parent.thesisId!==thesis.id||parent.newVersion!==current.previousVersion||JSON.stringify(parent.newContent)!==JSON.stringify(current.previousContent))throw new DomainError('CONFLICT','Cadena de revisiones incompleta o incompatible');
        current=parent;
      }
      if(JSON.stringify(current.newContent)!==JSON.stringify(thesis.thesisDetails.originalThesis))throw new DomainError('CONFLICT','Original de tesis incompatible');
    }
    // FIN-002: sales that, put together with the ones already here, would sell more than the position holds are NOT
    // a reason to refuse the whole backup (that left the account without syncing): they are kept and set aside as
    // «in conflict» until the person resolves them (see `resolveInvestmentConflicts`).

    const settingsHere = await repos.settings.get();
    const settingsIncoming = backup.data.settings ? { ...backup.data.settings, workspaceId: ctx.workspaceId } : null;
    const writeSettings = !!settingsIncoming && (!settingsHere || settingsHere.updatedAt < settingsIncoming.updatedAt);

    await this.deps.store.atomically(async () => {
      for (const table of TABLES) {
        const repo = repos[table] as unknown as ScopedRepository<Row, string>;
        for (const row of plans[table].write) await repo.save(row);
      }
      if (writeSettings) await repos.settings.save(settingsIncoming!);
      await recordAudit(this.deps, ctx, repos, 'RESTORE', 'backup', ctx.workspaceId);
    });

    const tables = Object.fromEntries(TABLES.map((t) => [t, plans[t].summary])) as Record<keyof BackupData, RestoreTableSummary>;
    const sameSettings = !!settingsIncoming && !!settingsHere && settingsHere.updatedAt === settingsIncoming.updatedAt;
    (tables as Record<string, RestoreTableSummary>).settings = {
      inserted: writeSettings && !settingsHere ? 1 : 0,
      updated: writeSettings && settingsHere ? 1 : 0,
      unchanged: sameSettings ? 1 : 0,
      keptNewer: settingsIncoming && !writeSettings && !sameSettings ? 1 : 0,
    };
    return { tables, totalWritten: TABLES.reduce((n, t) => n + plans[t].write.length, 0) + (writeSettings ? 1 : 0) };
  }

  /**
   * Notifications go to their recipient when that person is a member here,
   * otherwise to the restoring user. An event this device already notified
   * (same recipient and dedupe key, different id) is skipped rather than
   * duplicated.
   */
  private async rehomeNotifications(ctx: AccessContext, repos: WorkspaceRepositories, rows: Notification[]): Promise<Notification[]> {
    const members = new Set((await this.deps.identity.listMembers(ctx.workspaceId)).map((m) => m.userId as string));
    const here = await repos.notifications.list();
    const taken = new Set(here.filter((n) => n.dedupeKey !== null).map((n) => `${n.recipientUserId}|${n.dedupeKey}`));
    const ids = new Set(here.map((n) => n.id as string));
    return rows
      .map((n) => (members.has(n.recipientUserId) ? n : { ...n, recipientUserId: ctx.userId }))
      .filter((n) => ids.has(n.id) || n.dedupeKey === null || !taken.has(`${n.recipientUserId}|${n.dedupeKey}`));
  }

  private validateReferences(m: Record<(typeof TABLES)[number], Map<string, Row>>): void {
    const missing: string[] = [];
    const need = (table: keyof typeof m, refId: unknown, what: string) => {
      if (typeof refId === 'string' && !m[table].has(refId)) missing.push(what);
    };
    for (const c of m.categories.values()) need('categories', (c as unknown as { parentId: string | null }).parentId, 'categoría padre');
    for (const r of m.recurringRules.values()) {
      const rule = r as unknown as { accountId: string; destinationAccountId: string | null; categoryId: string | null };
      need('accounts', rule.accountId, 'cuenta de un recurrente');
      need('accounts', rule.destinationAccountId, 'cuenta destino de un recurrente');
      need('categories', rule.categoryId, 'categoría de un recurrente');
    }
    for (const t of m.transactions.values()) {
      const tx = t as unknown as { accountId: string; destinationAccountId: string | null; categoryId: string | null; tagIds: string[]; recurringRuleId: string | null };
      need('accounts', tx.accountId, 'cuenta de un movimiento');
      need('accounts', tx.destinationAccountId, 'cuenta destino de un movimiento');
      need('categories', tx.categoryId, 'categoría de un movimiento');
      need('recurringRules', tx.recurringRuleId, 'recurrente de un movimiento');
      for (const tag of tx.tagIds) need('tags', tag, 'etiqueta de un movimiento');
    }
    for (const t of m.investmentTransactions.values()) {
      const tx = t as unknown as { accountId: string; assetId: string | null };
      need('accounts', tx.accountId, 'cuenta de una operación');
      need('assets', tx.assetId, 'activo de una operación');
    }
    for (const a of m.assets.values()) {
      const asset = a as unknown as Asset;
      for (const h of asset.identity?.holdings ?? []) need('accounts', h.accountId, 'cuenta del venue de un activo');
    }
    for (const s of m.priceSnapshots.values()) need('assets', (s as unknown as { assetId: string }).assetId, 'activo de un precio');
    for (const s of m.investmentStrategies.values()) {
      const r=s as unknown as {id:string;accountId:string|null;assetId:string;effectiveThesisId?:string|null};
      need('accounts',r.accountId,'cuenta de una estrategia');need('assets',r.assetId,'activo de una estrategia');
      if(r.effectiveThesisId){need('investmentTheses',r.effectiveThesisId,'tesis efectiva');const thesis=m.investmentTheses.get(r.effectiveThesisId) as unknown as InvestmentThesis;if(thesis.strategyId!==r.id||thesis.assetId!==r.assetId||thesis.accountId!==r.accountId)throw new DomainError('VALIDATION_FAILED','Asociación de tesis incompatible');}
    }
    for (const s of m.investmentTheses.values()) {
      const r = s as unknown as { strategyId: string; accountId: string | null; assetId: string };
      need('investmentStrategies', r.strategyId, 'estrategia de una tesis');
      need('accounts', r.accountId, 'cuenta de una tesis'); need('assets', r.assetId, 'activo de una tesis');
    }
    for (const r of m.investmentThesisRevisions.values()) need('investmentTheses', (r as unknown as { thesisId: string }).thesisId, 'tesis de revisión');
    for(const raw of m.monitoringRules.values()){const r=raw as unknown as MonitoringRule;if(r.assetId)need('assets',r.assetId,'activo de alerta');if(r.thesisId)need('investmentTheses',r.thesisId,'tesis de alerta');for(const a of r.selection.accountIds)need('accounts',a,'cuenta de alerta');}
    for (const r of m.savedOpportunities.values()) need('assets', (r as unknown as {assetId:string}).assetId, 'activo de oportunidad');
    for (const p of m.investmentRiskPolicies.values()) for (const id of (p as unknown as { accountIds: string[] }).accountIds) need('accounts', id, 'cuenta de una política de riesgo');
    for (const r of m.transactionImports.values()) need('transactions', (r as unknown as { transactionId: string }).transactionId, 'movimiento de una compra importada');
    for (const r of m.shortcutIntegrations.values()) need('accounts', (r as unknown as { accountId: string }).accountId, 'cuenta de una integración de Atajos');
    for (const r of m.merchantRules.values()) need('categories', (r as unknown as { categoryId: string | null }).categoryId, 'categoría de una regla de comercio');
    if (missing.length > 0) {
      throw new DomainError('VALIDATION_FAILED', `El backup está incompleto: falta ${missing[0]}${missing.length > 1 ? ` (y ${missing.length - 1} referencia(s) más)` : ''}. No se restauró nada.`);
    }
  }
}
