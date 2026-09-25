import { describe, expect, it } from 'vitest';
import type { AccessContext } from '../access/access-context';
import { authorize } from '../access/authorize';
import type { Principal } from '../access/principal';
import { principalFromApiToken } from '../access/principal';
import type { IdentityRepository } from '../identity/model';
import { WorkspaceService } from '../identity/workspace-service';
import { AccountService } from '../ledger/account-service';
import { CategoryService } from '../ledger/category-service';
import type { Transaction } from '../ledger/model';
import type { LedgerStore } from '../ledger/repositories';
import { TransactionService } from '../ledger/transaction-service';
import { BudgetService } from '../budgets/service';
import { NotificationService } from '../notifications/service';
import type { NotificationId } from '../shared/ids';
import { isDomainError } from '../shared/errors';
import { createTestEnv } from './env';
import { parseBackup, serializeBackup } from '../backup/format';
import type { ApiTokenId, TransactionId, UserId } from '../shared/ids';
import { uuidv7Generator } from '../shared/ids';
import type { Clock } from '../shared/sync';

export interface StoreHarness {
  readonly identity: IdentityRepository;
  readonly store: LedgerStore;
}

const clock: Clock = { now: () => new Date('2026-09-15T18:00:00.000Z') };

async function expectCode(promise: Promise<unknown> | (() => unknown), code: string): Promise<void> {
  try {
    await (typeof promise === 'function' ? promise() : promise);
  } catch (error) {
    if (isDomainError(error)) {
      expect(error.code).toBe(code);
      return;
    }
    throw error;
  }
  throw new Error(`Expected DomainError ${code}`);
}

function setup(harness: StoreHarness) {
  const deps = { store: harness.store, identity: harness.identity, ids: uuidv7Generator, clock };
  const workspaces = new WorkspaceService({ identity: harness.identity, ids: uuidv7Generator, clock });
  const accounts = new AccountService(deps);
  const categories = new CategoryService(deps);
  const transactions = new TransactionService(deps);
  const local = (userId: UserId): Principal => ({ kind: 'local-device', userId });

  async function newOwner(name: string) {
    const { user, workspace } = await workspaces.createLocalOwner({
      displayName: name,
      name: `Personal ${name}`,
      baseCurrency: 'MXN',
    });
    const ctx = await authorize(harness.identity, local(user.id), workspace.id);
    return { user, workspace, ctx };
  }

  const budgets = new BudgetService(deps);
  const notifications = new NotificationService(deps);
  return { ...harness, workspaces, accounts, categories, transactions, budgets, notifications, local, newOwner };
}

/**
 * Behavioural contract every persistence adapter must satisfy. The same suite
 * runs against the in-memory reference store and the SQLite store (and later
 * the server's Postgres store).
 */
