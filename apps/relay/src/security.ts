import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';

/** 256 bits of entropy; the prefix makes a leaked token easy to recognise and revoke. */
/** sst: Shortcut · sdk: phone · sws: browser session · inv: space invitation · spr: password reset · sui: account invitation. */
export function newSecret(prefix: 'sst' | 'sdk' | 'inv' | 'sws' | 'spr' | 'sui' | 'pkc' | 'ssu' | 'sgi'): string {
  return `${prefix}_${randomBytes(32).toString('base64url')}`;
}

/** Tokens have full entropy, so a fast hash is enough (no password stretching needed). */
export function hashSecret(secret: string): string {
  return createHash('sha256').update(secret, 'utf8').digest('hex');
}

export function sameHash(a: string, b: string): boolean {
  const x = Buffer.from(a, 'hex');
  const y = Buffer.from(b, 'hex');
  return x.length === y.length && timingSafeEqual(x, y);
}

export const newId = (): string => randomUUID();
