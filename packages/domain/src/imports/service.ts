import { z } from 'zod';
import type { AccessContext } from '../access/access-context';
import { assertAccessContext, hasScope, requireScope } from '../access/access-context';
import type { LedgerServiceDeps } from '../ledger/deps';
import { loadFx, recordAudit, touch } from '../ledger/deps';
import type { Account, Transaction } from '../ledger/model';
import type { WorkspaceRepositories } from '../ledger/repositories';
import { TransactionService } from '../ledger/transaction-service';
import type { Notification } from '../notifications/model';
import { publishNotification } from '../notifications/service';
import { toLocalDate } from '../shared/dates';
import { DomainError, isDomainError } from '../shared/errors';
import type { AccountId, CategoryId, MerchantRuleId, ShortcutIntegrationId, TransactionId, TransactionImportId } from '../shared/ids';
import { formatMoneyLabel, parseMoney } from '../shared/money';
import { newSyncMetadata } from '../shared/sync';
import { parseInput } from '../shared/validation';
import type { NormalizedMerchant } from './merchant';
import { DEFAULT_AUTO_CONFIRM_THRESHOLD, classifyMerchant, merchantKey, normalizeMerchantName, ruleMatches } from './merchant';
import type { MerchantRule, ShortcutIntegration, TransactionImport } from './model';
import { cardKey, matchCardAccount } from './model';
import type { ParsedShortcutEvent } from './schemas';
import { parseShortcutEvent, safeText } from './schemas';

const merchantRuleInput = z.object({
  merchant: z.string().trim().min(1, 'Escribe el comercio').max(120),
  categoryId: z.string(),
  applyToExisting: z.boolean().default(false),
});

/** Same amount and merchant from the same integration this close together is the same purchase. */
export const SECONDARY_DEDUPE_WINDOW_MS = 2 * 60_000;

export type ImportResult =
  | { readonly status: 'CREATED'; readonly transaction: Transaction; readonly record: TransactionImport; readonly notification: Notification | null }
  | { readonly status: 'DUPLICATE'; readonly transaction: Transaction; readonly record: TransactionImport; readonly reason: 'EVENT_ID' | 'SIMILAR' }
  | { readonly status: 'TEST' }
  | { readonly status: 'REJECTED'; readonly reason: string };

export interface ImportOptions {
  readonly autoConfirmThreshold?: number;
  readonly maxAmount?: number;
  /** When the relay received it (defaults to now). */
  readonly receivedAt?: string;
}

function canImport(ctx: AccessContext): void {
  assertAccessContext(ctx);
  if (!hasScope(ctx, 'transactions:write') && !hasScope(ctx, 'shortcuts:import')) {
    throw new DomainError('FORBIDDEN', 'No tienes permiso para realizar esta acción');
  }
}

/**
 * TransactionImportService: turns an iOS Shortcut event into a normal
 * expense. Idempotent by event id, deduplicates near-identical purchases,
 * normalises the merchant, classifies with an explicit confidence and marks
 * the result AUTO_CONFIRMED or NEEDS_REVIEW. The movement is written by
 * TransactionService (the single write path), so budgets, alerts and every
 * figure update as for any expense. Never stores card data.
 */
export class TransactionImportService {
  private readonly transactions: TransactionService;

  constructor(private readonly deps: LedgerServiceDeps) {
    this.transactions = new TransactionService(deps);
  }

