import { DatabaseSync } from 'node:sqlite';
import type { SqlDriver, SqlRow, SqlValue } from './driver';

/** SqlDriver backed by Node's built-in SQLite (Node >= 22.13). */
export function openNodeSqlite(path = ':memory:'): SqlDriver & { close(): void } {
  const db = new DatabaseSync(path);
  db.exec('PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL;');
  const prepare = (sql: string) => {
    const stmt = db.prepare(sql);
    stmt.setReadBigInts(true);
    return stmt;
  };
  return {
    exec: (sql) => db.exec(sql),
    run: (sql, params = []) => ({ changes: Number(prepare(sql).run(...(params as SqlValue[])).changes) }),
    get: (sql, params = []) => prepare(sql).get(...(params as SqlValue[])) as SqlRow | undefined,
    all: (sql, params = []) => prepare(sql).all(...(params as SqlValue[])) as SqlRow[],
    transaction: (fn) => {
      db.exec('BEGIN');
      try {
        const result = fn();
        db.exec('COMMIT');
        return result;
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    },
    close: () => db.close(),
  };
}
