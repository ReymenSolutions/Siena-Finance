import { describe, expect, it } from 'vitest';
import { createTestEnv } from '../src/testing';
import { isDomainError, parseBackup, serializeBackup } from '../src';

function code(fn: () => unknown): string | undefined {
  try {
    fn();
  } catch (e) {
    return isDomainError(e) ? e.message : String(e);
  }
  return undefined;
}

describe('backup file format', () => {
  it('keeps bigint values exact and is versioned', async () => {
    const env = await createTestEnv();
    await env.services.accounts.createAccount(env.ctx, { name: 'BBVA', type: 'DEBIT', currency: 'MXN', openingBalance: '90071992547409.93' });
    const json = serializeBackup(await env.services.backup.createBackup(env.ctx));
    expect(json).toContain('"format": "siena-backup"');
    expect(json).toContain('"formatVersion": 1');
    expect(json).toContain('{\n          "$bigint": "9007199254740993"');
    expect(parseBackup(json).data.accounts[0]!.openingBalanceMinor).toBe(9007199254740993n);
  });

  it('rejects files that are not valid Siena backups', async () => {
    const env = await createTestEnv();
    const good = JSON.parse(serializeBackup(await env.services.backup.createBackup(env.ctx)));
    expect(code(() => parseBackup('no es json'))).toMatch(/no es un backup/);
    expect(code(() => parseBackup(JSON.stringify({ hello: 'world' })))).toMatch(/no es un backup de Siena/);
    expect(code(() => parseBackup(JSON.stringify({ ...good, formatVersion: 99 })))).toMatch(/versión más nueva/);
    const tampered = structuredClone(good);
    tampered.data.accounts = [{ id: 'x', name: 'Hack', openingBalanceMinor: 12.5 }];
    expect(code(() => parseBackup(JSON.stringify(tampered)))).toMatch(/dañado o incompleto/);
    const badBig = JSON.stringify(good).replace('"format"', '"x":{"$bigint":"1e3"},"format"');
    expect(code(() => parseBackup(badBig))).toMatch(/no es un backup/);
  });
});

describe('authors in shared spaces', () => {
  it('keeps who created each row when adopting authors', async () => {
    const ana = await createTestEnv();
    await ana.services.accounts.createAccount(ana.ctx, { name: 'Casa', type: 'CASH', currency: 'MXN', openingBalance: '100' });
    const backup = parseBackup(serializeBackup(await ana.services.backup.createBackup(ana.ctx)));
    expect(backup.authors).toEqual([{ id: ana.user.id, displayName: 'Reynol' }]);

    const me = await createTestEnv();
    await me.services.backup.restoreBackup(me.ctx, backup);
    expect((await me.services.accounts.listAccounts(me.ctx))[0]!.createdBy).toBe(me.user.id); // plain restore: mine

    const partner = await createTestEnv();
    await partner.services.backup.restoreBackup(partner.ctx, backup, { adoptAuthors: true });
    expect((await partner.services.accounts.listAccounts(partner.ctx))[0]!.createdBy).toBe(ana.user.id);
    expect((await partner.identity.getUser(ana.user.id))?.displayName).toBe('Reynol');
  });
});
