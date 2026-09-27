/**
 * One operation at a time (docs/security.md §34).
 *
 * The on-device SQLite store runs each operation in a transaction on a single
 * connection. Two operations started concurrently by the app (a background
 * sync while you save an expense) would otherwise interleave their awaits
 * inside the same transaction: one's rollback could silently undo the other's
 * "saved" write. Wrapping the services makes every call the app makes wait for
 * the previous one; calls between services inside the domain use their own
 * instances, so they never wait on themselves.
 */
export function serializeCalls<T extends object>(services: T, pure: Readonly<Record<string, readonly string[]>> = {}): T {
  let tail: Promise<unknown> = Promise.resolve();
  const run = <R>(fn: () => Promise<R> | R): Promise<R> => {
    const result = tail.then(fn, fn);
    tail = result.catch(() => undefined);
    return result;
  };
  const wrapped: Record<string, unknown> = {};
  for (const [name, service] of Object.entries(services)) {
    const direct = new Set(pure[name] ?? []);
    wrapped[name] = new Proxy(service as object, {
      get(target, prop, receiver) {
        const value: unknown = Reflect.get(target, prop, receiver);
        // Synchronous, pure computations (no database access) keep returning plain values.
        if (typeof value !== 'function' || (typeof prop === 'string' && direct.has(prop))) return typeof value === 'function' ? value.bind(target) : value;
        return (...args: unknown[]) => run(() => (value as (...a: unknown[]) => unknown).apply(target, args));
      },
    });
  }
  return wrapped as T;
}
