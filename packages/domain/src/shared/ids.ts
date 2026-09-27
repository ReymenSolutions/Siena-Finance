import { sha256 } from '@noble/hashes/sha2.js';
import { utf8ToBytes } from '@noble/hashes/utils.js';
/**
 * Globally stable identifiers (UUIDv7).
 *
 * Every record is identified by a client-generatable, time-ordered UUID so that
 * rows created offline on any device can later be merged into a server ledger
 * without re-keying (spec §150, §202).
 */

declare const brand: unique symbol;
export type Brand<T, B extends string> = T & { readonly [brand]: B };

export type UserId = Brand<string, 'UserId'>;
export type WorkspaceId = Brand<string, 'WorkspaceId'>;
export type MembershipId = Brand<string, 'MembershipId'>;
export type ApiTokenId = Brand<string, 'ApiTokenId'>;
export type AccountId = Brand<string, 'AccountId'>;
export type CategoryId = Brand<string, 'CategoryId'>;
export type TransactionId = Brand<string, 'TransactionId'>;
export type DeviceId = Brand<string, 'DeviceId'>;
export type TagId = Brand<string, 'TagId'>;
export type BudgetId = Brand<string, 'BudgetId'>;
export type RecurringRuleId = Brand<string, 'RecurringRuleId'>;
export type ExchangeRateId = Brand<string, 'ExchangeRateId'>;
export type AssetId = Brand<string, 'AssetId'>;
export type InvestmentTransactionId = Brand<string, 'InvestmentTransactionId'>;
export type PriceSnapshotId = Brand<string, 'PriceSnapshotId'>;
export type AuditEventId = Brand<string, 'AuditEventId'>;
export type NotificationId = Brand<string, 'NotificationId'>;
export type TransactionImportId = Brand<string, 'TransactionImportId'>;
export type MerchantRuleId = Brand<string, 'MerchantRuleId'>;
export type ShortcutIntegrationId = Brand<string, 'ShortcutIntegrationId'>;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export function isUuid(value: string): boolean {
  return UUID_RE.test(value);
}

export interface IdGenerator {
  next(): string;
}

export type RandomBytes = (length: number) => Uint8Array;

const defaultRandomBytes: RandomBytes = (length) => {
  const bytes = new Uint8Array(length);
  if (typeof globalThis.crypto?.getRandomValues !== 'function') {
    throw new Error('crypto.getRandomValues no está disponible: instala un polyfill (p. ej. expo-crypto) antes de generar ids');
  }
  globalThis.crypto.getRandomValues(bytes);
  return bytes;
};

/** RFC 9562 UUIDv7: 48-bit unix ms timestamp + 74 random bits. */
export function uuidv7(nowMs: number = Date.now(), randomBytes: RandomBytes = defaultRandomBytes): string {
  const bytes = randomBytes(16);
  let ts = BigInt(nowMs);
  for (let i = 5; i >= 0; i--) {
    bytes[i] = Number(ts & 0xffn);
    ts >>= 8n;
  }
  bytes[6] = (bytes[6]! & 0x0f) | 0x70;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/**
 * Monotonic UUIDv7 generator (RFC 9562 §6.2, method 1): ids created in the same
 * millisecond are strictly increasing, so records created in sequence (e.g. a
 * buy and then a sell) keep their order when sorted by id.
 */
export function createMonotonicUuidv7(clock: () => number = Date.now, randomBytes: RandomBytes = defaultRandomBytes): IdGenerator {
  let lastMs = -1;
  let lastTail = 0n; // 74 bits: 12 (rand_a) + 62 (rand_b)
  const TAIL_MAX = (1n << 74n) - 1n;
  return {
    next() {
      let ms = clock();
      if (ms > lastMs) {
        const r = randomBytes(10);
        let tail = 0n;
        for (const b of r) tail = (tail << 8n) | BigInt(b);
        // Leave headroom so increments rarely overflow.
        lastTail = (tail & TAIL_MAX) >> 1n;
        lastMs = ms;
      } else {
        ms = lastMs;
        lastTail += 1n;
        if (lastTail > TAIL_MAX) {
          lastMs += 1;
          ms = lastMs;
          lastTail = 0n;
        }
      }
      const randA = Number((lastTail >> 62n) & 0xfffn);
      const randB = lastTail & ((1n << 62n) - 1n);
      const hex = (v: bigint | number, len: number) => v.toString(16).padStart(len, '0');
      const timeHex = hex(ms, 12);
      const a = hex(0x7000 | randA, 4);
      const b = hex((0b10n << 62n) | randB, 16);
      return `${timeHex.slice(0, 8)}-${timeHex.slice(8, 12)}-${a}-${b.slice(0, 4)}-${b.slice(4)}`;
    },
  };
}

export const uuidv7Generator: IdGenerator = createMonotonicUuidv7();

/**
 * The same UUID-shaped id for the same seed on every device (e.g. an automatic
 * recurring payment for a given date), so synced copies merge instead of
 * duplicating. Version nibble 8 (RFC 9562 custom), variant 10.
 */
export function deterministicUuid(seed: string): string {
  const h = sha256(utf8ToBytes(`siena:${seed}`));
  h[6] = (h[6]! & 0x0f) | 0x80;
  h[8] = (h[8]! & 0x3f) | 0x80;
  const hex = Array.from(h.subarray(0, 16), (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}
