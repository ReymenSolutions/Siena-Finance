import type { LocalDate } from '../shared/dates';
import type { BudgetId, CategoryId } from '../shared/ids';
import type { SyncMetadata, WorkspaceOwned } from '../shared/sync';

export const BUDGET_PERIODS = ['WEEKLY', 'BIWEEKLY', 'MONTHLY', 'QUARTERLY', 'CUSTOM'] as const;
export type BudgetPeriod = (typeof BUDGET_PERIODS)[number];

export const BUDGET_PERIOD_LABELS: Readonly<Record<BudgetPeriod, string>> = {
  WEEKLY: 'Semanal',
  BIWEEKLY: 'Quincenal',
  MONTHLY: 'Mensual',
  QUARTERLY: 'Trimestral',
  CUSTOM: 'Personalizado',
};

/**
 * Spending limit (spec §32). Amount is in the workspace base currency.
 * GLOBAL budgets cover all expense categories; CATEGORIES budgets cover the
 * listed categories and their subcategories.
 */
export interface Budget extends SyncMetadata, WorkspaceOwned {
  readonly id: BudgetId;
  readonly name: string;
  readonly scope: 'GLOBAL' | 'CATEGORIES';
  readonly categoryIds: readonly CategoryId[];
  readonly amountMinor: bigint;
  readonly period: BudgetPeriod;
  /** Only for CUSTOM periods. */
  readonly customStart: LocalDate | null;
  readonly customEnd: LocalDate | null;
  /** The budget starts counting on this day (a new budget starts at zero, not at the start of the month); null: the period's start. */
  readonly startsOn: LocalDate | null;
  /**
   * Repeats by itself: a calendar period (month, fortnight…) every time, a custom range again and again with the same
   * length (e.g. payday to payday). Off: it covers that one period only and, once it ends, moves to «Finalizados».
   * Null: a budget saved before this existed (calendar periods repeat, a custom range does not).
   */
  readonly recurring: boolean | null;
  /** Finished on this day: it stops counting and alerting, and stays as history; null: active. */
  readonly closedOn: LocalDate | null;
  /** Percentages at which to alert, e.g. [50, 75, 90, 100] (spec §33). */
  readonly alertThresholds: readonly number[];
}
