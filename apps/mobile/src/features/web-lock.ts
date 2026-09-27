import Storage from 'expo-sqlite/kv-store';

/**
 * Face ID / Touch ID / Windows Hello for the web build, through WebAuthn with
 * the device's own (platform) authenticator and user verification required.
 *
 * Like the native lock (expo-local-authentication), this is a local presence
 * check that keeps someone who picks up an unlocked computer or phone from
 * opening Siena. It is not encryption: see docs/security.md §14.
 */
const CREDENTIAL = 'siena.weblock.credential';

const toB64Url = (bytes: ArrayBuffer | Uint8Array) =>
  btoa(String.fromCharCode(...new Uint8Array(bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes))))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
const fromB64Url = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (s.length % 4)) % 4)), (c) => c.charCodeAt(0));
const random = (n: number) => crypto.getRandomValues(new Uint8Array(n));

export async function webLockSupported(): Promise<boolean> {
  try {
    return typeof window !== 'undefined' && window.isSecureContext && !!window.PublicKeyCredential && (await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable());
  } catch {
    return false;
  }
}

function storedCredential(): string | null {
  try {
    return Storage.getItemSync(CREDENTIAL);
  } catch {
    return null;
  }
}

/** Bit 2 (UV) of the authenticator data flags: the person was verified (biometric or device PIN). */
const userVerified = (authenticatorData: ArrayBuffer) => (new Uint8Array(authenticatorData)[32]! & 0x04) !== 0;

async function enroll(): Promise<boolean> {
  const credential = (await navigator.credentials.create({
    publicKey: {
      challenge: random(32),
      rp: { name: 'Siena', id: window.location.hostname },
      user: { id: random(16), name: 'siena', displayName: 'Siena' },
      pubKeyCredParams: [
        { type: 'public-key', alg: -7 },
        { type: 'public-key', alg: -257 },
      ],
      authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'discouraged' },
      attestation: 'none',
      timeout: 60_000,
    },
  })) as PublicKeyCredential | null;
  if (!credential) return false;
  Storage.setItemSync(CREDENTIAL, toB64Url(credential.rawId));
  return true;
}

async function verify(id: string): Promise<boolean> {
  const assertion = (await navigator.credentials.get({
    publicKey: {
      challenge: random(32),
      rpId: window.location.hostname,
      allowCredentials: [{ type: 'public-key', id: fromB64Url(id) }],
      userVerification: 'required',
      timeout: 60_000,
    },
  })) as PublicKeyCredential | null;
  if (!assertion) return false;
  return userVerified((assertion.response as AuthenticatorAssertionResponse).authenticatorData);
}

/** First time: registers this device's authenticator for Siena. Afterwards: asks for it. */
export async function webAuthenticate(): Promise<{ ok: true } | { ok: false; message: string | null }> {
  try {
    const id = storedCredential();
    const ok = id ? await verify(id) : await enroll();
    return ok ? { ok: true } : { ok: false, message: 'No pudimos verificar tu identidad. Intenta de nuevo.' };
  } catch (e) {
    // Cancelled or timed out: no message (the person can simply try again).
    if (e instanceof DOMException && (e.name === 'NotAllowedError' || e.name === 'AbortError')) return { ok: false, message: null };
    return { ok: false, message: 'Este navegador no pudo usar Face ID, huella o Windows Hello.' };
  }
}

export function forgetWebLock(): void {
  try {
    Storage.removeItemSync(CREDENTIAL);
  } catch {
    // Nothing stored.
  }
}
