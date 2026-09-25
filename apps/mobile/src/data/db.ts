import type { SqlDriver, SqlValue } from '@siena/storage-sqlite';
import { migrate, migrateAsync, SqliteStore } from '@siena/storage-sqlite';
import { openDatabaseAsync, openDatabaseSync } from 'expo-sqlite';
import Storage from 'expo-sqlite/kv-store';
import { Platform } from 'react-native';

const MAX_SAFE = BigInt(Number.MAX_SAFE_INTEGER);

/** expo-sqlite binds JS numbers; money values are bigint in the domain. */
function toBind(value: SqlValue): string | number | null {
  if (typeof value === 'bigint') {
    if (value > MAX_SAFE || value < -MAX_SAFE) throw new Error('Monto fuera de rango');
    return Number(value);
  }
  return value;
}

/** SqlDriver over expo-sqlite's synchronous API (iOS, Android and web). */
export function openExpoDriver(name = 'siena.db'): SqlDriver {
  const db = openDatabaseSync(name);
  db.execSync('PRAGMA foreign_keys = ON;');
  return {
    exec: (sql) => db.execSync(sql),
    run: (sql, params = []) => ({ changes: db.runSync(sql, params.map(toBind)).changes }),
    get: (sql, params = []) => (db.getFirstSync(sql, params.map(toBind)) as Record<string, SqlValue> | null) ?? undefined,
    all: (sql, params = []) => db.getAllSync(sql, params.map(toBind)) as Record<string, SqlValue>[],
    transaction: (fn) => {
      let result: ReturnType<typeof fn> | undefined;
      db.withTransactionSync(() => {
        result = fn();
      });
      return result as ReturnType<typeof fn>;
    },
  };
}

/**
 * On web, expo-sqlite runs in a worker and each synchronous call only waits a
 * few milliseconds before failing with "Sync operation timeout". Anything slow
 * (booting the WebAssembly engine, creating the schema on a fresh database)
 * therefore runs through the async API first; only fast queries use the sync API.
 */
export async function openStore(name = 'siena.db'): Promise<SqliteStore> {
  if (Platform.OS === 'web') {
    const warm = await openDatabaseAsync(name);
    await warm.execAsync('PRAGMA foreign_keys = ON;');
    await migrateAsync({
      exec: (sql) => warm.execAsync(sql),
      all: (sql) => warm.getAllAsync<Record<string, unknown>>(sql),
      run: async (sql, params) => void (await warm.runAsync(sql, [...params])),
    });
    await Storage.getItemAsync('siena.userId');
  }
  const driver = openExpoDriver(name);
  migrate(driver);
  return new SqliteStore(driver);
}