  async import(ctx: AccessContext, integrationId: ShortcutIntegrationId, raw: unknown, options: ImportOptions = {}): Promise<ImportResult> {
    canImport(ctx);
    const repos = this.deps.store.forWorkspace(ctx);
    const found = await repos.shortcutIntegrations.get(integrationId);
    if (!found || found.deletedAt !== null || found.disconnectedAt !== null) {
      throw new DomainError('NOT_FOUND', 'Integración no encontrada o desconectada');
    }
    let integration = found;
    const now = this.deps.clock.now();
    const receivedAt = options.receivedAt ?? now.toISOString();
    let event: ParsedShortcutEvent;
    try {
      event = parseShortcutEvent(raw, { maxAmount: options.maxAmount, now });
    } catch (error) {
      await recordAudit(this.deps, ctx, repos, 'SHORTCUT_TRANSACTION_REJECTED', 'shortcut_integration', integration.id);
      throw error;
    }

    if (event.isTest) {
      await repos.shortcutIntegrations.save(touch(integration, this.deps.clock, { lastTestAt: receivedAt }));
      await recordAudit(this.deps, ctx, repos, 'SHORTCUT_TEST_RECEIVED', 'shortcut_integration', integration.id);
      return { status: 'TEST' };
    }

    const imports = (await repos.transactionImports.list()).filter((r) => r.integrationId === integration.id && r.deletedAt === null);
    const same = imports.find((r) => r.externalEventId === event.eventId);
    if (same) return this.duplicate(ctx, repos, integration, same, 'EVENT_ID');

    // The card it was paid with picks the account (when assigned); otherwise the integration's.
    let mapped = event.card ? integration.cardAccounts.find((c) => cardKey(c.card) === cardKey(event.card!)) : undefined;
    // A card seen for the first time: assigned by itself when its name (or last four digits) points
    // to exactly one account, so a credit card purchase does not land in the default account.
    if (event.card && !mapped && integration.cardAccounts.length < 20) {
      const live = (await repos.accounts.list()).filter((a) => a.deletedAt === null && a.archivedAt === null && a.purpose === null);
      const guess = matchCardAccount(event.card, live);
      if (guess && guess.id !== integration.accountId) {
        mapped = { card: event.card.trim().slice(0, 80), accountId: guess.id };
        integration = touch(integration, this.deps.clock, { cardAccounts: [...integration.cardAccounts, mapped] });
        await repos.shortcutIntegrations.save(integration);
      }
    }
    const byCard = mapped ? await repos.accounts.get(mapped.accountId) : null;
    const account = byCard && byCard.deletedAt === null && byCard.archivedAt === null ? byCard : await repos.accounts.get(integration.accountId);
    if (!account || account.deletedAt !== null || account.archivedAt !== null) {
      return this.reject(ctx, repos, integration, 'La cuenta asignada a este atajo ya no existe. Elige otra en Configuración → Integraciones.');
    }
    const currency = event.currency ?? account.currency;
    if (currency !== account.currency) {
      return this.reject(
        ctx,
        repos,
        integration,
        `Recibimos una compra en ${currency} y ${account.name} es en ${account.currency}. Regístrala a mano en la cuenta correcta.`,
        { amount: event.amount, currency, merchant: event.merchant },
      );
    }
    const amountMinor = parseMoney(event.amount, account.currency).amountMinor;
    const merchant = normalizeMerchantName(event.merchant);
    const occurredAt = event.occurredAt ?? receivedAt;

    const similar = await this.findSimilar(repos, imports, amountMinor, merchant, occurredAt);
    if (similar) return this.duplicate(ctx, repos, integration, similar, 'SIMILAR');

    const fx = await loadFx(this.deps, ctx, repos);
    const [merchantRules, transactions, categories] = await Promise.all([repos.merchantRules.list(), repos.transactions.query({}), repos.categories.list()]);
    const suggestion = classifyMerchant(merchant, { merchantRules, transactions, categories }, { today: toLocalDate(new Date(occurredAt)), baseCurrency: fx.baseCurrency });
    const threshold = options.autoConfirmThreshold ?? DEFAULT_AUTO_CONFIRM_THRESHOLD;
    const confident = suggestion.categoryId !== null && (suggestion.confidence ?? 0) >= threshold;
    // With «Registro automático» nothing waits for review: the best guess is used even when Siena is not sure.
    const auto = integration.autoRegister;
    const status = (merchant && confident) || auto ? 'AUTO_CONFIRMED' : 'NEEDS_REVIEW';
    const location = integration.saveLocation ? event.location : null;

    try {
      return await this.deps.store.atomically(async () => {
        const transaction = await this.transactions.importExpense(ctx, {
          accountId: account.id,
          categoryId: confident || auto ? suggestion.categoryId : null,
          merchantName: merchant?.name ?? null,
          amount: event.amount,
          currency: account.currency,
          occurredAt,
          note: null,
        });
        const record: TransactionImport = {
          id: this.deps.ids.next() as TransactionImportId,
          workspaceId: ctx.workspaceId,
          createdBy: ctx.userId,
          transactionId: transaction.id,
          integrationId: integration.id,
          externalEventId: event.eventId,
          importStatus: status,
          reviewedAt: null,
          paymentMethod: event.paymentMethod,
          rawMerchant: event.merchant,
          suggestedCategoryId: confident || auto ? null : suggestion.categoryId,
          categoryConfidence: suggestion.confidence,
          latitude: location?.latitude ?? null,
          longitude: location?.longitude ?? null,
          locationAccuracy: location?.accuracy ?? null,
          formattedAddress: location?.formattedAddress ?? null,
          receivedAt,
          cardName: event.card,
          ...newSyncMetadata(this.deps.clock),
        };
        await repos.transactionImports.save(record);
        await repos.shortcutIntegrations.save(touch(integration, this.deps.clock, { lastEventAt: receivedAt }));
        await recordAudit(this.deps, ctx, repos, 'SHORTCUT_TRANSACTION_RECEIVED', 'transaction', transaction.id);
        const notification = integration.notify ? await this.notify(ctx, repos, transaction, account, merchant, status) : null;
        return { status: 'CREATED' as const, transaction, record, notification };
      });
    } catch (error) {
      // Two deliveries racing: the unique (integration, event id) decides.
      if (isDomainError(error) && error.code === 'CONFLICT') {
        const winner = (await repos.transactionImports.list()).find((r) => r.integrationId === integration.id && r.externalEventId === event.eventId);
        if (winner) return this.duplicate(ctx, repos, integration, winner, 'EVENT_ID');
      }
      throw error;
    }
  }

