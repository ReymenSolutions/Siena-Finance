import { z } from 'zod';
import type { AccessContext } from '../access/access-context';
import { requireScope } from '../access/access-context';
import { calculateAccountBalance } from '../engine/balances';
import type { LedgerServiceDeps } from '../ledger/deps';
import type { Patch } from '../ledger/deps';
import { loadFx, recordAudit, touch } from '../ledger/deps';
import type { Account } from '../ledger/model';
import type { WorkspaceRepositories } from '../ledger/repositories';
import { freezeBaseAmount, requireAccount, resolveWhen } from '../ledger/transaction-service';
import type { Fixed8 } from '../shared/decimal';
import { multiplyToMinor, parseFixed8, quantityForAmount } from '../shared/decimal';
import { DomainError } from '../shared/errors';
import type { AssetId, InvestmentTransactionId, PriceSnapshotId } from '../shared/ids';
import { parseMoney } from '../shared/money';
import { amountField, localDateField, optionalText } from '../shared/schemas';
import { newSyncMetadata } from '../shared/sync';
import { parseInput } from '../shared/validation';
import type { PositionState } from './engine';
import { resolveInvestmentConflicts } from './conflicts';
import { positionKey, replayPositions } from './engine';
import type { Asset, InvestmentTransaction, PriceSnapshot } from './model';
import { ASSET_TYPES } from './model';
import { assetIdentitySchema, validateAssetIdentity } from './identity';

const symbolField = z
  .string()
  .trim()
  .transform((s) => s.toUpperCase())
  .pipe(z.string().regex(/^[A-Z0-9][A-Z0-9.-]{0,11}$/, 'Ticker inválido'));

const assetInput = z.object({
  symbol: symbolField,
  name: z.string().trim().max(120).optional(),
  assetType: z.enum(ASSET_TYPES).default('STOCK'),
  currency: z.string().optional(),
  exchange: optionalText(20),
  isFavorite: z.boolean().optional(),
  identity: assetIdentitySchema.optional(),
});

const sources = z.enum(['MANUAL', 'QUICK_ENTRY', 'AI_TEXT', 'AI_VOICE', 'SHORTCUT', 'IMPORT']).default('MANUAL');

const tradeInput = z.object({
  accountId: z.string(),
  assetId: z.string().optional(),
  symbol: symbolField,
  /** Units; omit and pass `amount` to buy by amount (spec §68). */
  quantity: amountField.optional(),
  amount: amountField.optional(),
  unitPrice: amountField,
  fees: amountField.default('0'),
  occurredOn: localDateField.optional(),
  occurredAt: z.iso.datetime({ offset: true }).optional(),
  note: optionalText(500),
  source: sources,
  /** Needed to record a buy the broker cash does not cover (e.g. historic holdings). */
  allowNegativeCash: z.boolean().default(false),
  assetName: z.string().trim().max(120).optional(),
  assetType: z.enum(ASSET_TYPES).optional(),
  exchangeRate: z.string().optional(),
  /** Correcting an operation: the new one replaces this id atomically. */
  replacesId: z.string().optional(),
});

const dividendInput = z.object({
  accountId: z.string(),
  assetId: z.string().optional(),
  symbol: symbolField,
  amount: amountField,
  withholdingTax: amountField.default('0'),
  occurredOn: localDateField.optional(),
  note: optionalText(500),
  source: sources,
});

const feeInput = z.object({
  accountId: z.string(),
  assetId: z.string().optional(),
  symbol: symbolField.optional(),
  amount: amountField,
  occurredOn: localDateField.optional(),
  note: optionalText(500),
});

const splitInput = z.object({
  accountId: z.string(),
  assetId: z.string().optional(),
  symbol: symbolField,
  numerator: z.number().int().min(1).max(1000),
  denominator: z.number().int().min(1).max(1000),
  occurredOn: localDateField.optional(),
});

export class InvestmentService {
  constructor(private readonly deps: LedgerServiceDeps) {}

  async listAssets(ctx: AccessContext): Promise<Asset[]> {
    requireScope(ctx, 'investments:read');
    const assets = await this.deps.store.forWorkspace(ctx).assets.list();
    return assets.filter((a) => a.deletedAt === null).sort((a, b) => a.symbol.localeCompare(b.symbol));
  }

