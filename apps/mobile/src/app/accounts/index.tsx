import { ACCOUNT_TYPE_LABELS, groupFor, NET_WORTH_GROUP_LABELS, summarizeGoals } from '@siena/domain';
import type { AccountValuation, NetWorthGroup } from '@siena/domain';
import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { kv } from '../../data/kv';
import { useData, useReady } from '../../data/session';
import { today } from '../../features/lookups';
import { routeForAccount } from '../../features/obligations';
import { Amount } from '../../ui/money';
import { Button, Card, Divider, EmptyState, ListItem, LoadFailed, Loading, Row, Screen, SectionTitle, Segmented, Text } from '../../ui/primitives';

const ORDER: NetWorthGroup[] = ['LIQUIDITY', 'SAVINGS', 'INVESTMENTS', 'RECEIVABLES', 'OTHER', 'DEBT'];

/** A person who paid everything back (or a loan paid off) stays in «Deudas → Saldados», not in the account list. */
const isSettled = (v: AccountValuation) => (v.account.purpose === 'RECEIVABLE' || v.account.purpose === 'LOAN') && v.totalMinor === 0n;

const PURPOSE_LABEL = { RECEIVABLE: 'Me debe', LOAN: 'Deuda', GOAL: 'Meta' } as const;

type View_ = 'type' | 'currency';
const VIEW_KEY = 'siena.accounts.view';
const readView = (): View_ => {
  try {
    return kv.getItemSync(VIEW_KEY) === 'currency' ? 'currency' : 'type';
  } catch {
    return 'type';
  }
};

