import { describe, expect, it } from 'vitest';
import { authorize } from '../src';
import { createTestEnv } from '../src/testing/env';

describe('authorize', () => {
  it('maxRole caps a context to read-only, and never widens it', async () => {
    const e = await createTestEnv();
    const viewer = await authorize(e.identity, { kind: 'local-device', userId: e.user.id }, e.workspace.id, { maxRole: 'VIEWER' });
    expect(viewer.role).toBe('VIEWER');
    await expect(e.services.accounts.createAccount(viewer, { name: 'X', type: 'CASH', currency: 'MXN' })).rejects.toThrow(/permiso/);
    expect(await e.services.accounts.listAccounts(viewer)).toEqual([]);
    const owner = await authorize(e.identity, { kind: 'local-device', userId: e.user.id }, e.workspace.id, { maxRole: 'OWNER' });
    expect(owner.role).toBe('OWNER');
  });

  it('another user cannot open a workspace they are not a member of (reported as not found)', async () => {
    const a = await createTestEnv();
    const b = await createTestEnv({ harness: { store: a.store, identity: a.identity } });
    await expect(authorize(a.identity, { kind: 'local-device', userId: b.user.id }, a.workspace.id)).rejects.toThrow(/no encontrado/);
  });
});