  async listTransactions(ctx: AccessContext): Promise<InvestmentTransaction[]> {
    requireScope(ctx, 'investments:read');
    const txs = await this.deps.store.forWorkspace(ctx).investmentTransactions.list();
    return txs
      .filter((t) => t.deletedAt === null)
      .sort((a, b) => b.occurredOn.localeCompare(a.occurredOn) || b.occurredAt.localeCompare(a.occurredAt));
  }

  async upsertAsset(ctx: AccessContext, input: z.input<typeof assetInput>, defaultCurrency?: string): Promise<Asset> {
    requireScope(ctx, 'investments:write');
    const data = parseInput(assetInput, input);
    const repos = this.deps.store.forWorkspace(ctx);
    const matches = (await repos.assets.list()).filter((a) => a.symbol === data.symbol && a.deletedAt === null);
    const currency = data.currency ?? defaultCurrency;
    const existing = data.identity
      ? matches.find((a) => a.exchange === data.identity!.originalMarket && a.currency === currency) ?? (matches.length === 1 && matches[0]!.exchange === null && matches[0]!.currency === currency ? matches[0] : undefined)
      : matches.length === 1 ? matches[0] : undefined;
    if (!data.identity && matches.length > 1) throw new DomainError('CONFLICT', 'Ticker ambiguo: selecciona assetId/listado explícito');
    if (!data.identity && existing && data.currency && data.currency !== existing.currency) throw new DomainError('CURRENCY_MISMATCH', 'No se puede cambiar la moneda de un activo');
    if (existing) {
      if (data.identity && existing.identity && (
        data.identity.originalTicker !== existing.identity.originalTicker ||
        data.identity.underlyingCurrency !== existing.identity.underlyingCurrency ||
        (existing.identity.isin !== null && data.identity.isin !== existing.identity.isin)
      )) throw new DomainError('CONFLICT', 'No se puede reasignar el subyacente de un assetId existente');
      if (data.identity && existing.isin !== null && data.identity.isin !== existing.isin) throw new DomainError('CONFLICT', 'ISIN existente requiere resolución explícita');
      const patch: Patch<Asset> = {};
      if (data.name) patch.name = data.name;
      if (input.assetType) patch.assetType = data.assetType;
      if (data.exchange !== null && !existing.identity) patch.exchange = data.exchange;
      if (data.identity) { patch.identity = data.identity; patch.exchange = data.identity.originalMarket; patch.isin = data.identity.isin; }
      if (data.isFavorite !== undefined) patch.isFavorite = data.isFavorite;
      if (Object.keys(patch).length === 0) return existing;
      const updated = touch(existing, this.deps.clock, patch);
      validateAssetIdentity(updated, await repos.accounts.list(), (await this.deps.identity.getWorkspace(ctx.workspaceId))?.kind === 'PERSONAL');
      await repos.assets.save(updated);
      await recordAudit(this.deps, ctx, repos, 'UPDATE', 'asset', existing.id);
      return updated;
    }
    if (!currency) throw new DomainError('VALIDATION_FAILED', 'Indica la moneda del activo');
    const asset: Asset = {
      id: this.deps.ids.next() as AssetId,
      workspaceId: ctx.workspaceId,
      createdBy: ctx.userId,
      symbol: data.symbol,
      name: data.name || data.symbol,
      assetType: data.assetType,
      currency,
      exchange: data.identity?.originalMarket ?? data.exchange,
      isin: data.identity?.isin ?? null,
      identity: data.identity ?? null,
      isFavorite: data.isFavorite ?? false,
      ...newSyncMetadata(this.deps.clock),
    };
    validateAssetIdentity(asset, await repos.accounts.list(), (await this.deps.identity.getWorkspace(ctx.workspaceId))?.kind === 'PERSONAL');
    await repos.assets.save(asset);
    await recordAudit(this.deps, ctx, repos, 'CREATE', 'asset', asset.id);
    return asset;
  }