export function runLedgerStoreContract(name: string, makeHarness: () => Promise<StoreHarness>): void {
  describe(`${name}: ledger basics`, () => {
    it('derives balances from ledger rows', async () => {
      const s = setup(await makeHarness());
      const a = await s.newOwner('Ana');
      const bbva = await s.accounts.createAccount(a.ctx, { name: 'BBVA', type: 'DEBIT', currency: 'MXN', openingBalance: '10000' });
      const cash = await s.accounts.createAccount(a.ctx, { name: 'Efectivo', type: 'CASH', currency: 'MXN' });
      const card = await s.accounts.createAccount(a.ctx, { name: 'Amex', type: 'CREDIT_CARD', currency: 'MXN', openingBalance: '-500.50' });

      await s.transactions.recordExpense(a.ctx, { accountId: bbva.id, amount: '340' });
      await s.transactions.recordIncome(a.ctx, { accountId: bbva.id, amount: 18500 });
      await s.transactions.recordTransfer(a.ctx, { fromAccountId: bbva.id, toAccountId: cash.id, amount: '1000' });
      await s.transactions.recordExpense(a.ctx, { accountId: card.id, amount: '427.68' });
      // Paying the card is a transfer, not a second expense (spec §29).
      await s.transactions.recordTransfer(a.ctx, { fromAccountId: bbva.id, toAccountId: card.id, amount: '928.18' });

      expect((await s.accounts.getBalance(a.ctx, bbva.id)).amountMinor).toBe(2623182n);
      expect((await s.accounts.getBalance(a.ctx, cash.id)).amountMinor).toBe(100000n);
      expect((await s.accounts.getBalance(a.ctx, card.id)).amountMinor).toBe(0n);
    });

    it('stamps workspace and author from the access context, and soft-deletes', async () => {
      const s = setup(await makeHarness());
      const a = await s.newOwner('Ana');
      const acct = await s.accounts.createAccount(a.ctx, { name: 'BBVA', type: 'DEBIT', currency: 'MXN', openingBalance: '100' });
      const tx = await s.transactions.recordExpense(a.ctx, { accountId: acct.id, amount: '40' });
      expect(tx.workspaceId).toBe(a.workspace.id);
      expect(tx.createdBy).toBe(a.user.id);

      await s.transactions.deleteTransaction(a.ctx, tx.id);
      expect((await s.accounts.getBalance(a.ctx, acct.id)).amountMinor).toBe(10000n);
      expect(await s.transactions.listTransactions(a.ctx)).toHaveLength(0);
      const all = await s.transactions.listTransactions(a.ctx, { includeDeleted: true });
      expect(all[0]?.deletedAt).not.toBeNull();
    });
  });

  describe(`${name}: isolation between users`, () => {
    it("never returns another workspace's rows", async () => {
      const s = setup(await makeHarness());
      const a = await s.newOwner('Ana');
      const b = await s.newOwner('Beto');
      const acct = await s.accounts.createAccount(a.ctx, { name: 'BBVA', type: 'DEBIT', currency: 'MXN' });
      const tx = await s.transactions.recordIncome(a.ctx, { accountId: acct.id, amount: '500' });

      expect(await s.accounts.listAccounts(b.ctx)).toEqual([]);
      expect(await s.transactions.listTransactions(b.ctx)).toEqual([]);
      const bRepos = s.store.forWorkspace(b.ctx);
      expect(await bRepos.accounts.get(acct.id)).toBeNull();
      expect(await bRepos.transactions.get(tx.id)).toBeNull();
      await expectCode(s.accounts.getBalance(b.ctx, acct.id), 'NOT_FOUND');
    });

    it("cannot write against another workspace's account or category", async () => {
      const s = setup(await makeHarness());
      const a = await s.newOwner('Ana');
      const b = await s.newOwner('Beto');
      const aAcct = await s.accounts.createAccount(a.ctx, { name: 'BBVA', type: 'DEBIT', currency: 'MXN' });
      const aCat = await s.categories.createCategory(a.ctx, { name: 'Comida', kind: 'EXPENSE' });
      const bAcct = await s.accounts.createAccount(b.ctx, { name: 'Efectivo', type: 'CASH', currency: 'MXN' });

      await expectCode(s.transactions.recordExpense(b.ctx, { accountId: aAcct.id, amount: '10' }), 'NOT_FOUND');
      await expectCode(s.transactions.recordExpense(b.ctx, { accountId: bAcct.id, categoryId: aCat.id, amount: '10' }), 'NOT_FOUND');
      await expectCode(s.transactions.recordTransfer(b.ctx, { fromAccountId: bAcct.id, toAccountId: aAcct.id, amount: '10' }), 'NOT_FOUND');
      expect(await s.transactions.listTransactions(a.ctx)).toEqual([]);
      expect(await s.transactions.listTransactions(b.ctx)).toEqual([]);
    });

    it('cannot be authorized into a workspace without membership', async () => {
      const s = setup(await makeHarness());
      const a = await s.newOwner('Ana');
      const b = await s.newOwner('Beto');
      await expectCode(authorize(s.identity, s.local(b.user.id), a.workspace.id), 'NOT_FOUND');
    });

    it('rejects forged access contexts', async () => {
      const s = setup(await makeHarness());
      const a = await s.newOwner('Ana');
      const b = await s.newOwner('Beto');
      const forged = { ...b.ctx, workspaceId: a.workspace.id } as AccessContext;
      await expectCode(() => s.store.forWorkspace(forged), 'FORBIDDEN');
      await expectCode(s.accounts.listAccounts(forged), 'FORBIDDEN');
    });

    it('repositories refuse rows owned by, or pointing into, another workspace', async () => {
      const s = setup(await makeHarness());
      const a = await s.newOwner('Ana');
      const b = await s.newOwner('Beto');
      const aAcct = await s.accounts.createAccount(a.ctx, { name: 'BBVA', type: 'DEBIT', currency: 'MXN' });
      const bAcct = await s.accounts.createAccount(b.ctx, { name: 'Efectivo', type: 'CASH', currency: 'MXN' });
      const bTx = await s.transactions.recordExpense(b.ctx, { accountId: bAcct.id, amount: '10' });
      const bRepos = s.store.forWorkspace(b.ctx);

      // Row claiming to belong to A, written through B's scope.
      await expect(bRepos.accounts.save({ ...aAcct, name: 'hijacked' })).rejects.toThrow();
      // Row in B's workspace that references A's account (would bypass services).
      const crossRef: Transaction = { ...bTx, id: uuidv7Generator.next() as TransactionId, accountId: aAcct.id };
      await expect(bRepos.transactions.save(crossRef)).rejects.toThrow();
      // Re-using A's primary key from B's scope must not overwrite A's row.
      await expect(bRepos.accounts.save({ ...aAcct, workspaceId: b.workspace.id, createdBy: b.user.id, name: 'hijacked' })).rejects.toThrow();

      const aAccounts = await s.accounts.listAccounts(a.ctx);
      expect(aAccounts.map((x) => x.name)).toEqual(['BBVA']);
      expect(await s.transactions.listTransactions(b.ctx)).toHaveLength(1);
    });
  });

  describe(`${name}: full ledger round-trip`, () => {
    it('persists every entity type and keeps them isolated per workspace', async () => {
      const harness = await makeHarness();
      const envA = await createTestEnv({ harness });
      const envB = await createTestEnv({ harness });
      const a = envA.services;
      await a.categories.seedDefaults(envA.ctx);
      const cats = await a.categories.listCategories(envA.ctx);
      const food = cats.find((c) => c.name === 'Restaurantes')!;
      const bank = await a.accounts.createAccount(envA.ctx, { name: 'BBVA', type: 'DEBIT', currency: 'MXN', openingBalance: '20000', last4: '1234' });
      const ib = await a.accounts.createAccount(envA.ctx, { name: 'IBKR', type: 'BROKERAGE', currency: 'USD' });
      const card = await a.accounts.createAccount(envA.ctx, { name: 'Amex', type: 'CREDIT_CARD', currency: 'MXN', creditLimit: '30000', statementDay: 18, paymentDueDay: 5 });
      await a.settings.addRate(envA.ctx, { currency: 'USD', rate: '18.25', effectiveOn: '2026-09-01' });
      await a.settings.updateSettings(envA.ctx, { protectedReserve: '5000', defaultAccountId: bank.id });
      const tx = await a.transactions.recordExpense(envA.ctx, { accountId: bank.id, amount: '245.50', categoryId: food.id, merchantName: "Carl's Jr", tags: ['ViajeCancun', 'Trabajo'], note: 'con equipo' });
      await a.transactions.recordTransfer(envA.ctx, { fromAccountId: bank.id, toAccountId: ib.id, amount: '9125', destinationAmount: '500' });
      await a.transactions.recordExpense(envA.ctx, { accountId: card.id, amount: '1000' });
      const rule = await a.recurring.createRule(envA.ctx, { name: 'Netflix', type: 'EXPENSE', amount: '299', accountId: bank.id, frequency: 'MONTHLY', startOn: '2026-09-10', dayOfMonth: 'LAST', isSubscription: true });
      await a.transactions.recordOccurrence(envA.ctx, rule, '2026-09-30');
      await a.budgets.createBudget(envA.ctx, { name: 'Comida', scope: 'CATEGORIES', categoryIds: [food.id], amount: '4000', period: 'MONTHLY' });
      await a.investments.recordBuy(envA.ctx, { accountId: ib.id, symbol: 'NBIS', quantity: '1.63519', unitPrice: '195.25', fees: '1.20' });
      await a.investments.recordDividend(envA.ctx, { accountId: ib.id, symbol: 'NBIS', amount: '2.10' });
      await a.investments.setPrice(envA.ctx, 'NBIS', '239.123456');

      // Round-trip: values come back exactly as stored.
      const snap = await a.finance.snapshot(envA.ctx);
      const storedTx = snap.transactions.find((t) => t.id === tx.id)!;
      expect(storedTx).toMatchObject({ amountMinor: 24550n, merchantName: "Carl's Jr", note: 'con equipo', categoryId: food.id, occurredOn: tx.occurredOn });
      expect(storedTx.tagIds).toHaveLength(2);
      expect(snap.accounts.find((x) => x.id === bank.id)).toMatchObject({ last4: '1234', includeInLiquidity: true });
      expect(snap.accounts.find((x) => x.id === card.id)).toMatchObject({ creditLimitMinor: 3000000n, statementDay: 18, paymentDueDay: 5 });
      expect(snap.rules[0]).toMatchObject({ dayOfMonth: 'LAST', isSubscription: true, amountMinor: 29900n });
      expect(snap.budgets[0]!.categoryIds).toEqual([food.id]);
      expect(snap.budgets[0]!.alertThresholds).toEqual([50, 75, 90, 100]);
      expect(snap.settings).toMatchObject({ protectedReserveMinor: 500000n, defaultAccountId: bank.id });
      const nbis = [...snap.positions.values()][0]!;
      expect(nbis.quantity).toBe(163519000n);
      expect(nbis.dividendsMinor).toBe(210n);
      expect(snap.snapshots[0]!.unitPrice).toBe(23912345600n);
      expect((await a.accounts.getBalance(envA.ctx, bank.id)).amountMinor).toBe(2000000n - 24550n - 912500n - 29900n);
      const o = await a.finance.overview(envA.ctx, '2026-09-15');
      expect(o.netWorth.unconverted).toHaveLength(0);

      // Nothing leaks into another workspace sharing the same store.
      const b = envB.services;
      const bSnap = await b.finance.snapshot(envB.ctx);
      for (const key of ['accounts', 'categories', 'tags', 'transactions', 'investmentTransactions', 'assets', 'snapshots', 'rules', 'budgets'] as const) {
        expect(bSnap[key]).toHaveLength(0);
      }
      expect(bSnap.settings).toBeNull();
      expect(bSnap.fx.rates).toHaveLength(0);
      await expectCode(b.investments.recordSell(envB.ctx, { accountId: ib.id, symbol: 'NBIS', quantity: '1', unitPrice: '1' }), 'NOT_FOUND');
      await expectCode(b.recurring.createRule(envB.ctx, { name: 'x', type: 'EXPENSE', amount: '1', accountId: bank.id, frequency: 'MONTHLY', startOn: '2026-09-01' }), 'NOT_FOUND');
      await expectCode(b.budgets.createBudget(envB.ctx, { name: 'x', scope: 'CATEGORIES', categoryIds: [food.id], amount: '1', period: 'MONTHLY' }), 'NOT_FOUND');
      await expectCode(b.settings.updateSettings(envB.ctx, { defaultAccountId: bank.id }), 'NOT_FOUND');
      await expectCode(b.transactions.recordOccurrence(envB.ctx, rule, '2026-10-31'), 'NOT_FOUND');

      // Raw repository writes pointing into A are refused.
      const bRepos = harness.store.forWorkspace(envB.ctx);
      const bBank = await b.accounts.createAccount(envB.ctx, { name: 'B', type: 'DEBIT', currency: 'MXN' });
      const bTx = await b.transactions.recordExpense(envB.ctx, { accountId: bBank.id, amount: '1' });
      const aTag = snap.tags[0]!;
      await expect(bRepos.transactions.save({ ...bTx, id: uuidv7Generator.next() as TransactionId, tagIds: [aTag.id] })).rejects.toThrow();
      await expect(bRepos.transactions.save({ ...bTx, id: uuidv7Generator.next() as TransactionId, recurringRuleId: rule.id })).rejects.toThrow();
      const aInv = snap.investmentTransactions[0]!;
      await expect(bRepos.investmentTransactions.save({ ...aInv, id: uuidv7Generator.next() as never, workspaceId: envB.workspace.id, accountId: bBank.id })).rejects.toThrow();
      expect((await b.finance.snapshot(envB.ctx)).investmentTransactions).toHaveLength(0);
      expect((await harness.store.forWorkspace(envA.ctx).audit.list(100)).length).toBeGreaterThan(10);
      expect(await harness.store.forWorkspace(envB.ctx).audit.list(100)).toSatisfy((events: { workspaceId: string }[]) =>
        events.every((e) => e.workspaceId === envB.workspace.id),
      );
    });
  });

  describe(`${name}: backup and restore`, () => {
    async function richEnv(harness: StoreHarness) {
      const env = await createTestEnv({ harness, now: '2026-09-15T18:00:00.000Z' });
      const s = env.services;
      await s.categories.seedDefaults(env.ctx);
      const cats = await s.categories.listCategories(env.ctx);
      const food = cats.find((c) => c.name === 'Restaurantes')!;
      const bank = await s.accounts.createAccount(env.ctx, { name: 'BBVA', type: 'DEBIT', currency: 'MXN', openingBalance: '30500', last4: '4321' });
      const card = await s.accounts.createAccount(env.ctx, { name: 'Amex', type: 'CREDIT_CARD', currency: 'MXN', creditLimit: '30000' });
      const ib = await s.accounts.createAccount(env.ctx, { name: 'IBKR', type: 'BROKERAGE', currency: 'USD', openingBalance: '1000' });
      await s.settings.addRate(env.ctx, { currency: 'USD', rate: '18.25', effectiveOn: '2026-09-01' });
      await s.settings.updateSettings(env.ctx, { protectedReserve: '5000', defaultAccountId: bank.id });
      const tx = await s.transactions.recordExpense(env.ctx, { accountId: bank.id, amount: '245.50', categoryId: food.id, merchantName: 'Tacos', tags: ['ViajeCancun'] });
      await s.transactions.recordExpense(env.ctx, { accountId: card.id, amount: '1300' });
      await s.transactions.recordTransfer(env.ctx, { fromAccountId: bank.id, toAccountId: card.id, amount: '500' });
      const rule = await s.recurring.createRule(env.ctx, { name: 'Netflix', type: 'EXPENSE', amount: '299', accountId: bank.id, frequency: 'MONTHLY', startOn: '2026-09-10', isSubscription: true });
      await s.transactions.recordOccurrence(env.ctx, rule, '2026-09-10');
      await s.budgets.createBudget(env.ctx, { name: 'Comida', scope: 'CATEGORIES', categoryIds: [food.id], amount: '4000', period: 'MONTHLY' });
      await s.budgets.createBudget(env.ctx, { name: 'General', scope: 'GLOBAL', amount: '3000', period: 'MONTHLY', alertThresholds: [50] });
      await s.investments.recordBuy(env.ctx, { accountId: ib.id, symbol: 'NBIS', quantity: '1.63519', unitPrice: '195', occurredOn: '2026-09-01' });
      await s.investments.recordSell(env.ctx, { accountId: ib.id, symbol: 'NBIS', quantity: '0.5', unitPrice: '247', occurredOn: '2026-09-05' });
      await s.investments.setPrice(env.ctx, 'NBIS', '239.123456');
      const deleted = await s.transactions.recordExpense(env.ctx, { accountId: bank.id, amount: '1' });
      await s.transactions.deleteTransaction(env.ctx, deleted.id);
      return { env, tx, deleted, bank };
    }

    it('round-trips every entity so derived figures are identical', async () => {
      const a = await richEnv(await makeHarness());
      const file = serializeBackup(await a.env.services.backup.createBackup(a.env.ctx));
      const backup = parseBackup(file);

      const b = await createTestEnv({ harness: await makeHarness(), now: '2026-09-15T19:00:00.000Z' });
      const summary = await b.services.backup.restoreBackup(b.ctx, backup);
      expect(summary.tables.transactions.inserted).toBe(5); // 4 active + 1 soft-deleted
      expect(summary.tables.accounts.inserted).toBe(3);

      const [oa, ob] = await Promise.all([a.env.services.finance.overview(a.env.ctx, '2026-09-15'), b.services.finance.overview(b.ctx, '2026-09-15')]);
      expect(ob.netWorth.netWorthMinor).toBe(oa.netWorth.netWorthMinor);
      expect(ob.safeToSpend.monthMinor).toBe(oa.safeToSpend.monthMinor);
      expect(ob.month.expenseMinor).toBe(oa.month.expenseMinor);
      expect(ob.investments.marketValueBaseMinor).toBe(oa.investments.marketValueBaseMinor);
      const [sa, sb] = await Promise.all([a.env.services.finance.snapshot(a.env.ctx), b.services.finance.snapshot(b.ctx)]);
      const strip = <T extends { id?: string; workspaceId?: string; createdBy?: string }>(rows: readonly T[]) =>
        [...rows].sort((x, y) => String(x.id).localeCompare(String(y.id))).map(({ workspaceId: _w, createdBy: _c, ...rest }) => rest);
      for (const key of ['accounts', 'categories', 'tags', 'transactions', 'investmentTransactions', 'assets', 'snapshots', 'rules', 'budgets'] as const) {
        expect(strip(sb[key] as never[])).toEqual(strip(sa[key] as never[]));
      }
      expect([...sb.positions.values()]).toEqual([...sa.positions.values()]);
      expect(sb.settings).toMatchObject({ protectedReserveMinor: 500000n, defaultAccountId: a.bank.id });
      // Notification history travels too, addressed to whoever restores it.
      const [na, nb] = await Promise.all([a.env.services.notifications.list(a.env.ctx), b.services.notifications.list(b.ctx)]);
      expect(na.map((n) => n.title)).toEqual(['Presupuesto de General al 50%']);
      expect(nb.map((n) => [n.id, n.title, n.readAt])).toEqual(na.map((n) => [n.id, n.title, n.readAt]));
      expect(nb.every((n) => n.recipientUserId === b.user.id)).toBe(true);
      // The restored alert keeps counting as notified: the next expense does not repeat it.
      await b.services.transactions.recordExpense(b.ctx, { accountId: a.bank.id, amount: '10' });
      expect(await b.services.notifications.unreadCount(b.ctx)).toBe(1);
      // Soft-deleted rows travel too (so deletions propagate between devices).
      expect((await b.services.transactions.listTransactions(b.ctx, { includeDeleted: true })).some((t) => t.id === a.deleted.id && t.deletedAt !== null)).toBe(true);
    });

    it('never duplicates and keeps the newer side of each row', async () => {
      const a = await richEnv(await makeHarness());
      const backup = await a.env.services.backup.createBackup(a.env.ctx);
      const b = await createTestEnv({ harness: await makeHarness(), now: '2026-09-15T19:00:00.000Z' });
      await b.services.backup.restoreBackup(b.ctx, backup);
      const again = await b.services.backup.restoreBackup(b.ctx, backup);
      expect(again.totalWritten).toBe(0);
      expect(Object.values(again.tables).every((t) => t.keptNewer === 0 && t.inserted === 0 && t.updated === 0)).toBe(true);
      expect(again.tables.transactions.unchanged).toBe(5);
      expect(await b.services.transactions.listTransactions(b.ctx)).toHaveLength(4);

      // Edited on B after the backup: B's version wins.
      b.clock.set('2026-09-16T10:00:00.000Z');
      await b.services.transactions.updateTransaction(b.ctx, a.tx.id, { amount: '300' });
      const third = await b.services.backup.restoreBackup(b.ctx, backup);
      expect(third.tables.transactions.keptNewer).toBe(1);
      expect((await b.services.transactions.getTransaction(b.ctx, a.tx.id))!.amountMinor).toBe(30000n);

      // Edited on A later still: A's newer version wins on the next restore.
      a.env.clock.set('2026-09-17T10:00:00.000Z');
      await a.env.services.transactions.updateTransaction(a.env.ctx, a.tx.id, { amount: '310' });
      const fresh = await a.env.services.backup.createBackup(a.env.ctx);
      const fourth = await b.services.backup.restoreBackup(b.ctx, fresh);
      expect(fourth.tables.transactions.updated).toBe(1);
      expect((await b.services.transactions.getTransaction(b.ctx, a.tx.id))!.amountMinor).toBe(31000n);
    });

    it('rejects incomplete backups and other currencies without writing anything', async () => {
      const a = await richEnv(await makeHarness());
      const backup = await a.env.services.backup.createBackup(a.env.ctx);
      const b = await createTestEnv({ harness: await makeHarness() });
      const broken = { ...backup, data: { ...backup.data, accounts: backup.data.accounts.filter((x) => x.type !== 'BROKERAGE') } };
      await expectCode(b.services.backup.restoreBackup(b.ctx, broken), 'VALIDATION_FAILED');
      expect(await b.services.accounts.listAccounts(b.ctx)).toHaveLength(0);
      const usd = await createTestEnv({ harness: await makeHarness(), baseCurrency: 'USD' });
      await expectCode(usd.services.backup.restoreBackup(usd.ctx, backup), 'CURRENCY_MISMATCH');
    });

    it('makes multi-row writes atomic', async () => {
      const harness = await makeHarness();
      const env = await createTestEnv({ harness });
      await expect(
        harness.store.atomically(async () => {
          await env.services.accounts.createAccount(env.ctx, { name: 'Temporal', type: 'CASH', currency: 'MXN' });
          throw new Error('boom');
        }),
      ).rejects.toThrow('boom');
      expect(await env.services.accounts.listAccounts(env.ctx)).toHaveLength(0);
    });
  });

  describe(`${name}: shared spaces (future-ready)`, () => {
    it('supports shared workspaces with roles, without touching personal ledgers', async () => {
      const s = setup(await makeHarness());
      const a = await s.newOwner('Ana');
      const b = await s.newOwner('Beto');
      const c = await s.newOwner('Caro');
      const aPersonal = await s.accounts.createAccount(a.ctx, { name: 'BBVA', type: 'DEBIT', currency: 'MXN' });

      const shared = await s.workspaces.createSharedWorkspace(a.user.id, { name: 'Casa', baseCurrency: 'MXN' });
      const aShared = await authorize(s.identity, s.local(a.user.id), shared.id);
      await s.workspaces.addMember(aShared, b.user.id, 'EDITOR');
      await s.workspaces.addMember(aShared, c.user.id, 'VIEWER');

      const houseAcct = await s.accounts.createAccount(aShared, { name: 'Cuenta Casa', type: 'BANK', currency: 'MXN', openingBalance: '5000' });
      const bShared = await authorize(s.identity, s.local(b.user.id), shared.id);
      const tx = await s.transactions.recordExpense(bShared, { accountId: houseAcct.id, amount: '1200' });
      expect(tx.createdBy).toBe(b.user.id);
      expect((await s.accounts.getBalance(aShared, houseAcct.id)).amountMinor).toBe(380000n);

      // Viewer can read but not write; editor cannot manage members.
      const cShared = await authorize(s.identity, s.local(c.user.id), shared.id);
      expect(await s.transactions.listTransactions(cShared)).toHaveLength(1);
      await expectCode(s.transactions.recordExpense(cShared, { accountId: houseAcct.id, amount: '1' }), 'FORBIDDEN');
      await expectCode(s.workspaces.revokeMember(bShared, c.user.id), 'FORBIDDEN');

      // Shared membership grants nothing in anyone's personal space.
      await expectCode(s.transactions.recordExpense(bShared, { accountId: aPersonal.id, amount: '1' }), 'NOT_FOUND');
      expect(await s.transactions.listTransactions(a.ctx)).toEqual([]);

      // Personal spaces stay single-member.
      await expectCode(s.workspaces.addMember(a.ctx, b.user.id, 'EDITOR'), 'FORBIDDEN');

      // Revocation takes effect on the next authorization.
      await s.workspaces.revokeMember(aShared, b.user.id);
      await expectCode(authorize(s.identity, s.local(b.user.id), shared.id), 'NOT_FOUND');
    });
  });

  describe(`${name}: API tokens`, () => {
    it('are pinned to one workspace and can only narrow permissions', async () => {
      const s = setup(await makeHarness());
      const a = await s.newOwner('Ana');
      const acct = await s.accounts.createAccount(a.ctx, { name: 'BBVA', type: 'DEBIT', currency: 'MXN' });
      const shared = await s.workspaces.createSharedWorkspace(a.user.id, { name: 'Casa', baseCurrency: 'MXN' });
      const token = {
        id: uuidv7Generator.next() as ApiTokenId,
        userId: a.user.id,
        workspaceId: a.workspace.id,
        name: 'iPhone',
        scopes: ['transactions:write', 'members:manage'] as const,
        tokenHash: 'hash',
        createdAt: clock.now().toISOString(),
        lastUsedAt: null,
        expiresAt: null,
        revokedAt: null,
      };
      const principal = principalFromApiToken({ ...token, scopes: [...token.scopes] }, clock.now());
      const ctx = await authorize(s.identity, principal, a.workspace.id);
      await s.transactions.recordExpense(ctx, { accountId: acct.id, amount: '500', source: 'SHORTCUT' });
      await expectCode(s.transactions.listTransactions(ctx), 'FORBIDDEN');
      await expectCode(authorize(s.identity, principal, shared.id), 'NOT_FOUND');

      await expectCode(() => principalFromApiToken({ ...token, scopes: [], revokedAt: clock.now().toISOString() }, clock.now()), 'UNAUTHENTICATED');
      await expectCode(() => principalFromApiToken({ ...token, scopes: [], expiresAt: '2026-01-01T00:00:00.000Z' }, clock.now()), 'UNAUTHENTICATED');
    });

    it('lose access when the underlying membership is revoked', async () => {
      const s = setup(await makeHarness());
      const a = await s.newOwner('Ana');
      const b = await s.newOwner('Beto');
      const shared = await s.workspaces.createSharedWorkspace(a.user.id, { name: 'Casa', baseCurrency: 'MXN' });
      const aShared = await authorize(s.identity, s.local(a.user.id), shared.id);
      await s.workspaces.addMember(aShared, b.user.id, 'EDITOR');
      const principal: Principal = {
        kind: 'api-token',
        userId: b.user.id,
        tokenId: uuidv7Generator.next() as ApiTokenId,
        workspaceId: shared.id,
        scopes: ['transactions:write'],
      };
      await authorize(s.identity, principal, shared.id);
      await s.workspaces.revokeMember(aShared, b.user.id);
      await expectCode(authorize(s.identity, principal, shared.id), 'NOT_FOUND');
    });
  });

  describe(`${name}: budget alerts and notifications`, () => {
    async function budgetEnv() {
      const s = setup(await makeHarness());
      const a = await s.newOwner('Ana');
      await s.categories.seedDefaults(a.ctx);
      const bank = await s.accounts.createAccount(a.ctx, { name: 'BBVA', type: 'DEBIT', currency: 'MXN', openingBalance: '50000' });
      const food = (await s.categories.listCategories(a.ctx)).find((c) => c.name === 'Comida')!;
      const budget = await s.budgets.createBudget(a.ctx, {
        name: 'Comida',
        scope: 'CATEGORIES',
        categoryIds: [food.id],
        amount: '10000',
        period: 'MONTHLY',
        alertThresholds: [50, 75, 90, 100],
      });
      const spend = (amount: string, occurredOn = '2026-09-15') =>
        s.transactions.recordExpense(a.ctx, { accountId: bank.id, categoryId: food.id, amount, occurredOn });
      const inbox = async () => (await s.notifications.list(a.ctx)).map((n) => n.title).sort();
      return { s, a, bank, food, budget, spend, inbox };
    }

    it('alerts once per threshold as spending crosses 50, 75, 90 and 100%', async () => {
      const { s, a, budget, spend, inbox } = await budgetEnv();
      await spend('4999.99');
      expect(await s.notifications.unreadCount(a.ctx)).toBe(0);
      await spend('0.01'); // exactly 5,000 → 50%
      expect(await inbox()).toEqual(['Presupuesto de Comida al 50%']);
      await spend('100'); // 51%: nothing new
      expect(await s.notifications.unreadCount(a.ctx)).toBe(1);
      await spend('2400'); // 75%
      await spend('1500'); // 90%
      await spend('1000'); // 100%
      expect(await inbox()).toEqual([
        'Presupuesto de Comida al 100%',
        'Presupuesto de Comida al 50%',
        'Presupuesto de Comida al 75%',
        'Presupuesto de Comida al 90%',
      ]);
      const [latest] = await s.notifications.list(a.ctx, { limit: 1 });
      expect(latest).toMatchObject({
        type: 'BUDGET_THRESHOLD',
        relatedEntityType: 'budget',
        relatedEntityId: budget.id,
        message: 'Has utilizado $10,000.00 MXN de tu presupuesto de $10,000.00 MXN.',
        readAt: null,
      });
      await spend('450');
      const exceeded = (await s.notifications.list(a.ctx)).find((n) => n.type === 'BUDGET_EXCEEDED')!;
      expect(exceeded.title).toBe('Presupuesto de Comida excedido');
      expect(exceeded.message).toContain('te pasaste por $450.00 MXN');
      await spend('10');
      expect(await s.notifications.unreadCount(a.ctx)).toBe(5);
    });

    it('reports every threshold crossed by a single movement', async () => {
      const { s, a, spend, inbox } = await budgetEnv();
      await spend('4000'); // 40%
      await spend('4000'); // 80%
      expect(await inbox()).toEqual(['Presupuesto de Comida al 50%', 'Presupuesto de Comida al 75%']);
      expect(await s.notifications.unreadCount(a.ctx)).toBe(2);
    });

    it('respects only the enabled thresholds and ignores uncovered spending', async () => {
      const { s, a, bank, budget, spend, inbox } = await budgetEnv();
      await s.budgets.updateBudget(a.ctx, budget.id, {
        name: 'Comida', scope: 'CATEGORIES', categoryIds: [...budget.categoryIds], amount: '10000', period: 'MONTHLY', alertThresholds: [90],
      });
      await s.transactions.recordExpense(a.ctx, { accountId: bank.id, amount: '9500' }); // uncategorised: not in this budget
      await spend('8000');
      expect(await inbox()).toEqual([]);
      await spend('1000');
      expect(await inbox()).toEqual(['Presupuesto de Comida al 90%']);
    });

    it('edits and deletes: new thresholds alert, lowered spending never duplicates', async () => {
      const { s, a, spend, inbox } = await budgetEnv();
      const tx = await spend('3000');
      await s.transactions.updateTransaction(a.ctx, tx.id, { amount: '7600' }); // edit 30% → 76%
      expect(await inbox()).toEqual(['Presupuesto de Comida al 50%', 'Presupuesto de Comida al 75%']);
      await s.transactions.deleteTransaction(a.ctx, tx.id); // back to 0%
      expect(await s.notifications.unreadCount(a.ctx)).toBe(2);
      await s.transactions.restoreTransaction(a.ctx, tx.id); // 76% again: already notified
      await spend('7600');
      expect(await inbox()).toEqual([
        'Presupuesto de Comida al 100%',
        'Presupuesto de Comida al 50%',
        'Presupuesto de Comida al 75%',
        'Presupuesto de Comida al 90%',
        'Presupuesto de Comida excedido',
      ]);
    });

    it('moving a movement to another month evaluates both periods', async () => {
      const { s, a, spend } = await budgetEnv();
      const tx = await spend('6000', '2026-09-10');
      await s.transactions.updateTransaction(a.ctx, tx.id, { occurredOn: '2026-10-05' });
      const keys = (await s.notifications.list(a.ctx)).map((n) => String(n.metadata.periodStart)).sort();
      expect(keys).toEqual(['2026-09-01', '2026-10-01']);
    });

    it('starts over in a new budget period', async () => {
      const { s, a, spend, inbox } = await budgetEnv();
      await spend('8000', '2026-09-20');
      await spend('8000', '2026-10-02');
      expect(await inbox()).toEqual([
        'Presupuesto de Comida al 50%',
        'Presupuesto de Comida al 50%',
        'Presupuesto de Comida al 75%',
        'Presupuesto de Comida al 75%',
      ]);
      const periods = (await s.notifications.list(a.ctx)).map((n) => `${String(n.metadata.periodStart)}:${String(n.metadata.threshold)}`);
      expect(new Set(periods).size).toBe(4);
    });

    it('lowering a budget amount alerts right away', async () => {
      const { s, a, budget, spend, inbox } = await budgetEnv();
      await spend('4000');
      await s.budgets.updateBudget(a.ctx, budget.id, {
        name: 'Comida', scope: 'CATEGORIES', categoryIds: [...budget.categoryIds], amount: '5000', period: 'MONTHLY', alertThresholds: [50, 75, 90, 100],
      });
      expect(await inbox()).toEqual(['Presupuesto de Comida al 50%', 'Presupuesto de Comida al 75%']);
    });

    it('read state is persisted and the unread count is derived from the rows', async () => {
      const { s, a, spend } = await budgetEnv();
      await spend('9500');
      const all = await s.notifications.list(a.ctx);
      expect(all).toHaveLength(3);
      expect(await s.notifications.unreadCount(a.ctx)).toBe(3);
      await s.notifications.markRead(a.ctx, all[0]!.id);
      await s.notifications.markRead(a.ctx, all[0]!.id); // idempotent
      expect(await s.notifications.unreadCount(a.ctx)).toBe(2);
      expect((await s.notifications.list(a.ctx, { unreadOnly: true })).map((n) => n.id)).not.toContain(all[0]!.id);
      // A fresh service over the same store (app restart) sees the same state.
      const again = new NotificationService({ store: s.store, identity: s.identity, ids: uuidv7Generator, clock });
      expect(await again.unreadCount(a.ctx)).toBe(2);
      await again.markUnread(a.ctx, all[0]!.id);
      expect(await again.unreadCount(a.ctx)).toBe(3);
      expect(await again.markAllRead(a.ctx)).toBe(3);
      expect(await again.unreadCount(a.ctx)).toBe(0);
      await expectCode(again.markRead(a.ctx, uuidv7Generator.next() as NotificationId), 'NOT_FOUND');
    });

    it('notifies every member of a shared workspace, each with their own read state', async () => {
      const s = setup(await makeHarness());
      const a = await s.newOwner('Ana');
      const b = await s.newOwner('Beto');
      const shared = await s.workspaces.createSharedWorkspace(a.user.id, { name: 'Casa', baseCurrency: 'MXN' });
      const aShared = await authorize(s.identity, s.local(a.user.id), shared.id);
      await s.workspaces.addMember(aShared, b.user.id, 'EDITOR');
      const bShared = await authorize(s.identity, s.local(b.user.id), shared.id);
      const acct = await s.accounts.createAccount(aShared, { name: 'Casa', type: 'DEBIT', currency: 'MXN', openingBalance: '10000' });
      await s.budgets.createBudget(aShared, { name: 'Súper', scope: 'GLOBAL', amount: '1000', period: 'MONTHLY', alertThresholds: [50] });
      await s.transactions.recordExpense(bShared, { accountId: acct.id, amount: '600' });
      expect(await s.notifications.unreadCount(aShared)).toBe(1);
      expect(await s.notifications.unreadCount(bShared)).toBe(1);
      const [bn] = await s.notifications.list(bShared);
      await s.notifications.markRead(bShared, bn!.id);
      expect(await s.notifications.unreadCount(aShared)).toBe(1);
      // Nobody can read someone else's notification, nor see it from another workspace.
      await expectCode(s.notifications.markRead(aShared, bn!.id), 'NOT_FOUND');
      expect(await s.notifications.unreadCount(a.ctx)).toBe(0);
    });

    it('a failed write leaves neither the movement nor its alert', async () => {
      const { s, a, bank, spend } = await budgetEnv();
      await spend('4000');
      await expectCode(s.transactions.recordExpense(a.ctx, { accountId: bank.id, categoryId: 'no-such-category', amount: '5000' }), 'NOT_FOUND');
      expect(await s.notifications.unreadCount(a.ctx)).toBe(0);
    });
  });
}
