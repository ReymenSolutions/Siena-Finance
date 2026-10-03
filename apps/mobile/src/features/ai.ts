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
  endOfMonth,
} from '@siena/domain';
import { kv as Storage } from '../data/kv';
import { useEffect, useState } from 'react';
import { aiCall, isPaired } from './shortcuts-relay';

/**
 * Siena AI (Alpha 0.2). Off by default: the user turns on «IA en la nube» in
 * Servidor Siena. Then the phone sends only what each feature needs to the
 * user's own Siena server, which calls Claude. Results are validated here
 * again and always confirmed by the user before anything is saved.
 */

const KEY = 'siena.ai.cloud';

export function aiCloudEnabled(): boolean {
  try {
    return Storage.getItemSync(KEY) === '1';
  } catch {
    return false;
  }
}

export function setAiCloud(on: boolean): void {
  Storage.setItemSync(KEY, on ? '1' : '0');
}

/** Paired and switched on (checked on mount). */
export function useAiAvailable(): boolean | null {
  const [available, setAvailable] = useState<boolean | null>(null);
  useEffect(() => {
    let cancelled = false;
    void isPaired().then((paired) => !cancelled && setAvailable(paired && aiCloudEnabled()));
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
    presupuestos: s.budgets
      .filter((b) => b.deletedAt === null)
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
