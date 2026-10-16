import type { LocalDate, ParseResult, ParsedTransaction, WorkspaceSnapshot } from '@siena/domain';
import {
  calculateNetWorth,
  calculatePeriodSummary,
  formatMinor,
  monthRange,
  parseResultSchema,
  parsedTransactionSchema,
  pendingOccurrences,
  summarizeGoals,
  summarizeLoans,
  summarizeReceivables,
  addMonths,
  currentPrice,
  endOfMonth,
  formatFixed8,
  valuePosition,
} from '@siena/domain';
import { kv as Storage } from '../data/kv';
import { useEffect, useState } from 'react';
import { aiCall, authCall, isPaired, remoteMe } from './shortcuts-relay';

/**
 * Siena AI. «IA en la nube» is on by default for an account (its choice, the
 * same on all its devices; Configuración) and off for Siena used only on this
 * phone. The phone sends only what each feature needs to the user's own Siena
 * server, which calls Claude. Results are validated here
 * again and always confirmed by the user before anything is saved.
 */

/** This device's own choice: '1' on, '0' off (kept, even if the account has it on), none: the default. */
const KEY = 'siena.ai.cloud';
/** The account's choice, as the server last said ('1' / '0'); absent without an account. */
const ACCOUNT_KEY = 'siena.ai.cloud.account';

const read = (key: string): string | null => {
  try {
    return Storage.getItemSync(key);
  } catch {
    return null;
  }
};

/**
 * «IA en la nube». Signed in with an account: on unless the account turned it
 * off (on any device) or this device was switched off before. Without an
 * account (Siena only on this phone): off until switched on.
 */
export function aiCloudEnabled(): boolean {
  const account = read(ACCOUNT_KEY);
  if (account !== null) return account === '1' && read(KEY) !== '0';
  return read(KEY) === '1';
}

/** Switched from Configuración or Servidor Siena: with an account, for all its devices. */
export async function setAiCloud(on: boolean): Promise<void> {
  Storage.setItemSync(KEY, on ? '1' : '0');
  if (read(ACCOUNT_KEY) === null) return;
  Storage.setItemSync(ACCOUNT_KEY, on ? '1' : '0');
  await authCall('/account', { method: 'PATCH', body: { aiCloud: on } });
}

let accountChecked: Promise<void> | null = null;

/** The account's choice from the server, once per app start (offline: what it said last time). */
export function refreshAiCloud(force = false): Promise<void> {
  if (accountChecked && !force) return accountChecked;
  accountChecked = (async () => {
    try {
      const me = await remoteMe();
      if (me?.user && typeof me.user.aiCloud === 'boolean') Storage.setItemSync(ACCOUNT_KEY, me.user.aiCloud ? '1' : '0');
      // A server without accounts (or the owner from before them): this device decides.
      else if (me && !me.user) Storage.removeItemSync(ACCOUNT_KEY);
    } catch {
      // Offline or an older server: keep what we knew.
    }
  })();
  return accountChecked;
}

/** Paired and switched on (checked on mount). */
export function useAiAvailable(): boolean | null {
  const [available, setAvailable] = useState<boolean | null>(null);
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const paired = await isPaired();
      if (paired) await refreshAiCloud();
      if (!cancelled) setAvailable(paired && aiCloudEnabled());
    })();
    return () => {
      cancelled = true;
    };
  }, []);
  return available;
}

type Categories = readonly { id: string; name: string; kind: 'EXPENSE' | 'INCOME' }[];

export async function aiParse(text: string, input: { today: LocalDate; baseCurrency: string; categories: Categories; assets: readonly { symbol: string; name: string }[] }): Promise<ParseResult> {
  const raw = await aiCall<unknown>('/parse', {
    text: text.slice(0, 1000),
    today: input.today,
    baseCurrency: input.baseCurrency,
    categories: input.categories.map((c) => ({ id: c.id, name: c.name, kind: c.kind })),
    assets: input.assets.map((a) => ({ symbol: a.symbol, name: a.name })),
  });
  return parseResultSchema.parse(raw);
}

export interface ReceiptScan {
  readonly entry: ParsedTransaction | null;
  readonly items: readonly { name: string; amount: string }[];
}

export async function aiReceipt(imageBase64: string, mediaType: 'image/jpeg' | 'image/png' | 'image/webp', input: { today: LocalDate; baseCurrency: string; categories: Categories }): Promise<ReceiptScan> {
  const raw = await aiCall<{ entry: unknown; items: { name: string; amount: string }[] }>('/receipt', { imageBase64, mediaType, ...input, categories: input.categories.map((c) => ({ id: c.id, name: c.name, kind: c.kind })) });
  const entry = raw.entry ? parsedTransactionSchema.safeParse(raw.entry) : null;
  return { entry: entry?.success ? entry.data : null, items: Array.isArray(raw.items) ? raw.items.slice(0, 40) : [] };
}

export interface ChatMessage {
  readonly role: 'user' | 'assistant';
  readonly content: string;
}

export async function aiAsk(question: string, context: Record<string, unknown>, history: readonly ChatMessage[]): Promise<string> {
  const r = await aiCall<{ answer: string }>('/ask', { question, context, history: history.slice(-8) });
  return String(r.answer ?? '');
}

