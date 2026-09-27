import type { CreditCardStatement } from '@siena/domain';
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
        <Text variant="caption" tone="muted">No tenías saldo al corte del {formatShortDate(s.statementOn)}: no hay nada que pagar.</Text>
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
