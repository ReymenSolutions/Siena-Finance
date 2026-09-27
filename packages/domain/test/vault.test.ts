import { describe, expect, it } from 'vitest';
import { base64ToBytes, bytesToBase64, deriveVaultKey, openVault, sealVault, vaultEnvelopeSchema } from '../src';

describe('encrypted vault envelope', () => {
  it('round-trips, and the server-visible envelope reveals nothing', async () => {
    const k = await deriveVaultKey('correct horse battery staple', undefined, 100_000);
    const secret = JSON.stringify({ format: 'siena-backup', data: { note: 'Préstamo a Juan $1,500 ✓' } });
    const env = sealVault(k, secret);
    expect(vaultEnvelopeSchema.safeParse(env).success).toBe(true);
    expect(JSON.stringify(env)).not.toContain('Juan');
    const again = await deriveVaultKey('correct horse battery staple', k.salt, k.iterations);
    expect(openVault(again, env)).toBe(secret);
    expect(sealVault(k, secret).nonce).not.toBe(env.nonce); // fresh nonce every time
  });

  it('a wrong passphrase or tampered data fails cleanly', async () => {
    const k = await deriveVaultKey('correct horse battery staple', undefined, 100_000);
    const env = sealVault(k, 'hola');
    const wrong = await deriveVaultKey('otra frase distinta!!', k.salt, k.iterations);
    expect(() => openVault(wrong, env)).toThrow(/incorrecta/);
    const bytes = base64ToBytes(env.data);
    bytes[0] = bytes[0]! ^ 1;
    expect(() => openVault(k, { ...env, data: bytesToBase64(bytes) })).toThrow(/incorrecta o respaldo dañado/);
    await expect(deriveVaultKey('corta')).rejects.toThrow(/10 caracteres/);
  });

  it('base64 helpers match the standard encoding', () => {
    for (const s of ['', 'f', 'fo', 'foo', 'foob', 'fooba', 'foobar']) {
      const b = new TextEncoder().encode(s);
      expect(bytesToBase64(b)).toBe(Buffer.from(s).toString('base64'));
      expect(Buffer.from(base64ToBytes(Buffer.from(s).toString('base64'))).toString()).toBe(s);
    }
  });
});

describe('vault compression', () => {
  it('compresses before encrypting, still opens older uncompressed envelopes, and cannot be downgraded', async () => {
    const { deriveVaultKey, sealVault, openVault, VAULT_AAD, bytesToBase64 } = await import('../src');
    const { xchacha20poly1305 } = await import('@noble/ciphers/chacha.js');
    const { randomBytes, utf8ToBytes } = await import('@noble/ciphers/utils.js');
    const k = await deriveVaultKey('frase secreta larga de prueba', undefined, 100_000);
    const text = JSON.stringify({ rows: Array.from({ length: 2000 }, (_, i) => ({ id: i, merchant: 'Oxxo', amount: '250.00' })) });
    const env = sealVault(k, text);
    expect(env.z).toBe('deflate');
    expect(env.data.length).toBeLessThan(text.length / 5);
    expect(openVault(k, env)).toBe(text);
    // Removing the flag breaks authentication instead of yielding garbage.
    const { z: _z, ...stripped } = env;
    expect(() => openVault(k, stripped)).toThrow();
    // An envelope from before compression.
    const nonce = randomBytes(24);
    const legacy = { ...stripped, nonce: bytesToBase64(nonce), data: bytesToBase64(xchacha20poly1305(k.key, nonce, utf8ToBytes(VAULT_AAD)).encrypt(utf8ToBytes('viejo'))) };
    expect(openVault(k, legacy)).toBe('viejo');
  });
});
