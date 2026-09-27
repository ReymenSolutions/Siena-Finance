import { xchacha20poly1305 } from '@noble/ciphers/chacha.js';
import { bytesToUtf8, randomBytes, utf8ToBytes } from '@noble/ciphers/utils.js';
import { pbkdf2Async } from '@noble/hashes/pbkdf2.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { deflateSync, inflateSync } from 'fflate';
import { z } from 'zod';
import { DomainError } from '../shared/errors';

/**
 * End-to-end encrypted container for syncing a workspace through the user's
 * own Siena server (Alpha 0.5). The server stores it but can never read it:
 * the key is derived on the phone from a passphrase the server never sees.
 *
 *   key  = PBKDF2-SHA256(passphrase, salt, iterations) → 32 bytes
 *   data = XChaCha20-Poly1305(key, random 24-byte nonce, aad = "siena-vault-v1")
 */

export const VAULT_AAD = 'siena-vault-v1';
export const DEFAULT_KDF_ITERATIONS = 310_000;

const b64 = z.string().regex(/^[A-Za-z0-9+/]*={0,2}$/);
export const vaultEnvelopeSchema = z.object({
  v: z.literal(1),
  kdf: z.object({ alg: z.literal('pbkdf2-sha256'), iterations: z.number().int().min(100_000).max(5_000_000), salt: b64.min(20).max(64) }),
  cipher: z.literal('xchacha20poly1305'),
  nonce: b64.min(30).max(40),
  data: b64.min(20),
  /** Compressed before encrypting (a workspace's JSON shrinks ~10×). Absent in older envelopes. */
  z: z.literal('deflate').optional(),
});
export type VaultEnvelope = z.infer<typeof vaultEnvelopeSchema>;

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

export function bytesToBase64(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i]!;
    const b = i + 1 < bytes.length ? bytes[i + 1]! : 0;
    const c = i + 2 < bytes.length ? bytes[i + 2]! : 0;
    const n = (a << 16) | (b << 8) | c;
    out += B64[(n >> 18) & 63]! + B64[(n >> 12) & 63]! + (i + 1 < bytes.length ? B64[(n >> 6) & 63]! : '=') + (i + 2 < bytes.length ? B64[n & 63]! : '=');
  }
  return out;
}

export function base64ToBytes(text: string): Uint8Array {
  const clean = text.replace(/=+$/, '');
  const out = new Uint8Array(Math.floor((clean.length * 3) / 4));
  let o = 0;
  for (let i = 0; i < clean.length; i += 4) {
    const n = [0, 1, 2, 3].reduce((acc, k) => (acc << 6) | (i + k < clean.length ? B64.indexOf(clean[i + k]!) : 0), 0);
    out[o++] = (n >> 16) & 255;
    if (i + 2 < clean.length) out[o++] = (n >> 8) & 255;
    if (i + 3 < clean.length) out[o++] = n & 255;
  }
  return out.subarray(0, o);
}


export interface VaultKey {
  readonly key: Uint8Array;
  readonly salt: string;
  readonly iterations: number;
}

/** Slow on purpose (brute-force resistance); callers cache the result per salt. */
export async function deriveVaultKey(passphrase: string, salt?: string, iterations = DEFAULT_KDF_ITERATIONS): Promise<VaultKey> {
  if (passphrase.normalize('NFC').length < 10) throw new DomainError('VALIDATION_FAILED', 'Usa una frase secreta de al menos 10 caracteres');
  const saltB64 = salt ?? bytesToBase64(randomBytes(16));
  const key = await pbkdf2Async(sha256, utf8ToBytes(passphrase.normalize('NFC')), base64ToBytes(saltB64), { c: iterations, dkLen: 32 });
  return { key, salt: saltB64, iterations };
}

export function sealVault(k: VaultKey, plaintext: string): VaultEnvelope {
  const nonce = randomBytes(24);
  // The compression flag is bound into the associated data, so it cannot be flipped.
  const data = xchacha20poly1305(k.key, nonce, utf8ToBytes(`${VAULT_AAD}+deflate`)).encrypt(deflateSync(utf8ToBytes(plaintext), { level: 6 }));
  return { v: 1, kdf: { alg: 'pbkdf2-sha256', iterations: k.iterations, salt: k.salt }, cipher: 'xchacha20poly1305', nonce: bytesToBase64(nonce), data: bytesToBase64(data), z: 'deflate' };
}

export function openVault(k: VaultKey, envelope: VaultEnvelope): string {
  const env = vaultEnvelopeSchema.parse(envelope);
  if (env.kdf.salt !== k.salt || env.kdf.iterations !== k.iterations) throw new DomainError('VALIDATION_FAILED', 'La llave no corresponde a este respaldo');
  try {
    const aad = utf8ToBytes(env.z ? `${VAULT_AAD}+${env.z}` : VAULT_AAD);
    const plain = xchacha20poly1305(k.key, base64ToBytes(env.nonce), aad).decrypt(base64ToBytes(env.data));
    return bytesToUtf8(env.z ? inflateSync(plain) : plain);
  } catch {
    throw new DomainError('VALIDATION_FAILED', 'Frase secreta incorrecta o respaldo dañado');
  }
}
