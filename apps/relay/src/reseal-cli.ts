import { DatabaseSync } from 'node:sqlite';
import { parseSecretKey } from './accounts';
import { resealPlainRows, scanPlainRows } from './reseal';

// Usage (inside the relay container, relay stopped or idle):
//   node reseal.mjs                      → report only (changes nothing)
//   node reseal.mjs --apply --confirm-backup → seal the readable rows with SIENA_SECRET_KEY
// The key is read from the environment and never printed.
const args = new Set(process.argv.slice(2));
const file = process.env.SIENA_RELAY_DB ?? '/data/relay.db';
const db = new DatabaseSync(file);
const report = scanPlainRows(db);
for (const c of report.resealable) process.stdout.write(`${c.table}.${c.column}: ${c.plain} legibles (p.), ${c.sealed} cifradas (v1.)\n`);
for (const c of report.other) process.stdout.write(`REVISAR A MANO ${c.table}.${c.column}: ${c.plain} filas que parecen p. (esta herramienta no las cambia)\n`);
const pending = report.resealable.reduce((n, c) => n + c.plain, 0);
if (!args.has('--apply')) {
  process.stdout.write(pending === 0 ? 'Nada que cifrar.\n' : `${pending} filas por cifrar. Haz un respaldo y vuelve a correr con --apply --confirm-backup.\n`);
  process.exit(0);
}
if (!args.has('--confirm-backup')) {
  process.stderr.write('Para aplicar confirma que ya hiciste un respaldo: agrega --confirm-backup.\n');
  process.exit(2);
}
const key = parseSecretKey(process.env.SIENA_SECRET_KEY);
if (!key) {
  process.stderr.write('Falta SIENA_SECRET_KEY: usa la misma clave que ya usa el servidor. No se cambió nada.\n');
  process.exit(2);
}
const result = resealPlainRows(db, key, { apply: true });
process.stdout.write(`${result.rewritten} filas cifradas y verificadas.\n`);
