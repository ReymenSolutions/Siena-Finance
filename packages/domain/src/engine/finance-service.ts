import type { MerchantRule } from '../imports/model';
import type { AccessContext } from '../access/access-context';
import { requireScope } from '../access/access-context';
import type { BudgetUsage } from '../budgets/engine';
import { adjustedBudget } from '../budgets/contingency';
import { budgetEnded, calculateBudgetUsage } from '../budgets/engine';
import type { Budget } from '../budgets/model';
import type { PortfolioSummary, PositionState } from '../investments/engine';
import { resolveInvestmentConflicts } from '../investments/conflicts';
import { currentPrice, monthlyContributions, replayPositions, summarizePortfolio, valuePosition } from '../investments/engine';
import type { Asset, InvestmentTransaction, PriceSnapshot } from '../investments/model';
import type { LedgerServiceDeps } from '../ledger/deps';
import { loadFx } from '../ledger/deps';
import type { Account, Category, Tag, Transaction } from '../ledger/model';
import type { PendingOccurrence } from '../recurring/engine';
import { monthlyAmountMinor, pendingOccurrences, yearlyAmountMinor } from '../recurring/engine';
import type { RecurringRule } from '../recurring/model';
import type { WorkspaceSettings } from '../settings/model';
import type { DateRange, LocalDate } from '../shared/dates';
import { addDays, addMonths, endOfMonth, monthRange } from '../shared/dates';
import type { AssetId } from '../shared/ids';
import { calculateAccountBalance } from './balances';
import type { FxTable } from './fx';
import { toBase } from './fx';
import type { AccountValuation, NetWorth } from './networth';
import { calculateLiquidCash, calculateNetWorth, valueAccount } from './networth';
import type { PeriodGranularity, PeriodOverview } from './period-overview';
import { calculatePeriodOverview, periodRange } from './period-overview';
import type { SafeToSpend } from './safe-to-spend';
import { calculateSafeToSpend } from './safe-to-spend';
import type { PeriodSummary } from './stats';
import { calculatePeriodSummary, cumulativeSpend, monthlySeries } from './stats';

/** Everything the read models need, loaded once. */
export interface WorkspaceSnapshot {
  readonly fx: FxTable;
  readonly accounts: readonly Account[];
  readonly categories: readonly Category[];
  readonly tags: readonly Tag[];
  readonly transactions: readonly Transaction[];
  readonly investmentTransactions: readonly InvestmentTransaction[];
  /** FIN-002: sales set aside because, with another device's, they would sell more than the position holds. */
  readonly conflictedInvestmentTransactions: readonly InvestmentTransaction[];
  readonly assets: readonly Asset[];
  readonly snapshots: readonly PriceSnapshot[];
  readonly rules: readonly RecurringRule[];
  /** Categorization rules («OXXO → Supermercado»). */
  readonly merchantRules: readonly MerchantRule[];
  readonly budgets: readonly Budget[];
  readonly settings: WorkspaceSettings | null;
  readonly positions: ReadonlyMap<string, PositionState>;
}

export interface InvestmentOverview {
  readonly portfolios: readonly PortfolioSummary[];
  /** Totals converted to base currency; null parts mean a missing exchange rate. */
  readonly marketValueBaseMinor: bigint | null;
  readonly unrealizedBaseMinor: bigint | null;
  readonly costBasisBaseMinor: bigint | null;
}

export interface Overview {
  readonly today: LocalDate;
  readonly baseCurrency: string;
  readonly valuations: readonly AccountValuation[];
  readonly netWorth: NetWorth;
  readonly liquidMinor: bigint;
  readonly safeToSpend: SafeToSpend;
  readonly month: PeriodSummary;
  readonly budgets: readonly BudgetUsage[];
  readonly closedBudgets: readonly BudgetUsage[];
  readonly upcoming: readonly PendingOccurrence[];
  readonly recent: readonly Transaction[];
  readonly investments: InvestmentOverview;
  readonly hasAccounts: boolean;
}

export interface Subscriptions {
  readonly items: readonly { rule: RecurringRule; monthlyMinor: bigint; yearlyMinor: bigint; baseMonthlyMinor: bigint | null }[];
  readonly monthlyTotalMinor: bigint;
  readonly yearlyTotalMinor: bigint;
}

export class FinanceService {
  constructor(private readonly deps: LedgerServiceDeps) {}

