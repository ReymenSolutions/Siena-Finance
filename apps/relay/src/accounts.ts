import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, randomInt } from 'node:crypto';
import { z } from 'zod';

/**
 * User accounts (docs/security.md §2): login names, password policy,
 * two-step verification (TOTP, RFC 6238) and recovery codes. Pure helpers;
 * the HTTP flows live in app.ts.
 */

export const emailField = z
  .string()
  .trim()
  .toLowerCase()
  .max(254)
  .regex(/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/, 'Escribe un correo válido');

/** Login name: an email, or «admin» for the owner migrated from the single-password setup. */
export const loginField = z.string().trim().toLowerCase().min(1).max(254);

export const PASSWORD_MIN = 12;
export const PASSWORD_MAX = 256;

// The most used passwords and patterns that meet the length rule (NIST SP 800-63B: block known-bad passwords).
const COMMON = [
  'password', 'contraseña', 'contrasena', '123456', '12345678', '123456789', '1234567890', 'qwerty', 'qwertyuiop', 'asdfghjkl', 'zxcvbnm',
  'abc123', '111111', '000000', 'iloveyou', 'teamo', 'admin', 'administrador', 'welcome', 'bienvenido', 'letmein', 'monkey', 'dragon',
  'football', 'futbol', 'baseball', 'master', 'sunshine', 'princess', 'passw0rd', 'p@ssw0rd', 'siena', 'finanzas', 'dinero', 'mexico',
  'america', 'chivas', 'cruzazul', 'pumas', 'tigres', 'monterrey', 'guadalajara', 'hola', 'holamundo', 'secreto', 'clave', 'banco',
];

/** Null when the password is acceptable; otherwise what to fix, in Spanish. */
export function passwordProblem(password: string, context: { email?: string | null; name?: string | null } = {}): string | null {
  if (password.length < PASSWORD_MIN) return `Usa al menos ${PASSWORD_MIN} caracteres (una frase de varias palabras es fácil de recordar).`;
  if (password.length > PASSWORD_MAX) return `Usa como máximo ${PASSWORD_MAX} caracteres.`;
  const folded = password
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase();
  if (new Set(folded).size < 5) return 'Tu contraseña repite demasiados caracteres. Usa algo más variado.';
  const stripped = folded.replace(/[^a-z0-9@]/g, '');
  if (COMMON.some((c) => stripped === c || stripped.replace(/\d+$/, '') === c || (c.length >= 6 && stripped.startsWith(c) && stripped.length - c.length < 5))) {
    return 'Esa contraseña es muy común. Elige otra.';
  }
  if (/^(.)\1+$/.test(folded) || /^(0123456789|1234567890|abcdefghij)/.test(folded)) return 'Esa contraseña es fácil de adivinar. Elige otra.';
  const local = context.email?.split('@')[0]?.toLowerCase();
  if (local && local.length >= 4 && folded.includes(local)) return 'No uses tu correo dentro de la contraseña.';
  const name = context.name?.toLowerCase().replace(/\s+/g, '');
  if (name && name.length >= 4 && folded.replace(/\s+/g, '').includes(name)) return 'No uses tu nombre dentro de la contraseña.';
  return null;
}

/**
 * Checks a password against Have I Been Pwned without sending it: only the
 * first 5 characters of its SHA-1 leave the server (k-anonymity). Any error
 * means «not known», so an outage never blocks sign-ups.
 */
export async function pwnedPassword(password: string, fetchImpl: typeof fetch = fetch): Promise<boolean> {
  const hash = createHash('sha1').update(password, 'utf8').digest('hex').toUpperCase();
  try {
    const res = await fetchImpl(`https://api.pwnedpasswords.com/range/${hash.slice(0, 5)}`, { headers: { 'add-padding': 'true' }, signal: AbortSignal.timeout(4000) });
    if (!res.ok) return false;
    const suffix = hash.slice(5);
    return (await res.text()).split('\n').some((line) => line.startsWith(suffix) && Number(line.split(':')[1]) > 0);
  } catch {
    return false;
  }
}

