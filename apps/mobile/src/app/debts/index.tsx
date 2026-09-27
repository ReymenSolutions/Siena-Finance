import type { LoanSummary, ReceivableSummary } from '@siena/domain';
import { summarizeLoans, summarizeReceivables } from '@siena/domain';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { formatDay } from '../../data/format';
import { useData, useReady } from '../../data/session';
import { today } from '../../features/lookups';
import { initials } from '../../features/obligations';
import { Amount } from '../../ui/money';
import { Button, Card, Divider, EmptyState, ListItem, Loading, ProgressBar, Screen, Segmented, SectionTitle, Text } from '../../ui/primitives';
import { space, usePalette } from '../../ui/theme';

type Tab = 'owed' | 'owe';

/** «Deudas» with two tabs: «Me deben» (people who owe you) and «Debo» (what you owe). */
export default function Debts() {
  const session = useReady();
  const day = today();
  const params = useLocalSearchParams<{ tab?: string }>();
  const [tab, setTab] = useState<Tab>(params.tab === 'owe' ? 'owe' : 'owed');
  const { data } = useData(async (s) => {
    const snap = await s.services.finance.snapshot(s.ctx);
    return {
      receivables: summarizeReceivables(snap.accounts, snap.transactions, snap.fx, day),
      loans: summarizeLoans(snap.accounts, snap.transactions, snap.fx, day),
    };
  }, [day]);
  const base = session.workspace.baseCurrency;

  return (
    <Screen back title="Deudas">
      <Segmented<Tab>
        options={[
          { value: 'owed', label: 'Me deben' },
          { value: 'owe', label: 'Debo' },
        ]}
        value={tab}
        onChange={setTab}
      />
      {!data ? <Loading /> : tab === 'owed' ? <Owed items={data.receivables} base={base} day={day} /> : <Owe items={data.loans} base={base} day={day} />}
    </Screen>
  );
}

function Avatar({ name }: { name: string }) {
  const p = usePalette();
  return (
    <View style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: p.accentSoft, alignItems: 'center', justifyContent: 'center' }}>
      <Text variant="label" tone="accent">{initials(name)}</Text>
    </View>
  );
}

function Owed({ items, base, day }: { items: readonly ReceivableSummary[]; base: string; day: string }) {
  const open = items.filter((r) => !r.settled);
  const settled = items.filter((r) => r.settled);
  const total = open.reduce((s, r) => s + (r.baseOwedMinor ?? 0n), 0n);
  const overdue = open.filter((r) => r.overdue).length;
  return (
    <>
      <Card>
        <Text variant="label" tone="muted">Te deben en total</Text>
        <Amount minor={total} currency={base} variant="title" tone="positive" />
        <Text variant="caption" tone="muted">
          {open.length === 0 ? 'Nadie te debe dinero.' : `${open.length} ${open.length === 1 ? 'persona' : 'personas'}${overdue ? ` · ${overdue} con fecha vencida` : ''}`}
        </Text>
      </Card>
      <Button icon="plus" label="Registrar a alguien que me debe" onPress={() => router.push({ pathname: '/debts/new', params: { kind: 'RECEIVABLE' } } as never)} />
      {items.length === 0 ? (
        <EmptyState title="Sin deudores" message="Cuando prestes dinero o alguien te deba (una cena, un boleto…), regístralo aquí. Siena lleva cuánto te han pagado y cuánto falta." />
      ) : null}
      {open.length > 0 ? (
        <Card>
          {open.map((r, i) => (
            <View key={r.account.id}>
              {i > 0 ? <Divider /> : null}
              <ListItem
                leading={<Avatar name={r.account.name} />}
                title={r.account.name}
                subtitle={r.overdue ? `Vencido · prometió pagar ${formatDay(r.dueOn!, day)}` : r.dueOn ? `Prometió pagar ${formatDay(r.dueOn, day)}` : r.lastOn ? `Último movimiento ${formatDay(r.lastOn, day)}` : null}
                onPress={() => router.push(`/debts/${r.account.id}`)}
                right={<Amount minor={r.owedMinor} currency={r.account.currency} tone={r.overdue ? 'warning' : 'positive'} />}
              />
            </View>
          ))}
        </Card>
      ) : null}
      {settled.length > 0 ? (
        <>
          <SectionTitle title="Saldados" />
          <Card>
            {settled.map((r, i) => (
              <View key={r.account.id}>
                {i > 0 ? <Divider /> : null}
                <ListItem leading={<Avatar name={r.account.name} />} title={r.account.name} subtitle="Ya no te debe" onPress={() => router.push(`/debts/${r.account.id}`)} right={<Text tone="muted">$0</Text>} />
              </View>
            ))}
          </Card>
        </>
      ) : null}
    </>
  );
}

function Owe({ items, base, day }: { items: readonly LoanSummary[]; base: string; day: string }) {
  const open = items.filter((l) => !l.paidOff);
  const done = items.filter((l) => l.paidOff);
  const total = open.reduce((s, l) => s + (l.baseOwedMinor ?? 0n), 0n);
  const monthly = open.reduce((s, l) => s + (l.account.currency === base ? l.installmentMinor ?? 0n : 0n), 0n);
  return (
    <>
      <Card>
        <Text variant="label" tone="muted">Debes en total</Text>
        <Amount minor={total} currency={base} variant="title" />
        {monthly > 0n ? (
          <Text variant="caption" tone="muted">
            Pagos mensuales: <Amount minor={monthly} currency={base} variant="caption" tone="muted" />
          </Text>
        ) : null}
        <Text variant="caption" tone="faint">Tus tarjetas de crédito se ven en Cuentas.</Text>
      </Card>
      <Button icon="plus" label="Agregar deuda o crédito" onPress={() => router.push({ pathname: '/debts/new', params: { kind: 'LOAN' } } as never)} />
      {items.length === 0 ? <EmptyState title="Sin deudas registradas" message="Préstamos, créditos de auto o casa, meses sin intereses o dinero que te prestó alguien." /> : null}
      {open.map((l) => (
        <Card key={l.account.id} onPress={() => router.push(`/debts/${l.account.id}`)} accessibilityLabel={`${l.account.name}. Ver detalle`}>
          <Text variant="heading">{l.account.name}</Text>
          {l.account.institution ? <Text variant="caption" tone="muted">{l.account.institution}</Text> : null}
          <Amount minor={l.owedMinor} currency={l.account.currency} variant="title" />
          {l.progress !== null ? <ProgressBar value={l.progress} /> : null}
          <Text variant="caption" tone="muted">
            {[
              l.progress !== null ? `${Math.round(l.progress * 100)}% pagado` : null,
              l.nextPaymentOn ? `próximo pago ${formatDay(l.nextPaymentOn, day)}` : null,
              l.paymentsLeft !== null ? `${l.paymentsLeft} ${l.paymentsLeft === 1 ? 'pago' : 'pagos'} restantes` : null,
            ]
              .filter(Boolean)
              .join(' · ')}
          </Text>
        </Card>
      ))}
      {done.length > 0 ? (
        <>
          <SectionTitle title="Liquidadas" />
          <Card>
            {done.map((l, i) => (
              <View key={l.account.id} style={{ gap: space.xs }}>
                {i > 0 ? <Divider /> : null}
                <ListItem title={l.account.name} subtitle="Pagada por completo" onPress={() => router.push(`/debts/${l.account.id}`)} />
              </View>
            ))}
          </Card>
        </>
      ) : null}
    </>
  );
}
