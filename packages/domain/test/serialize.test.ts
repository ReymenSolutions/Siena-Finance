import { describe, expect, it } from 'vitest';
import { PURE_SERVICE_METHODS, serializeCalls } from '../src';
import { createTestEnv } from '../src/testing/env';

describe('serializeCalls', () => {
  it('queues async operations in order but keeps pure computations synchronous', async () => {
    const e = await createTestEnv();
    const services = serializeCalls(e.services, PURE_SERVICE_METHODS);
    const snapshot = await services.finance.snapshot(e.ctx);
    // Pure methods return plain values (not promises).
    expect(Array.isArray(services.finance.budgetUsages(snapshot, '2026-09-15'))).toBe(true);
    expect(Array.isArray(services.finance.valuations(snapshot))).toBe(true);
    expect(services.finance.subscriptions(snapshot)).not.toBeInstanceOf(Promise);
    // Every pure method listed really exists.
    for (const [svc, methods] of Object.entries(PURE_SERVICE_METHODS)) {
      for (const m of methods) expect(typeof (e.services as unknown as Record<string, Record<string, unknown>>)[svc]![m], `${svc}.${m}`).toBe('function');
    }
    // Async ones run one after another even if started together.
    const order: string[] = [];
    await Promise.all([
      services.accounts.createAccount(e.ctx, { name: 'A', type: 'CASH', currency: 'MXN' }).then(() => order.push('A')),
      services.accounts.createAccount(e.ctx, { name: 'B', type: 'CASH', currency: 'MXN' }).then(() => order.push('B')),
    ]);
    expect(order).toEqual(['A', 'B']);
  });
});
