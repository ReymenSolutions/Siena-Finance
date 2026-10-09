import { agentWorkspaceBody, agentWorkspaceFor, rememberAgentWorkspace } from './agent-workspace';
import { fromWire, projectThesisContent } from '@siena/domain';
import type { InvestmentThesis, InvestmentThesisRevision } from '@siena/domain';
import { agentCall } from './shortcuts-relay';
import type { AccessContext, AccountRow, Backup, SienaServices, User, Workspace } from '@siena/domain';
import { ACCOUNT_INTELLIGENCE_CAPABILITY, ACCOUNT_INTELLIGENCE_TABLES, authorize, backupFromRows, createServices, rowsFromBackup, systemClock, uuidv7Generator } from '@siena/domain';
import { flushLocalCopies, openSnapshot, readKvSnapshot } from '../data/db';
import { kv as Storage } from '../data/kv';
import type { FrequentPrefs } from '../data/frequents';
import { readFrequentPrefs, writeFrequentPrefs } from '../data/frequents';
import { diag } from './diag';
import type { LegacyWebData } from './legacy-web-data';
import type { AccountRef } from './shortcuts-relay';
import { dataCall, RelayError } from './shortcuts-relay';

/**
 * Account sync (docs/adr/0003): the Siena server keeps this account's records
 * and is the source of truth; this device keeps a copy that works offline.
 *
 * - push: rows changed here since the last push (their own ids and dates).
 * - pull: rows the server stored after our cursor, merged with the existing
 *   «latest change wins» per row (BackupService.restoreBackup): nothing is
 *   duplicated, deletions travel as changes.
 * - Offline, changes wait: the push watermark only moves after the server
 *   accepted them.
 *
 * A device is «linked» once its data is known to be the account's: a new
 * device downloading it, an empty one, or local data the person agreed to
 * save to the account (migration, verified on the server before linking).
 */

const KEY = {
  linked: 'siena.account.linked',
  cursor: 'siena.account.cursor',
  capability: 'siena.account.capability',
  pushedAt: 'siena.account.pushedAt',
  lastSyncAt: 'siena.account.lastSyncAt',
  /** Set after recovering the previous version's data with the person's OK: save it to the account without asking again. */
  autoMigrate: 'siena.account.autoMigrate',
} as const;
const CHUNK = 1000;

export interface SyncSession {
  readonly services: SienaServices;
  readonly syncCtx: AccessContext;
  readonly workspace: Workspace;
  readonly user: User | null;
}

export interface ServerStatus {
  readonly supportedTables?: readonly string[];
  readonly supportedCapabilities?: readonly string[];
  readonly rows: number;
  readonly cursor: number;
  readonly tables: Record<string, number>;
}

export interface DataCounts {
  readonly accounts: number;
  readonly transactions: number;
  readonly budgets: number;
  readonly recurring: number;
  readonly investments: number;
}

// ---------------------------------------------------------------- status (for the UI)

export interface AccountSyncStatus {
  readonly state: 'idle' | 'syncing' | 'offline' | 'error';
  readonly lastSyncAt: string | null;
  readonly message: string | null;
}

let status: AccountSyncStatus = { state: 'idle', lastSyncAt: null, message: null };
const listeners = new Set<() => void>();
export function accountSyncStatus(): AccountSyncStatus {
  return status;
}
export function onAccountSyncStatus(l: () => void): () => void {
  listeners.add(l);
  return () => void listeners.delete(l);
}
function setStatus(next: Partial<AccountSyncStatus>) {
  status = { ...status, ...next };
  for (const l of listeners) l();
}

export function isLinked(): boolean {
  return Storage.getItemSync(KEY.linked) === '1';
}

function markLinked(cursor: number, pushedAt: string | null) {
  Storage.setItemSync(KEY.linked, '1');
  Storage.setItemSync(KEY.cursor, String(cursor));
  if (pushedAt) Storage.setItemSync(KEY.pushedAt, pushedAt);
}

// ---------------------------------------------------------------- helpers

