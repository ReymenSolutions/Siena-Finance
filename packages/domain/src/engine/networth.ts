import type { Account } from '../ledger/model';
import type { AccountId } from '../shared/ids';
import type { FxTable } from './fx';
import { toBase } from './fx';

/** Value of one account in its own currency: cash plus (for brokerage) holdings at market. */
export interface AccountValuation {
  readonly account: Account;
  readonly cashMinor: bigint;
  /** Market value of holdings; null if some holding has no known price. */
  readonly holdingsMinor: bigint;
  readonly unpricedHoldings: number;
  readonly totalMinor: bigint;
  /** Total in base currency, or null when no exchange rate is known. */
  readonly baseTotalMinor: bigint | null;
}

export type NetWorthGroup = 'LIQUIDITY' | 'SAVINGS' | 'INVESTMENTS' | 'RECEIVABLES' | 'OTHER' | 'DEBT';

export const NET_WORTH_GROUP_LABELS: Readonly<Record<NetWorthGroup, string>> = {
  LIQUIDITY: 'Liquidez',
  SAVINGS: 'Ahorro',
  INVESTMENTS: 'Inversiones',
  RECEIVABLES: 'Me deben',
  OTHER: 'Otros activos',
  DEBT: 'Deudas',
};

export interface NetWorth {
  readonly baseCurrency: string;
  readonly netWorthMinor: bigint;
  readonly assetsMinor: bigint;
  /** Positive number: how much is owed. */
  readonly liabilitiesMinor: bigint;
  readonly groups: Readonly<Record<NetWorthGroup, bigint>>;
  readonly accounts: readonly (AccountValuation & { readonly group: NetWorthGroup })[];
  /** Accounts left out because their currency has no exchange rate (never guessed). */
  readonly unconverted: readonly AccountValuation[];
}

export function valueAccount(
  account: Account,
  cashMinor: bigint,
  holdingsMinor: bigint,
  unpricedHoldings: number,
  fx: FxTable,
): AccountValuation {
  const total = cashMinor + holdingsMinor;
  return { account, cashMinor, holdingsMinor, unpricedHoldings, totalMinor: total, baseTotalMinor: toBase(fx, total, account.currency) };
}

export function groupFor(valuation: AccountValuation): NetWorthGroup {
  const { account } = valuation;
  if (valuation.totalMinor < 0n || account.type === 'CREDIT_CARD' || account.purpose === 'LOAN') return 'DEBT';
  if (account.purpose === 'RECEIVABLE') return 'RECEIVABLES';
  if (account.purpose === 'GOAL') return 'SAVINGS';
  if (account.type === 'BROKERAGE' || account.type === 'INVESTMENT') return 'INVESTMENTS';
  if (account.includeInLiquidity) return 'LIQUIDITY';
  if (account.type === 'SAVINGS' || account.type === 'HIGH_YIELD') return 'SAVINGS';
  return 'OTHER';
}

/** Patrimonio neto = activos − pasivos (spec §9), all in base currency. */
export function calculateNetWorth(valuations: readonly AccountValuation[], baseCurrency: string): NetWorth {
  const groups: Record<NetWorthGroup, bigint> = { LIQUIDITY: 0n, SAVINGS: 0n, INVESTMENTS: 0n, RECEIVABLES: 0n, OTHER: 0n, DEBT: 0n };
  let assets = 0n;
  let liabilities = 0n;
  const accounts: (AccountValuation & { group: NetWorthGroup })[] = [];
  const unconverted: AccountValuation[] = [];
  for (const v of valuations) {
    if (v.account.deletedAt !== null || v.account.archivedAt !== null) continue;
    if (v.baseTotalMinor === null) {
      unconverted.push(v);
      continue;
    }
    const group = groupFor(v);
    accounts.push({ ...v, group });
    groups[group] += v.baseTotalMinor;
    if (v.baseTotalMinor < 0n) liabilities += -v.baseTotalMinor;
    else assets += v.baseTotalMinor;
  }
  return { baseCurrency, netWorthMinor: assets - liabilities, assetsMinor: assets, liabilitiesMinor: liabilities, groups, accounts, unconverted };
}

/** Money that is really liquid for day-to-day use (spec §8 "Liquidez"). */
export function calculateLiquidCash(valuations: readonly AccountValuation[]): { liquidMinor: bigint; accountIds: AccountId[] } {
  let liquid = 0n;
  const accountIds: AccountId[] = [];
  for (const v of valuations) {
    const a = v.account;
    if (a.deletedAt !== null || a.archivedAt !== null || !a.includeInLiquidity || v.baseTotalMinor === null) continue;
    liquid += v.baseTotalMinor;
    accountIds.push(a.id);
  }
  return { liquidMinor: liquid, accountIds };
}
