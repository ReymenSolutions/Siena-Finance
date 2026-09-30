import { useEffect, useState } from 'react';
import { aiUsage, isPaired } from './shortcuts-relay';

/**
 * Whether an administrator paused the AI for everyone (server setting). The
 * server refuses AI calls while paused; the app shows AI features dimmed with
 * a lock. One shared answer for every screen, asked again after a while.
 */
let paused = false;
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
      publish((await aiUsage()).paused);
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
  publish(value);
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