  /** Imports waiting for the person (NEEDS_REVIEW and not reviewed), newest first. */
  async pendingReviews(ctx: AccessContext): Promise<{ record: TransactionImport; transaction: Transaction }[]> {
    requireScope(ctx, 'transactions:read');
    const repos = this.deps.store.forWorkspace(ctx);
    const [imports, transactions] = await Promise.all([repos.transactionImports.list(), repos.transactions.query({})]);
    const byId = new Map(transactions.map((t) => [t.id, t]));
    return imports
      .filter((r) => r.deletedAt === null && r.importStatus === 'NEEDS_REVIEW' && r.reviewedAt === null && byId.has(r.transactionId))
      .map((record) => ({ record, transaction: byId.get(record.transactionId)! }))
      .sort((a, b) => b.record.receivedAt.localeCompare(a.record.receivedAt));
  }

  async forTransaction(ctx: AccessContext, transactionId: TransactionId): Promise<TransactionImport | null> {
    requireScope(ctx, 'transactions:read');
    return (await this.deps.store.forWorkspace(ctx).transactionImports.list()).find((r) => r.transactionId === transactionId && r.deletedAt === null) ?? null;
  }

  async forEvent(ctx: AccessContext, externalEventId: string): Promise<TransactionImport | null> {
    requireScope(ctx, 'transactions:read');
    return (await this.deps.store.forWorkspace(ctx).transactionImports.list()).find((r) => r.externalEventId === externalEventId && r.deletedAt === null) ?? null;
  }

