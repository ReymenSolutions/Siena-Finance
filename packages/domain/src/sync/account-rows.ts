import { DEFAULT_BUDGET_PLAN } from '../budgets/recommend';
import { z } from 'zod';
import type { Backup, BackupData } from '../backup/format';
import { BACKUP_FORMAT, BACKUP_FORMAT_VERSION, BACKUP_ROW_SCHEMAS } from '../backup/format';
import { isSupportedCurrency } from '../shared/money';

/**
 * Account sync (docs/adr/0003): the Siena server keeps every row of a
 * person's personal data, tied to their account, and is the source of truth.
 * Devices keep a local copy (cache) and exchange rows with it:
 *
 *   push: rows changed here since the last push, as they are.
 *   pull: rows the server received after a cursor (its own sequence).
 *
 * Conflicts are decided per row by `updatedAt` (the latest change wins; a
 * tie keeps what is already there). Deletions are soft (`deletedAt`), so they
 * travel like any other change. Row ids are stable, so pushing the same rows
 * twice (an interrupted migration) never duplicates anything.
 *
 * Besides the ledger tables there are two small rows: `profile` (the base
 * currency, so a new device starts with the right one) and `frequents` (the
 * Frecuentes curated by hand).
 */

export const ACCOUNT_LEDGER_TABLES = [
  'accounts',
  'categories',
  'tags',
  'recurringRules',
  'transactions',
  'budgets',
  'exchangeRates',
  'assets',
  'investmentTransactions',
  'priceSnapshots',
  'investmentStrategies',
  'investmentTheses',
  'investmentThesisRevisions',
  'investmentRiskPolicies',
  'monitoringRules',
  'savedOpportunities',
  'notifications',
  'merchantRules',
  'transactionImports',
  'shortcutIntegrations',
] as const;

export const ACCOUNT_TABLES = [...ACCOUNT_LEDGER_TABLES, 'settings', 'profile', 'frequents'] as const;
export const ACCOUNT_INTELLIGENCE_TABLES: readonly string[] = ['monitoringRules', 'savedOpportunities', 'investmentStrategies', 'investmentTheses', 'investmentThesisRevisions', 'investmentRiskPolicies'];
export const ACCOUNT_LEGACY_INTELLIGENCE_CAPABILITY = 'investment-intelligence-v1';
export const ACCOUNT_IDENTITY_CAPABILITY = 'investment-intelligence-v2';
export const ACCOUNT_PORTFOLIO_CAPABILITY = 'investment-intelligence-v3';
export const ACCOUNT_THESIS_CAPABILITY = 'investment-intelligence-v4';
export const ACCOUNT_SCOUT_CAPABILITY = 'investment-intelligence-v5';
export const ACCOUNT_INTELLIGENCE_CAPABILITY = 'investment-intelligence-v6';
export type AccountTable = (typeof ACCOUNT_TABLES)[number];

/** Single-row tables use a fixed id. */
export const SINGLE_ROW_ID: Partial<Record<AccountTable, string>> = { settings: 'settings', profile: 'profile', frequents: 'frequents' };

/** A row as it travels: JSON-safe (bigint as {"$bigint": "…"}). */
export interface AccountRow {
  readonly table: AccountTable;
  readonly id: string;
  readonly updatedAt: string;
  readonly deleted: boolean;
  readonly row: unknown;
}

export interface ProfileRow {
  readonly id: 'profile';
  readonly baseCurrency: string;
  readonly updatedAt: string;
}

export interface FrequentsRow {
  readonly id: 'frequents';
  readonly custom: readonly unknown[];
  readonly hidden: readonly string[];
  readonly updatedAt: string;
}

const iso = z.string().min(10).max(40);
const profileSchema = z.object({ id: z.literal('profile'), baseCurrency: z.string().refine(isSupportedCurrency), updatedAt: iso });
const frequentsSchema = z.object({
  id: z.literal('frequents'),
  custom: z
    .array(
      z.object({
        id: z.string().min(1).max(64),
        type: z.enum(['EXPENSE', 'INCOME']),
        name: z.string().max(80),
        amount: z.string().max(24),
        accountId: z.string().min(1).max(64),
        categoryId: z.string().max(64).nullable(),
      }),
    )
    .max(200),
  hidden: z.array(z.string().max(200)).max(500),
  updatedAt: iso,
});

