import { Platform } from 'react-native';
import { authCall } from './shortcuts-relay';

/**
 * Passkeys (Face ID, Touch ID, huella, Windows Hello) for signing in on the
 * web: registered here, used on the sign-in page. The server keeps only the
 * public key and verifies every sign-in (docs/adr/0003); the device's
 * authenticator verifies the person. Web only for now.
 */

export interface Passkey {
  readonly id: string;
  readonly name: string;
  readonly createdAt: string;
  readonly lastUsedAt: string | null;
}

const toB64Url = (bytes: ArrayBuffer) =>
  btoa(String.fromCharCode(...new Uint8Array(bytes)))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
const fromB64Url = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (s.length % 4)) % 4)), (c) => c.charCodeAt(0));

export async function passkeysSupported(): Promise<boolean> {
  if (Platform.OS !== 'web' || typeof window === 'undefined' || !window.isSecureContext || !window.PublicKeyCredential) return false;
  try {
    return await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
  } catch {
    return false;
  }
}

export function listPasskeys(): Promise<{ passkeys: Passkey[]; available: boolean }> {
  return authCall('/passkeys');
}

export function removePasskey(id: string): Promise<unknown> {
  return authCall(`/passkeys/${id}`, { method: 'DELETE' });
}

interface CreationOptionsJson {
  challenge: string;
  rp: PublicKeyCredentialRpEntity;
  user: { id: string; name: string; displayName: string };
  pubKeyCredParams: PublicKeyCredentialParameters[];
  timeout?: number;
  excludeCredentials?: { id: string; type: 'public-key'; transports?: AuthenticatorTransport[] }[];
  authenticatorSelection?: AuthenticatorSelectionCriteria;
  attestation?: AttestationConveyancePreference;
}

/**
 * Adds a passkey of this device to the account. Asks for the password first
 * (the server requires it: a stolen session cannot add its own passkey).
 * Returns false when the person cancelled the Face ID prompt.
 */
export async function addPasskey(password: string, name: string): Promise<boolean> {
  const { options } = await authCall<{ options: CreationOptionsJson }>('/passkeys/register/options', { method: 'POST', body: { password } });
  let cred: PublicKeyCredential | null;
  try {
    cred = (await navigator.credentials.create({
      publicKey: {
        ...options,
        challenge: fromB64Url(options.challenge),
        user: { ...options.user, id: fromB64Url(options.user.id) },
        excludeCredentials: (options.excludeCredentials ?? []).map((c) => ({ ...c, id: fromB64Url(c.id) })),
      },
    })) as PublicKeyCredential | null;
  } catch (e) {
    if (e instanceof DOMException && (e.name === 'NotAllowedError' || e.name === 'AbortError')) return false;
    if (e instanceof DOMException && e.name === 'InvalidStateError') throw new Error('Este dispositivo ya tiene una llave de acceso de tu cuenta.');
    throw e;
  }
  if (!cred) return false;
  const r = cred.response as AuthenticatorAttestationResponse;
  const response = {
    id: cred.id,
    rawId: toB64Url(cred.rawId),
    type: cred.type,
    authenticatorAttachment: cred.authenticatorAttachment ?? undefined,
    clientExtensionResults: cred.getClientExtensionResults(),
    response: {
      clientDataJSON: toB64Url(r.clientDataJSON),
      attestationObject: toB64Url(r.attestationObject),
      transports: typeof r.getTransports === 'function' ? r.getTransports() : undefined,
    },
  };
  await authCall('/passkeys/register/verify', { method: 'POST', body: { name, response } });
  return true;
}
