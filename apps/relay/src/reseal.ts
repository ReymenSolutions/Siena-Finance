import type { DatabaseSync } from 'node:sqlite';
import { openSecret, sealSecret } from './accounts';

/**
 * AUTH-002 (operator tool): rows saved while the server had no SIENA_SECRET_KEY are stored as readable JSON with the
 * prefix `p.`. This finds them and, only when asked, seals them with the key the server already uses (the same
 * AES-GCM `v1.` format `sealRow` writes). It never invents or changes a key, never touches a row that is already
 * sealed, and checks every row it rewrote before it commits.
 */

/** Sealed columns this tool is allowed to rewrite: personal synced rows and the Agent's stored runs and proposals. */
export const RESEALABLE_COLUMNS = [
  { table: 'account_rows', column: 'body' },
  { table: 'agent_runs', column: 'body' },
  { table: 'agent_proposals', column: 'body' },
] as const;

export interface PlainRowReport {
  /** Allowed columns: how many rows are readable JSON (`p.`) and how many already sealed (`v1.`). */
  readonly resealable: { table: string; column: string; plain: number; sealed: number }[];
  /** Any other text column that looks like a `p.` row: reported, never rewritten (needs a manual look). */
  readonly other: { table: string; column: string; plain: number }[];
}

const isPlainJson = (column: string) => `substr(${column}, 1, 2) = 'p.' AND substr(${column}, 3, 1) IN ('{', '[')`;
const q = (name: string) => `"${name.replace(/"/g, '""')}"`;

function tables(db: DatabaseSync): string[] {
  return (db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").all() as { name: string }[]).map((r) => r.name);
}
function textColumns(db: DatabaseSync, table: string): string[] {
  return (db.prepare(`PRAGMA table_info(${q(table)})`).all() as { name: string; type: string }[]).filter((c) => /TEXT/i.test(c.type)).map((c) => c.name);
}
const count = (db: DatabaseSync, sql: string): number => Number((db.prepare(sql).get() as { n: number }).n);

export function scanPlainRows(db: DatabaseSync): PlainRowReport {
  const allowed = new Set<string>(RESEALABLE_COLUMNS.map((c) => `${c.table}.${c.column}`));
  const present = new Set(tables(db));
  const resealable = RESEALABLE_COLUMNS.filter((c) => present.has(c.table)).map((c) => ({
    ...c,
    plain: count(db, `SELECT count(*) AS n FROM ${q(c.table)} WHERE ${isPlainJson(q(c.column))}`),
    sealed: count(db, `SELECT count(*) AS n FROM ${q(c.table)} WHERE substr(${q(c.column)}, 1, 3) = 'v1.'`),
  }));
  const other: PlainRowReport['other'] = [];
  for (const table of present) {
    for (const column of textColumns(db, table)) {
      if (allowed.has(`${table}.${column}`)) continue;
      const plain = count(db, `SELECT count(*) AS n FROM ${q(table)} WHERE ${isPlainJson(q(column))}`);
      if (plain > 0) other.push({ table, column, plain });
    }
  }
  return { resealable, other };
}

export interface ResealResult {
  readonly applied: boolean;
  readonly rewritten: number;
}

/**
 * Seals the readable rows of the allowed columns. `apply: false` only counts. Everything happens in one transaction:
 * each row is sealed, opened again with the key and compared with the original text before the commit; any
 * difference rolls everything back. Running it again finds nothing left to do.
 */
export function resealPlainRows(db: DatabaseSync, key: Buffer, options: { apply: boolean }): ResealResult {
  const report = scanPlainRows(db);
  const pending = report.resealable.reduce((n, c) => n + c.plain, 0);
  if (!options.apply || pending === 0) return { applied: false, rewritten: 0 };
  db.exec('BEGIN IMMEDIATE');
  try {
    let rewritten = 0;
    for (const { table, column } of RESEALABLE_COLUMNS) {
      const present = new Set(tables(db));
      if (!present.has(table)) continue;
      const rows = db.prepare(`SELECT rowid AS id, ${q(column)} AS body FROM ${q(table)} WHERE ${isPlainJson(q(column))}`).all() as { id: number; body: string }[];
      const update = db.prepare(`UPDATE ${q(table)} SET ${q(column)} = ? WHERE rowid = ? AND ${q(column)} = ?`);
      for (const row of rows) {
        const json = row.body.slice(2);
        const sealed = sealSecret(json, key);
        if (openSecret(sealed, key) !== json) throw new Error(`No se pudo verificar ${table}.${column} (fila ${row.id}); no se cambió nada.`);
        if (Number(update.run(sealed, row.id, row.body).changes) !== 1) throw new Error(`${table}.${column} cambió durante el proceso; no se cambió nada.`);
        rewritten++;
      }
    }
    db.exec('COMMIT');
    return { applied: true, rewritten };
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}