export function countData(backup: Backup): DataCounts {
  const live = <T extends { deletedAt: string | null }>(rows: readonly T[]) => rows.filter((r) => r.deletedAt === null).length;
  return {
    accounts: live(backup.data.accounts),
    transactions: live(backup.data.transactions),
    budgets: live(backup.data.budgets),
    recurring: live(backup.data.recurringRules),
    investments: live(backup.data.investmentTransactions),
  };
}

export const hasData = (c: DataCounts) => c.accounts + c.transactions + c.budgets + c.recurring + c.investments > 0;

const isOffline = (e: unknown) => e instanceof RelayError && (e.status === 0 || e.status >= 502);

export async function serverStatus(): Promise<ServerStatus> {
  return dataCall<ServerStatus>('/status');
}

async function pullSince(since: number): Promise<{ rows: AccountRow[]; cursor: number }> {
  const rows: AccountRow[] = [];
  let cursor = since;
  for (;;) {
    const page = await dataCall<{ rows: AccountRow[]; cursor: number; more: boolean }>(`/rows?since=${cursor}&capability=${ACCOUNT_INTELLIGENCE_CAPABILITY}`);
    rows.push(...page.rows);
    cursor = page.cursor;
    if (!page.more) return { rows, cursor };
  }
}

async function push(rows: readonly AccountRow[]): Promise<void> {
  rows=agentWorkspaceBody(rows);
  const identity = rows.some((r) => r.table === 'assets' && !!(r.row as { identity?: unknown }).identity);
  if (identity || rows.some((r) => ACCOUNT_INTELLIGENCE_TABLES.includes(r.table))) {
    const status = await serverStatus();
    if (identity && !status.supportedCapabilities?.includes(ACCOUNT_INTELLIGENCE_CAPABILITY)) throw new RelayError(426, 'Actualiza el servidor para sincronizar identidad de activos. Los datos siguen guardados aquí.');
    if (!ACCOUNT_INTELLIGENCE_TABLES.every((t) => status.supportedTables?.includes(t))) throw new RelayError(426, 'Actualiza el servidor para sincronizar estrategias y tesis. Los datos siguen guardados aquí.');
  }
  const managed = rows.filter((r)=>r.table==='investmentTheses' && !!(r.row as {thesisDetails?:unknown}).thesisDetails);
  const revisions=rows.filter((r)=>r.table==='investmentThesisRevisions').map((r)=>fromWire(r.row) as InvestmentThesisRevision).sort((a,b)=>a.revisionNumber-b.revisionNumber);
  const monitoring=rows.filter(r=>r.table==='monitoringRules');
  const ordinary=rows.filter((r)=>r.table!=='monitoringRules'&&r.table!=='investmentThesisRevisions'&&!managed.includes(r)).map((r)=>{if(r.table==='investmentStrategies'){const row={...(r.row as Record<string,unknown>)};delete row.effectiveThesisId;return {...r,row};}return r;});
  for(let i=0;i<ordinary.length;i+=CHUNK)await dataCall('/rows',{method:'POST',body:{rows:ordinary.slice(i,i+CHUNK),capability:ACCOUNT_INTELLIGENCE_CAPABILITY}});
  for(const revision of revisions){
    const stored=managed.find((r)=>r.id===revision.thesisId);if(!stored)throw new Error('Revisión sin tesis; sincroniza snapshot completo');
    const current=fromWire(stored.row) as InvestmentThesis;const content=revision.newContent;
    const thesis={...current,...projectThesisContent(content,current.currency),updatedAt:revision.createdAt,thesisDetails:{...current.thesisDetails!,content,headRevisionId:revision.id,contentVersion:revision.newVersion}};
    const accountIds=current.accountId?[current.accountId]:rows.filter((r)=>r.table==='accounts'&&(r.row as {type?:string}).type==='BROKERAGE').map((r)=>r.id);
    if(!accountIds.length)throw new Error('Selecciona/sincroniza BROKERAGE para tesis');
    await agentCall('/thesis/commit',{selection:{workspaceId:current.workspaceId,accountIds,baseCurrency:current.currency},expectedHeadRevisionId:revision.parentRevisionId,thesis,revision,reactivate:revision.reactivation===true});
  }
  for(const row of rows.filter((r)=>r.table==='investmentStrategies'))await dataCall('/rows',{method:'POST',body:{rows:[row],capability:ACCOUNT_INTELLIGENCE_CAPABILITY}});
for(const item of monitoring){const rule=item.row as {version:number};await agentCall('/monitoring/commit',{rule:item.row,expectedVersion:rule.version-1});}

}