/** Open positions with their value and weight inside their currency (the assistant needs them to talk about the portfolio). */
function portfolioContext(s: WorkspaceSnapshot): Record<string, unknown>[] {
  const rows = [...s.positions.values()]
    .filter((p) => p.quantity !== 0n)
    .map((position) => {
      const asset = s.assets.find((a) => a.id === position.assetId);
      const value = valuePosition(position, currentPrice(position, s.snapshots));
      return { position, asset, value };
    });
  const totals = new Map<string, bigint>();
  for (const r of rows) totals.set(r.position.currency, (totals.get(r.position.currency) ?? 0n) + (r.value.marketValueMinor ?? 0n));
  return rows
    .sort((a, b) => Number((b.value.marketValueMinor ?? 0n) - (a.value.marketValueMinor ?? 0n)))
    .slice(0, 40)
    .map(({ position, asset, value }) => {
      const total = totals.get(position.currency) ?? 0n;
      return {
        simbolo: asset?.symbol ?? null,
        nombre: asset?.name ?? null,
        tipo: asset?.assetType ?? null,
        moneda: position.currency,
        cantidad: formatFixed8(position.quantity, 4),
        valorDeMercado: value.marketValueMinor === null ? null : formatMinor(value.marketValueMinor, position.currency),
        costo: formatMinor(position.costBasisMinor, position.currency),
        gananciaNoRealizada: value.unrealizedGainMinor === null ? null : formatMinor(value.unrealizedGainMinor, position.currency),
        gananciaPct: value.unrealizedRatio === null ? null : `${(value.unrealizedRatio * 100).toFixed(1)}%`,
        pesoEnElPortafolio: value.marketValueMinor === null || total === 0n ? null : `${(Number((value.marketValueMinor * 1000n) / total) / 10).toFixed(1)}%`,
      };
    });
}

/**
 * What the assistant sees: totals and summaries computed on the phone —
 * never raw movements, account numbers or notes. Shown to the user on request.
 */
export function buildAssistantContext(s: WorkspaceSnapshot, valuations: Parameters<typeof calculateNetWorth>[0], today: LocalDate): Record<string, unknown> {
  const base = s.fx.baseCurrency;
  const money = (m: bigint | null) => (m === null ? null : formatMinor(m, base));
  const month = calculatePeriodSummary(s.transactions, s.categories, monthRange(today), today);
  const prev = calculatePeriodSummary(s.transactions, s.categories, monthRange(addMonths(today, -1)), today, { compare: false });
  const nw = calculateNetWorth(valuations, base);
  const upcoming = pendingOccurrences(s.rules, s.transactions, today, endOfMonth(today)).slice(0, 10);
  return {
    today,
    moneda: base,
    mesActual: {
      ingresos: money(month.incomeMinor),
      gastos: money(month.expenseMinor),
      gastoDiarioPromedio: money(month.dailyAverageMinor),
      porCategoria: month.byCategory.slice(0, 10).map((c) => ({ categoria: c.label, monto: money(c.amountMinor), movimientos: c.count })),
      comerciosPrincipales: month.byMerchant.slice(0, 8).map((m) => ({ comercio: m.label, monto: money(m.amountMinor), veces: m.count })),
    },
    mesAnterior: {
      ingresos: money(prev.incomeMinor),
      gastos: money(prev.expenseMinor),
      porCategoria: prev.byCategory.slice(0, 10).map((c) => ({ categoria: c.label, monto: money(c.amountMinor) })),
    },
    patrimonio: {
      neto: money(nw.netWorthMinor),
      liquidez: money(nw.groups.LIQUIDITY),
      ahorro: money(nw.groups.SAVINGS),
      inversiones: money(nw.groups.INVESTMENTS),
      meDeben: money(nw.groups.RECEIVABLES),
      deudas: money(nw.groups.DEBT),
    },
    portafolio: portfolioContext(s),
    presupuestos: s.budgets
      .filter((b) => b.deletedAt === null && b.closedOn === null)
      .slice(0, 10)
      .map((b) => ({ nombre: b.name, monto: money(b.amountMinor) })),
    pagosPendientesDelMes: upcoming.map((o) => ({ nombre: o.rule.name, fecha: o.date, monto: formatMinor(o.rule.amountMinor, o.rule.currency), moneda: o.rule.currency })),
    metas: summarizeGoals(s.accounts, s.transactions, today).map((g) => ({ nombre: g.account.name, ahorrado: formatMinor(g.savedMinor, g.account.currency), objetivo: g.targetMinor === null ? null : formatMinor(g.targetMinor, g.account.currency), fecha: g.dueOn })),
    meDeben: summarizeReceivables(s.accounts, s.transactions, s.fx, today)
      .filter((r) => !r.settled)
      .map((r) => ({ persona: r.account.name, monto: formatMinor(r.owedMinor, r.account.currency), vencido: r.overdue })),
    debo: summarizeLoans(s.accounts, s.transactions, s.fx, today)
      .filter((l) => !l.paidOff)
      .map((l) => ({ deuda: l.account.name, monto: formatMinor(l.owedMinor, l.account.currency), pagoMensual: l.installmentMinor === null ? null : formatMinor(l.installmentMinor, l.account.currency) })),
  };
}

/**
 * A bank statement PDF read by Siena's AI: its movements, signed from the
 * account's side (negative: money out). Nothing is saved: the person reviews
 * them like any imported statement.
 */
export async function aiStatement(pdfBase64: string, input: { today: LocalDate; accountKind: 'CREDIT_CARD' | 'BANK'; currency: string }): Promise<{ isStatement: boolean; rows: { date: string; description: string; amount: string }[] }> {
  const raw = await aiCall<{ isStatement?: unknown; rows?: unknown }>('/statement', { pdfBase64, ...input });
  const rows = Array.isArray(raw.rows) ? raw.rows : [];
  return {
    isStatement: raw.isStatement === true,
    rows: rows
      .filter((r): r is { date: string; description: string; amount: string } => !!r && typeof r === 'object' && typeof r.date === 'string' && typeof r.description === 'string' && typeof r.amount === 'string')
      .slice(0, 2000),
  };
}
