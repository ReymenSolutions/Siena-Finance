/** Shared error identity; re-exported by shortcuts-relay for existing consumers. */
export class RelayError extends Error {
  constructor(readonly status: number, message: string, readonly code?: string, readonly requestId?: string) { super(message); }
}

export function relayHttpError(status: number, body: unknown, requestId?: string | null): RelayError {
  const data = body && typeof body === 'object' ? body as Record<string, unknown> : {};
  const code = typeof data.error === 'string' && /^[a-zA-Z_]{1,64}$/.test(data.error) ? data.error : undefined;
  const safeRequestId = requestId && /^[A-Za-z0-9-]{8,64}$/.test(requestId) ? requestId : undefined;
  return new RelayError(status, typeof data.message === 'string' ? data.message : 'El servidor no pudo completar la solicitud', code, safeRequestId);
}

/** HTTP details stay in diagnostics, never in the availability banner. */
export function agentErrorMessage(error: unknown): string {
  if (error && typeof error === 'object' && 'status' in error && typeof error.status === 'number') {
    const code = 'code' in error ? error.code : undefined;
    if (code === 'cancelled') return 'Consulta cancelada. El borrador sigue guardado; recupera la conversación antes de reenviar.';
    if (code === 'timeout') return 'El servidor tardó demasiado en responder. Puedes reintentar; si enviaste una consulta, recupera primero la conversación.';
    if (code === 'device_not_connected') return 'Conecta este dispositivo a tu cuenta de Siena para utilizar el servicio.';
    if (code === 'agent_disabled') return 'Siena Agent está deshabilitado en este servidor. Revisa su configuración en el VPS.';
    if (code === 'agent_module_disabled') return 'Esta función de Siena Agent está deshabilitada en el servidor. Revisa su configuración en el VPS.';
    switch (error.status) {
      case 0: return 'No pudimos conectar con el servidor. Revisa tu conexión y vuelve a intentarlo.';
      case 401: return 'Tu sesión expiró o el dispositivo perdió autorización. Vuelve a iniciar sesión en Siena.';
      case 403: return 'Tu cuenta o espacio no tiene permiso para utilizar esta función.';
      case 404: return 'El servidor no encuentra esta función o el recurso solicitado. Comprueba la actualización del relay y la configuración del proxy.';
      case 409: return 'El contexto cambió o hay otra operación en curso. Actualiza los datos antes de continuar.';
      case 429: return 'Se alcanzó el límite de consultas. Espera antes de reintentar.';
      case 400: return 'No se pudo validar la solicitud. Revisa el activo, las cuentas seleccionadas y su sincronización.';
      default: return 'El servicio no está disponible temporalmente. Puedes volver a intentarlo.';
    }
  }
  if (error instanceof Error && error.name === 'AbortError') return 'Consulta cancelada. Recupera la conversación antes de reenviar.';
  return error instanceof Error ? error.message : 'No se pudo completar la operación. Puedes volver a intentarlo.';
}

/** Safe HTTP failure metadata: excludes host, credentials, payloads and financial identifiers. */
export function relayFailureDetails(url: string, status: number, code?: string, requestId?: string) {
  const path = new URL(url).pathname;
  const parts = path.split('/');
  const modules = ['chat', 'research', 'advanced', 'portfolio', 'thesis', 'thematic', 'monitoring', 'opportunities'];
  const actions = ['open', 'read', 'turn', 'cancel', 'list', 'prepare', 'confirm', 'delete', 'preview', 'analyze', 'run', 'history', 'models', 'explain', 'daily', 'link', 'rules', 'commit', 'check', 'event', 'action', 'preferences', 'screen', 'enrich', 'handoff', 'review', 'decision'];
  const module = modules.includes(parts[4] ?? '') ? parts[4] : 'unknown';
  const action = actions.includes(parts[5] ?? '') ? parts[5] : 'resource';
  return { service: path.startsWith('/api/agent/') ? 'agent' : 'relay', route: path.startsWith('/api/agent/') ? `${module}/${action}` : 'other', status, code: code && /^[a-z_]{1,64}$/.test(code) ? code : 'unknown', ...(requestId && /^[A-Za-z0-9-]{8,64}$/.test(requestId) ? { requestId } : {}) };
}
