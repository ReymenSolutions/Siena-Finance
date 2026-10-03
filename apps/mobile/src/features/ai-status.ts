import { useEffect, useState } from 'react';
import { aiUsage, isPaired } from './shortcuts-relay';

/**
 * Whether the AI is locked: an administrator paused it for everyone, or
 * blocked it for this account. The server refuses AI calls then; the app shows
 * AI features dimmed with a lock. One shared answer for every screen, asked again after a while.
 */
let paused = false;
/** Why: the admin paused it for everyone, or blocked it for this account. */
let reason: 'paused' | 'blocked' | null = null;
let fetchedAt = 0;
let inFlight: Promise<void> | null = null;
const listeners = new Set<(value: boolean) => void>();
const STALE_MS = 30_000;

function publish(value: boolean): void {
  paused = value;
  for (const l of listeners) l(value);
}

/** Asks the server again (after pausing or resuming, or when a screen opens). */
export function refreshAiStatus(force = false): Promise<void> {
  if (!force && (inFlight || Date.now() - fetchedAt < STALE_MS)) return inFlight ?? Promise.resolve();
  inFlight = (async () => {
    try {
      if (!(await isPaired())) return publish(false);
      const usage = await aiUsage();
      reason = usage.paused ? 'paused' : usage.blocked ? 'blocked' : null;
      publish(reason !== null);
    } catch {
      // Offline or an older server: keep what we knew.
    } finally {
      fetchedAt = Date.now();
      inFlight = null;
    }
  })();
  return inFlight;
}

/** The admin just changed it: every screen follows at once. */
export function setAiPausedKnown(value: boolean): void {
  fetchedAt = Date.now();
  if (value) reason = 'paused';
  else if (reason === 'paused') reason = null;
  publish(reason !== null);
}

export function useAiPaused(): boolean {
  const [value, setValue] = useState(paused);
  useEffect(() => {
    listeners.add(setValue);
    void refreshAiStatus();
    return () => {
      listeners.delete(setValue);
    };
  }, []);
  return value;
}

export const AI_PAUSED_MESSAGE = 'La IA está en pausa temporalmente. Vuelve a intentarlo más tarde.';
export const AI_BLOCKED_MESSAGE = 'Quien administra el servidor desactivó la IA para tu cuenta.';

/** Why the AI features are locked right now (for a toast or a card). */
export function aiLockMessage(): string {
  return reason === 'blocked' ? AI_BLOCKED_MESSAGE : AI_PAUSED_MESSAGE;
}

export function aiLockReason(): 'paused' | 'blocked' | null {
  return reason;
}
