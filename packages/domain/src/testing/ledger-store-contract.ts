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
import { isDomainError } from '../shared/errors';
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
  const deps = { store: harness.store, ids: uuidv7Generator, clock };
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

  return { ...harness, workspaces, accounts, categories, transactions, local, newOwner };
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
}