  async setFavorite(ctx: AccessContext, assetId: AssetId, isFavorite: boolean): Promise<Asset> {
    requireScope(ctx, 'investments:write');
    const repos = this.deps.store.forWorkspace(ctx);
    const asset = await repos.assets.get(assetId);
    if (!asset || asset.deletedAt !== null) throw new DomainError('NOT_FOUND', 'Activo no encontrado');
    const updated = touch(asset, this.deps.clock, { isFavorite });
    await repos.assets.save(updated);
    return updated;
  }

  async recordBuy(ctx: AccessContext, input: z.input<typeof tradeInput>): Promise<InvestmentTransaction> {
    return this.recordTrade(ctx, 'BUY', input);
  }

  async recordSell(ctx: AccessContext, input: z.input<typeof tradeInput>): Promise<InvestmentTransaction> {
    return this.recordTrade(ctx, 'SELL', input);
  }

  async recordDividend(ctx: AccessContext, input: z.input<typeof dividendInput>): Promise<InvestmentTransaction> {
    requireScope(ctx, 'investments:write');
    const data = parseInput(dividendInput, input);
    const repos = this.deps.store.forWorkspace(ctx);
    const account = await this.requireBrokerage(repos, data.accountId);
    const asset = await this.requireAsset(repos, data.symbol, data.assetId);
    this.assertCurrency(account, asset);
    const gross = parseMoney(data.amount, account.currency).amountMinor;
    const withholding = parseMoney(data.withholdingTax, account.currency).amountMinor;
    if (gross <= 0n) throw new DomainError('VALIDATION_FAILED', 'El dividendo debe ser mayor a cero');
    if (withholding > gross) throw new DomainError('VALIDATION_FAILED', 'La retención no puede exceder el dividendo');
    return this.insert(ctx, repos, {
      type: 'DIVIDEND',
      account,
      assetId: asset.id,
      quantity: null,
      unitPrice: null,
      grossAmountMinor: gross,
      feesMinor: withholding,
      occurredOn: data.occurredOn,
      note: data.note,
      source: data.source,
    });
  }

  async recordFee(ctx: AccessContext, input: z.input<typeof feeInput>): Promise<InvestmentTransaction> {
    requireScope(ctx, 'investments:write');
    const data = parseInput(feeInput, input);
    const repos = this.deps.store.forWorkspace(ctx);
    const account = await this.requireBrokerage(repos, data.accountId);
    const asset = data.symbol ? await this.requireAsset(repos, data.symbol, data.assetId) : null;
    if (data.assetId && !asset) throw new DomainError('VALIDATION_FAILED', 'Indica símbolo para assetId');
    if (asset) this.assertCurrency(account, asset);
    const fee = parseMoney(data.amount, account.currency).amountMinor;
    if (fee <= 0n) throw new DomainError('VALIDATION_FAILED', 'La comisión debe ser mayor a cero');
    return this.insert(ctx, repos, {
      type: 'FEE',
      account,
      assetId: asset?.id ?? null,
      quantity: null,
      unitPrice: null,
      grossAmountMinor: 0n,
      feesMinor: fee,
      occurredOn: data.occurredOn,
      note: data.note,
      source: 'MANUAL',
    });
  }

  /** Stock split N:D (reverse when N < D). Quantity changes, total cost does not (spec §104–§105). */
  async recordSplit(ctx: AccessContext, input: z.input<typeof splitInput>): Promise<InvestmentTransaction> {
    requireScope(ctx, 'investments:write');
    const data = parseInput(splitInput, input);
    if (data.numerator === data.denominator) throw new DomainError('VALIDATION_FAILED', 'La proporción del split no cambia nada');
    const repos = this.deps.store.forWorkspace(ctx);
    const account = await this.requireBrokerage(repos, data.accountId);
    const asset = await this.requireAsset(repos, data.symbol, data.assetId);
    return this.insert(ctx, repos, {
      type: data.numerator > data.denominator ? 'STOCK_SPLIT' : 'REVERSE_SPLIT',
      account,
      assetId: asset.id,
      quantity: null,
      unitPrice: null,
      grossAmountMinor: 0n,
      feesMinor: 0n,
      splitNumerator: data.numerator,
      splitDenominator: data.denominator,
      occurredOn: data.occurredOn,
      note: null,
      source: 'MANUAL',
    });
  }