/** Accounts grouped as in net worth (spec §9, §25), or by currency with a subtotal each. */
export default function Accounts() {
  const session = useReady();
  const { data, error: dataError, reload: reloadData } = useData((s) => s.services.finance.overview(s.ctx, today()));
  // A goal's own balance is $0 when its savings live in linked accounts: show what it has saved (no double count: the
  // linked account keeps its own balance in the totals).
  const { data: goals } = useData(async (s) => {
    const snap = await s.services.finance.snapshot(s.ctx);
    return summarizeGoals(snap.accounts, snap.transactions, today());
  });
  const goalOf = (id: string) => goals?.find((g) => g.account.id === id) ?? null;
  const hideNames = session.prefs.privacy === 'full';
  const [view, setView] = useState<View_>(readView);
  const choose = (v: View_) => {
    setView(v);
    try {
      kv.setItemSync(VIEW_KEY, v);
    } catch {
      // A preference only.
    }
  };
  if (!data) return <Screen back title="Cuentas">{dataError ? <LoadFailed onRetry={reloadData} /> : <Loading />}</Screen>;
  const base = data.baseCurrency;
  const all: (AccountValuation & { group: NetWorthGroup })[] = [...data.netWorth.accounts, ...data.netWorth.unconverted.map((v) => ({ ...v, group: groupFor(v) }))].filter((v) => !isSettled(v));
  const currencies = [...new Set(all.map((v) => v.account.currency))].sort((a, b) => (a === base ? -1 : b === base ? 1 : a.localeCompare(b)));
  const multi = currencies.length > 1;
  const byCurrency = multi && view === 'currency';
  const shownOf = (v: AccountValuation) => (v.account.purpose === 'GOAL' ? (goalOf(v.account.id)?.savedMinor ?? v.totalMinor) : v.totalMinor);
  const subtitleOf = (v: AccountValuation) => {
    const base = `${v.account.purpose ? PURPOSE_LABEL[v.account.purpose] : ACCOUNT_TYPE_LABELS[v.account.type]}${v.account.last4 && !hideNames ? ` ·${v.account.last4}` : ''}${v.holdingsMinor !== 0n ? ' · efectivo + posiciones' : ''}`;
    const linked = v.account.purpose === 'GOAL' ? (goalOf(v.account.id)?.linked ?? []) : [];
    return linked.length > 0 && !hideNames ? `${base} · incluye ${linked.map((l) => l.account.name).join(', ')}` : base;
  };
  const rowOf = (v: AccountValuation, i: number) => (
    <View key={v.account.id}>
      {i > 0 ? <Divider /> : null}
      <ListItem
        title={hideNames ? ACCOUNT_TYPE_LABELS[v.account.type] : v.account.name}
        subtitle={subtitleOf(v)}
        onPress={() => router.push(routeForAccount(v.account) as never)}
        right={<Amount minor={shownOf(v)} currency={v.account.currency} />}
      />
    </View>
  );
  return (
    <Screen back title="Cuentas">
      <Card>
        <Text variant="label" tone="muted">Patrimonio neto</Text>
        <Amount minor={data.netWorth.netWorthMinor} currency={base} variant="title" />
        <Row style={{ justifyContent: 'space-between' }}>
          <Text variant="caption" tone="muted">Activos <Amount minor={data.netWorth.assetsMinor} currency={base} variant="caption" tone="muted" /></Text>
          <Text variant="caption" tone="muted">Deudas <Amount minor={-data.netWorth.liabilitiesMinor} currency={base} variant="caption" tone="muted" /></Text>
        </Row>
      </Card>
      {multi ? (
        <Segmented<View_>
          value={view}
          onChange={choose}
          options={[
            { value: 'type', label: 'Por tipo' },
            { value: 'currency', label: 'Por moneda' },
          ]}
        />
      ) : null}
      {data.valuations.length === 0 ? (
        <EmptyState title="Sin cuentas" action={{ label: 'Agregar cuenta', onPress: () => router.push('/accounts/new') }} />
      ) : null}
      {byCurrency
        ? currencies.map((currency) => {
            const inCurrency = all.filter((v) => v.account.currency === currency);
            const total = inCurrency.reduce((sum, v) => sum + v.totalMinor, 0n);
            const converted = inCurrency.every((v) => v.baseTotalMinor !== null) ? inCurrency.reduce((sum, v) => sum + (v.baseTotalMinor ?? 0n), 0n) : null;
            return (
              <View key={currency} style={{ gap: 8 }}>
                <SectionTitle title={`${currency} · ${inCurrency.length} ${inCurrency.length === 1 ? 'cuenta' : 'cuentas'}`} />
                <Card>
                  <Text variant="label" tone="muted">Neto en {currency}</Text>
                  <Amount minor={total} currency={currency} variant="title" />
                  {currency !== base && converted !== null ? <Text variant="caption" tone="muted">≈ <Amount minor={converted} currency={base} variant="caption" tone="muted" /> al tipo de cambio actual</Text> : null}
                </Card>
                {ORDER.map((group) => {
                  const rows = inCurrency.filter((v) => v.group === group);
                  if (rows.length === 0) return null;
                  const sub = rows.reduce((sum, v) => sum + v.totalMinor, 0n);
                  return (
                    <View key={group} style={{ gap: 6 }}>
                      <Row style={{ justifyContent: 'space-between' }}>
                        <Text variant="caption" tone="muted">{NET_WORTH_GROUP_LABELS[group]}</Text>
                        <Amount minor={sub} currency={currency} variant="caption" tone="muted" />
                      </Row>
                      <Card>{rows.map(rowOf)}</Card>
                    </View>
                  );
                })}
              </View>
            );
          })
        : null}
      {byCurrency ? null : ORDER.map((group) => {
        const rows = data.netWorth.accounts.filter((a) => a.group === group && !isSettled(a));
        if (rows.length === 0) return null;
        return (
          <View key={group} style={{ gap: 8 }}>
            <SectionTitle title={NET_WORTH_GROUP_LABELS[group]} />
            <Card>
              {rows.map((v, i) => (
                <View key={v.account.id}>
                  {i > 0 ? <Divider /> : null}
                  <ListItem
                    title={hideNames ? ACCOUNT_TYPE_LABELS[v.account.type] : v.account.name}
                    subtitle={subtitleOf(v)}
                    onPress={() => router.push(routeForAccount(v.account) as never)}
                    right={<Amount minor={shownOf(v)} currency={v.account.currency} />}
                  />
                </View>
              ))}
            </Card>
          </View>
        );
      })}
      {data.netWorth.unconverted.length > 0 ? (
        <>
          <SectionTitle title="Sin tipo de cambio" />
          <Card>
            {data.netWorth.unconverted.map((v) => (
              <ListItem key={v.account.id} title={v.account.name} subtitle="No se suma al patrimonio hasta registrar un tipo de cambio" onPress={() => router.push(`/accounts/${v.account.id}`)} right={<Amount minor={v.totalMinor} currency={v.account.currency} />} />
            ))}
            <Button kind="ghost" label="Agregar tipo de cambio" onPress={() => router.push('/settings')} />
          </Card>
        </>
      ) : null}
      <Button icon="plus" label="Agregar cuenta" onPress={() => router.push('/accounts/new')} />
    </Screen>
  );
}
