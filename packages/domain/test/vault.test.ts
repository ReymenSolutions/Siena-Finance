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
