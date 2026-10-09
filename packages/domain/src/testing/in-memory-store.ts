import { monitoringRuleSchema,type MonitoringRule } from '../investments/intelligence/monitoring-schemas';
import { savedOpportunitySchema, type SavedOpportunity } from '../investments/intelligence/scout-schemas';
import { thesisRevisionSchema } from '../investments/intelligence/thesis-schemas';
import type { InvestmentThesisRevision } from '../investments/intelligence/thesis-schemas';
import { investmentRiskPolicySchema } from '../investments/intelligence/portfolio-schemas';
import type { InvestmentRiskPolicy } from '../investments/intelligence/portfolio-schemas';
import type { AccessContext } from '../access/access-context';
import { assertAccessContext } from '../access/access-context';
import type { AuditEvent } from '../audit/model';
import type { Budget } from '../budgets/model';
import type { IdentityRepository, User, Workspace, WorkspaceMembership } from '../identity/model';
import type { Asset, InvestmentTransaction, PriceSnapshot } from '../investments/model';
import { validateAssetIdentity } from '../investments/identity';
import type { InvestmentPositionStrategy, InvestmentThesis } from '../investments/intelligence/model';
import { investmentStrategyRowSchema, investmentThesisRowSchema } from '../investments/intelligence/schemas';
import { parseInput } from '../shared/validation';
import type { Account, Category, Tag, Transaction } from '../ledger/model';
import type { MerchantRule, ShortcutIntegration, TransactionImport } from '../imports/model';
import type { Notification, NotificationRepository } from '../notifications/model';
import type { LedgerStore, ScopedRepository, TransactionRepository, WorkspaceRepositories } from '../ledger/repositories';
import { assertOwnedBy } from '../ledger/scoping';
import type { RecurringRule } from '../recurring/model';
import type { ExchangeRate, WorkspaceSettings } from '../settings/model';
import { DomainError } from '../shared/errors';
import type { UserId, WorkspaceId } from '../shared/ids';

type Row = { readonly id: string; readonly workspaceId: WorkspaceId };

/**
 * Reference implementation of the persistence ports. Used by domain tests and
 * as the executable specification that other stores are checked against.
 * Reference checks mirror the composite (workspace_id, id) foreign keys of the
 * SQL schemas.
 */
export class InMemoryStore implements IdentityRepository, LedgerStore {
  private readonly users = new Map<string, User>();
  private readonly workspaces = new Map<string, Workspace>();
  private readonly memberships = new Map<string, WorkspaceMembership>();
  private readonly accounts = new Map<string, Account>();
  private readonly categories = new Map<string, Category>();
  private readonly tags = new Map<string, Tag>();
  private readonly transactions = new Map<string, Transaction>();
  private readonly budgets = new Map<string, Budget>();
  private readonly rules = new Map<string, RecurringRule>();
  private readonly rates = new Map<string, ExchangeRate>();
  private readonly assets = new Map<string, Asset>();
  private readonly investmentTxs = new Map<string, InvestmentTransaction>();
  private readonly prices = new Map<string, PriceSnapshot>();
  private readonly strategies = new Map<string, InvestmentPositionStrategy>();
  private readonly monitoringRules = new Map<string,MonitoringRule>();
  private readonly savedOpportunities = new Map<string,SavedOpportunity>();
  private readonly riskPolicies = new Map<string, InvestmentRiskPolicy>();
  private readonly thesisRevisions = new Map<string, InvestmentThesisRevision>();
  private readonly theses = new Map<string, InvestmentThesis>();
  private readonly settings = new Map<string, WorkspaceSettings>();
  private readonly audit: AuditEvent[] = [];
  private readonly notifications = new Map<string, Notification>();
  private readonly imports = new Map<string, TransactionImport>();
  private readonly merchantRules = new Map<string, MerchantRule>();
  private readonly integrations = new Map<string, ShortcutIntegration>();

