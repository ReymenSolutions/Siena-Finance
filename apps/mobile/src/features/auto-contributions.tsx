import type { Account, RecurringRule } from '@siena/domain';
import { FREQUENCY_LABELS, formatMinor } from '@siena/domain';
import { router } from 'expo-router';
import { View } from 'react-native';
import { Amount } from '../ui/money';
import { Button, Card, Divider, ListItem, SectionTitle, Text } from '../ui/primitives';

/**
 * «Aportaciones automáticas» of a loan, credit card or goal: recurring transfers
 * into it, e.g. a car loan paid from every quincena by payroll deduction. The
 * ones marked automatic are recorded by themselves when due, so the balance of
 * both accounts updates without doing anything.
 */
export function AutoContributions({
  account,
  rules,
  accounts,
  suggestedAmountMinor,
  startOn,
  kind,
}: {
  account: Account;
  rules: readonly RecurringRule[];
  accounts: readonly Account[];
  suggestedAmountMinor: bigint | null;
  startOn?: string | null;
  kind: 'loan' | 'card' | 'goal';
}) {
  const mine = rules.filter((r) => r.deletedAt === null && r.type === 'TRANSFER' && r.destinationAccountId === account.id);
  const from = (id: string) => accounts.find((a) => a.id === id)?.name ?? 'otra cuenta';
  const noun = kind === 'goal' ? 'Aportación' : 'Pago';
  const hint =
    kind === 'loan'
      ? 'Por ejemplo, un crédito descontado de tu nómina cada quincena. Siena lo registra solo en cada fecha y el saldo de la deuda baja.'
      : kind === 'card'
        ? 'Si tu banco carga el pago de la tarjeta automáticamente (domiciliación), Siena lo registra solo en cada fecha.'
        : 'Aparta dinero cada quincena o cada mes sin tener que acordarte.';
  return (
    <>
      <SectionTitle title={kind === 'goal' ? 'Aportaciones automáticas' : 'Pagos automáticos'} />
      <Card>
        {mine.length === 0 ? <Text variant="caption" tone="muted">{hint}</Text> : null}
        {mine.map((r, i) => (
          <View key={r.id}>
            {i > 0 ? <Divider /> : null}
            <ListItem
              title={r.name}
              subtitle={`${FREQUENCY_LABELS[r.frequency]} · desde ${from(r.accountId)} · ${!r.isActive ? 'pausado' : r.autoPost ? 'se registra solo' : 'te lo recordamos'}`}
              right={<Amount minor={r.amountMinor} currency={r.currency} />}
              onPress={() => router.push(`/recurring/${r.id}`)}
            />
          </View>
        ))}
        <Button
          kind={mine.length === 0 ? 'secondary' : 'ghost'}
          icon="plus"
          label={kind === 'goal' ? 'Agregar aportación automática' : 'Agregar pago automático'}
          onPress={() =>
            router.push({
              pathname: '/recurring/new',
              params: {
                type: 'TRANSFER',
                name: `${noun} ${account.name}`,
                destinationId: account.id,
                frequency: kind === 'card' ? 'MONTHLY' : 'SEMI_MONTHLY',
                auto: '1',
                ...(startOn ? { startOn } : {}),
                ...(suggestedAmountMinor ? { amount: formatMinor(suggestedAmountMinor, account.currency) } : {}),
              },
            } as never)
          }
        />
      </Card>
    </>
  );
}
