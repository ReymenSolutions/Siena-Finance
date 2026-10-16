import { BackupService } from './backup/service';
import { BudgetService } from './budgets/service';
import { FinanceService } from './engine/finance-service';
import { WorkspaceService } from './identity/workspace-service';
import { InvestmentService } from './investments/service';
import { InvestmentIntelligenceService } from './investments/intelligence/service';
import { AccountService } from './ledger/account-service';
import { CategoryService } from './ledger/category-service';
import type { LedgerServiceDeps } from './ledger/deps';
import { ObligationService } from './ledger/obligation-service';
import { TagService } from './ledger/tag-service';
import { QuickExpenseService } from './ledger/quick-expense';
import { QuickIncomeService } from './ledger/quick-income';
import { WatchlistService } from './investments/watchlist-service';
import { ContingencyService } from './budgets/contingency-service';
import { TransactionService } from './ledger/transaction-service';
import { ShortcutIntegrationService, TransactionImportService } from './imports/service';
import { StatementImportService } from './imports/statement-service';
import { MarketService } from './market/service';
import { NotificationService } from './notifications/service';
import { RecurringService } from './recurring/service';
import { SettingsService } from './settings/service';

/** All application services, wired once per client (app, API, tests). */
export interface SienaServices {
  readonly workspaces: WorkspaceService;
  readonly accounts: AccountService;
  readonly categories: CategoryService;
  readonly tags: TagService;
  readonly transactions: TransactionService;
  readonly budgets: BudgetService;
  readonly recurring: RecurringService;
  readonly settings: SettingsService;
  readonly investments: InvestmentService;
  readonly investmentIntelligence: InvestmentIntelligenceService;
  readonly finance: FinanceService;
  readonly backup: BackupService;
  readonly notifications: NotificationService;
  readonly quickExpense: QuickExpenseService;
  readonly quickIncome: QuickIncomeService;
  readonly contingency: ContingencyService;
  readonly watchlist: WatchlistService;
  readonly imports: TransactionImportService;
  readonly shortcutIntegrations: ShortcutIntegrationService;
  readonly obligations: ObligationService;
  readonly market: MarketService;
  readonly statements: StatementImportService;
}

export function createServices(deps: LedgerServiceDeps): SienaServices {
  return {
    workspaces: new WorkspaceService({ identity: deps.identity, ids: deps.ids, clock: deps.clock }),
    accounts: new AccountService(deps),
    categories: new CategoryService(deps),
    tags: new TagService(deps),
    transactions: new TransactionService(deps),
    budgets: new BudgetService(deps),
    recurring: new RecurringService(deps),
    settings: new SettingsService(deps),
    investments: new InvestmentService(deps),
    investmentIntelligence: new InvestmentIntelligenceService(deps),
    finance: new FinanceService(deps),
    backup: new BackupService(deps),
    notifications: new NotificationService(deps),
    quickExpense: new QuickExpenseService(deps),
    quickIncome: new QuickIncomeService(deps),
    contingency: new ContingencyService(deps),
    watchlist: new WatchlistService(deps),
    imports: new TransactionImportService(deps),
    shortcutIntegrations: new ShortcutIntegrationService(deps),
    obligations: new ObligationService(deps),
    market: new MarketService(deps),
    statements: new StatementImportService(deps),
  };
}

/**
 * Methods that compute over data already loaded (no database access) and return
 * plain values synchronously. `serializeCalls` lets them through untouched.
 */
export const PURE_SERVICE_METHODS: Readonly<Record<string, readonly string[]>> = {
  finance: ['valuations', 'investments', 'budgetUsages', 'closedBudgetUsages', 'valuationsAsOf', 'subscriptions'],
};
