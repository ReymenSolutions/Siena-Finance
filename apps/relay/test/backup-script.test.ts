import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, describe, expect, it } from 'vitest';

// OPS-002: backup.sh must refuse a source that is not the relay database, before encrypting
// or deleting old copies. Docker is replaced by a shim that runs the same node snippet locally.
const SCRIPT = resolve(__dirname, '../../../deploy/siena/backup.sh');
const TABLES = ['devices', 'integrations', 'inbox', 'seen_events', 'vaults', 'spaces', 'space_members', 'audit'];
const dirs: string[] = [];
afterEach(() => { while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true }); });

function setup() {
  const root = mkdtempSync(join(tmpdir(), 'siena-backup-test-'));
  dirs.push(root);
  const bin = join(root, 'bin');
  mkdirSync(bin);
  writeFileSync(join(bin, 'docker'), `#!/bin/sh
case "$1" in
  info) exit 0 ;;
  volume) [ -e "$FAKE_VOLUME_OK" ] || exit 1; exit 0 ;;
  run) while [ "$1" != node ]; do shift; done; shift
       SIENA_SNAPSHOT_SRC="$FAKE_SRC" SIENA_SNAPSHOT_DST="$FAKE_DST" exec node "$@" ;;
esac
`);
  chmodSync(join(bin, 'docker'), 0o755);
  const keyFile = join(root, 'key.txt');
  execFileSync('age-keygen', ['-o', keyFile], { stdio: 'ignore' });
  const recipient = execFileSync('age-keygen', ['-y', keyFile], { encoding: 'utf8' }).trim();
  const out = join(root, 'out');
  const volumeMarker = join(root, 'volume');
  const run = (src: string) => spawnSync('sh', [SCRIPT], {
    encoding: 'utf8',
    env: {
      ...process.env,
      PATH: `${bin}:${process.env.PATH}`,
      SIENA_BACKUP_AGE_RECIPIENT: recipient,
      SIENA_BACKUP_DIR: out,
      FAKE_VOLUME_OK: volumeMarker,
      FAKE_SRC: src,
      FAKE_DST: join(root, 'snapshot.db'),
    },
  });
  return { root, out, volumeMarker, run };
}

function relayDb(path: string, tables: string[]) {
  const db = new DatabaseSync(path);
  for (const t of tables) db.exec(`CREATE TABLE ${t} (id INTEGER PRIMARY KEY, revoked_at TEXT)`);
  db.close();
}

function oldCopy(out: string) {
  mkdirSync(out, { recursive: true });
  const f = join(out, 'siena-relay-20200101T000000Z.db.age');
  writeFileSync(f, 'copia anterior');
  const past = new Date(Date.now() - 90 * 86400_000);
  utimesSync(f, past, past);
  return f;
}

describe('OPS-002: backup.sh valida el origen', () => {
  it('rechaza un volumen que no existe y conserva las copias anteriores', () => {
    const t = setup();
    const old = oldCopy(t.out);
    const r = t.run(join(t.root, 'relay.db'));
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/no existe/);
    expect(existsSync(old)).toBe(true);
  });
  it('rechaza un volumen sin relay.db (Docker/SQLite no deben crear una base vacía)', () => {
    const t = setup();
    writeFileSync(t.volumeMarker, '');
    const old = oldCopy(t.out);
    const src = join(t.root, 'relay.db');
    const r = t.run(src);
    expect(r.status).toBe(1);
    expect(existsSync(src)).toBe(false);
    expect(existsSync(old)).toBe(true);
    expect(readdirSync(t.out)).toEqual(['siena-relay-20200101T000000Z.db.age']);
  });
  it('rechaza una base vacía o ajena (sin tablas del relay) y conserva las copias anteriores', () => {
    const t = setup();
    writeFileSync(t.volumeMarker, '');
    const old = oldCopy(t.out);
    const src = join(t.root, 'relay.db');
    relayDb(src, ['otra_cosa']);
    const r = t.run(src);
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/faltan tablas/);
    expect(existsSync(old)).toBe(true);
    expect(readdirSync(t.out)).toHaveLength(1);
  });
  it('con la base correcta cifra el respaldo y aplica la retención', () => {
    const t = setup();
    writeFileSync(t.volumeMarker, '');
    const old = oldCopy(t.out);
    const src = join(t.root, 'relay.db');
    relayDb(src, TABLES);
    const r = t.run(src);
    expect(r.status, r.stderr).toBe(0);
    const files = readdirSync(t.out);
    expect(files).toHaveLength(1);
    expect(files[0]).toMatch(/^siena-relay-\d{8}T\d{6}Z\.db\.age$/);
    expect(existsSync(old)).toBe(false);
  });
});
