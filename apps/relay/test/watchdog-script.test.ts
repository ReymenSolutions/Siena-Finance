import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

// OPS-003: watchdog.sh avisa fuera del servidor cuando algo falla, una sola vez por cambio, y al recuperarse.
// Docker se simula con un `docker` falso; df, date y stat son los reales.
const SCRIPT = resolve(__dirname, '../../../deploy/siena/watchdog.sh');
const dirs: string[] = [];
afterEach(() => { while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true }); });

function setup() {
  const root = mkdtempSync(join(tmpdir(), 'siena-watchdog-'));
  dirs.push(root);
  const bin = join(root, 'bin');
  const backups = join(root, 'backups');
  mkdirSync(bin);
  mkdirSync(backups);
  writeFileSync(join(bin, 'docker'), `#!/bin/sh
case "$1" in
  info) exit 0 ;;
  inspect) cat "$FAKE_HEALTH_DIR/$4" 2>/dev/null || echo missing ;;
esac
`);
  chmodSync(join(bin, 'docker'), 0o755);
  // curl falso: registra a dónde se llamó (latido / aviso).
  writeFileSync(join(bin, 'curl'), '#!/bin/sh\nfor a in "$@"; do last="$a"; done\necho "$last" >> "$CURL_LOG"\n');
  chmodSync(join(bin, 'curl'), 0o755);
  const health = join(root, 'health');
  mkdirSync(health);
  const setHealth = (web: string, relay: string) => { writeFileSync(join(health, 'siena-web'), web); writeFileSync(join(health, 'siena-relay'), relay); };
  const addBackup = (ageHours: number) => {
    const f = join(backups, 'siena-relay-20261019T031500Z.db.age');
    writeFileSync(f, 'x');
    const t = new Date(Date.now() - ageHours * 3600_000);
    utimesSync(f, t, t);
  };
  const alerts = join(root, 'alerts.log');
  const curl = join(root, 'curl.log');
  const run = (extra: Record<string, string> = {}) => spawnSync('sh', [SCRIPT], {
    encoding: 'utf8',
    env: {
      PATH: `${bin}:${process.env.PATH}`,
      FAKE_HEALTH_DIR: health,
      CURL_LOG: curl,
      SIENA_BACKUP_DIR: backups,
      SIENA_WATCHDOG_STATE: join(root, 'state'),
      SIENA_WATCHDOG_DISK_MAX_PCT: '100',
      SIENA_ALERT_CMD: `echo "$1" >> ${alerts}`,
      ...extra,
    },
  });
  const alertLines = () => (existsSync(alerts) ? readFileSync(alerts, 'utf8').trim().split('\n') : []);
  const curlLines = () => (existsSync(curl) ? readFileSync(curl, 'utf8').trim().split('\n') : []);
  return { setHealth, addBackup, run, alertLines, curlLines };
}

describe('OPS-003: watchdog.sh', () => {
  it('todo en orden: no avisa y manda el latido', () => {
    const t = setup();
    t.setHealth('healthy', 'healthy');
    t.addBackup(2);
    const r = t.run({ SIENA_HEARTBEAT_URL: 'https://latido.example/abc' });
    expect(r.status, r.stderr).toBe(0);
    expect(t.alertLines()).toEqual([]);
    expect(t.curlLines()).toEqual(['https://latido.example/abc']);
  });

  it('respaldo viejo: avisa una sola vez, no manda latido, y avisa la recuperación', () => {
    const t = setup();
    t.setHealth('healthy', 'healthy');
    t.addBackup(50);
    const first = t.run({ SIENA_HEARTBEAT_URL: 'https://latido.example/abc' });
    expect(first.status).toBe(1);
    expect(t.alertLines()).toHaveLength(1);
    expect(t.alertLines()[0]).toMatch(/PROBLEMA.*50 h/);
    expect(t.curlLines()).toEqual([]);
    t.run();
    expect(t.alertLines()).toHaveLength(1); // mismo problema: no se repite
    t.addBackup(1);
    const ok = t.run({ SIENA_HEARTBEAT_URL: 'https://latido.example/abc' });
    expect(ok.status).toBe(0);
    expect(t.alertLines()).toHaveLength(2);
    expect(t.alertLines()[1]).toMatch(/recuperado/);
  });

  it('relay no saludable, sin respaldos y disco lleno se reportan juntos', () => {
    const t = setup();
    t.setHealth('healthy', 'unhealthy');
    const r = t.run({ SIENA_WATCHDOG_DISK_MAX_PCT: '0' });
    expect(r.status).toBe(1);
    const line = t.alertLines()[0]!;
    expect(line).toMatch(/siena-relay: unhealthy/);
    expect(line).toMatch(/no hay respaldos/);
    expect(line).toMatch(/disco de/);
  });
});
