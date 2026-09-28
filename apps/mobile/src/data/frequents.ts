import type { FrequentTemplate } from '@siena/domain';
import { kv as Storage } from './kv';
import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';

/**
 * Frecuentes the user curated on this device: ones added by hand (or edited
 * from a detected one) and detected ones they removed. Detected frecuentes
 * are still computed from the ledger (`frequentTemplates`).
 */
export interface CustomFrequent {
  readonly id: string;
  readonly type: 'EXPENSE' | 'INCOME';
  readonly name: string;
  /** Decimal string in the account currency, e.g. "120.50". */
  readonly amount: string;
  readonly accountId: string;
  readonly categoryId: string | null;
}

export interface FrequentPrefs {
  readonly custom: readonly CustomFrequent[];
  /** Keys of detected frecuentes the user removed. */
  readonly hidden: readonly string[];
  /** When they last changed (account sync: the latest change wins). */
  readonly updatedAt?: string;
}

const EMPTY: FrequentPrefs = { custom: [], hidden: [] };
const keyFor = (workspaceId: string) => `siena.frequents.${workspaceId}`;

export function readFrequentPrefs(workspaceId: string): FrequentPrefs {
  try {
    const raw = Storage.getItemSync(keyFor(workspaceId));
    if (!raw) return EMPTY;
    const v = JSON.parse(raw) as Partial<FrequentPrefs>;
    return {
      custom: Array.isArray(v.custom) ? v.custom.filter((c) => c && typeof c.id === 'string' && typeof c.amount === 'string') : [],
      hidden: Array.isArray(v.hidden) ? v.hidden.filter((h) => typeof h === 'string') : [],
      ...(typeof v.updatedAt === 'string' ? { updatedAt: v.updatedAt } : {}),
    };
  } catch {
    return EMPTY;
  }
}

/** Stores them as they are (account sync applies the server's copy with its own date). */
export function writeFrequentPrefs(workspaceId: string, prefs: FrequentPrefs): void {
  Storage.setItemSync(keyFor(workspaceId), JSON.stringify(prefs));
}

export function useFrequentPrefs(workspaceId: string): [FrequentPrefs, (next: FrequentPrefs) => void] {
  const [state, setState] = useState(() => readFrequentPrefs(workspaceId));
  // Coming back from «Editar frecuente» shows the change.
  useFocusEffect(useCallback(() => setState(readFrequentPrefs(workspaceId)), [workspaceId]));
  const save = useCallback(
    (next: FrequentPrefs) => {
      const stamped = { ...next, updatedAt: new Date().toISOString() };
      writeFrequentPrefs(workspaceId, stamped);
      setState(stamped);
    },
    [workspaceId],
  );
  return [state, save];
}

/** One row of the Frecuentes list: a detected template or a custom one. */
export type FrequentItem =
  | { readonly kind: 'auto'; readonly key: string; readonly template: FrequentTemplate }
  | { readonly kind: 'custom'; readonly key: string; readonly custom: CustomFrequent };

export function mergeFrequents(auto: readonly FrequentTemplate[], prefs: FrequentPrefs): FrequentItem[] {
  const hidden = new Set(prefs.hidden);
  return [
    ...prefs.custom.map((c) => ({ kind: 'custom' as const, key: `custom:${c.id}`, custom: c })),
    ...auto.filter((t) => !hidden.has(t.key)).map((t) => ({ kind: 'auto' as const, key: t.key, template: t })),
  ];
}
