import { describe, expect, it } from 'vitest';
import { isUuid, uuidv7 } from '../src';

describe('uuidv7', () => {
  it('produces valid, time-ordered v7 UUIDs', () => {
    const a = uuidv7(1_700_000_000_000);
    const b = uuidv7(1_700_000_000_001);
    expect(isUuid(a)).toBe(true);
    expect(a[14]).toBe('7');
    expect(['8', '9', 'a', 'b']).toContain(a[19]);
    expect(a < b).toBe(true);
  });
});
