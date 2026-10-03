import type { RelayStore, UserRow } from './store';

/**
 * Siena+ and the monthly AI allowance (phase 1: no payments; an admin gives
 * Siena+). The AI is the only thing that costs the server money per use, so
 * each account gets a number of «uses» a month, counted here on the server
 * (the app cannot skip it). Reading a receipt or a PDF statement costs more (images and pages).
 * Admins are not limited: they run the server and pay its AI.
 */

export type Plan = 'FREE' | 'PLUS';
export type AiKind = 'parse' | 'receipt' | 'ask' | 'statement';

export const AI_COSTS: Record<AiKind, number> = { parse: 1, receipt: 2, ask: 1, statement: 5 };
export const DEFAULT_AI_QUOTAS = { free: 25, plus: 300 } as const;

/** An admin can pause the AI for everyone (costs under control while starting). */
const PAUSED_KEY = 'ai.paused';

export function aiPaused(store: RelayStore): boolean {
  return store.setting(PAUSED_KEY) === '1';
}

export function setAiPaused(store: RelayStore, paused: boolean, at: string): void {
  store.setSetting(PAUSED_KEY, paused ? '1' : null, at);
}

/** Where the admin's choice of quotas is kept (server_settings). */
const FREE_KEY = 'ai.freeQuota';
const PLUS_KEY = 'ai.plusQuota';

/** The server's month in its time zone («se reinicia el día 1»): 2026-09. */
export function monthKey(at: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit' }).formatToParts(at);
  return `${parts.find((p) => p.type === 'year')!.value}-${parts.find((p) => p.type === 'month')!.value}`;
}

/** The first day of the next month: 2026-10-01. */
export function resetsOn(month: string): string {
  const [y, m] = month.split('-').map(Number) as [number, number];
  return m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, '0')}-01`;
}

export function quotas(store: RelayStore): { free: number; plus: number } {
  const read = (key: string, fallback: number) => {
    const raw = store.setting(key);
    // Not set yet: the default (Number(null) would be 0, «no AI at all»).
    if (raw === null || raw.trim() === '') return fallback;
    const v = Number(raw);
    return Number.isInteger(v) && v >= 0 ? v : fallback;
  };
  return { free: read(FREE_KEY, DEFAULT_AI_QUOTAS.free), plus: read(PLUS_KEY, DEFAULT_AI_QUOTAS.plus) };
}

export function setQuotas(store: RelayStore, value: { free: number; plus: number }, at: string): void {
  store.setSetting(FREE_KEY, String(value.free), at);
  store.setSetting(PLUS_KEY, String(value.plus), at);
}

/** Siena+ while it lasts (no end date: until an admin takes it away). */
export function planOf(user: UserRow, today: string): Plan {
  return user.plan === 'PLUS' && (!user.plan_until || user.plan_until >= today) ? 'PLUS' : 'FREE';
}

/** Uses per month for this account; null: unlimited (admins, and the owner from before accounts). */
export function quotaOf(user: UserRow | undefined, store: RelayStore, today: string): number | null {
  if (!user || user.role === 'ADMIN') return null;
  if (user.ai_quota !== null) return user.ai_quota;
  const q = quotas(store);
  return planOf(user, today) === 'PLUS' ? q.plus : q.free;
}

export interface AiUsage {
  readonly plan: Plan;
  readonly planUntil: string | null;
  readonly used: number;
  readonly quota: number | null;
  readonly month: string;
  readonly resetsOn: string;
  readonly costs: Record<AiKind, number>;
  /** Paused by an admin: no AI for anyone until it is resumed. */
  readonly paused: boolean;
}

export function usageOf(user: UserRow | undefined, store: RelayStore, at: Date, timeZone: string): AiUsage {
  const month = monthKey(at, timeZone);
  const today = at.toISOString().slice(0, 10);
  return {
    plan: user ? planOf(user, today) : 'PLUS',
    planUntil: user?.plan_until ?? null,
    used: user ? store.aiUsage(user.id, month) : 0,
    quota: quotaOf(user, store, today),
    month,
    resetsOn: resetsOn(month),
    costs: AI_COSTS,
    paused: aiPaused(store),
  };
}