  /**
   * "Revisar compra" → Confirmar. Applies the chosen category and merchant
   * name, marks the import reviewed and learns a USER merchant rule so the
   * next purchase there is classified the same way.
   */
  async confirm(ctx: AccessContext, transactionId: TransactionId, changes: { categoryId?: string | null; merchantName?: string | null } = {}): Promise<Transaction> {
    requireScope(ctx, 'transactions:write');
    const repos = this.deps.store.forWorkspace(ctx);
    const record = (await repos.transactionImports.list()).find((r) => r.transactionId === transactionId && r.deletedAt === null);
    const tx = await repos.transactions.get(transactionId);
    if (!record || !tx || tx.deletedAt !== null) throw new DomainError('NOT_FOUND', 'Compra no encontrada');
    const categoryId = changes.categoryId === undefined ? tx.categoryId ?? record.suggestedCategoryId : changes.categoryId;
    const merchantName = changes.merchantName === undefined ? tx.merchantName : changes.merchantName?.trim() || null;
    return this.deps.store.atomically(async () => {
      let updated = tx;
      if (categoryId !== tx.categoryId || merchantName !== tx.merchantName) {
        updated = await this.transactions.updateTransaction(ctx, tx.id, { categoryId, merchantName });
      }
      await repos.transactionImports.save(touch(record, this.deps.clock, { reviewedAt: this.deps.clock.now().toISOString() }));
      if (merchantName && categoryId) await this.learn(ctx, repos, merchantName, record.rawMerchant, categoryId as CategoryId);
      // The "detected purchase" notification is done too.
      for (const n of await repos.notifications.listFor(ctx.userId, { unreadOnly: true })) {
        if (n.relatedEntityType === 'transaction' && n.relatedEntityId === tx.id) {
          await repos.notifications.save(touch(n, this.deps.clock, { readAt: this.deps.clock.now().toISOString() }));
        }
      }
      return updated;
    });
  }

  /** Removes the stored location of one purchase. */
  async clearLocation(ctx: AccessContext, transactionId: TransactionId): Promise<void> {
    requireScope(ctx, 'transactions:write');
    const repos = this.deps.store.forWorkspace(ctx);
    const record = (await repos.transactionImports.list()).find((r) => r.transactionId === transactionId);
    if (record && record.latitude !== null) await repos.transactionImports.save(touch(record, this.deps.clock, noLocation));
  }

  /** Removes every stored purchase location. Returns how many were erased. */
  async clearAllLocations(ctx: AccessContext): Promise<number> {
    requireScope(ctx, 'transactions:write');
    const repos = this.deps.store.forWorkspace(ctx);
    return this.deps.store.atomically(async () => {
      const withLocation = (await repos.transactionImports.list()).filter((r) => r.latitude !== null || r.formattedAddress !== null);
      for (const r of withLocation) await repos.transactionImports.save(touch(r, this.deps.clock, noLocation));
      return withLocation.length;
    });
  }

  async merchantRules(ctx: AccessContext): Promise<MerchantRule[]> {
    requireScope(ctx, 'categories:read');
    return (await this.deps.store.forWorkspace(ctx).merchantRules.list())
      .filter((r) => r.deletedAt === null)
      .sort((a, b) => Number(b.source === 'USER') - Number(a.source === 'USER') || a.normalizedMerchant.localeCompare(b.normalizedMerchant));
  }