// ------------------------------------------------------------- JSON with bigint

export function encodeRowJson(value: unknown): string {
  return JSON.stringify(value, (_k, v) => (typeof v === 'bigint' ? { $bigint: v.toString() } : v));
}

export function decodeRowJson(json: string): unknown {
  return JSON.parse(json, (_k, v: unknown) => {
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      const keys = Object.keys(v);
      if (keys.length === 1 && keys[0] === '$bigint') {
        const s = (v as { $bigint: unknown }).$bigint;
        if (typeof s !== 'string' || !/^-?\d{1,40}$/.test(s)) throw new Error('bigint');
        return BigInt(s);
      }
    }
    return v;
  });
}

/**
 * Rows saved by an older version lack the fields added later (their backup schema fills them with defaults, the wire
 * rows do not). The local store has those columns as NOT NULL, so a missing one made the whole download fail
 * («NOT NULL constraint failed: accounts.lend_periods_charged»). Fill them in as the schema would.
 */
const WIRE_DEFAULTS: Partial<Record<AccountTable, Record<string, unknown>>> = {
  accounts: { purpose: null, targetMinor: null, dueOn: null, installmentMinor: null, interestRateBps: null, interestVat: false, interestVatBps: null, yieldTiers: null, yieldRatesOn: null, goalAccountIds: [], lendRateBps: null, lendPeriod: null, lendStartOn: null, lendPeriodsCharged: 0, lendInterestMinor: 0n },
  settings: { budgetPlan: DEFAULT_BUDGET_PLAN, quickAccounts: { expenseAccountId: null, incomeAccountId: null }, contingencyPlans: [], watchlist: [] },
  recurringRules: { autoPost: false, autoPostSince: null, installmentMonths: null, installmentTotalMinor: null },
  budgets: { startsOn: null, closedOn: null, recurring: null },
  shortcutIntegrations: { cardAccounts: [], autoRegister: false },
};
/** Fields that are NOT NULL in the local store: an explicit null from the wire also gets the default. */
const NEVER_NULL = new Set(['budgetPlan', 'interestVat', 'goalAccountIds', 'lendPeriodsCharged', 'lendInterestMinor', 'quickAccounts', 'contingencyPlans', 'watchlist', 'autoPost', 'cardAccounts', 'autoRegister']);

export function withWireDefaults(table: string, decoded: unknown): unknown {
  const defaults = WIRE_DEFAULTS[table as AccountTable];
  if (!defaults || !decoded || typeof decoded !== 'object') return decoded;
  const out: Record<string, unknown> = { ...(decoded as Record<string, unknown>) };
  for (const [key, value] of Object.entries(defaults)) {
    if (value === undefined) continue;
    if (out[key] === undefined || (out[key] === null && NEVER_NULL.has(key))) out[key] = Array.isArray(value) ? [...value] : value && typeof value === 'object' ? { ...value } : value;
  }
  return out;
}

/** JSON-safe copy of a domain row (bigint → {"$bigint": "…"}). */
export function toWire(row: unknown): unknown {
  return JSON.parse(encodeRowJson(row));
}

/** Domain row from its JSON-safe form. */
export function fromWire(row: unknown): unknown {
  return decodeRowJson(JSON.stringify(row));
}

// ------------------------------------------------------------- validation

/**
 * Checks one incoming row (server side, before storing it): known table, the
 * table's schema, the id and date it claims. Returns an error message or null.
 */