// --- Two-step verification (TOTP).

const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

function base32Encode(buf: Buffer): string {
  let bits = 0;
  let value = 0;
  let out = '';
  for (const byte of buf) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += BASE32[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += BASE32[(value << (5 - bits)) & 31];
  return out;
}

function base32Decode(text: string): Buffer {
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const ch of text.replace(/=+$/, '').toUpperCase()) {
    const i = BASE32.indexOf(ch);
    if (i < 0) throw new Error('base32 inválido');
    value = (value << 5) | i;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

/** 160-bit secret, as authenticator apps expect. */
export function newTotpSecret(): string {
  return base32Encode(randomBytes(20));
}

export function totpUri(secret: string, account: string, issuer = 'Siena'): string {
  return `otpauth://totp/${encodeURIComponent(`${issuer}:${account}`)}?secret=${secret}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=30`;
}

export function totpCode(secret: string, step: number): string {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const mac = createHmac('sha1', base32Decode(secret)).update(counter).digest();
  const offset = mac[mac.length - 1]! & 15;
  const bin = ((mac[offset]! & 0x7f) << 24) | (mac[offset + 1]! << 16) | (mac[offset + 2]! << 8) | mac[offset + 3]!;
  return String(bin % 1_000_000).padStart(6, '0');
}

/**
 * The time step a code belongs to (current ±1 for clock drift), or null.
 * Codes at or before `lastStep` are refused, so a code works only once.
 */
export function verifyTotp(secret: string, code: string, now: Date, lastStep: number | null): number | null {
  if (!/^\d{6}$/.test(code)) return null;
  const step = Math.floor(now.getTime() / 30_000);
  for (const s of [step - 1, step, step + 1]) {
    if (lastStep !== null && s <= lastStep) continue;
    const expected = totpCode(secret, s);
    let diff = 0;
    for (let i = 0; i < 6; i++) diff |= expected.charCodeAt(i) ^ code.charCodeAt(i);
    if (diff === 0) return s;
  }
  return null;
}

/** 10 single-use recovery codes «ABCD-EFGH-JK» (50 bits each). Shown once; stored hashed. */
export function newRecoveryCodes(): string[] {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  return Array.from({ length: 10 }, () => {
    const raw = Array.from({ length: 10 }, () => alphabet[randomInt(alphabet.length)]).join('');
    return `${raw.slice(0, 4)}-${raw.slice(4, 8)}-${raw.slice(8)}`;
  });
}

export const normalizeRecoveryCode = (code: string) => code.toUpperCase().replace(/[^A-Z0-9]/g, '');
export const hashRecoveryCode = (code: string) => createHash('sha256').update(normalizeRecoveryCode(code)).digest('hex');

// --- Secrets at rest (the TOTP seed must be readable to verify codes, so it is encrypted, not hashed).

/** AES-256-GCM with the server key (SIENA_SECRET_KEY, 32 bytes). */
export function sealSecret(plain: string, key: Buffer): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const data = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return ['v1', iv.toString('base64url'), data.toString('base64url'), cipher.getAuthTag().toString('base64url')].join('.');
}

export function openSecret(sealed: string, key: Buffer): string {
  const [v, iv, data, tag] = sealed.split('.');
  if (v !== 'v1' || !iv || !data || !tag) throw new Error('secreto inválido');
  const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(iv, 'base64url'));
  decipher.setAuthTag(Buffer.from(tag, 'base64url'));
  return Buffer.concat([decipher.update(Buffer.from(data, 'base64url')), decipher.final()]).toString('utf8');
}

/** «SIENA_SECRET_KEY»: 32 random bytes in base64 (`openssl rand -base64 32`). */
export function parseSecretKey(value: string | undefined): Buffer | null {
  if (!value) return null;
  const key = Buffer.from(value, 'base64');
  if (key.length !== 32) throw new Error('SIENA_SECRET_KEY debe ser de 32 bytes en base64 (openssl rand -base64 32)');
  return key;
}
