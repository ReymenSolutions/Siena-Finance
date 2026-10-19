import { describe, expect, it } from 'vitest';
import { missingKeyInProduction } from '../src/key-policy';

describe('AUTH-002: clave obligatoria en producción', () => {
  it.each([undefined, '0', '1'])('producción sin clave no arranca, con Agent=%s', (agent) => {
    expect(missingKeyInProduction({ NODE_ENV: 'production', SIENA_AGENT_ENABLED: agent }, false)).toMatch(/SIENA_SECRET_KEY/);
  });
  it('con clave arranca; en desarrollo y pruebas sin clave sigue permitido', () => {
    expect(missingKeyInProduction({ NODE_ENV: 'production', SIENA_AGENT_ENABLED: '1' }, true)).toBeNull();
    expect(missingKeyInProduction({ NODE_ENV: 'development' }, false)).toBeNull();
    expect(missingKeyInProduction({}, false)).toBeNull();
  });
  it('el mensaje no revela ni genera claves y recuerda conservar la existente', () => {
    const msg = missingKeyInProduction({ NODE_ENV: 'production' }, false)!;
    expect(msg).toMatch(/misma/);
    expect(msg).not.toMatch(/[A-Za-z0-9+/]{43}=/);
  });
});
