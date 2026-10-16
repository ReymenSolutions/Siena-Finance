import type { AccessContext } from '../access/access-context';
import type { LedgerServiceDeps } from '../ledger/deps';
import { loadFx } from '../ledger/deps';
import type { WorkspaceRepositories } from '../ledger/repositories';
import type { Notification } from '../notifications/model';
import { publishNotification } from '../notifications/service';
import type { DateRange, LocalDate } from '../shared/dates';
import { inRange, toLocalDate } from '../shared/dates';
import { DomainError } from '../shared/errors';
import { formatMoneyLabel } from '../shared/money';
import { adjustedBudget } from './contingency';
import { budgetRange, calculateBudgetUsage } from './engine';
import type { Budget } from './model';

/** A threshold (or the "exceeded" mark) a budget has reached in one of its periods. */
export interface BudgetAlertEvent {
  readonly budget: Budget;
  readonly range: DateRange;
  readonly spentMinor: bigint;
  /** A configured percentage, or `'EXCEEDED'` when spending is above 100%. */
  readonly threshold: number | 'EXCEEDED';
}

/** `budget:<id>:<periodStart>:<75|exceeded>` — one notification per budget, period and threshold. */
export function budgetAlertKey(budgetId: string, periodStart: LocalDate, threshold: number | 'EXCEEDED'): string {
  return `budget:${budgetId}:${periodStart}:${threshold === 'EXCEEDED' ? 'exceeded' : threshold}`;
}

/**
 * Every threshold the spending has reached in the period, lowest first. Going
 * from 40% to 80% in one movement reports 50% and 75%. Exact integer math: a
 * threshold t is reached when spent × 100 ≥ amount × t.
 */
export function reachedBudgetAlerts(budget: Budget, range: DateRange, spentMinor: bigint): BudgetAlertEvent[] {
  if (budget.alertThresholds.length === 0 || spentMinor <= 0n) return [];
  const events: BudgetAlertEvent[] = [...new Set(budget.alertThresholds)]
    .sort((a, b) => a - b)
    .filter((t) => spentMinor * 100n >= budget.amountMinor * BigInt(t))
    .map((threshold) => ({ budget, range, spentMinor, threshold }));
  if (spentMinor > budget.amountMinor) events.push({ budget, range, spentMinor, threshold: 'EXCEEDED' });
  return events;
}

function budgetTitle(name: string): string {
  return /^presupuesto\b/i.test(name) ? name : `Presupuesto de ${name}`;
}

export function describeBudgetAlert(event: BudgetAlertEvent, currency: string): { title: string; message: string } {
  const spent = formatMoneyLabel(event.spentMinor, currency);
  const limit = formatMoneyLabel(event.budget.amountMinor, currency);
  if (event.threshold === 'EXCEEDED') {
    const over = formatMoneyLabel(event.spentMinor - event.budget.amountMinor, currency);
    return {
      title: `${budgetTitle(event.budget.name)} excedido`,
      message: `Llevas ${spent} de tu presupuesto de ${limit}: te pasaste por ${over}.`,
    };
  }
  return {
    title: `${budgetTitle(event.budget.name)} al ${event.threshold}%`,
    message: `Has utilizado ${spent} de tu presupuesto de ${limit}.`,
  };
}

/**
 * Budget alerts (spec §33). Called by every write that can change what a
 * budget counts (new, edited, deleted or restored expenses and refunds, and
 * budget edits), with the dates it touched. For each budget period containing
 * one of those dates it publishes the thresholds reached that were not
 * notified before in that period. The dedupe key makes "only once per period"
 * a database guarantee; a new period has new keys, so alerts start over.
 *
 * Lowering spending (edit or delete) never retracts an alert already sent: it
 * stays in the history, and the same threshold is not repeated if spending
 * rises again within the period.
 */
export async function evaluateBudgetAlerts(
  deps: LedgerServiceDeps,
  ctx: AccessContext,
  repos: WorkspaceRepositories,
  dates: readonly LocalDate[],
): Promise<Notification[]> {
  const plans = (await repos.settings.get())?.contingencyPlans;
  const budgets = (await repos.budgets.list()).filter((b) => b.deletedAt === null && b.closedOn === null && b.alertThresholds.length > 0);
  if (budgets.length === 0 || dates.length === 0) return [];
  const workspace = await deps.identity.getWorkspace(ctx.workspaceId);
  if (!workspace) throw new DomainError('NOT_FOUND', 'Espacio no encontrado');
  const [transactions, categories, fx] = await Promise.all([repos.transactions.list(), repos.categories.list(), loadFx(deps, ctx, repos)]);

  const created: Notification[] = [];
  for (const budget of budgets) {
    const periods = new Map<LocalDate, LocalDate>();
    for (const date of new Set(dates)) {
      const range = budgetRange(budget, date);
      if (inRange(date, range)) periods.set(range.start, date);
    }
    for (const date of periods.values()) {
      // The budget as it stands that period (trimmed by an active plan de imprevistos, if any).
      const effective = adjustedBudget(budget, plans, date);
      const usage = calculateBudgetUsage(effective, transactions, categories, date, fx);
      for (const event of reachedBudgetAlerts(effective, usage.range, usage.spentMinor)) {
        const { title, message } = describeBudgetAlert(event, workspace.baseCurrency);
        created.push(
          ...(await publishNotification(deps, ctx, repos, {
            type: event.threshold === 'EXCEEDED' ? 'BUDGET_EXCEEDED' : 'BUDGET_THRESHOLD',
            title,
            message,
            relatedEntityType: 'budget',
            relatedEntityId: budget.id,
            dedupeKey: budgetAlertKey(budget.id, usage.range.start, event.threshold),
            metadata: {
              budgetId: budget.id,
              threshold: event.threshold === 'EXCEEDED' ? null : event.threshold,
              exceeded: event.threshold === 'EXCEEDED',
              periodStart: usage.range.start,
              periodEnd: usage.range.end,
              spentMinor: usage.spentMinor.toString(),
              amountMinor: effective.amountMinor.toString(),
              currency: workspace.baseCurrency,
            },
          })),
        );
      }
    }
  }
  return created;
}

/** Today's date for budget edits, which affect the current period. */
export function todayFor(deps: LedgerServiceDeps): LocalDate {
  return toLocalDate(deps.clock.now());
}