  /**
   * «Reglas de categorización»: creates or edits a rule «when the merchant
   * says X, the category is Y». It matches the whole name or whole words in
   * it («oxxo» also matches «OXXO INSURGENTES 12»). With `applyToExisting`,
   * past expenses that match are recategorized too.
   */
  async saveMerchantRule(
    ctx: AccessContext,
    input: z.input<typeof merchantRuleInput>,
    id: MerchantRuleId | null = null,
  ): Promise<{ rule: MerchantRule; recategorized: number }> {
    requireScope(ctx, 'categories:write');
    const data = parseInput(merchantRuleInput, input);
    const repos = this.deps.store.forWorkspace(ctx);
    const pattern = merchantKey(data.merchant);
    if (pattern.length < 2) throw new DomainError('VALIDATION_FAILED', 'Escribe el nombre del comercio (al menos 2 letras o números)');
    const category = await repos.categories.get(data.categoryId as CategoryId);
    if (!category || category.deletedAt !== null || category.kind !== 'EXPENSE') throw new DomainError('VALIDATION_FAILED', 'Elige una categoría de gasto');
    const all = await repos.merchantRules.list();
    const current = id ? all.find((r) => r.id === id && r.deletedAt === null) : null;
    if (id && !current) throw new DomainError('NOT_FOUND', 'Regla no encontrada');
    const samePattern = all.find((r) => r.pattern === pattern && r.id !== id);
    if (samePattern && samePattern.deletedAt === null && current) throw new DomainError('CONFLICT', `Ya tienes una regla para «${samePattern.normalizedMerchant}»`);
    const name = data.merchant.trim().replace(/\s+/g, ' ');
    return this.deps.store.atomically(async () => {
      // One rule per merchant: a new rule for a merchant that already has (or had) one updates it.
      // Editing into a pattern that a deleted rule still holds (UNIQUE per space): revive that one instead.
      const target = samePattern ?? current ?? null;
      if (current && samePattern) {
        await repos.merchantRules.save(touch(current, this.deps.clock, { deletedAt: this.deps.clock.now().toISOString() }));
      }
      let rule: MerchantRule;
      if (target) {
        rule = touch(target, this.deps.clock, { pattern, normalizedMerchant: name, categoryId: category.id, source: 'USER', deletedAt: null });
        await repos.merchantRules.save(rule);
        await recordAudit(this.deps, ctx, repos, 'UPDATE', 'merchant_rule', rule.id);
      } else {
        rule = {
          id: this.deps.ids.next() as MerchantRuleId,
          workspaceId: ctx.workspaceId,
          createdBy: ctx.userId,
          pattern,
          normalizedMerchant: name,
          categoryId: category.id,
          source: 'USER',
          hits: 0,
          ...newSyncMetadata(this.deps.clock),
        };
        await repos.merchantRules.save(rule);
        await recordAudit(this.deps, ctx, repos, 'CREATE', 'merchant_rule', rule.id);
      }
      let recategorized = 0;
      if (data.applyToExisting) {
        requireScope(ctx, 'transactions:write');
        for (const tx of await repos.transactions.query({})) {
          if (tx.type !== 'EXPENSE' || !tx.merchantName || tx.categoryId === category.id) continue;
          if (!ruleMatches(pattern, merchantKey(tx.merchantName))) continue;
          await this.transactions.updateTransaction(ctx, tx.id, { categoryId: category.id });
          recategorized++;
        }
      }
      return { rule, recategorized };
    });
  }

  async deleteMerchantRule(ctx: AccessContext, id: MerchantRuleId): Promise<void> {
    requireScope(ctx, 'categories:write');
    const repos = this.deps.store.forWorkspace(ctx);
    const rule = await repos.merchantRules.get(id);
    if (!rule || rule.deletedAt !== null) throw new DomainError('NOT_FOUND', 'Regla no encontrada');
    await repos.merchantRules.save(touch(rule, this.deps.clock, { deletedAt: this.deps.clock.now().toISOString() }));
    await recordAudit(this.deps, ctx, repos, 'DELETE', 'merchant_rule', id);
  }

  private async learn(ctx: AccessContext, repos: WorkspaceRepositories, merchantName: string, rawMerchant: string | null, categoryId: CategoryId): Promise<void> {
    const normalized = normalizeMerchantName(merchantName);
    if (!normalized) return;
    const keys = new Set([normalized.key, ...(rawMerchant ? [normalizeMerchantName(rawMerchant)?.key ?? ''] : [])].filter(Boolean));
    const rules = await repos.merchantRules.list();
    for (const key of keys) {
      const existing = rules.find((r) => r.pattern === key);
      if (existing) {
        await repos.merchantRules.save(touch(existing, this.deps.clock, { categoryId, normalizedMerchant: normalized.name, source: 'USER', hits: existing.hits + 1, deletedAt: null }));
      } else {
        await repos.merchantRules.save({
          id: this.deps.ids.next() as MerchantRuleId,
          workspaceId: ctx.workspaceId,
          createdBy: ctx.userId,
          pattern: key,
          normalizedMerchant: normalized.name,
          categoryId,
          source: 'USER',
          hits: 1,
          ...newSyncMetadata(this.deps.clock),
        });
      }
    }
  }