  async getUser(id: UserId) {
    return this.users.get(id) ?? null;
  }
  async saveUser(user: User) {
    this.users.set(user.id, user);
  }
  async getWorkspace(id: WorkspaceId) {
    return this.workspaces.get(id) ?? null;
  }
  async saveWorkspace(workspace: Workspace) {
    this.workspaces.set(workspace.id, workspace);
  }
  async getMembership(workspaceId: WorkspaceId, userId: UserId) {
    for (const m of this.memberships.values()) {
      if (m.workspaceId === workspaceId && m.userId === userId) return m;
    }
    return null;
  }
  async listMembershipsForUser(userId: UserId) {
    return [...this.memberships.values()].filter((m) => m.userId === userId);
  }
  async listMembers(workspaceId: WorkspaceId) {
    return [...this.memberships.values()].filter((m) => m.workspaceId === workspaceId);
  }
  async saveMembership(membership: WorkspaceMembership) {
    const existing = await this.getMembership(membership.workspaceId, membership.userId);
    if (existing && existing.id !== membership.id) this.memberships.delete(existing.id);
    this.memberships.set(membership.id, membership);
  }

  async atomically<T>(work: () => Promise<T>): Promise<T> {
    const tables = [this.accounts, this.categories, this.tags, this.transactions, this.budgets, this.rules, this.rates, this.assets, this.investmentTxs, this.prices, this.settings, this.notifications, this.imports, this.merchantRules, this.integrations, this.strategies, this.theses, this.riskPolicies, this.thesisRevisions, this.savedOpportunities,this.monitoringRules] as Map<string, unknown>[];
    const saved = tables.map((t) => new Map(t));
    const auditLength = this.audit.length;
    try {
      return await work();
    } catch (error) {
      tables.forEach((t, i) => {
        t.clear();
        for (const [k, v] of saved[i]!) t.set(k, v);
      });
      this.audit.length = auditLength;
      throw error;
    }
  }

