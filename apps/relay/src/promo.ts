import { randomInt } from 'node:crypto';
import { z } from 'zod';
import type { RelayStore, UserRow } from './store';

/**
 * Siena+ promo codes (phase 2, before payments): an admin creates a code that
 * gives some days of Siena+, usable a limited number of times (once per
 * account) and optionally until a date. Redeeming extends Siena+ from its
 * current end (or from today).
 */

export class PromoError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

// No 0/O, 1/I/L: easy to read out loud or type.
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const randomCode = () => `SIENA-${Array.from({ length: 6 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('')}`;

/** «siena-ab 12cd» → «SIENA-AB12CD». */
export const normalizeCode = (raw: string) => raw.trim().toUpperCase().replace(/\s+/g, '');

const createBody = z.object({
  code: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9-]{4,32}$/, 'El código lleva de 4 a 32 letras, números o guiones')
    .optional(),
  days: z.number().int().min(1, 'Al menos 1 día').max(3650),
  maxUses: z.number().int().min(1).max(100_000).nullable().optional(),
  expiresOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Fecha inválida (AAAA-MM-DD)').nullable().optional(),
  note: z.string().trim().max(80).nullable().optional(),
});

export const publicPromo = (r: ReturnType<RelayStore['promoCodes']>[number], today: string) => ({
  code: r.code,
  days: r.days,
  maxUses: r.max_uses,
  uses: r.uses,
  expiresOn: r.expires_on,
  note: r.note,
  createdAt: r.created_at,
  active: !r.disabled_at && (!r.expires_on || r.expires_on >= today) && (r.max_uses === null || r.uses < r.max_uses),
  disabled: !!r.disabled_at,
});

export function createPromo(store: RelayStore, admin: UserRow, body: unknown, at: string) {
  const b = createBody.safeParse(body);
  if (!b.success) throw new PromoError(400, 'invalid_payload', b.error.issues[0]?.message ?? 'Datos inválidos');
  let code = b.data.code ? normalizeCode(b.data.code) : randomCode();
  if (b.data.code && store.promoCode(code)) throw new PromoError(409, 'exists', 'Ya existe un código igual');
  while (!b.data.code && store.promoCode(code)) code = randomCode();
  store.insertPromoCode({ code, days: b.data.days, maxUses: b.data.maxUses ?? null, expiresOn: b.data.expiresOn ?? null, note: b.data.note || null, createdBy: admin.id, at });
  store.audit('PROMO_CREATED', at, { userId: admin.id });
  return publicPromo(store.promoCode(code)!, at.slice(0, 10));
}

const addDays = (date: string, days: number) => new Date(Date.parse(`${date}T12:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

/** Redeems a code for this account: Siena+ for its days, from today or from the current end. */
export function redeemPromo(store: RelayStore, user: UserRow, body: unknown, at: string): { plan: 'PLUS'; planUntil: string | null; days: number } {
  const b = z.object({ code: z.string().min(1).max(64) }).safeParse(body);
  if (!b.success) throw new PromoError(400, 'invalid_payload', 'Escribe tu código');
  const today = at.slice(0, 10);
  const code = normalizeCode(b.data.code);
  const row = store.promoCode(code);
  // One message for «does not exist» and «disabled»: codes cannot be guessed by trying.
  if (!row || row.disabled_at) throw new PromoError(404, 'invalid_code', 'Ese código no es válido. Revisa que esté bien escrito.');
  if (row.expires_on && row.expires_on < today) throw new PromoError(410, 'expired', 'Ese código ya venció.');
  // Siena+ with no end date already: nothing to add.
  if (user.plan === 'PLUS' && !user.plan_until) throw new PromoError(409, 'already_plus', 'Ya tienes Siena+ sin fecha de fin.');
  if (!store.redeemPromoCode(code, user.id, at)) {
    throw new PromoError(409, 'used', row.max_uses !== null && row.uses >= row.max_uses ? 'Ese código ya se usó todas las veces permitidas.' : 'Ya usaste este código.');
  }
  const from = user.plan === 'PLUS' && user.plan_until && user.plan_until >= today ? user.plan_until : today;
  const planUntil = addDays(from, row.days);
  store.updateUser(user.id, { plan: 'PLUS', planUntil });
  store.audit('PROMO_REDEEMED', at, { userId: user.id });
  return { plan: 'PLUS', planUntil, days: row.days };
}
