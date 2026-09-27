import type { AccessContext, Workspace } from '@siena/domain';
import { Platform } from 'react-native';
import type { Session } from '../data/session';
import { authCall, forgetDevice, isPaired } from './shortcuts-relay';
import { disableSync, saveSpace, sharedSpaceIds } from './sync';

/**
 * «Delete my data» (docs/security.md §32). With `server`, first erases what the
 * owner left on the Siena server (encrypted copies, shared spaces they created,
 * Shortcut integrations and pending purchases, every session); then this
 * device: keys in the keychain, every database row and preference.
 */
export async function eraseMyData(session: Session & { ctx: AccessContext; workspace: Workspace }, { server }: { server: boolean }): Promise<void> {
  if (server && (await isPaired())) await authCall('/erase', { method: 'POST', body: { confirm: 'ELIMINAR' } });
  for (const ws of sharedSpaceIds()) await saveSpace(ws, null).catch(() => undefined);
  await disableSync(session.ctx.workspaceId).catch(() => undefined);
  await forgetDevice().catch(() => undefined);
  await session.eraseDevice();
  if (Platform.OS === 'web' && typeof window !== 'undefined') window.location.replace(server ? '/login/' : '/');
}