  private async findSimilar(
    repos: WorkspaceRepositories,
    imports: readonly TransactionImport[],
    amountMinor: bigint,
    merchant: NormalizedMerchant | null,
    occurredAt: string,
  ): Promise<TransactionImport | null> {
    const at = Date.parse(occurredAt);
    for (const r of imports) {
      const tx = await repos.transactions.get(r.transactionId);
      if (!tx || tx.deletedAt !== null || tx.amountMinor !== amountMinor) continue;
      if (Math.abs(Date.parse(tx.occurredAt) - at) > SECONDARY_DEDUPE_WINDOW_MS) continue;
      const theirs = tx.merchantName ? merchantKey(tx.merchantName) : null;
      if ((merchant?.key ?? null) === theirs) return r;
    }
    return null;
  }

  private async duplicate(
    ctx: AccessContext,
    repos: WorkspaceRepositories,
    integration: ShortcutIntegration,
    record: TransactionImport,
    reason: 'EVENT_ID' | 'SIMILAR',
  ): Promise<ImportResult> {
    const transaction = await repos.transactions.get(record.transactionId);
    await recordAudit(this.deps, ctx, repos, 'SHORTCUT_TRANSACTION_DUPLICATE', 'shortcut_integration', integration.id);
    if (!transaction) throw new DomainError('NOT_FOUND', 'Compra no encontrada');
    return { status: 'DUPLICATE', transaction, record, reason };
  }

  private async reject(
    ctx: AccessContext,
    repos: WorkspaceRepositories,
    integration: ShortcutIntegration,
    reason: string,
    detail?: { amount: string; currency: string; merchant: string | null },
  ): Promise<ImportResult> {
    await this.deps.store.atomically(async () => {
      await recordAudit(this.deps, ctx, repos, 'SHORTCUT_TRANSACTION_REJECTED', 'shortcut_integration', integration.id);
      await publishNotification(this.deps, ctx, repos, {
        type: 'SYSTEM',
        title: detail ? `No pudimos registrar un gasto en ${detail.currency}` : 'No pudimos registrar una compra',
        message: reason,
        relatedEntityType: 'shortcut_integration',
        relatedEntityId: integration.id,
        metadata: detail ? { amount: detail.amount, currency: detail.currency, merchant: detail.merchant } : {},
      });
    });
    return { status: 'REJECTED', reason };
  }

  private async notify(
    ctx: AccessContext,
    repos: WorkspaceRepositories,
    tx: Transaction,
    account: Account,
    merchant: NormalizedMerchant | null,
    status: 'AUTO_CONFIRMED' | 'NEEDS_REVIEW',
  ): Promise<Notification | null> {
    const [n] = await publishNotification(this.deps, ctx, repos, {
      type: 'TRANSACTION_IMPORTED',
      title: `Siena detectó un gasto de ${formatMoneyLabel(tx.amountMinor, tx.currency)}`,
      message: [merchant?.name ?? 'Comercio sin nombre', account.name, status === 'NEEDS_REVIEW' ? 'Toca para revisar' : null].filter(Boolean).join(' · '),
      relatedEntityType: 'transaction',
      relatedEntityId: tx.id,
      dedupeKey: `import:${tx.id}`,
      metadata: { importStatus: status, amountMinor: tx.amountMinor.toString(), currency: tx.currency },
    });
    return n ?? null;
  }
}

const noLocation = { latitude: null, longitude: null, locationAccuracy: null, formattedAddress: null } as const;

const integrationInput = z.object({
  name: safeText(60).pipe(z.string().min(1, 'Ponle un nombre')),
  accountId: z.string().min(1),
  saveLocation: z.boolean().default(false),
  notify: z.boolean().default(true),
  autoRegister: z.boolean().default(false),
  relayUrl: z.string().url().max(200).nullable().optional(),
  remoteIntegrationId: z.string().max(100).nullable().optional(),
  tokenPreview: z.string().max(8).nullable().optional(),
});

/** Phone-side configuration of iOS Shortcuts integrations. */
export class ShortcutIntegrationService {
  constructor(private readonly deps: LedgerServiceDeps) {}

  async list(ctx: AccessContext): Promise<ShortcutIntegration[]> {
    requireScope(ctx, 'integrations:manage');
    return (await this.deps.store.forWorkspace(ctx).shortcutIntegrations.list()).filter((i) => i.deletedAt === null);
  }

