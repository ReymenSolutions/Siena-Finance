import type { AccessContext, SienaServices } from '@siena/domain';
import { kv as Storage } from '../data/kv';
import { authCall, isPaired } from './shortcuts-relay';

export interface ActiveSession {
  readonly id: string;
  readonly kind: 'app' | 'web';
  readonly name: string;
  readonly createdAt: string;
  readonly lastSeenAt: string | null;
  readonly current: boolean;
}

export const listSessions = async (): Promise<ActiveSession[]> => (await authCall<{ sessions: ActiveSession[] }>('/sessions')).sessions;
export const closeSession = (id: string) => authCall(`/sessions/${id}`, { method: 'DELETE' });

interface SecurityEvent {
  readonly id: number;
  readonly at: string;
  readonly action: string;
  readonly device: string | null;
  readonly you: boolean;
}

const CURSOR = 'siena.security.cursor';

/** What each server event means for the owner. No amounts, no secrets. */
function describe(e: SecurityEvent): { title: string; message: string } | null {
  const who = e.device ?? 'Un dispositivo';
  const check = 'Si no fuiste tú, ciérralo en Configuración → Sesiones activas y cambia tu contraseña.';
  switch (e.action) {
    case 'DEVICE_PAIRED':
      return { title: 'Nuevo dispositivo conectado', message: `${who} se conectó a tu servidor Siena. ${check}` };
    case 'LOGIN_SUCCEEDED':
      return { title: 'Nuevo inicio de sesión en la web', message: `${who} inició sesión. ${check}` };
    case 'LOGIN_LOCKED':
      return { title: 'Intentos fallidos de inicio de sesión', message: 'Tu servidor bloqueó el acceso web por un rato tras varias contraseñas incorrectas. Si no fuiste tú, usa una contraseña más larga.' };
    case 'ACCESS_REQUESTED':
      return { title: 'Alguien pidió acceso a Siena', message: 'Una persona pidió una cuenta desde la página de inicio de sesión. Apruébala o recházala en Más → Administración.' };
    case 'FEEDBACK_RECEIVED':
      return { title: 'Nuevo comentario', message: 'Alguien envió un fallo o una sugerencia. Léelo en Más → Administración → Comentarios.' };
    case 'SIGNUP_COMPLETED':
      return { title: 'Nueva cuenta', message: 'Alguien creó su cuenta con un enlace de invitación o el registro abierto. La ves en Más → Administración → Usuarios.' };
    case 'SHORTCUT_TOKEN_CREATED':
      return { title: 'Nuevo token de Atajos', message: `Se generó un token para registrar compras desde Atajos. Si no fuiste tú, revócalo en Integraciones.` };
    default:
      return null;
  }
}

let inFlight: Promise<number> | null = null;

/**
 * Turns the server's security events into alerts in the notification center
 * (at most once each). The first time only remembers where to start, so an
 * existing server does not flood the phone with old events.
 */
export function pollSecurityEvents(services: SienaServices, ctx: AccessContext): Promise<number> {
  inFlight ??= (async () => {
    try {
      if (!(await isPaired())) return 0;
      const cursor = Storage.getItemSync(CURSOR);
      const res = await authCall<{ events: SecurityEvent[]; cursor: number }>(`/events${cursor ? `?after=${cursor}` : ''}`);
      let created = 0;
      for (const e of res.events) {
        const text = e.you ? null : describe(e);
        if (text) created += (await services.notifications.securityAlert(ctx, { ...text, dedupeKey: String(e.id), event: e.action })).length;
      }
      Storage.setItemSync(CURSOR, String(res.cursor));
      return created;
    } finally {
      inFlight = null;
    }
  })();
  return inFlight;
}
