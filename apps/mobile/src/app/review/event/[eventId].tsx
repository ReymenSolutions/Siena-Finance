import { Redirect, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { useReady } from '../../../data/session';
import { syncInbox } from '../../../features/shortcuts-relay';
import { Banner, Loading, Screen } from '../../../ui/primitives';

/**
 * Target of the «Siena detectó un gasto» push (siena://review/event/<id>):
 * downloads pending purchases, then opens the review of that one.
 */
export default function ReviewEvent() {
  const session = useReady();
  const { eventId } = useLocalSearchParams<{ eventId: string }>();
  const [target, setTarget] = useState<string | null | undefined>(undefined);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const r = await syncInbox(session.services, session.ctx);
        if (r.created > 0) session.refresh();
      } catch {
        // Offline: maybe it was already imported.
      }
      const record = await session.services.imports.forEvent(session.ctx, eventId);
      if (!cancelled) setTarget(record?.transactionId ?? null);
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [eventId]);

  if (target) return <Redirect href={`/review/${target}`} />;
  return (
    <Screen back title="Revisar compra">
      {target === null ? <Banner tone="muted">Esta compra aún no llega a Siena. Revisa tu conexión e inténtalo de nuevo en un momento.</Banner> : <Loading />}
    </Screen>
  );
}