export function checkAccountRow(r: { table: string; id: string; updatedAt: string; deleted: boolean; row: unknown }): string | null {
  if (!(ACCOUNT_TABLES as readonly string[]).includes(r.table)) return 'tabla desconocida';
  const table = r.table as AccountTable;
  let decoded: unknown;
  try {
    decoded = fromWire(r.row);
  } catch {
    return 'fila inválida';
  }
  const schema = table === 'profile' ? profileSchema : table === 'frequents' ? frequentsSchema : BACKUP_ROW_SCHEMAS[table];
  const parsed = (schema as z.ZodType).safeParse(decoded);
  if (!parsed.success) return `fila inválida (${parsed.error.issues[0]?.path.join('.') ?? ''})`;
  const value = parsed.data as { id?: string; updatedAt?: string; deletedAt?: string | null };
  const id = SINGLE_ROW_ID[table] ?? value.id;
  if (id !== r.id) return 'el id no coincide';
  if (value.updatedAt !== r.updatedAt) return 'la fecha no coincide';
  if ((value.deletedAt ?? null) !== null !== r.deleted) return 'el borrado no coincide';
  return null;
}

// ------------------------------------------------------------- backups ↔ rows

type LedgerRow = { id: string; updatedAt: string; deletedAt: string | null };

/**
 * Rows of a backup changed after `since` (all when null), plus the profile.
 * The backup is the device's complete personal data (BackupService.createBackup).
 */
export function rowsFromBackup(backup: Backup, since: string | null, extra: { frequents?: FrequentsRow | null; profileUpdatedAt?: string } = {}): AccountRow[] {
  const out: AccountRow[] = [];
  const newer = (at: string) => since === null || at > since;
  for (const table of ACCOUNT_LEDGER_TABLES) {
    for (const row of (backup.data[table] ?? []) as unknown as LedgerRow[]) {
      if (!newer(row.updatedAt)) continue;
      out.push({ table, id: row.id, updatedAt: row.updatedAt, deleted: row.deletedAt !== null, row: toWire(row) });
    }
  }
  const settings = backup.data.settings;
  if (settings && newer(settings.updatedAt)) out.push({ table: 'settings', id: 'settings', updatedAt: settings.updatedAt, deleted: false, row: toWire(settings) });
  const profileAt = extra.profileUpdatedAt ?? backup.exportedAt;
  if (newer(profileAt)) {
    const profile: ProfileRow = { id: 'profile', baseCurrency: backup.baseCurrency, updatedAt: profileAt };
    out.push({ table: 'profile', id: 'profile', updatedAt: profileAt, deleted: false, row: profile });
  }
  if (extra.frequents && newer(extra.frequents.updatedAt)) {
    out.push({ table: 'frequents', id: 'frequents', updatedAt: extra.frequents.updatedAt, deleted: false, row: extra.frequents });
  }
  return out;
}

/**
 * A backup made of rows from the server, to merge them into a device with
 * BackupService.restoreBackup (per-row «latest change wins», ids kept, so
 * nothing is duplicated). Profile and frequents are returned apart.
 */
export function backupFromRows(
  rows: readonly AccountRow[],
  base: { baseCurrency: string; workspaceId: string; workspaceName: string; displayName: string; exportedAt: string },
): { backup: Backup; profile: ProfileRow | null; frequents: FrequentsRow | null } {
  const data: Record<string, unknown[]> = Object.fromEntries(ACCOUNT_LEDGER_TABLES.map((t) => [t, [] as unknown[]]));
  let settings: BackupData['settings'] = null;
  let profile: ProfileRow | null = null;
  let frequents: FrequentsRow | null = null;
  for (const r of rows) {
    if (r.table === 'settings') settings = withWireDefaults('settings', fromWire(r.row)) as BackupData['settings'];
    else if (r.table === 'profile') profile = r.row as ProfileRow;
    else if (r.table === 'frequents') frequents = r.row as FrequentsRow;
    else data[r.table]!.push(withWireDefaults(r.table, fromWire(r.row)));
  }
  const backup: Backup = {
    format: BACKUP_FORMAT,
    formatVersion: BACKUP_FORMAT_VERSION,
    schemaVersion: 1,
    exportedAt: base.exportedAt,
    app: 'siena-account-sync',
    source: { workspaceId: base.workspaceId, workspaceName: base.workspaceName, displayName: base.displayName },
    baseCurrency: profile?.baseCurrency ?? base.baseCurrency,
    data: { ...(data as unknown as Omit<BackupData, 'settings'>), settings },
  };
  return { backup, profile, frequents };
}
