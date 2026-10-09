import type { ContingencyPlan } from '../budgets/contingency';
import type { BudgetPlanPrefs } from '../budgets/recommend';
import type { WatchItem } from '../investments/watchlist';
import type { LocalDate } from '../shared/dates';
import type { AccountId, ExchangeRateId, WorkspaceId } from '../shared/ids';
import type { CurrencyCode } from '../shared/money';
import type { SyncMetadata } from '../shared/sync';

/** Financial preferences that belong to the workspace (synced), one row per workspace. */
export interface WorkspaceSettings extends SyncMetadata {
  readonly workspaceId: WorkspaceId;
  /** "Reserva mínima protegida" subtracted from Disponible para gastar (spec §11). */
  readonly protectedReserveMinor: bigint;
  readonly defaultAccountId: AccountId | null;
  /** «Recomendar presupuesto»: mode, savings share and commitments left out (synced with the account). */
  readonly budgetPlan: BudgetPlanPrefs;
  /** Where «Gasto rápido» and «Ingreso rápido» go when no account is chosen. Null: the default account. */
  readonly quickAccounts: QuickAccounts;
  /** «Plan de imprevistos»: active plans that trim budgets over the next periods. */
  readonly contingencyPlans: readonly ContingencyPlan[];
  /** «Acciones a monitorear»: stocks followed with the price to buy or sell at. */
  readonly watchlist: readonly WatchItem[];
}

export interface QuickAccounts {
  readonly expenseAccountId: AccountId | null;
  readonly incomeAccountId: AccountId | null;
}

export const DEFAULT_QUICK_ACCOUNTS: QuickAccounts = { expenseAccountId: null, incomeAccountId: null };

/**
 * Manually entered exchange rate: 1 unit of `currency` = `rate` units of the
 * workspace base currency, effective from `effectiveOn` (spec §58). Siena never
 * invents rates; a missing rate is shown as "sin tipo de cambio".
 */
export interface ExchangeRate extends SyncMetadata {
  readonly id: ExchangeRateId;
  readonly workspaceId: WorkspaceId;
  readonly createdBy: string;
  readonly currency: CurrencyCode;
  /** Decimal string, up to 8 decimals. */
  readonly rate: string;
  /** Explicit quote base; legacy null is unverified for actionable sizing. */
  readonly baseCurrency?: CurrencyCode | null;
  readonly effectiveOn: LocalDate;
  readonly source: 'MANUAL' | 'PROVIDER';
}