  /**
   * Soft-deletes an operation after checking that history still replays
   * (e.g. a buy that later sales depend on cannot be removed) (spec §78).
   */
  async deleteTransaction(ctx: AccessContext, id: InvestmentTransactionId): Promise<void> {
    requireScope(ctx, 'investments:write');
    const repos = this.deps.store.forWorkspace(ctx);
    const tx = await repos.investmentTransactions.get(id);
    if (!tx || tx.deletedAt !== null) throw new DomainError('NOT_FOUND', 'Operación no encontrada');
    const all = await repos.investmentTransactions.list();
    try {
      // FIN-002: sales set aside as conflicts do not count, so deleting a duplicate is always possible.
      replayPositions(resolveInvestmentConflicts(all).effective.filter((t) => t.id !== id));
    } catch {
      throw new DomainError('CONFLICT', 'No se puede eliminar: una venta posterior depende de esta compra');
    }
    await repos.investmentTransactions.save(touch(tx, this.deps.clock, { deletedAt: this.deps.clock.now().toISOString() }));
    await recordAudit(this.deps, ctx, repos, 'DELETE', 'investment_transaction', id);
  }

  async restoreTransaction(ctx: AccessContext, id: InvestmentTransactionId): Promise<void> {
    requireScope(ctx, 'investments:write');
    const repos = this.deps.store.forWorkspace(ctx);
    const tx = await repos.investmentTransactions.get(id);
    if (!tx || tx.deletedAt === null) throw new DomainError('NOT_FOUND', 'Operación no encontrada');
    const restored = touch(tx, this.deps.clock, { deletedAt: null });
    replayPositions([...resolveInvestmentConflicts(await repos.investmentTransactions.list()).effective.filter((t) => t.id !== id), restored]);
    await repos.investmentTransactions.save(restored);
    await recordAudit(this.deps, ctx, repos, 'RESTORE', 'investment_transaction', id);
  }

  /** Manual quote (spec §95): Siena works without any market data provider. */
  async setPrice(ctx: AccessContext, symbol: string, price: string | number, asOf?: string, assetId?: string): Promise<PriceSnapshot> {
    requireScope(ctx, 'investments:write');
    const repos = this.deps.store.forWorkspace(ctx);
    const asset = await this.requireAsset(repos, parseInput(symbolField, symbol), assetId);
    const unitPrice = parseFixed8(price, 'Precio');
    if (unitPrice <= 0n) throw new DomainError('VALIDATION_FAILED', 'El precio debe ser mayor a cero');
    const snapshot: PriceSnapshot = {
      id: this.deps.ids.next() as PriceSnapshotId,
      workspaceId: ctx.workspaceId,
      createdBy: ctx.userId,
      assetId: asset.id,
      unitPrice,
      currency: asset.currency,
      asOf: asOf ? new Date(asOf).toISOString() : this.deps.clock.now().toISOString(),
      source: 'MANUAL',
      ...newSyncMetadata(this.deps.clock),
    };
    await repos.priceSnapshots.save(snapshot);
    await recordAudit(this.deps, ctx, repos, 'CREATE', 'price_snapshot', snapshot.id);
    return snapshot;
  }

  async listPriceSnapshots(ctx: AccessContext): Promise<PriceSnapshot[]> {
    requireScope(ctx, 'investments:read');
    return (await this.deps.store.forWorkspace(ctx).priceSnapshots.list()).filter((s) => s.deletedAt === null);
  }

  async positions(ctx: AccessContext): Promise<Map<string, PositionState>> {
    requireScope(ctx, 'investments:read');
    return replayPositions(resolveInvestmentConflicts(await this.deps.store.forWorkspace(ctx).investmentTransactions.list()).effective);
  }

