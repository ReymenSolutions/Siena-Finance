/**
 * AUTH-002: in production the server must hold SIENA_SECRET_KEY before it stores anything personal. Without it, account
 * sync rows are saved as readable JSON (`p.` rows), so disks and backups of the server would hold finances in clear.
 * That fallback exists only for development and tests. Returns the message to refuse to start with, or null.
 */
export function missingKeyInProduction(env: { NODE_ENV?: string | undefined; SIENA_AGENT_ENABLED?: string | undefined }, hasKey: boolean): string | null {
  if (hasKey || env.NODE_ENV !== 'production') return null;
  return env.SIENA_AGENT_ENABLED === '1'
    ? 'Siena Agent requiere SIENA_SECRET_KEY en producción para cifrar evidencia e historial.'
    : 'En producción el servidor necesita SIENA_SECRET_KEY para cifrar los datos de las cuentas en reposo (openssl rand -base64 32). Sin ella guardaría los datos en texto legible. Si ya tenías datos guardados con una clave, vuelve a poner esa misma: no generes otra.';
}
