import type { Account, CreditCardStatement, RecurringRule, Transaction } from '@siena/domain';
import { cardInstallmentRules, installmentStatus } from '@siena/domain';
import { View } from 'react-native';
import { Amount } from '../ui/money';
import { Banner, Card, Divider, Row, Text } from '../ui/primitives';
import { formatDayMonth, formatRelative, formatShortDate } from '../data/format';
import { today } from './lookups';

/**
 * Where a credit card stands in its cycle: the balance at the last cut-off,
 * the «pago para no generar intereses» with its deadline, and what already
 * goes to the next statement.
 */
export function CardStatementCard({ statement: s }: { statement: CreditCardStatement }) {
  const day = today();
  const c = s.account.currency;
  const deadline = `${formatShortDate(s.dueOn)}${s.dueEstimated ? ' (aprox.)' : ''}`;
  return (
    <Card>
      <Text variant="label" tone="muted">Pago para no generar intereses</Text>
      <Amount minor={s.payToAvoidInterestMinor} currency={c} variant="display" tone={s.status === 'OVERDUE' ? 'negative' : 'default'} />
      {s.status === 'NONE' ? (
        <Text variant="caption" tone="muted">
          {s.statementBalanceMinor > 0n ? `Tu corte del ${formatShortDate(s.statementOn)} son compras a meses: este mes no hay pago pendiente.` : `No tenías saldo al corte del ${formatShortDate(s.statementOn)}: no hay nada que pagar.`}
        </Text>
      ) : s.status === 'PAID' ? (
        <Banner tone="accent">Ya cubriste tu corte del {formatShortDate(s.statementOn)}. No generas intereses.</Banner>
      ) : s.status === 'OVERDUE' ? (
        <Banner tone="negative">Venció el {deadline}. Paga lo antes posible para limitar los intereses.</Banner>
      ) : (
        <Text variant="caption" tone={s.status === 'DUE_SOON' ? 'warning' : 'muted'}>
          Paga a más tardar el {deadline}, {formatRelative(s.dueOn, day)}.
        </Text>
      )}
      <Divider />
      <Row style={{ justifyContent: 'space-between' }}>
        <Text variant="caption" tone="muted">Saldo al corte ({formatDayMonth(s.statementOn)})</Text>
        <Amount minor={s.statementBalanceMinor} currency={c} variant="caption" tone="muted" />
      </Row>
      {s.deferredMinor > 0n ? (
        <Row style={{ justifyContent: 'space-between' }}>
          <Text variant="caption" tone="muted">De compras a meses (pagos futuros)</Text>
          <Amount minor={-s.deferredMinor} currency={c} variant="caption" tone="muted" />
        </Row>
      ) : null}
      {s.paidSinceMinor > 0n ? (
        <Row style={{ justifyContent: 'space-between' }}>
          <Text variant="caption" tone="muted">Pagado desde el corte</Text>
          <Amount minor={s.paidSinceMinor} currency={c} variant="caption" tone="muted" />
        </Row>
      ) : null}
      <Row style={{ justifyContent: 'space-between' }}>
        <Text variant="caption" tone="muted">Compras para el siguiente corte ({formatDayMonth(s.nextStatementOn)})</Text>
        <Amount minor={s.newChargesMinor} currency={c} variant="caption" tone="muted" />
      </Row>
    </Card>
  );
}

/** The purchases a meses of a card: the monthly payment, how many are paid and when the next one is. */
export function CardInstallmentsCard({ card, rules, transactions }: { card: Account; rules: readonly RecurringRule[]; transactions: readonly Transaction[] }) {
  const day = today();
  const plans = cardInstallmentRules(card, rules)
    .map((rule) => ({ rule, progress: installmentStatus(rule, day, transactions) }))
    .filter((p) => p.progress.remaining > 0);
  if (plans.length === 0) return null;
  return (
    <Card>
      <Text variant="label" tone="muted">Compras a meses</Text>
      {plans.map(({ rule, progress }) => (
        <Row key={rule.id} style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
          <View style={{ flex: 1 }}>
            <Text numberOfLines={1}>{rule.name.replace(/ · \d+ meses$/, '')}</Text>
            <Text variant="caption" tone="muted">
              {progress.paid} de {progress.total} pagos registrados
              {progress.nextOn ? ` · el siguiente, ${formatShortDate(progress.nextOn)}` : ''}
            </Text>
            {progress.overdue > 0 ? (
              <Text variant="caption" tone="warning">
                {progress.overdue === 1 ? '1 mensualidad venció' : `${progress.overdue} mensualidades vencieron`} sin registrar pago{progress.nextDueOn ? ` (desde el ${formatShortDate(progress.nextDueOn)})` : ''}
              </Text>
            ) : null}
          </View>
          <Amount minor={rule.amountMinor} currency={rule.currency} variant="label" />
        </Row>
      ))}
      <Text variant="caption" tone="faint">Se programan en Recurrentes; ahí puedes cancelar o ajustar una.</Text>
    </Card>
  );
}
