import type { AccessContext, VaultEnvelope, Workspace } from '@siena/domain';
import { base64ToBytes, bytesToBase64, deriveVaultKey } from '@siena/domain';
import { bytesToUtf8, randomBytes, utf8ToBytes } from '@noble/ciphers/utils.js';
import type { Session } from '../data/session';
import { setSpaceReadOnly } from '../data/space-roles';
import { credentialCall, deviceName, joinSpaceRequest, mainCredentials, normalizeRelayUrl, RelayError } from './shortcuts-relay';
import type { SpaceConfig } from './sync';
import { decryptVault, saveSpace, spaceConfig, syncNow } from './sync';

/**
 * Shared spaces (e.g. household expenses with your partner).
 *
 * The space lives on the creator's Siena server, encrypted with a random
 * secret. An invitation carries a single-use code (the server only stores its
 * hash) plus that secret, so it must be sent privately (WhatsApp, iMessage).
 * The invited device gets a credential that reaches only that space: not your
 * personal data, AI, prices or Shortcuts.
 */

type ReadySession = Session & { ctx: AccessContext; workspace: Workspace };

/** High-entropy random secret, so the minimum PBKDF2 cost is enough (fast join). */
const SPACE_ITERATIONS = 100_000;
const PREFIX = 'siena-inv:';

interface Invite {
  /** Server URL */
  readonly u: string;
  /** Single-use code */
  readonly c: string;
  /** Space secret (never sent to the server) */
  readonly k: string;
  /** Space name, for display before joining */
  readonly n: string;
}

const toUrlSafe = (b64: string) => b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const fromUrlSafe = (s: string) => s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (s.length % 4)) % 4);

function encodeInvite(invite: Invite): string {
  const bytes = utf8ToBytes(JSON.stringify(invite));
  return `${PREFIX}${toUrlSafe(bytesToBase64(bytes))}`;
}

/** Finds the invitation inside whatever was pasted (the whole message is fine). */
export function parseInvite(text: string): Invite {
  const m = new RegExp(`${PREFIX}([A-Za-z0-9_-]{40,1200})`).exec(text);
  if (!m) throw new RelayError(0, 'No encontramos una invitación de Siena en ese texto.');
  try {
    const invite = JSON.parse(bytesToUtf8(base64ToBytes(fromUrlSafe(m[1]!)))) as Invite;
    if (typeof invite.u !== 'string' || !/^inv_/.test(invite.c) || typeof invite.k !== 'string' || invite.k.length < 20) throw new Error('shape');
    return { u: invite.u, c: invite.c, k: invite.k, n: String(invite.n ?? '').slice(0, 80) };
  } catch {
    throw new RelayError(0, 'La invitación está incompleta. Pide que te la vuelvan a enviar.');
  }
}

const spacePath = (config: SpaceConfig, rest: string) => `/api/sync/v1/spaces/${config.spaceId}${rest}`;

async function requireConfig(workspaceId: string): Promise<SpaceConfig> {
  const config = await spaceConfig(workspaceId);
  if (!config) throw new RelayError(0, 'Este espacio ya no está conectado.');
  return config;
}

/** Creates the space on your server and on this device, and uploads its first version. */
export async function createSharedSpace(session: ReadySession, name: string): Promise<Workspace> {
  const creds = await mainCredentials();
  if (!creds) throw new RelayError(401, 'Conecta primero este teléfono a tu Servidor Siena.');
  const { spaceId } = await credentialCall<{ spaceId: string }>(creds, '/api/sync/v1/spaces', { method: 'POST' });
  const secret = toUrlSafe(bytesToBase64(randomBytes(24)));
  const key = await deriveVaultKey(secret, undefined, SPACE_ITERATIONS);
  return session.createSharedWorkspace({ name, baseCurrency: session.workspace.baseCurrency }, async (ctx) => {
    await session.services.categories.seedDefaults(ctx);
    await saveSpace(ctx.workspaceId, { ...creds, spaceId, secret }, key);
    await syncNow(session.services, ctx, { force: true });
  });
}