function frequentsRow(workspaceId: string): { id: 'frequents'; custom: FrequentPrefs['custom']; hidden: FrequentPrefs['hidden']; updatedAt: string } | null {
  const f = readFrequentPrefs(workspaceId);
  return f.updatedAt ? { id: 'frequents', custom: f.custom, hidden: f.hidden, updatedAt: f.updatedAt } : null;
}

/** Local rows changed after `since` (all when null). */
async function localRows(s: SyncSession, since: string | null): Promise<AccountRow[]> {
  const backup = await s.services.backup.createBackup(s.syncCtx);
  return rowsFromBackup(backup, since, { frequents: frequentsRow(s.workspace.id), profileUpdatedAt: s.workspace.createdAt });
}

/** Merges server rows into this device. Returns how many rows changed here. */
type SpaceInfo = Pick<Workspace, 'id' | 'name' | 'baseCurrency'>;

async function applyRows(services: SienaServices, ctx: AccessContext, workspace: SpaceInfo, displayName: string, rows: readonly AccountRow[]): Promise<number> {
  if (rows.length === 0) return 0;
  const { backup, profile, frequents } = backupFromRows(rows, {
    baseCurrency: workspace.baseCurrency,
    workspaceId: workspace.id,
    workspaceName: workspace.name,
    displayName,
    exportedAt: new Date().toISOString(),
  });
  if (profile && profile.baseCurrency !== workspace.baseCurrency) {
    throw new Error(`Tu cuenta usa ${profile.baseCurrency} como moneda principal y este dispositivo ${workspace.baseCurrency}. Borra los datos de este dispositivo (Configuración) para descargar los de tu cuenta.`);
  }
  const scope = accountScope(rows, agentWorkspaceFor(ctx.workspaceId));
  let changed = 0;
  const ledger = rows.some((r) => r.table !== 'profile' && r.table !== 'frequents');
  if (ledger) changed += (await services.backup.restoreBackup(ctx, backup)).totalWritten;
  if (frequents) {
    const here = readFrequentPrefs(workspace.id);
    if (!here.updatedAt || here.updatedAt < frequents.updatedAt) {
      writeFrequentPrefs(workspace.id, { custom: frequents.custom as FrequentPrefs['custom'], hidden: frequents.hidden, updatedAt: frequents.updatedAt });
      changed++;
    }
  }
  if (scope) rememberAgentWorkspace(ctx.workspaceId, scope);
  return changed;
}

/**
 * The workspace id the server knows this person's data by (Siena Agent uses it).
 * Rows saved before the agent existed keep the id of whichever device created them,
 * so an account used on several devices has several: that is normal, not an error
 * (each device re-homes the rows it receives). Keeps the one already chosen; the first
 * time, the one investment intelligence uses, else the most common.
 */
function accountScope(rows: readonly AccountRow[], current: string | null): string | null {
  const counts = new Map<string, number>();
  const intelligence = new Set<string>();
  for (const r of rows) {
    const ws = (r.row as { workspaceId?: unknown }).workspaceId;
    if (typeof ws !== 'string') continue;
    counts.set(ws, (counts.get(ws) ?? 0) + 1);
    if (ACCOUNT_INTELLIGENCE_TABLES.includes(r.table)) intelligence.add(ws);
  }
  if (current) return current;
  const ranked = [...counts].sort((a, b) => Number(intelligence.has(b[0])) - Number(intelligence.has(a[0])) || b[1] - a[1]);
  return ranked[0]?.[0] ?? current;
}

// ---------------------------------------------------------------- sync

let running: Promise<number> | null = null;

/**
 * Sends local changes, then brings the server's. Only for a linked device.
 * Returns how many rows changed here (the screens refresh when > 0).
 */