  async snapshot(ctx: AccessContext): Promise<WorkspaceSnapshot> {
    requireScope(ctx, 'accounts:read');
    const repos = this.deps.store.forWorkspace(ctx);
    const [fx, accounts, categories, tags, transactions, investmentTransactions, assets, snapshots, rules, budgets, settings, merchantRules] =
      await Promise.all([
        loadFx(this.deps, ctx, repos),
        repos.accounts.list(),
        repos.categories.list(),
        repos.tags.list(),
        repos.transactions.query({}),
        repos.investmentTransactions.list(),
        repos.assets.list(),
        repos.priceSnapshots.list(),
        repos.recurringRules.list(),
        repos.budgets.list(),
        repos.settings.get(),
        repos.merchantRules.list(),
      ]);
    const conflicts = resolveInvestmentConflicts(investmentTransactions);
    return {
      fx,
      accounts: accounts.filter((a) => a.deletedAt === null),
      categories: categories.filter((c) => c.deletedAt === null),
      tags: tags.filter((t) => t.deletedAt === null),
      transactions,
      // FIN-002: sales set aside as «in conflict» count neither here nor in the positions (they are listed apart).
      investmentTransactions: conflicts.effective,
      conflictedInvestmentTransactions: conflicts.conflicted,
      assets: assets.filter((a) => a.deletedAt === null),
      snapshots: snapshots.filter((s) => s.deletedAt === null),
      rules: rules.filter((r) => r.deletedAt === null),
      merchantRules: merchantRules.filter((r) => r.deletedAt === null),
      budgets: budgets.filter((b) => b.deletedAt === null),
      settings,
      positions: replayPositions(conflicts.effective),
    };
  }

  valuations(s: WorkspaceSnapshot): AccountValuation[] {
    return s.accounts
      .filter((a) => a.archivedAt === null)
      .map((account) => {
        const cash = calculateAccountBalance(account, s.transactions, s.investmentTransactions);
        let holdings = 0n;
        let unpriced = 0;
        for (const position of s.positions.values()) {
          if (position.accountId !== account.id || position.quantity === 0n) continue;
          const value = valuePosition(position, currentPrice(position, s.snapshots)).marketValueMinor;
          if (value === null) unpriced++;
          else holdings += value;
        }
        return valueAccount(account, cash, holdings, unpriced, s.fx);
      });
  }

  investments(s: WorkspaceSnapshot, valuations: readonly AccountValuation[]): InvestmentOverview {
    const assets = new Map<AssetId, Asset>(s.assets.map((a) => [a.id, a]));
    const currencies = new Set<string>();
    for (const p of s.positions.values()) currencies.add(p.currency);
    for (const v of valuations) if (v.account.type === 'BROKERAGE' || v.account.type === 'INVESTMENT') currencies.add(v.account.currency);
    const portfolios = [...currencies].map((currency) => {
      const cash = valuations
        .filter((v) => (v.account.type === 'BROKERAGE' || v.account.type === 'INVESTMENT') && v.account.currency === currency)
        .reduce((sum, v) => sum + v.cashMinor, 0n);
      return summarizePortfolio(currency, [...s.positions.values()], assets, s.snapshots, cash);
    });
    const sum = (pick: (p: PortfolioSummary) => bigint) => {
      let total = 0n;
      for (const p of portfolios) {
        const base = toBase(s.fx, pick(p), p.currency);
        if (base === null) return null;
        total += base;
      }
      return total;
    };
    return {
      portfolios: portfolios.filter((p) => p.holdings.length > 0 || p.cashMinor !== 0n || p.realizedGainMinor !== 0n),
      marketValueBaseMinor: sum((p) => p.marketValueMinor),
      unrealizedBaseMinor: sum((p) => p.unrealizedGainMinor),
      costBasisBaseMinor: sum((p) => p.costBasisMinor),
    };
  }

  budgetUsages(s: WorkspaceSnapshot, today: LocalDate): BudgetUsage[] {
    // Active «plan de imprevistos» trim the budget for the periods they cover.
    return s.budgets.filter((b) => b.closedOn === null && !budgetEnded(b, today)).map((b) => calculateBudgetUsage(adjustedBudget(b, s.settings?.contingencyPlans, today), s.transactions, s.categories, today, s.fx));
  }

  /** Finished budgets with what was spent in them (their range ends the day they were finished), newest first. */
  closedBudgetUsages(s: WorkspaceSnapshot, today: LocalDate): BudgetUsage[] {
    return s.budgets
      .filter((b) => b.closedOn !== null || budgetEnded(b, today))
      .map((b) => calculateBudgetUsage(b, s.transactions, s.categories, today, s.fx))
      .sort((a, b) => b.range.end.localeCompare(a.range.end));
  }

