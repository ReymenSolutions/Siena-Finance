import { z } from 'zod';
import type { AccessContext } from '../access/access-context';
import { requireScope } from '../access/access-context';
import { DEFAULT_BUDGET_PLAN, normalizeBudgetPlan } from '../budgets/recommend';
import type { LedgerServiceDeps } from '../ledger/deps';
import { recordAudit, touch } from '../ledger/deps';
import { publishNotification } from '../notifications/service';
import { DEFAULT_QUICK_ACCOUNTS } from '../settings/model';
import type { WorkspaceSettings } from '../settings/model';
import { toLocalDate } from '../shared/dates';
import { DomainError } from '../shared/errors';
import { optionalText } from '../shared/schemas';
import { newSyncMetadata } from '../shared/sync';
import { parseInput } from '../shared/validation';
import type { WatchItem } from './watchlist';
import { MAX_WATCHLIST, newlyReached, watchStatus } from './watchlist';

const price = z.number().positive().max(1e9).nullable();
const addInput = z.object({
  symbol: z.string().trim().toUpperCase().regex(/^[A-Z0-9.\-^=]{1,20}$/, 'Símbolo inválido'),
  name: z.string().trim().max(120).default(''),
  currency: z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/).default('USD'),
  buyBelow: price.default(null),
  sellAbove: price.default(null),
  note: optionalText(300).nullish(),
});
const studyInput = z.object({ country: z.string().trim().max(60), sector: z.string().trim().max(60), capTier: z.enum(['LARGE', 'MID', 'SMALL', '']), business: z.string().trim().max(300), growth: z.string().trim().max(300), netWorth: z.string().trim().max(300) });
const patchInput = z.object({ study: studyInput.optional(),  buyBelow: price.optional(), sellAbove: price.optional(), note: optionalText(300).nullish(), notified: z.enum(['BUY', 'SELL']).nullable().optional() });
export type WatchItemInput = z.input<typeof addInput>;
export type WatchItemPatch = z.input<typeof patchInput>;

/** «Acciones a monitorear»: a short list with the price the person wants to buy or sell at (synced with the account). */
export class WatchlistService {
  constructor(private readonly deps: LedgerServiceDeps) {}

  async list(ctx: AccessContext): Promise<WatchItem[]> {
    requireScope(ctx, 'investments:read');
    return [...((await this.deps.store.forWorkspace(ctx).settings.get())?.watchlist ?? [])];
  }

  async add(ctx: AccessContext, input: WatchItemInput): Promise<WatchItem> {
    requireScope(ctx, 'investments:write');
    const data = parseInput(addInput, input);
    this.checkTargets(data.buyBelow, data.sellAbove);
    const repos = this.deps.store.forWorkspace(ctx);
    const current = (await repos.settings.get()) ?? this.blank(ctx);
    const items = current.watchlist ?? [];
    if (items.some((i) => i.symbol === data.symbol)) throw new DomainError('VALIDATION_FAILED', `${data.symbol} ya está en tu lista`);
    if (items.length >= MAX_WATCHLIST) throw new DomainError('VALIDATION_FAILED', 'Tu lista ya tiene demasiadas acciones. Quita alguna.');
    const item: WatchItem = {
      id: this.deps.ids.next(),
      symbol: data.symbol,
      name: data.name || data.symbol,
      currency: data.currency,
      buyBelow: data.buyBelow,
      sellAbove: data.sellAbove,
      note: data.note ?? '',
      addedOn: toLocalDate(this.deps.clock.now()),
      notified: null,
    };
    await repos.settings.save(touch({ ...current, watchlist: [...items, item] }, this.deps.clock, {}));
    await recordAudit(this.deps, ctx, repos, 'CREATE', 'watch_item', item.id);
    return item;
  }