export function syncNow(s: SyncSession): Promise<number> {
  running ??= (async () => {
    if (!isLinked()) return 0;
    setStatus({ state: 'syncing' });
    try {
      // 1 ms back: a row saved in the same millisecond as the collection is sent again, never skipped.
      const started = new Date(Date.now() - 1).toISOString();
      const since = Storage.getItemSync(KEY.pushedAt);
      const mine = await localRows(s, since);
      if (mine.length > 0) await push(mine);
      Storage.setItemSync(KEY.pushedAt, started);

      // One full pull after upgrade: a legacy client may have advanced past hidden new tables.
      const cursor = Storage.getItemSync(KEY.capability) === ACCOUNT_INTELLIGENCE_CAPABILITY ? Number(Storage.getItemSync(KEY.cursor) ?? '0') || 0 : 0;
      const pulled = await pullSince(cursor);
      const changed = await applyRows(s.services, s.syncCtx, s.workspace, s.user?.displayName ?? '', pulled.rows);
      Storage.setItemSync(KEY.cursor, String(pulled.cursor));
      Storage.setItemSync(KEY.capability, ACCOUNT_INTELLIGENCE_CAPABILITY);
      const at = new Date().toISOString();
      Storage.setItemSync(KEY.lastSyncAt, at);
      setStatus({ state: 'idle', lastSyncAt: at, message: null });
      if (mine.length > 0 || pulled.rows.length > 0) diag(`sincronizado: ${mine.length} enviados, ${pulled.rows.length} recibidos`);
      return changed;
    } catch (e) {
      const offline = isOffline(e);
      setStatus({ state: offline ? 'offline' : 'error', message: offline ? 'Sin conexión: tus cambios se guardan aquí y se envían al volver.' : e instanceof Error ? e.message : String(e) });
      if (!offline) diag('no se pudo sincronizar', e);
      return 0;
    } finally {
      running = null;
    }
  })();
  return running;
}

export function lastAccountSyncAt(): string | null {
  return Storage.getItemSync(KEY.lastSyncAt);
}

// ---------------------------------------------------------------- linking & migration

export type LinkDecision =
  | { readonly kind: 'linked' }
  | { readonly kind: 'offline' }
  /** Data here that is not in the account yet: ask before saving it there. */
  | { readonly kind: 'ask'; readonly local: DataCounts; readonly serverRows: number };

/**
 * For a device with an open ledger: links it when there is nothing to decide
 * (nothing here, or already linked); otherwise asks.
 */
export async function decideLink(s: SyncSession): Promise<LinkDecision> {
  if (isLinked()) return { kind: 'linked' };
  let server: ServerStatus;
  try {
    server = await serverStatus();
  } catch (e) {
    if (isOffline(e)) return { kind: 'offline' };
    throw e;
  }
  const local = countData(await s.services.backup.createBackup(s.syncCtx));
  if (!hasData(local)) {
    // Nothing of value here: the account's data is the truth.
    markLinked(0, null);
    return { kind: 'linked' };
  }
  return { kind: 'ask', local, serverRows: server.rows };
}

/**
 * Saves this device's data to the account (asked first): every row is sent
 * with its own id (sending twice never duplicates), the server confirms it has
 * all of them, and only then the device is linked and gets the account's
 * other rows. Nothing local is deleted.
 */
export async function migrateToAccount(s: SyncSession): Promise<{ sent: number }> {
  const started = new Date(Date.now() - 1).toISOString();
  const rows = await localRows(s, null);
  await push(rows);
  const keys = rows.map((r) => `${r.table}:${r.id}`);
  const check = await dataCall<{ missing: string[]; missingCount: number }>('/verify', { method: 'POST', body: { keys } });
  if (check.missingCount > 0) throw new Error(`El servidor no confirmó ${check.missingCount} registros. Tus datos siguen en este dispositivo; vuelve a intentar.`);
  markLinked(0, started);
  diag(`migración verificada: ${rows.length} registros`);
  await syncNow(s);
  return { sent: rows.length };
}

// ---------------------------------------------------------------- a device without data

export interface Onboarder {
  onboard(input: { displayName: string; baseCurrency: string }, setup: (ctx: AccessContext) => Promise<void>): Promise<void>;
  readonly services: SienaServices;
}