  async overview(ctx: AccessContext, today: LocalDate): Promise<Overview> {
    const s = await this.snapshot(ctx);
    const valuations = this.valuations(s);
    const budgets = this.budgetUsages(s, today);
    const globalBudget = budgets.find((b) => b.budget.scope === 'GLOBAL') ?? null;
    const pending = pendingOccurrences(s.rules, s.transactions, today, endOfMonth(addMonths(today, 1)));
    return {
      today,
      baseCurrency: s.fx.baseCurrency,
      valuations,
      netWorth: calculateNetWorth(valuations, s.fx.baseCurrency),
      liquidMinor: calculateLiquidCash(valuations).liquidMinor,
      safeToSpend: calculateSafeToSpend({
        today,
        valuations,
        pending,
        globalBudget,
        protectedReserveMinor: s.settings?.protectedReserveMinor ?? 0n,
        fx: s.fx,
      }),
      month: calculatePeriodSummary(s.transactions, s.categories, monthRange(today), today),
      budgets,
      closedBudgets: this.closedBudgetUsages(s, today),
      upcoming: pending.filter((p) => p.date <= addDays(today, 14)),
      recent: [...s.transactions]
        .filter((t) => t.deletedAt === null)
        .sort((a, b) => b.occurredOn.localeCompare(a.occurredOn) || b.occurredAt.localeCompare(a.occurredAt))
        .slice(0, 8),
      investments: this.investments(s, valuations),
      hasAccounts: s.accounts.some((a) => a.archivedAt === null),
    };
  }

  /** Liquid-cash view of accounts as of a date (holdings are never liquid). */
  valuationsAsOf(s: WorkspaceSnapshot, asOf: LocalDate): AccountValuation[] {
    const txs = s.transactions.filter((t) => t.occurredOn <= asOf);
    const inv = s.investmentTransactions.filter((t) => t.occurredOn <= asOf);
    return s.accounts
      .filter((a) => a.archivedAt === null)
      .map((account) => valueAccount(account, calculateAccountBalance(account, txs, inv), 0n, 0, s.fx));
  }

  /**
   * Home summary for the month containing `month` (spec: Balance disponible,
   * Seguro para gastar, Proyección). Every figure comes from the same engines
   * as the rest of Siena: period summary, liquid cash, safe-to-spend.
   */
  async periodOverview(ctx: AccessContext, month: LocalDate, today: LocalDate, granularity: PeriodGranularity = 'MONTH', customEnd: LocalDate | null = null): Promise<PeriodOverview> {
    requireScope(ctx, 'safe_to_spend:read');
    const s = await this.snapshot(ctx);
    const valuations = this.valuations(s);
    const budgets = this.budgetUsages(s, today);
    const globalBudget = budgets.find((b) => b.budget.scope === 'GLOBAL') ?? null;
    const pending = pendingOccurrences(s.rules, s.transactions, today, endOfMonth(addMonths(today, 1)));
    return calculatePeriodOverview({
      month,
      granularity,
      customEnd,
      today,
      fx: s.fx,
      accounts: s.accounts,
      transactions: s.transactions,
      investmentTransactions: s.investmentTransactions,
      valuationsAsOf: (asOf) => this.valuationsAsOf(s, asOf),
      summary: calculatePeriodSummary(s.transactions, s.categories, periodRange(granularity, month, today, customEnd), today),
      safeToSpend: calculateSafeToSpend({ today, valuations, pending, globalBudget, protectedReserveMinor: s.settings?.protectedReserveMinor ?? 0n, fx: s.fx }),
      pending,
      globalBudget,
    });
  }

  async statistics(ctx: AccessContext, range: DateRange, today: LocalDate) {
    const s = await this.snapshot(ctx);
    return {
      summary: calculatePeriodSummary(s.transactions, s.categories, range, today),
      series: monthlySeries(s.transactions, today, 6),
      trend: cumulativeSpend(s.transactions, range, today),
      contributions: monthlyContributions(s.investmentTransactions, range.start),
      previousContributions: monthlyContributions(s.investmentTransactions, addMonths(range.start, -1)),
    };
  }

  subscriptions(s: WorkspaceSnapshot): Subscriptions {
    const items = s.rules
      .filter((r) => r.isActive && r.isSubscription && r.type === 'EXPENSE')
      .map((rule) => {
        const monthly = monthlyAmountMinor(rule);
        return { rule, monthlyMinor: monthly, yearlyMinor: yearlyAmountMinor(rule), baseMonthlyMinor: toBase(s.fx, monthly, rule.currency) };
      });
    const monthlyTotal = items.reduce((sum, i) => sum + (i.baseMonthlyMinor ?? 0n), 0n);
    return { items, monthlyTotalMinor: monthlyTotal, yearlyTotalMinor: monthlyTotal * 12n };
  }
}