  private async recordTrade(ctx: AccessContext, type: 'BUY' | 'SELL', input: z.input<typeof tradeInput>): Promise<InvestmentTransaction> {
    requireScope(ctx, 'investments:write');
    const data = parseInput(tradeInput, input);
    const repos = this.deps.store.forWorkspace(ctx);
    const account = await this.requireBrokerage(repos, data.accountId);
    const matches = (await repos.assets.list()).filter((a) => a.symbol === data.symbol && a.deletedAt === null);
    if (!data.assetId && matches.length > 1) throw new DomainError('CONFLICT', 'Ticker ambiguo: selecciona assetId');
    let asset = data.assetId ? await this.requireAsset(repos, data.symbol, data.assetId) : matches[0] ?? null;
    if (!asset) {
      if (type === 'SELL') throw new DomainError('NOT_FOUND', `No tienes posición en ${data.symbol}`);
      asset = await this.upsertAsset(ctx, { symbol: data.symbol, name: data.assetName, assetType: data.assetType ?? 'STOCK' }, account.currency);
    }
    this.assertCurrency(account, asset);

    const unitPrice = parseFixed8(data.unitPrice, 'Precio');
    if (unitPrice <= 0n) throw new DomainError('VALIDATION_FAILED', 'El precio debe ser mayor a cero');
    let quantity: Fixed8;
    let gross: bigint;
    if (data.quantity !== undefined) {
      quantity = parseFixed8(data.quantity);
      gross = multiplyToMinor(quantity, unitPrice, account.currency);
    } else if (data.amount !== undefined) {
      gross = parseMoney(data.amount, account.currency).amountMinor;
      quantity = quantityForAmount(gross, unitPrice, account.currency);
    } else {
      throw new DomainError('VALIDATION_FAILED', 'Indica la cantidad o el monto');
    }
    if (quantity <= 0n) throw new DomainError('VALIDATION_FAILED', 'La cantidad debe ser mayor a cero');
    const fees = parseMoney(data.fees, account.currency).amountMinor;

    const candidate = await this.buildTx(ctx, repos, {
      type,
      account,
      assetId: asset.id,
      quantity,
      unitPrice,
      grossAmountMinor: gross,
      feesMinor: fees,
      occurredOn: data.occurredOn,
      occurredAt: data.occurredAt,
      note: data.note,
      source: data.source,
      exchangeRate: data.exchangeRate,
    });

    const all = await repos.investmentTransactions.list();
    const replaced = data.replacesId ? all.find((t) => t.id === data.replacesId && t.deletedAt === null) ?? null : null;
    if (data.replacesId && (!replaced || replaced.type !== type)) throw new DomainError('NOT_FOUND', 'Operación a corregir no encontrada');
    // Sales already set aside stay aside; a correction must not push another sale into conflict.
    const history = resolveInvestmentConflicts(all).effective.filter((t) => t.id !== replaced?.id);
    // Validates the whole timeline, including sales dated before later buys.
    try {
      replayPositions([...history, candidate]);
    } catch (e) {
      if (replaced) throw new DomainError('CONFLICT', 'Con esta corrección, una venta posterior quedaría sin acciones suficientes');
      throw e;
    }

    if (type === 'BUY' && !data.allowNegativeCash) {
      const ledger = await repos.transactions.query({ accountId: account.id });
      const cashAfter = calculateAccountBalance(account, ledger, [...history, candidate]);
      if (cashAfter < 0n) {
        throw new DomainError('INSUFFICIENT_BROKER_CASH', 'No hay efectivo suficiente en la cuenta de inversión.', {
          shortfallMinor: (-cashAfter).toString(),
        });
      }
    }

    await this.deps.store.atomically(async () => {
      if (replaced) {
        await repos.investmentTransactions.save(touch(replaced, this.deps.clock, { deletedAt: this.deps.clock.now().toISOString() }));
        await recordAudit(this.deps, ctx, repos, 'DELETE', 'investment_transaction', replaced.id);
      }
      await repos.investmentTransactions.save(candidate);
      await recordAudit(this.deps, ctx, repos, 'CREATE', 'investment_transaction', candidate.id);
    });
    return candidate;
  }

