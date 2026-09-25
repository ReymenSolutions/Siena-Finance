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