  async active(ctx: AccessContext): Promise<ShortcutIntegration | null> {
    return (await this.list(ctx)).find((i) => i.disconnectedAt === null) ?? null;
  }

  async connect(ctx: AccessContext, input: z.input<typeof integrationInput>): Promise<ShortcutIntegration> {
    requireScope(ctx, 'integrations:manage');
    const data = parseInput(integrationInput, input);
    const repos = this.deps.store.forWorkspace(ctx);
    await this.requireExpenseAccount(repos, data.accountId);
    const now = this.deps.clock.now().toISOString();
    const integration: ShortcutIntegration = {
      id: this.deps.ids.next() as ShortcutIntegrationId,
      workspaceId: ctx.workspaceId,
      createdBy: ctx.userId,
      name: data.name,
      accountId: data.accountId as AccountId,
      saveLocation: data.saveLocation,
      notify: data.notify,
      autoRegister: data.autoRegister,
      relayUrl: data.relayUrl ?? null,
      remoteIntegrationId: data.remoteIntegrationId ?? null,
      tokenPreview: data.tokenPreview ?? null,
      connectedAt: now,
      disconnectedAt: null,
      lastEventAt: null,
      lastTestAt: null,
      cardAccounts: [],
      ...newSyncMetadata(this.deps.clock),
    };
    await this.deps.store.atomically(async () => {
      await repos.shortcutIntegrations.save(integration);
      await recordAudit(this.deps, ctx, repos, 'SHORTCUT_CONNECTED', 'shortcut_integration', integration.id);
      if (integration.tokenPreview) await recordAudit(this.deps, ctx, repos, 'SHORTCUT_TOKEN_CREATED', 'shortcut_integration', integration.id);
    });
    return integration;
  }

  async update(ctx: AccessContext, id: ShortcutIntegrationId, patch: { accountId?: string; saveLocation?: boolean; notify?: boolean; autoRegister?: boolean; name?: string }): Promise<ShortcutIntegration> {
    requireScope(ctx, 'integrations:manage');
    const repos = this.deps.store.forWorkspace(ctx);
    const current = await this.require(repos, id);
    if (patch.accountId) await this.requireExpenseAccount(repos, patch.accountId);
    const data = parseInput(integrationInput.partial(), patch);
    const updated = touch(current, this.deps.clock, {
      ...(data.name !== undefined ? { name: data.name } : {}),
      ...(data.accountId !== undefined ? { accountId: data.accountId as AccountId } : {}),
      ...(data.saveLocation !== undefined ? { saveLocation: data.saveLocation } : {}),
      ...(data.notify !== undefined ? { notify: data.notify } : {}),
      ...(data.autoRegister !== undefined ? { autoRegister: data.autoRegister } : {}),
    });
    await repos.shortcutIntegrations.save(updated);
    return updated;
  }

  /** Wallet cards seen in purchases, with how many and the account each one goes to. */
  async detectedCards(ctx: AccessContext, id: ShortcutIntegrationId): Promise<{ card: string; purchases: number; accountId: AccountId }[]> {
    requireScope(ctx, 'integrations:manage');
    const repos = this.deps.store.forWorkspace(ctx);
    const integration = await this.require(repos, id);
    const seen = new Map<string, { card: string; purchases: number }>();
    for (const r of await repos.transactionImports.list()) {
      if (r.deletedAt !== null || r.integrationId !== id || !r.cardName) continue;
      const k = cardKey(r.cardName);
      const e = seen.get(k) ?? { card: r.cardName, purchases: 0 };
      seen.set(k, { card: e.card, purchases: e.purchases + 1 });
    }
    for (const c of integration.cardAccounts) if (!seen.has(cardKey(c.card))) seen.set(cardKey(c.card), { card: c.card, purchases: 0 });
    return [...seen.entries()]
      .map(([k, e]) => ({ ...e, accountId: integration.cardAccounts.find((c) => cardKey(c.card) === k)?.accountId ?? integration.accountId }))
      .sort((a, b) => b.purchases - a.purchases || a.card.localeCompare(b.card));
  }

