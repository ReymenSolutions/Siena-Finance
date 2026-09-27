import { enableJitlessValidation } from '@siena/domain';
import { getRandomValues } from 'expo-crypto';

// The web build runs under a CSP without 'unsafe-eval' (deploy/siena): validation must not use eval.
enableJitlessValidation();

// Hermes (iOS/Android) has no Web Crypto. The domain generates UUIDv7 ids with
// crypto.getRandomValues, so without this the first write (creating the local
// owner in onboarding) fails on a phone while it works in the browser.
if (typeof globalThis.crypto?.getRandomValues !== 'function') {
  Object.defineProperty(globalThis, 'crypto', {
    value: { ...(globalThis.crypto ?? {}), getRandomValues },
    configurable: true,
  });
}
