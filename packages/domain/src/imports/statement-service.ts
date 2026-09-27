import type { AccessContext } from '../access/access-context';
import { requireScope } from '../access/access-context';
import { balanceDelta } from '../engine/balances';
import type { LedgerServiceDeps } from '../ledger/deps';
import { loadFx } from '../ledger/deps';
import type { Transaction } from '../ledger/model';
import { requireAccount, TransactionService } from '../ledger/transaction-service';
import { diffDays, toLocalDate } from '../shared/dates';
import { DomainError, isDomainError } from '../shared/errors';
import type { TransactionId } from '../shared/ids';
import { deterministicUuid } from '../shared/ids';
import { formatMinor } from '../shared/money';
import { classifyMerchant, normalizeMerchantName } from './merchant';
import type { StatementRow } from './statement';

/** How many days apart a movement already in Siena can be and still be the same one. */
export const STATEMENT_DUPLICATE_DAYS = 3;

export interface StatementPreviewItem {
  readonly row: StatementRow;
  /** Deterministic: the same row of the same file always gets the same id. */
  readonly id: TransactionId;
  readonly type: 'EXPENSE' | 'INCOME';
  /** Positive. */
  readonly amountMinor: bigint;
  readonly categoryId: string | null;
  readonly categorySource: 'USER_RULE' | 'MEMORY' | 'BRAND' | 'KEYWORD' | null;
  /**
   * NEW: import it. IMPORTED: this very row was imported before (or imported
   * and then deleted). DUPLICATE: Siena already has a movement like it
   * (same amount, a few days apart), e.g. registered by hand or with Apple Pay.
   */
  readonly status: 'NEW' | 'IMPORTED' | 'DUPLICATE';
  readonly duplicateOf: Transaction | null;
}

/**
 * «Importar estado de cuenta»: previews the rows of a statement against what
 * the account already has, then records the ones the person keeps.
 */
export class StatementImportService {
  private readonly transactions: TransactionService;

  constructor(private readonly deps: LedgerServiceDeps) {
    this.transactions = new TransactionService(deps);
  }

  async preview(ctx: AccessContext, accountId: string, rows: readonly StatementRow[]): Promise<StatementPreviewItem[]> {
    requireScope(ctx, 'transactions:read');
    const repos = this.deps.store.forWorkspace(ctx);
    const account = await requireAccount(repos, accountId);
    const [all, categories, merchantRules, fx] = await Promise.all([repos.transactions.query({ includeDeleted: true }), repos.categories.list(), repos.merchantRules.list(), loadFx(this.deps, ctx, repos)]);
    const byId = new Map(all.map((t) => [t.id, t]));
    const live = all.filter((t) => t.deletedAt === null);
    const inAccount = live.filter((t) => balanceDelta(t, account.id) !== 0n);
    const claimed = new Set<string>();
    const seen = new Map<string, number>();
    const today = toLocalDate(this.deps.clock.now());
    return rows.map((row) => {
      // Identical rows in one file (two coffees the same day) are distinct: numbered in order.
      const base = `${account.id}|${row.date}|${row.amountMinor}|${row.description.toLowerCase()}`;
      const n = (seen.get(base) ?? 0) + 1;
      seen.set(base, n);
      const id = deterministicUuid(`statement:${base}|${n}`) as TransactionId;
      const type = row.amountMinor < 0n ? 'EXPENSE' : 'INCOME';
      const amountMinor = row.amountMinor < 0n ? -row.amountMinor : row.amountMinor;
      const merchant = normalizeMerchantName(row.description);
      const suggestion =
        type === 'EXPENSE'
          ? classifyMerchant(merchant, { merchantRules, transactions: live, categories }, { today, baseCurrency: fx.baseCurrency })
          : { categoryId: null, source: null };
      if (byId.has(id)) {
        claimed.add(id);
        return { row, id, type, amountMinor, categoryId: suggestion.categoryId, categorySource: suggestion.source, status: 'IMPORTED', duplicateOf: byId.get(id)! } as const;
      }
      const twin = inAccount
        .filter((t) => !claimed.has(t.id) && balanceDelta(t, account.id) === row.amountMinor && Math.abs(diffDays(t.occurredOn, row.date)) <= STATEMENT_DUPLICATE_DAYS)
        .sort((a, b) => Math.abs(diffDays(a.occurredOn, row.date)) - Math.abs(diffDays(b.occurredOn, row.date)))[0];
      if (twin) claimed.add(twin.id);
      return { row, id, type, amountMinor, categoryId: suggestion.categoryId, categorySource: suggestion.source, status: twin ? 'DUPLICATE' : 'NEW', duplicateOf: twin ?? null } as const;
    });
  }

  /** Records the chosen rows. Rows already imported are skipped, never duplicated. */
  async commit(
    ctx: AccessContext,
    accountId: string,
    items: readonly { row: StatementRow; id: TransactionId; categoryId: string | null }[],
  ): Promise<{ created: number; skipped: number }> {
    requireScope(ctx, 'transactions:write');
    const repos = this.deps.store.forWorkspace(ctx);
    const account = await requireAccount(repos, accountId);
    if (items.length > 5000) throw new DomainError('VALIDATION_FAILED', 'Demasiados movimientos en una sola importación');
    return this.deps.store.atomically(async () => {
      let created = 0;
      let skipped = 0;
      for (const item of items) {
        if (await repos.transactions.get(item.id)) {
          skipped++;
          continue;
        }
        const negative = item.row.amountMinor < 0n;
        const amount = formatMinor(negative ? -item.row.amountMinor : item.row.amountMinor, account.currency);
        const category = item.categoryId ? await repos.categories.get(item.categoryId as never) : null;
        const type = negative ? 'EXPENSE' : category?.kind === 'EXPENSE' ? 'REFUND' : 'INCOME';
        try {
          await this.transactions.importStatementRow(
            ctx,
            type,
            {
              accountId: account.id,
              amount,
              occurredOn: item.row.date,
              // «COMPRA OXXO INSURGENTES 1234» → Oxxo Insurgentes; the bank's text stays in the note.
              merchantName: normalizeMerchantName(item.row.description)?.name ?? (item.row.description || null),
              note: item.row.description ? `Estado de cuenta: ${item.row.description}` : null,
              categoryId: category && (type === 'REFUND' || category.kind === (negative ? 'EXPENSE' : 'INCOME')) ? category.id : null,
            },
            item.id,
          );
          created++;
        } catch (e) {
          if (isDomainError(e) && e.code === 'CONFLICT') skipped++;
          else throw e;
        }
      }
      return { created, skipped };
    });
  }
}
