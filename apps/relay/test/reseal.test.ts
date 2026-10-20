import { randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, describe, expect, it } from 'vitest';
import { openSecret } from '../src/accounts';
import { resealPlainRows, scanPlainRows } from '../src/reseal';
import { RelayStore } from '../src/store';

// AUTH-002: filas guardadas legibles (`p.`) se cifran con la clave del servidor, verificadas y sin tocar lo demás.
const dirs: string[] = [];
afterEach(() => { while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true }); });

function fixture() {
  const dir = mkdtempSync(join(tmpdir(), 'siena-reseal-'));
  dirs.push(dir);
  const file = join(dir, 'relay.db');
  const store = new RelayStore(file);
  store.insertUser({ id: 'u1', email: 'a@x.com', name: 'A', passwordHash: 'x', role: 'MEMBER', personalSpace: 'u1', at: '2026-10-01T00:00:00Z' });
  const row = (id: string, body: string) => ({ tbl: 'accounts', rowId: id, updatedAt: '2026-10-01T00:00:00Z', deleted: false, body });
  store.accountRowsPut('u1', [row('a', 'p.{"name":"Nómina","balance":"100"}'), row('b', 'p.{"name":"Ahorro"}'), row('c', 'v1.AAAA.BBBB.CCCC')]);
  store.insertFeedback({ id: 'f1', userId: 'u1', kind: 'IDEA', message: 'p.{"no":"es una fila"}', screen: null, appVersion: null, platform: null, image: null, imageType: null, at: '2026-10-01T00:00:00Z' });
  store.close();
  return { file, db: new DatabaseSync(file) };
}

describe('AUTH-002: recifrado de filas legibles', () => {
  it('informa sin cambiar nada y reporta aparte lo que no es suyo', () => {
    const { db } = fixture();
    const report = scanPlainRows(db);
    expect(report.resealable.find((c) => c.table === 'account_rows')).toMatchObject({ plain: 2, sealed: 1 });
    expect(report.other).toEqual([{ table: 'feedback', column: 'message', plain: 1 }]);
    expect(resealPlainRows(db, randomBytes(32), { apply: false })).toEqual({ applied: false, rewritten: 0 });
    expect(scanPlainRows(db).resealable.find((c) => c.table === 'account_rows')!.plain).toBe(2);
  });

  it('cifra y verifica las filas legibles, deja intacto lo ya cifrado y lo ajeno, y es repetible', () => {
    const { db } = fixture();
    const key = randomBytes(32);
    expect(resealPlainRows(db, key, { apply: true })).toEqual({ applied: true, rewritten: 2 });
    const rows = db.prepare("SELECT row_id, body FROM account_rows ORDER BY row_id").all() as { row_id: string; body: string }[];
    expect(rows.map((r) => r.body.slice(0, 3))).toEqual(['v1.', 'v1.', 'v1.']);
    expect(JSON.parse(openSecret(rows[0]!.body, key))).toEqual({ name: 'Nómina', balance: '100' });
    expect(rows[2]!.body).toBe('v1.AAAA.BBBB.CCCC');
    expect(() => openSecret(rows[0]!.body, randomBytes(32))).toThrow();
    expect((db.prepare("SELECT message FROM feedback").get() as { message: string }).message).toBe('p.{"no":"es una fila"}');
    expect(resealPlainRows(db, key, { apply: true })).toEqual({ applied: false, rewritten: 0 });
  });

  it('si una fila cambia o no se puede verificar, no queda nada a medias', () => {
    const { db } = fixture();
    // Una clave de longitud inválida hace fallar el cifrado de la primera fila: todo se revierte.
    expect(() => resealPlainRows(db, Buffer.alloc(5), { apply: true })).toThrow();
    expect(scanPlainRows(db).resealable.find((c) => c.table === 'account_rows')).toMatchObject({ plain: 2 });
  });
});