/**
 * New device (or cleared browser) signed in to an account that has data on
 * the server: creates the local space with the account's currency and fills
 * it from the server. Returns false when the account has no data yet.
 */
export async function restoreFromAccount(session: Onboarder, account: AccountRef): Promise<boolean> {
  const { rows, cursor } = await pullSince(0);
  if (rows.length === 0) return false;
  const profile = rows.find((r) => r.table === 'profile')?.row as { baseCurrency?: string } | undefined;
  const baseCurrency = profile?.baseCurrency ?? 'MXN';
  await session.onboard({ displayName: account.name, baseCurrency }, async (ctx) => {
    await applyRows(session.services, ctx, { id: ctx.workspaceId, name: 'Personal', baseCurrency: baseCurrency as Workspace['baseCurrency'] }, account.name, rows);
    // Linked before the app opens (nothing to ask). Everything here came from the server: nothing to send back.
    markLinked(cursor, new Date().toISOString());
  });
  diag(`datos de la cuenta descargados: ${rows.length} registros`);
  return true;
}

/**
 * Web: the previous version's data in this browser (features/legacy-web-data)
 * becomes this device's space (same ids, so saving it to the account later
 * never duplicates). The person confirms before; the old files are kept.
 */
export async function adoptLegacyWebData(session: Onboarder, account: AccountRef | null, legacy: LegacyWebData): Promise<DataCounts> {
  const snap = await openSnapshot(legacy.ledger);
  if (!snap.owner) throw new Error('No encontramos un espacio personal en los datos anteriores.');
  const old = createServices({ store: snap.store, identity: snap.store, ids: uuidv7Generator, clock: systemClock });
  const oldCtx = await authorize(snap.store, { kind: 'local-device', userId: snap.owner.userId as never }, snap.owner.workspaceId as never);
  const backup = await old.backup.createBackup(oldCtx);
  const kv = legacy.kv ? await readKvSnapshot(legacy.kv) : new Map<string, string>();
  const frequents = kv.get(`siena.frequents.${snap.owner.workspaceId}`) ?? null;
  await session.onboard({ displayName: account?.name || snap.owner.displayName || 'Yo', baseCurrency: snap.owner.baseCurrency }, async (ctx) => {
    await session.services.backup.restoreBackup(ctx, backup);
    if (frequents) {
      try {
        const f = JSON.parse(frequents) as FrequentPrefs;
        writeFrequentPrefs(ctx.workspaceId, { custom: f.custom ?? [], hidden: f.hidden ?? [], updatedAt: new Date().toISOString() });
      } catch {
        // Frecuentes are optional.
      }
    }
    // The person already agreed to save them to the account: no second question.
    if (account) Storage.setItemSync(KEY.autoMigrate, '1');
  });
  await flushLocalCopies();
  Storage.setItemSync(`siena.legacyAdopted.${legacy.path}`, new Date().toISOString());
  diag(`datos anteriores recuperados: ${legacy.path}`);
  return countData(backup);
}

/** A device starting from scratch while signed in: its data is the account's from the first row. */
export function linkNewDevice(): void {
  markLinked(0, null);
}

/** Counts of the previous version's data, to show before recovering it. */
export async function previewLegacy(legacy: LegacyWebData): Promise<DataCounts | null> {
  const snap = await openSnapshot(legacy.ledger);
  if (!snap.owner) return null;
  const old = createServices({ store: snap.store, identity: snap.store, ids: uuidv7Generator, clock: systemClock });
  const ctx = await authorize(snap.store, { kind: 'local-device', userId: snap.owner.userId as never }, snap.owner.workspaceId as never);
  return countData(await old.backup.createBackup(ctx));
}

/** True once (then cleared): the recovered data should be saved to the account now. */
export function takeAutoMigrate(): boolean {
  const on = Storage.getItemSync(KEY.autoMigrate) === '1';
  if (on) Storage.removeItemSync(KEY.autoMigrate);
  return on;
}

export function legacyAlreadyAdopted(path: string): boolean {
  return !!Storage.getItemSync(`siena.legacyAdopted.${path}`);
}
