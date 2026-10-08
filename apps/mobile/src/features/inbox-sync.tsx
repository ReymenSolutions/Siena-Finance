import Constants from 'expo-constants';
import * as Notifications from 'expo-notifications';
import { router } from 'expo-router';
import { useEffect, useRef } from 'react';
import { AppState, Platform } from 'react-native';
import { useSession } from '../data/session';
import { pollSecurityEvents } from './security';
import { isPaired, registerPushToken, syncInbox } from './shortcuts-relay';

const EVERY_MS = 60_000;

/** siena://review/event/<id> → /review/event/<id> (only our own routes). */
function routeFromUrl(url: unknown): string | null {
  if (typeof url !== 'string') return null;
  const monitoring=/^siena:\/\/(investment\/monitoring\/event\/[A-Za-z0-9._:-]{1,64})$/.exec(url);if(monitoring)return `/${monitoring[1]}`;
  const m = /^siena:\/\/(review\/(?:event\/)?[A-Za-z0-9._:-]{1,100})$/.exec(url);
  return m ? `/${m[1]}` : null;
}

/**
 * Keeps imported Apple Pay purchases flowing in: downloads the relay inbox
 * when Siena opens, when it comes back to the foreground and every minute
 * while open. New purchases then show through the notification center
 * (bell + popup) like any other alert. Renders nothing.
 */
export function InboxSync() {
  const session = useSession();
  const ready = session.status === 'ready' && !!session.ctx;
  const sessionRef = useRef(session);
  useEffect(() => {
    sessionRef.current = session;
  });

  useEffect(() => {
    if (!ready) return;
    let stopped = false;
    const run = async () => {
      const s = sessionRef.current;
      if (stopped || !s.ctx) return;
      try {
        const r = await syncInbox(s.services, s.ctx);
        // Security alerts land in the personal space (the owner's own notification center).
        const alerts = s.workspace?.kind === 'PERSONAL' && s.syncCtx ? await pollSecurityEvents(s.services, s.syncCtx).catch(() => 0) : 0;
        if (r.created + r.rejected + r.tests + alerts > 0) s.refresh();
      } catch {
        // Offline or relay down: the events wait on the relay, nothing is lost.
      }
    };
    void run();
    const timer = setInterval(() => AppState.currentState === 'active' && void run(), EVERY_MS);
    const sub = AppState.addEventListener('change', (state) => state === 'active' && void run());
    return () => {
      stopped = true;
      clearInterval(timer);
      sub.remove();
    };
  }, [ready]);

  // Remote push needs a development build or the installed app (not Expo Go, not web).
  useEffect(() => {
    if (!ready || Platform.OS === 'web' || Constants.executionEnvironment === 'storeClient') return;
    void (async () => {
      try {
        if (!(await isPaired())) return;
        const { status } = await Notifications.requestPermissionsAsync();
        if (status !== 'granted') return;
        const projectId = (Constants.expoConfig?.extra as { eas?: { projectId?: string } } | undefined)?.eas?.projectId;
        const { data } = await Notifications.getExpoPushTokenAsync(projectId ? { projectId } : {});
        await registerPushToken(data);
      } catch {
        // Push is optional: purchases still arrive when Siena opens.
      }
    })();
  }, [ready]);

  // Tapping a "Siena detectó un gasto" push opens its review.
  useEffect(() => {
    if (Platform.OS === 'web' || Constants.executionEnvironment === 'storeClient') return;
    const sub = Notifications.addNotificationResponseReceivedListener((response) => {
      const route = routeFromUrl(response.notification.request.content.data?.url);
      if (route) router.push(route as never);
    });
    return () => sub.remove();
  }, []);

  return null;
}