  forWorkspace(ctx: AccessContext): WorkspaceRepositories {
    assertAccessContext(ctx);
    const ws = ctx.workspaceId;
    const ref = (table: Map<string, Row>, id: string | null) => {
      if (id !== null) this.requireRef(table, id, ws);
    };
    const txBase = this.scoped(this.transactions, ws, (t) => {
      ref(this.accounts, t.accountId);
      ref(this.accounts, t.destinationAccountId);
      ref(this.categories, t.categoryId);
      ref(this.rules, t.recurringRuleId);
      for (const tag of t.tagIds) ref(this.tags, tag);
    });
    const transactions: TransactionRepository = {
      ...txBase,
      query: async (q) =>
        (await txBase.list())
          .filter((t) => q.includeDeleted === true || t.deletedAt === null)
          .filter((t) => q.accountId === undefined || t.accountId === q.accountId || t.destinationAccountId === q.accountId)
          .filter((t) => q.from === undefined || t.occurredOn >= q.from)
          .filter((t) => q.to === undefined || t.occurredOn <= q.to)
          .sort((a, b) => a.occurredOn.localeCompare(b.occurredOn) || a.occurredAt.localeCompare(b.occurredAt) || a.id.localeCompare(b.id)),
    };
    return {
      workspaceId: ws,
      accounts: this.scoped(this.accounts, ws),
      categories: this.scoped(this.categories, ws, (c) => ref(this.categories, c.parentId)),
      tags: this.scoped(this.tags, ws),
      transactions,
      budgets: this.scoped(this.budgets, ws),
      recurringRules: this.scoped(this.rules, ws, (r) => {
        ref(this.accounts, r.accountId);
        ref(this.accounts, r.destinationAccountId);
        ref(this.categories, r.categoryId);
      }),
      exchangeRates: this.scoped(this.rates, ws),
      assets: this.scoped(this.assets, ws, (r) => {
        validateAssetIdentity(r, [...this.accounts.values()], this.workspaces.get(ws)?.kind === 'PERSONAL');
        for (const other of this.assets.values()) if (r.deletedAt === null && other.deletedAt === null && other.id !== r.id && other.workspaceId === ws && other.symbol === r.symbol && other.currency === r.currency && other.exchange === r.exchange) throw new DomainError('CONFLICT', 'Listado ya existe');
      }),
      investmentTransactions: this.scoped(this.investmentTxs, ws, (t) => {
        ref(this.accounts, t.accountId);
        ref(this.assets, t.assetId);
      }),
      priceSnapshots: this.scoped(this.prices, ws, (p) => ref(this.assets, p.assetId)),
      investmentStrategies: this.scoped(this.strategies, ws, (r) => {
        parseInput(investmentStrategyRowSchema, r);
        if (this.workspaces.get(ws)?.kind !== 'PERSONAL') throw new DomainError('FORBIDDEN', 'Solo espacios personales');
        ref(this.assets, r.assetId);
        ref(this.accounts, r.accountId);
        if (r.accountId !== null && this.accounts.get(r.accountId)?.type !== 'BROKERAGE') throw new DomainError('VALIDATION_FAILED', 'Cuenta no es broker');
        for (const other of this.strategies.values()) {
          if (r.deletedAt === null && other.deletedAt === null && other.id !== r.id && other.workspaceId === ws && other.accountId === r.accountId && other.assetId === r.assetId) throw new DomainError('CONFLICT', 'Estrategia ya existe');
        }
      }),
      monitoringRules:{get:async(id)=>{const r=this.monitoringRules.get(id);return r?.workspaceId===ws?r:null;},list:async()=>[...this.monitoringRules.values()].filter(r=>r.workspaceId===ws),save:async(r)=>{monitoringRuleSchema.parse(r);if(r.workspaceId!==ws||this.workspaces.get(ws)?.kind!=='PERSONAL')throw new DomainError('FORBIDDEN','Personal monitoring only');if(r.assetId)ref(this.assets,r.assetId);if(r.thesisId)ref(this.theses,r.thesisId);for(const a of r.selection.accountIds){ref(this.accounts,a);if(this.accounts.get(a)?.type!=='BROKERAGE')throw new DomainError('FORBIDDEN','BROKERAGE required');}const old=this.monitoringRules.get(r.id);if(old&&(old.workspaceId!==ws||r.version<old.version||r.version===old.version&&JSON.stringify(old)!==JSON.stringify(r)))throw new DomainError('CONFLICT','Rule version conflict');this.monitoringRules.set(r.id,r);}},
      savedOpportunities: this.scoped(this.savedOpportunities,ws,(r)=>{parseInput(savedOpportunitySchema,r);const old=this.savedOpportunities.get(r.id);if(old&&(old.assetId!==r.assetId||old.category!==r.category))throw new DomainError('CONFLICT','Identidad de oportunidad inmutable');ref(this.assets,r.assetId);if(this.workspaces.get(ws)?.kind!=='PERSONAL')throw new DomainError('FORBIDDEN','Solo espacios personales');for(const other of this.savedOpportunities.values())if(other.id!==r.id&&other.workspaceId===ws&&other.assetId===r.assetId&&other.category===r.category&&other.deletedAt===null&&r.deletedAt===null)throw new DomainError('CONFLICT','Oportunidad guardada duplicada');}),
      investmentRiskPolicies: this.scoped(this.riskPolicies, ws, (r) => {
        parseInput(investmentRiskPolicySchema, r);
        if (this.workspaces.get(ws)?.kind !== 'PERSONAL') throw new DomainError('FORBIDDEN', 'Solo espacios personales');
        for (const id of r.accountIds) { ref(this.accounts, id); if (this.accounts.get(id)?.type !== 'BROKERAGE') throw new DomainError('FORBIDDEN', 'Cuenta no brokerage'); }
      }),
      investmentThesisRevisions: this.scoped(this.thesisRevisions, ws, (r) => {
        parseInput(thesisRevisionSchema, r); ref(this.theses, r.thesisId);
        if (this.workspaces.get(ws)?.kind !== 'PERSONAL') throw new DomainError('FORBIDDEN', 'Solo espacios personales');
        const old = this.thesisRevisions.get(r.id);
        if (old && JSON.stringify(old) !== JSON.stringify(r)) throw new DomainError('CONFLICT', 'Revisión inmutable');
        for (const other of this.thesisRevisions.values()) if (other.id !== r.id && other.thesisId === r.thesisId && other.revisionNumber === r.revisionNumber) throw new DomainError('CONFLICT', 'Revision number duplicado');
      }),
      investmentTheses: this.scoped(this.theses, ws, (r) => {
        parseInput(investmentThesisRowSchema, r);
        if (this.workspaces.get(ws)?.kind !== 'PERSONAL') throw new DomainError('FORBIDDEN', 'Solo espacios personales');
        ref(this.assets, r.assetId); ref(this.accounts, r.accountId); ref(this.strategies, r.strategyId);
        const strategy = this.strategies.get(r.strategyId)!;
        if (strategy.accountId !== r.accountId || strategy.assetId !== r.assetId) throw new DomainError('VALIDATION_FAILED', 'Tesis de otra posición');
        if (this.assets.get(r.assetId)?.currency !== r.currency) throw new DomainError('CURRENCY_MISMATCH', 'Moneda distinta');
      }),
      settings: {
        get: async () => this.settings.get(ws) ?? null,
        save: async (s) => {
          if (s.workspaceId !== ws) throw new DomainError('FORBIDDEN', 'El registro pertenece a otro espacio');
          ref(this.accounts, s.defaultAccountId);
          this.settings.set(ws, s);
        },
      },
      audit: {
        append: async (e) => {
          if (e.workspaceId !== ws) throw new DomainError('FORBIDDEN', 'El registro pertenece a otro espacio');
          this.audit.push(e);
        },
        list: async (limit) => this.audit.filter((e) => e.workspaceId === ws).slice(-limit).reverse(),
      },
      notifications: this.notificationRepo(ws),
      // Mirrors UNIQUE (workspace_id, integration_id, external_event_id) and FK to transactions.
      transactionImports: this.scoped(this.imports, ws, (r) => {
        ref(this.transactions, r.transactionId);
        for (const other of this.imports.values()) {
          if (other.id !== r.id && other.workspaceId === ws && other.integrationId === r.integrationId && other.externalEventId === r.externalEventId) {
            throw new DomainError('CONFLICT', 'El registro ya existe');
          }
        }
      }),
      // Mirrors UNIQUE (workspace_id, pattern).
      merchantRules: this.scoped(this.merchantRules, ws, (r) => {
        ref(this.categories, r.categoryId);
        for (const other of this.merchantRules.values()) {
          if (other.id !== r.id && other.workspaceId === ws && other.pattern === r.pattern) throw new DomainError('CONFLICT', 'El registro ya existe');
        }
      }),
      shortcutIntegrations: this.scoped(this.integrations, ws, (i) => ref(this.accounts, i.accountId)),
    };
  }

