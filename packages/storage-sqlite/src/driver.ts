/**
 * Minimal synchronous SQL driver port. Implemented by `node:sqlite` (tests,
 * tooling) and, in the mobile app, by expo-sqlite's synchronous API.
 */
export type SqlValue = string | number | bigint | null;
export type SqlRow = Record<string, SqlValue>;

export interface SqlDriver {
  exec(sql: string): void;
  run(sql: string, params?: readonly SqlValue[]): { changes: number };
  get(sql: string, params?: readonly SqlValue[]): SqlRow | undefined;
  all(sql: string, params?: readonly SqlValue[]): SqlRow[];
  transaction<T>(fn: () => T): T;
}