/** A message ready to send: valid for 7 days and one person. */
export async function createInvite(workspace: Workspace, role: SpaceRole = 'EDITOR'): Promise<{ message: string; invite: string; expiresAt: string }> {
  const config = await requireConfig(workspace.id);
  const { code, expiresAt } = await credentialCall<{ code: string; expiresAt: string }>(config, spacePath(config, '/invites'), { method: 'POST', body: { role } });
  const invite = encodeInvite({ u: config.relayUrl, c: code, k: config.secret, n: workspace.name });
  return {
    invite,
    message: `Te invito a «${workspace.name}» en Siena${role === 'VIEWER' ? ' (solo para ver)' : ''}. Abre Siena → Más → Espacios → Unirme con una invitación y pega este mensaje completo:\n\n${invite}\n\nEs personal y sirve una sola vez.`,
    expiresAt,
  };
}

/** Accepts an invitation: downloads the space, creates it on this device and opens it. */
export async function joinSharedSpace(session: ReadySession, text: string, name: string): Promise<Workspace> {
  const invite = parseInvite(text);
  const res = await joinSpaceRequest(invite.u, invite.c, name.trim() || deviceName()).catch((e: unknown) => {
    if (e instanceof RelayError && e.status === 401) throw new RelayError(401, 'La invitación ya se usó o expiró. Pide una nueva.');
    throw e;
  });
  const config: SpaceConfig = { relayUrl: normalizeRelayUrl(invite.u), deviceId: res.deviceId, deviceSecret: res.deviceSecret, spaceId: res.spaceId, secret: invite.k };
  const readOnly = res.role === 'VIEWER';
  const remote = await credentialCall<{ envelope?: VaultEnvelope }>(config, spacePath(config, '/vault?data=1'));
  if (!remote.envelope) throw new RelayError(0, 'El espacio aún no tiene datos. Pide a quien te invitó que abra Siena y vuelve a intentar.');
  const key = await deriveVaultKey(invite.k, remote.envelope.kdf.salt, remote.envelope.kdf.iterations);
  const backup = decryptVault(key, remote.envelope);
  const workspace = await session.createSharedWorkspace({ name: backup.source.workspaceName || invite.n || 'Espacio compartido', baseCurrency: backup.baseCurrency }, async (ctx) => {
    setSpaceReadOnly(ctx.workspaceId, readOnly);
    await saveSpace(ctx.workspaceId, config, key);
    await syncNow(session.services, ctx, { force: true });
  });
  await session.switchWorkspace(workspace.id);
  return workspace;
}

export type SpaceRole = 'EDITOR' | 'VIEWER';

export interface SpaceMember {
  readonly deviceId: string;
  readonly name: string;
  readonly role: 'OWNER' | SpaceRole;
  readonly joinedAt: string;
  readonly creator: boolean;
  readonly you: boolean;
}

export async function spaceMembers(workspaceId: string): Promise<SpaceMember[]> {
  const config = await requireConfig(workspaceId);
  return (await credentialCall<{ members: SpaceMember[] }>(config, spacePath(config, '/members'))).members;
}

/** Only the creator can change what others may do (the server enforces it). */
export async function setMemberRole(workspaceId: string, deviceId: string, role: SpaceRole): Promise<void> {
  const config = await requireConfig(workspaceId);
  await credentialCall(config, spacePath(config, `/members/${deviceId}`), { method: 'PATCH', body: { role } });
}

/** Only the creator can remove others; the removed device loses access at once. */
export async function removeMember(workspaceId: string, deviceId: string): Promise<void> {
  const config = await requireConfig(workspaceId);
  await credentialCall(config, spacePath(config, `/members/${deviceId}`), { method: 'DELETE' });
}

/** Leaves a space you were invited to: this device stops syncing it and hides it. */
export async function leaveSharedSpace(session: ReadySession, workspaceId: string): Promise<void> {
  const config = await requireConfig(workspaceId);
  await credentialCall(config, spacePath(config, `/members/${config.deviceId}`), { method: 'DELETE' }).catch((e: unknown) => {
    // Already removed by the creator: leaving locally is still fine.
    if (!(e instanceof RelayError && (e.status === 401 || e.status === 404))) throw e;
  });
  await saveSpace(workspaceId, null);
  setSpaceReadOnly(workspaceId, false);
  await session.leaveWorkspace(workspaceId);
}

export async function isSpaceConnected(workspaceId: string): Promise<boolean> {
  return (await spaceConfig(workspaceId)) !== null;
}
