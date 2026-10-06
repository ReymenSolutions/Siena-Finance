import type { Account, LendPeriod, LocalDate } from '@siena/domain';
import { formatMinor, LEND_PERIOD_LABELS, parseMoney, projectedLendInterest } from '@siena/domain';
import { formatLongDate } from '../data/format';
import { Field, Input, Segmented, Text } from '../ui/primitives';

export type LendChoice = 'NONE' | LendPeriod;

/** «Cobrar interés» on a loan to a friend: none, every 15 days or every month, as a percentage of what you lent. */
export function LendInterestFields({
  period,
  onPeriod,
  rate,
  onRate,
  currency,
  amount,
  startOn,
  dueOn,
}: {
  period: LendChoice;
  onPeriod: (v: LendChoice) => void;
  rate: string;
  onRate: (v: string) => void;
  currency: string;
  /** What is lent (decimal text), to show what the interest comes to by the promised date. */
  amount: string;
  startOn: LocalDate;
  dueOn: LocalDate | null;
}) {
  const capital = amount ? safeMinor(amount, currency) : 0n;
  const terms = { lendRateBps: rate ? Math.round(Number(rate) * 100) : null, lendPeriod: period === 'NONE' ? null : period, lendStartOn: startOn };
  const projected = period !== 'NONE' && rate && dueOn && capital > 0n ? projectedLendInterest(terms, capital, dueOn) : 0n;
  return (
    <>
      <Field label="¿Cobrarle interés?" hint="Se suma solo a lo que te debe, cada periodo, sobre lo que aún te debe de capital (sin cobrar interés sobre el interés).">
        <Segmented<LendChoice>
          value={period}
          onChange={onPeriod}
          options={[
            { value: 'NONE', label: 'Sin interés' },
            { value: 'BIWEEKLY', label: 'Quincenal' },
            { value: 'MONTHLY', label: 'Mensual' },
          ]}
        />
      </Field>
      {period !== 'NONE' ? (
        <Field label={`Interés ${LEND_PERIOD_LABELS[period]} (%)`} hint={period === 'BIWEEKLY' ? 'Cada 15 días desde la fecha del préstamo. Ej. 2 = 2% cada quincena.' : 'El mismo día de cada mes desde la fecha del préstamo. Ej. 3 = 3% al mes.'}>
          <Input value={rate} onChangeText={(t) => onRate(t.replace(/[^\d.]/g, '').slice(0, 5))} keyboardType="decimal-pad" placeholder={period === 'BIWEEKLY' ? 'Ej. 2' : 'Ej. 3'} accessibilityLabel="Interés por periodo" />
        </Field>
      ) : null}
      {projected > 0n && dueOn ? (
        <Text variant="caption" tone="muted">
          Hasta el {formatLongDate(dueOn)}: ≈ {formatMinor(projected, currency)} de interés, en total ≈ {formatMinor(capital + projected, currency)} si no te paga antes.
        </Text>
      ) : null}
    </>
  );
}

function safeMinor(value: string, currency: string): bigint {
  try {
    return parseMoney(value, currency).amountMinor;
  } catch {
    return 0n;
  }
}

/** The choice a loan is currently on. */
export const lendChoiceOf = (account: Pick<Account, 'lendPeriod' | 'lendRateBps'>): LendChoice => (account.lendPeriod && account.lendRateBps ? account.lendPeriod : 'NONE');