  private async insert(
    ctx: AccessContext,
    repos: WorkspaceRepositories,
    data: Parameters<InvestmentService['buildTx']>[2],
  ): Promise<InvestmentTransaction> {
    const tx = await this.buildTx(ctx, repos, data);
    const history = resolveInvestmentConflicts(await repos.investmentTransactions.list()).effective;
    const after = replayPositions([...history, tx]);
    if (tx.type === 'STOCK_SPLIT' || tx.type === 'REVERSE_SPLIT') {
      // A split that leaves a fraction with cost but no shares cannot be represented: no cost is hidden or invented.
      const residue = (positions: ReadonlyMap<string, { residualCostMinor: bigint }>) => [...positions.values()].reduce((sum, p) => sum + p.residualCostMinor, 0n);
      if (residue(after) > residue(replayPositions(history))) {
        throw new DomainError(
          'VALIDATION_FAILED',
          'Este split dejaría una fracción de acción sin representar (con costo y sin acciones). Registra primero la venta de la fracción (cash-in-lieu) que te dio tu broker y vuelve a intentarlo.',
        );
      }
    }
    await repos.investmentTransactions.save(tx);
    await recordAudit(this.deps, ctx, repos, 'CREATE', 'investment_transaction', tx.id);
    return tx;
  }

  private async buildTx(
    ctx: AccessContext,
    repos: WorkspaceRepositories,
    data: {
      type: InvestmentTransaction['type'];
      account: Account;
      assetId: AssetId | null;
      quantity: Fixed8 | null;
      unitPrice: Fixed8 | null;
      grossAmountMinor: bigint;
      feesMinor: bigint;
      splitNumerator?: number;
      splitDenominator?: number;
      occurredOn: string | undefined;
      occurredAt?: string | undefined;
      note: string | null;
      source: InvestmentTransaction['source'];
      exchangeRate?: string | undefined;
    },
  ): Promise<InvestmentTransaction> {
    const when = resolveWhen(this.deps.clock, data.occurredOn, data.occurredAt);
    const fx = await loadFx(this.deps, ctx, repos);
    const cashAmount =
      data.type === 'BUY' ? data.grossAmountMinor + data.feesMinor : data.type === 'FEE' ? data.feesMinor : data.grossAmountMinor;
    return {
      id: this.deps.ids.next() as InvestmentTransactionId,
      workspaceId: ctx.workspaceId,
      createdBy: ctx.userId,
      type: data.type,
      accountId: data.account.id,
      assetId: data.assetId,
      quantity: data.quantity,
      unitPrice: data.unitPrice,
      grossAmountMinor: data.grossAmountMinor,
      feesMinor: data.feesMinor,
      splitNumerator: data.splitNumerator ?? null,
      splitDenominator: data.splitDenominator ?? null,
      currency: data.account.currency,
      ...when,
      note: data.note,
      source: data.source,
      ...freezeBaseAmount(fx, cashAmount, data.account.currency, when.occurredOn, data.exchangeRate),
      ...newSyncMetadata(this.deps.clock),
    };
  }

  private async requireBrokerage(repos: WorkspaceRepositories, id: string): Promise<Account> {
    const account = await requireAccount(repos, id);
    if (account.type !== 'BROKERAGE' && account.type !== 'INVESTMENT') {
      throw new DomainError('VALIDATION_FAILED', 'Las operaciones de inversión se registran en una cuenta de brokerage');
    }
    return account;
  }

  private async requireAsset(repos: WorkspaceRepositories, symbol: string, assetId?: string): Promise<Asset> {
    const matches = (await repos.assets.list()).filter((a) => a.symbol === symbol.toUpperCase() && a.deletedAt === null);
    if (!assetId && matches.length > 1) throw new DomainError('CONFLICT', 'Ticker ambiguo: selecciona assetId');
    const asset = assetId ? matches.find((a) => a.id === assetId) : matches[0];
    if (!asset) throw new DomainError('NOT_FOUND', `Activo ${symbol} no encontrado`);
    return asset;
  }

  private assertCurrency(account: Account, asset: Asset): void {
    if (account.currency !== asset.currency) {
      throw new DomainError('CURRENCY_MISMATCH', `${asset.symbol} cotiza en ${asset.currency} y la cuenta está en ${account.currency}`);
    }
  }
}

export { positionKey };