  private notificationRepo(ws: WorkspaceId): NotificationRepository {
    // Mirrors the (workspace_id, recipient_user_id) → workspace_members foreign key.
    const base = this.scoped(this.notifications, ws, (n) => {
      if (!this.listMembersSync(ws).some((m) => m.userId === n.recipientUserId)) {
        throw new DomainError('FORBIDDEN', 'El destinatario no pertenece a este espacio');
      }
    });
    const mine = (recipient: UserId) =>
      [...this.notifications.values()]
        .filter((n) => n.workspaceId === ws && n.recipientUserId === recipient && n.deletedAt === null)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id));
    return {
      get: base.get,
      list: base.list,
      save: base.save,
      listFor: async (recipient, options = {}) => {
        const rows = mine(recipient).filter((n) => !options.unreadOnly || n.readAt === null);
        return options.limit === undefined ? rows : rows.slice(0, options.limit);
      },
      countUnread: async (recipient) => mine(recipient).filter((n) => n.readAt === null).length,
      insertOnce: async (n) => {
        const taken = [...this.notifications.values()].some(
          (x) => x.workspaceId === ws && x.recipientUserId === n.recipientUserId && n.dedupeKey !== null && x.dedupeKey === n.dedupeKey,
        );
        if (taken) return false;
        await base.save(n);
        return true;
      },
    };
  }

  private listMembersSync(ws: WorkspaceId): WorkspaceMembership[] {
    return [...this.memberships.values()].filter((m) => m.workspaceId === ws);
  }

  private scoped<T extends Row>(
    table: Map<string, T>,
    workspaceId: WorkspaceId,
    checkRefs: (entity: T) => void = () => {},
  ): ScopedRepository<T, T['id'] & string> {
    return {
      get: async (id) => {
        const row = table.get(id);
        return row && row.workspaceId === workspaceId ? row : null;
      },
      list: async () => [...table.values()].filter((row) => row.workspaceId === workspaceId),
      save: async (entity) => {
        assertOwnedBy(entity, workspaceId);
        const existing = table.get(entity.id);
        if (existing && existing.workspaceId !== workspaceId) {
          throw new DomainError('FORBIDDEN', 'El registro pertenece a otro espacio');
        }
        checkRefs(entity);
        table.set(entity.id, entity);
      },
    };
  }

  private requireRef(table: Map<string, Row>, id: string, workspaceId: WorkspaceId): void {
    if (table.get(id)?.workspaceId !== workspaceId) {
      throw new DomainError('FORBIDDEN', 'Referencia a un registro de otro espacio');
    }
  }
}
