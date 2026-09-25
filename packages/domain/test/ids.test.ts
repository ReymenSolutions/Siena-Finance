import { describe, expect, it } from 'vitest';
import { createMonotonicUuidv7, isUuid, uuidv7 } from '../src';

describe('uuidv7', () => {
  it('produces valid, time-ordered v7 UUIDs', () => {
    const a = uuidv7(1_700_000_000_000);
    const b = uuidv7(1_700_000_000_001);
    expect(isUuid(a)).toBe(true);
    expect(a[14]).toBe('7');
    expect(['8', '9', 'a', 'b']).toContain(a[19]);
    expect(a < b).toBe(true);
  });

  it('is strictly increasing within the same millisecond', () => {
    const gen = createMonotonicUuidv7(() => 1_700_000_000_000);
    const ids = Array.from({ length: 1000 }, () => gen.next());
    expect(ids.every(isUuid)).toBe(true);
    expect(ids.every((id) => id[14] === '7' && ['8', '9', 'a', 'b'].includes(id[19]!))).toBe(true);
    expect([...ids].sort()).toEqual(ids);
    expect(new Set(ids).size).toBe(1000);
  });
});
