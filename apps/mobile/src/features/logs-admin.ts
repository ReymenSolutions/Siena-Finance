import { authCall } from './shortcuts-relay';

export type LogCategory = 'APPLICATION' | 'API' | 'AI_AGENT' | 'AUTOMATION' | 'SECURITY' | 'AUDIT';
export type LogSeverity = 'DEBUG' | 'INFO' | 'WARN' | 'ERROR' | 'FATAL';

export const CATEGORY_LABELS: Record<LogCategory, string> = {
  APPLICATION: 'Aplicación',
  API: 'API',
  AI_AGENT: 'Agente IA',
  AUTOMATION: 'Automatizaciones',
  SECURITY: 'Seguridad',
  AUDIT: 'Auditoría',
};

export interface LogLine {
  id: number;
  ts: string;
  category: LogCategory;
  severity: LogSeverity;
  event: string;
  message: string;
  context: unknown;
  requestId: string | null;
  correlationId: string | null;
  userRef: string | null;
  status: number | null;
  durationMs: number | null;
}

export interface LogRun {
  id: number;
  startedAt: string;
  finishedAt: string | null;
  trigger: string;
  dryRun: boolean;
  result: string;
  deleted: Record<string, number>;
  error: string | null;
}

export interface LogStats {
  total: number;
  waiting: number;
  databaseBytes: number | null;
  categories: { category: LogCategory; count: number; errors24h: number; oldest: string | null; newest: string | null; approxBytes: number; retentionDays: number | null }[];
  holds: { id: number; category: LogCategory | null; from: string; to: string; reason: string }[];
  lastRun: LogRun | null;
  nextRunAt: string | null;
}

export interface MaintenanceOutcome {
  ok: boolean;
  dryRun: boolean;
  result: 'OK' | 'ERROR' | 'SKIPPED';
  deleted: Partial<Record<LogCategory, number>>;
  held: number;
  error?: string;
}

export const fetchLogs = (params: { category?: LogCategory | null; severity?: LogSeverity | null; q?: string; before?: number; limit?: number }) => {
  const q = new URLSearchParams();
  if (params.category) q.set('category', params.category);
  if (params.severity) q.set('severity', params.severity);
  if (params.q) q.set('q', params.q);
  if (params.before) q.set('before', String(params.before));
  q.set('limit', String(params.limit ?? 50));
  return authCall<{ events: LogLine[] }>(`/logs?${q.toString()}`).then((r) => r.events);
};
export const fetchLogStats = () => authCall<LogStats>('/logs/stats');
export const runLogMaintenance = (dryRun: boolean) => authCall<MaintenanceOutcome>('/logs/maintenance', { method: 'POST', body: { dryRun } });

/** A redacted plain-text digest of recent problems, to paste when asking for a fix. */
export function digest(lines: readonly LogLine[]): string {
  const rows = lines.map((l) => {
    const ctx = l.context && typeof l.context === 'object' ? JSON.stringify(l.context).slice(0, 600) : '';
    return `${l.ts} [${l.severity}] ${l.category} ${l.event}${l.status ? ` ${l.status}` : ''} — ${l.message}${l.requestId ? ` (req ${l.requestId})` : ''}${ctx ? `\n   ${ctx}` : ''}`;
  });
  // One record copied from its detail is not a list of errors: say what it is.
  return `${lines.length === 1 ? 'Siena — registro' : `Siena — errores recientes (${lines.length})`}\n${rows.join('\n')}`;
}

export const formatBytes = (n: number | null): string => (n === null ? '—' : n < 1024 ? `${n} B` : n < 1_048_576 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1_048_576).toFixed(1)} MB`);
