import { hasScope } from '@siena/domain';
import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';
import { useSession } from '../data/session';
import { today } from './lookups';

const EVERY_MS = 30 * 60_000;

/**
 * Sends credit card reminders (cut-off, payment deadline) and records the
 * automatic recurring movements that are already due (payroll
 * deductions, direct debits) when Siena opens, after any change (a rule just
 * saved, a sync), when it comes back to the foreground and every half hour
 * while open. Renders nothing.
 */
export function AutoPostAgent() {
  const session = useSession();
  const ctx = session.status === 'ready' ? session.ctx : null;
  const writable = !!ctx && hasScope(ctx, 'transactions:write');
  const sessionRef = useRef(session);
  useEffect(() => {
    sessionRef.current = session;
  });

  useEffect(() => {
    // Read-only spaces never write: another member's device records them.
    if (!ctx || !writable) return;
    let stopped = false;
    const run = async () => {
      if (stopped) return;
      try {
        const r = await sessionRef.current.services.recurring.postDue(ctx, today());
        const reminders = (await sessionRef.current.services.obligations.remindCards(ctx, today())) + (await sessionRef.current.services.obligations.accrueLendingInterest(ctx, today()));
        if (!stopped && r.posted.length + reminders > 0) sessionRef.current.refresh();
      } catch {
        // Retried on the next open; the dates stay pending until then.
      }
    };
    const timer = setInterval(() => AppState.currentState === 'active' && void run(), EVERY_MS);
    const sub = AppState.addEventListener('change', (state) => state === 'active' && void run());
    return () => {
      stopped = true;
      clearInterval(timer);
      sub.remove();
    };
  }, [ctx, writable]);

  // After each change: a rule saved for today, or rules that arrived by sync.
  const version = session.version;
  useEffect(() => {
    if (!ctx || !writable) return;
    let stopped = false;
    const timer = setTimeout(() => {
      const s = sessionRef.current.services;
      Promise.all([s.recurring.postDue(ctx, today()), s.obligations.remindCards(ctx, today()).then(async (n) => n + (await s.obligations.accrueLendingInterest(ctx, today())))])
        .then(([r, reminders]) => !stopped && r.posted.length + reminders > 0 && sessionRef.current.refresh())
        .catch(() => undefined); // retried on the next change or open
    }, 500);
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [ctx, writable, version]);

  return null;
}