  /** Changes targets or note. New targets re-arm the alert. */
  async update(ctx: AccessContext, id: string, patch: WatchItemPatch): Promise<WatchItem> {
    requireScope(ctx, 'investments:write');
    const data = parseInput(patchInput, patch);
    const repos = this.deps.store.forWorkspace(ctx);
    const current = await repos.settings.get();
    const old = (current?.watchlist ?? []).find((i) => i.id === id);
    if (!current || !old) throw new DomainError('NOT_FOUND', 'Acción no encontrada en tu lista');
    const targetsChanged = data.buyBelow !== undefined || data.sellAbove !== undefined;
    const next: WatchItem = {
      ...old,
      ...(data.buyBelow !== undefined ? { buyBelow: data.buyBelow } : {}),
      ...(data.sellAbove !== undefined ? { sellAbove: data.sellAbove } : {}),
      ...(data.note !== undefined ? { note: data.note ?? '' } : {}),
      ...(data.study !== undefined ? { study: data.study } : {}),
      notified: data.notified !== undefined ? data.notified : targetsChanged ? null : old.notified,
    };
    this.checkTargets(next.buyBelow, next.sellAbove);
    await repos.settings.save(touch(current, this.deps.clock, { watchlist: current.watchlist.map((i) => (i.id === id ? next : i)) }));
    await recordAudit(this.deps, ctx, repos, 'UPDATE', 'watch_item', id);
    return next;
  }

  async remove(ctx: AccessContext, id: string): Promise<void> {
    requireScope(ctx, 'investments:write');
    const repos = this.deps.store.forWorkspace(ctx);
    const current = await repos.settings.get();
    if (!current || !(current.watchlist ?? []).some((i) => i.id === id)) throw new DomainError('NOT_FOUND', 'Acción no encontrada en tu lista');
    await repos.settings.save(touch(current, this.deps.clock, { watchlist: current.watchlist.filter((i) => i.id !== id) }));
    await recordAudit(this.deps, ctx, repos, 'DELETE', 'watch_item', id);
  }

  /**
   * Compares fresh prices with each target. A reached target creates one notification (the bell opens the list);
   * leaving the zone re-arms it. Returns the targets announced now.
   */
  async checkPrices(ctx: AccessContext, prices: ReadonlyMap<string, number>): Promise<{ symbol: string; side: 'BUY' | 'SELL'; price: number }[]> {
    requireScope(ctx, 'investments:write');
    const repos = this.deps.store.forWorkspace(ctx);
    const current = await repos.settings.get();
    const items = current?.watchlist ?? [];
    if (!current || items.length === 0) return [];
    const reached = newlyReached(items, prices);
    const announced = new Map(reached.map((r) => [r.item.id, r.side]));
    const next = items.map((i) => {
      const side = announced.get(i.id);
      if (side) return { ...i, notified: side };
      return i.notified && watchStatus(i, prices.get(i.symbol) ?? null) === 'WATCHING' && prices.has(i.symbol) ? { ...i, notified: null } : i;
    });
    if (next.every((i, n) => i === items[n])) return [];
    await this.deps.store.atomically(async () => {
      await repos.settings.save(touch(current, this.deps.clock, { watchlist: next }));
      for (const { item, side, price } of reached) {
        const target = side === 'BUY' ? item.buyBelow : item.sellAbove;
        await publishNotification(this.deps, ctx, repos, {
          type: 'SYSTEM',
          title: side === 'BUY' ? `${item.symbol} llegó a tu precio de compra` : `${item.symbol} llegó a tu precio de venta`,
          message: `${item.symbol} cotiza en ${price.toFixed(2)} ${item.currency} (tu objetivo: ${side === 'BUY' ? 'a ' : 'desde '}${target?.toFixed(2)}). Toca para ver tu lista.`,
          dedupeKey: `watch:${item.id}:${side}:${target}`,
          relatedEntityType: 'watch_item',
          relatedEntityId: item.id,
          metadata: { watchlist: true },
        });
      }
    });
    return reached.map((r) => ({ symbol: r.item.symbol, side: r.side, price: r.price }));
  }

  private checkTargets(buyBelow: number | null, sellAbove: number | null): void {
    if (buyBelow !== null && sellAbove !== null && buyBelow >= sellAbove) throw new DomainError('VALIDATION_FAILED', 'El precio de compra debe ser menor al de venta');
  }

  private blank(ctx: AccessContext): WorkspaceSettings {
    return {
      workspaceId: ctx.workspaceId,
      protectedReserveMinor: 0n,
      defaultAccountId: null,
      budgetPlan: normalizeBudgetPlan(DEFAULT_BUDGET_PLAN),
      quickAccounts: DEFAULT_QUICK_ACCOUNTS,
      contingencyPlans: [],
      watchlist: [],
      ...newSyncMetadata(this.deps.clock),
    };
  }
}