  /**
   * Sends a Wallet card's purchases to an account. Those already recorded from
   * that card move too (they had landed in the default account).
   */
  async assignCard(ctx: AccessContext, id: ShortcutIntegrationId, card: string, accountId: string): Promise<{ integration: ShortcutIntegration; moved: number }> {
    requireScope(ctx, 'integrations:manage');
    const repos = this.deps.store.forWorkspace(ctx);
    const current = await this.require(repos, id);
    const account = await this.requireExpenseAccount(repos, accountId);
    const name = card.trim().slice(0, 80);
    if (!name) throw new DomainError('VALIDATION_FAILED', 'Falta el nombre de la tarjeta');
    const others = current.cardAccounts.filter((c) => cardKey(c.card) !== cardKey(name));
    const cardAccounts = account.id === current.accountId ? others : [...others, { card: name, accountId: account.id }];
    if (cardAccounts.length > 20) throw new DomainError('VALIDATION_FAILED', 'Máximo 20 tarjetas por atajo');
    const updated = touch(current, this.deps.clock, { cardAccounts });
    const transactions = new TransactionService(this.deps);
    let moved = 0;
    await repos.shortcutIntegrations.save(updated);
    for (const r of await repos.transactionImports.list()) {
      if (r.deletedAt !== null || r.integrationId !== id || !r.cardName || cardKey(r.cardName) !== cardKey(name)) continue;
      const tx = await repos.transactions.get(r.transactionId);
      if (!tx || tx.deletedAt !== null || tx.accountId === account.id || tx.currency !== account.currency) continue;
      await transactions.updateTransaction(ctx, tx.id, { accountId: account.id });
      moved++;
    }
    return { integration: updated, moved };
  }

  /** After the relay issued a new token (the old one is revoked there). */
  async tokenRotated(ctx: AccessContext, id: ShortcutIntegrationId, tokenPreview: string): Promise<ShortcutIntegration> {
    requireScope(ctx, 'integrations:manage');
    const repos = this.deps.store.forWorkspace(ctx);
    const current = await this.require(repos, id);
    const updated = touch(current, this.deps.clock, { tokenPreview: tokenPreview.slice(-4) });
    await this.deps.store.atomically(async () => {
      await repos.shortcutIntegrations.save(updated);
      await recordAudit(this.deps, ctx, repos, 'SHORTCUT_TOKEN_REVOKED', 'shortcut_integration', id);
      await recordAudit(this.deps, ctx, repos, 'SHORTCUT_TOKEN_CREATED', 'shortcut_integration', id);
    });
    return updated;
  }

  async disconnect(ctx: AccessContext, id: ShortcutIntegrationId): Promise<void> {
    requireScope(ctx, 'integrations:manage');
    const repos = this.deps.store.forWorkspace(ctx);
    const current = await this.require(repos, id);
    await this.deps.store.atomically(async () => {
      await repos.shortcutIntegrations.save(touch(current, this.deps.clock, { disconnectedAt: this.deps.clock.now().toISOString(), tokenPreview: null }));
      await recordAudit(this.deps, ctx, repos, 'SHORTCUT_TOKEN_REVOKED', 'shortcut_integration', id);
    });
  }

  private async require(repos: WorkspaceRepositories, id: ShortcutIntegrationId): Promise<ShortcutIntegration> {
    const i = await repos.shortcutIntegrations.get(id);
    if (!i || i.deletedAt !== null) throw new DomainError('NOT_FOUND', 'Integración no encontrada');
    return i;
  }

  private async requireExpenseAccount(repos: WorkspaceRepositories, id: string): Promise<Account> {
    const account = await repos.accounts.get(id as AccountId);
    if (!account || account.deletedAt !== null || account.archivedAt !== null) throw new DomainError('NOT_FOUND', 'Cuenta no encontrada');
    if (account.type === 'BROKERAGE' || account.type === 'INVESTMENT') throw new DomainError('VALIDATION_FAILED', 'Elige una cuenta de gasto (tarjeta, débito, efectivo…)');
    return account;
  }
}
