import { useEffect, useRef, useState } from 'react';
import { AppState, Platform } from 'react-native';
import { errorMessage } from '../data/errors';
import { useSession } from '../data/session';
import { Banner, Button, Text } from '../ui/primitives';
import { Sheet } from '../ui/feedback';
import type { DataCounts, SyncSession } from './account-sync';
import { decideLink, isLinked, migrateToAccount, syncNow, takeAutoMigrate } from './account-sync';

const AFTER_CHANGE_MS = 2500;
const EVERY_MS = 45_000;

/**
 * Keeps this device's personal data in sync with the account (docs/adr/0003):
 * shortly after every change, every 45 s while open, when the connection
 * comes back and when Siena returns to the foreground. Before saving data
 * that only this device has to the account, it asks (migration).
 */
export function AccountSyncAgent() {
  const session = useSession();
  const ready = session.status === 'ready' && !!session.account && session.workspace?.kind === 'PERSONAL' && !!session.syncCtx;
  const sessionRef = useRef(session);
  useEffect(() => {
    sessionRef.current = session;
  });
  const [ask, setAsk] = useState<{ local: DataCounts; serverRows: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [linked, setLinked] = useState(false);

  const syncSession = (): SyncSession | null => {
    const s = sessionRef.current;
    return s.status === 'ready' && s.syncCtx && s.workspace ? { services: s.services, syncCtx: s.syncCtx, workspace: s.workspace, user: s.user } : null;
  };
  const run = async () => {
    const s = syncSession();
    if (!s || !isLinked()) return;
    if ((await syncNow(s)) > 0) sessionRef.current.refresh();
  };

  // Link (or ask) once the ledger is open.
  useEffect(() => {
    if (!ready) return;
    let cancelled = false;
    void (async () => {
      const s = syncSession();
      if (!s) return;
      try {
        if (takeAutoMigrate() && !isLinked()) {
          // Recovered data the person already chose to save to the account.
          await migrateToAccount(s);
          sessionRef.current.refresh();
        }
        const d = await decideLink(s);
        if (cancelled) return;
        if (d.kind === 'ask') setAsk({ local: d.local, serverRows: d.serverRows });
        if (d.kind === 'linked') {
          setLinked(true);
          await run();
        }
      } catch {
        // Tried again on the next open.
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, session.account?.id]);

  // After each change here: send it.
  useEffect(() => {
    if (!ready || !linked) return;
    const t = setTimeout(() => void run(), AFTER_CHANGE_MS);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session.version, ready, linked]);

  // Periodically, back in the foreground, and when the connection returns.
  useEffect(() => {
    if (!ready || !linked) return;
    const timer = setInterval(() => AppState.currentState === 'active' && void run(), EVERY_MS);
    const sub = AppState.addEventListener('change', (state) => state === 'active' && void run());
    const online = () => void run();
    if (Platform.OS === 'web') window.addEventListener('online', online);
    return () => {
      clearInterval(timer);
      sub.remove();
      if (Platform.OS === 'web') window.removeEventListener('online', online);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, linked]);

  const save = async () => {
    const s = syncSession();
    if (!s) return;
    setBusy(true);
    setError(null);
    try {
      await migrateToAccount(s);
      setAsk(null);
      setLinked(true);
      sessionRef.current.refresh();
    } catch (e) {
      setError(errorMessage(e, 'No se pudieron guardar tus datos en tu cuenta. Siguen en este dispositivo; vuelve a intentar.'));
    } finally {
      setBusy(false);
    }
  };

  if (!ask) return null;
  const c = ask.local;
  return (
    <Sheet visible onClose={() => setAsk(null)} title="Guarda tus datos en tu cuenta">
      <Text>
        Este dispositivo tiene {c.accounts} {c.accounts === 1 ? 'cuenta' : 'cuentas'} y {c.transactions} {c.transactions === 1 ? 'movimiento' : 'movimientos'} que todavía no están en tu cuenta
        {session.account ? ` ${session.account.email}` : ''}.
      </Text>
      <Text tone="muted">
        Al guardarlos, los verás al iniciar sesión en cualquier dispositivo y no dependerán solo de este.
        {ask.serverRows > 0 ? ' Tu cuenta ya tiene datos: se combinarán, sin duplicar lo que sea el mismo registro.' : ''}
      </Text>
      <Text variant="caption" tone="faint">No se borra nada de este dispositivo. Si se interrumpe, puedes volver a intentarlo sin que se dupliquen.</Text>
      {error ? <Banner tone="negative">{error}</Banner> : null}
      <Button label="Guardar en mi cuenta" busy={busy} onPress={() => void save()} />
      <Button kind="ghost" label="Ahora no" disabled={busy} onPress={() => setAsk(null)} />
    </Sheet>
  );
}
