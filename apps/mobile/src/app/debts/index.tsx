import type { Account, LoanSummary, ReceivableSummary, RecurringRule } from '@siena/domain';
import { summarizeLoans, summarizeReceivables, toBase } from '@siena/domain';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { formatDay } from '../../data/format';
import { useData, useReady } from '../../data/session';
import { today } from '../../features/lookups';
import { initials } from '../../features/obligations';
import { BarList, categoricalColors, DonutChart } from '../../ui/charts';
import { Amount } from '../../ui/money';
import { Button, Card, Divider, EmptyState, ListItem, LoadFailed, Loading, ProgressBar, Screen, SectionTitle, Segmented, Text } from '../../ui/primitives';
import { space, usePalette } from '../../ui/theme';

type Tab = 'owed' | 'owe' | 'summary';

/** A credit card with a balance used: what you owe on it today (payments lower it). */
interface CardDebt {
  readonly account: Account;
  readonly owedMinor: bigint;
  readonly baseOwedMinor: bigint | null;
}

/** A recurring amount as a monthly figure (a quincena counts twice). */
function perMonth(r: RecurringRule): bigint {
  const n = BigInt(Math.max(1, r.interval));
  switch (r.frequency) {
    case 'SEMI_MONTHLY':
      return r.amountMinor * 2n;
    case 'WEEKLY':
      return (r.amountMinor * 52n) / (12n * n);
    case 'DAILY':
      return (r.amountMinor * 365n) / (12n * n);
    case 'YEARLY':
      return r.amountMinor / (12n * n);
    default:
      return r.amountMinor / n;
  }
}

/**
 * What your loans cost a month: from each loan's automatic payment when it has
 * one (so a quincenal payment counts twice), otherwise the payment you entered.
 */
function monthlyPayments(loans: readonly LoanSummary[], rules: readonly RecurringRule[], base: string): bigint {
  return loans.reduce((sum, l) => {
    if (l.account.currency !== base) return sum;
    const auto = rules.filter((r) => r.deletedAt === null && r.isActive && r.type === 'TRANSFER' && r.destinationAccountId === l.account.id && r.currency === base);
    return sum + (auto.length > 0 ? auto.reduce((s, r) => s + perMonth(r), 0n) : l.installmentMinor ?? 0n);
  }, 0n);
}

/** «Deudas»: «Me deben» (people who owe you), «Debo» (what you owe) and «Resumen» (totals and charts). */
export default function Debts() {
  const session = useReady();
  const day = today();
  const params = useLocalSearchParams<{ tab?: string }>();
  const [tab, setTab] = useState<Tab>(params.tab === 'owe' ? 'owe' : params.tab === 'summary' ? 'summary' : 'owed');
  const { data, error: dataError, reload: reloadData } = useData(async (s) => {
    const snap = await s.services.finance.snapshot(s.ctx);
    return {
      receivables: summarizeReceivables(snap.accounts, snap.transactions, snap.fx, day),
      loans: summarizeLoans(snap.accounts, snap.transactions, snap.fx, day),
      rules: snap.rules,
      cards: s.services.finance
        .valuations(snap)
        .filter((v) => v.account.type === 'CREDIT_CARD' && v.account.archivedAt === null && v.totalMinor < 0n)
        .map((v): CardDebt => ({ account: v.account, owedMinor: -v.totalMinor, baseOwedMinor: toBase(snap.fx, -v.totalMinor, v.account.currency) })),
    };
  }, [day]);
  const base = session.workspace.baseCurrency;

  return (
    <Screen back title="Deudas">
      <Segmented<Tab>
        options={[
          { value: 'owed', label: 'Me deben' },
          { value: 'owe', label: 'Debo' },
          { value: 'summary', label: 'Resumen' },
        ]}
        value={tab}
        onChange={setTab}
      />
      {!data ? (
        dataError ? <LoadFailed onRetry={reloadData} /> : <Loading />
      ) : tab === 'owed' ? (
        <Owed items={data.receivables} base={base} day={day} />
      ) : tab === 'owe' ? (
        <Owe items={data.loans} cards={data.cards} rules={data.rules} base={base} day={day} />
      ) : (
        <Summary receivables={data.receivables} loans={data.loans} cards={data.cards} base={base} onTab={setTab} />
      )}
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
      <Button icon="plus" label="Registrar a alguien que me debe" onPress={() => router.push({ pathname: '/debts/new', params: { kind: 'RECEIVABLE' } } as never)} />
    </>
  );
}

function Owe({ items, cards, rules, base, day }: { items: readonly LoanSummary[]; cards: readonly CardDebt[]; rules: readonly RecurringRule[]; base: string; day: string }) {
  const open = items.filter((l) => !l.paidOff);
  const done = items.filter((l) => l.paidOff);
  const total = open.reduce((s, l) => s + (l.baseOwedMinor ?? 0n), 0n) + cards.reduce((s, c) => s + (c.baseOwedMinor ?? 0n), 0n);
  const monthly = monthlyPayments(open, rules, base);
  return (
    <>
      <Card>
        <Text variant="label" tone="muted">Debes en total</Text>
        <Amount minor={total} currency={base} variant="title" />
        {monthly > 0n ? (
          <Text variant="caption" tone="muted">
            Pagos de tus créditos al mes: <Amount minor={monthly} currency={base} variant="caption" tone="muted" />
          </Text>
        ) : null}
        {cards.length > 0 ? <Text variant="caption" tone="faint">Incluye lo que usas de tus tarjetas de crédito.</Text> : null}
      </Card>
      {items.length === 0 && cards.length === 0 ? <EmptyState title="Sin deudas registradas" message="Préstamos, créditos de auto o casa, meses sin intereses o dinero que te prestó alguien." /> : null}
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
      {cards.length > 0 ? (
        <>
          <SectionTitle title="Tarjetas de crédito" />
          <Card>
            {cards.map((c, i) => (
              <View key={c.account.id}>
                {i > 0 ? <Divider /> : null}
                <ListItem
                  title={c.account.name}
                  subtitle={c.account.paymentDueDay ? `Tarjeta de crédito · pago el día ${c.account.paymentDueDay}` : 'Tarjeta de crédito'}
                  onPress={() => router.push(`/accounts/${c.account.id}`)}
                  right={<Amount minor={c.owedMinor} currency={c.account.currency} />}
                />
              </View>
            ))}
          </Card>
        </>
      ) : null}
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
      <Button icon="plus" label="Agregar deuda o crédito" onPress={() => router.push({ pathname: '/debts/new', params: { kind: 'LOAN' } } as never)} />
    </>
  );
}

const share = (part: bigint, total: bigint) => (total > 0n ? `${Math.round(Number((part * 1000n) / total) / 10)}%` : '0%');

/**
 * Everything at a glance: what they owe you, what you owe and the difference,
 * who owes you the most (donut), your debts side by side (bars) and how much
 * has been paid back. All in the base currency, already added up.
 */
function Summary({
  receivables,
  loans,
  cards,
  base,
  onTab,
}: {
  receivables: readonly ReceivableSummary[];
  loans: readonly LoanSummary[];
  cards: readonly CardDebt[];
  base: string;
  onTab: (t: Tab) => void;
}) {
  const p = usePalette();
  const colors = categoricalColors(p);
  const owedToMe = receivables.filter((r) => !r.settled && (r.baseOwedMinor ?? 0n) > 0n);
  const iOwe = loans.filter((l) => !l.paidOff && (l.baseOwedMinor ?? 0n) > 0n);
  const cardsOwed = cards.filter((c) => (c.baseOwedMinor ?? 0n) > 0n);
  // Loans and credit cards together: everything you owe.
  const owing = [...iOwe, ...cardsOwed];
  const totalIn = owedToMe.reduce((s, r) => s + r.baseOwedMinor!, 0n);
  const totalOut = owing.reduce((s, l) => s + l.baseOwedMinor!, 0n);
  const net = totalIn - totalOut;
  const lent = receivables.reduce((s, r) => s + r.lentMinor, 0n);
  const repaid = receivables.reduce((s, r) => s + r.repaidMinor, 0n);
  const forgiven = receivables.reduce((s, r) => s + r.forgivenMinor, 0n);
  const sameCurrency = receivables.every((r) => r.account.currency === base);
  // Top 7 and «Otros», so each donut stays readable.
  const donut = (rows: readonly { account: { id: string; name: string }; baseOwedMinor: bigint | null }[]) => {
    const sorted = [...rows].sort((a, b) => Number(b.baseOwedMinor! - a.baseOwedMinor!));
    const rest = sorted.slice(7).reduce((s, r) => s + r.baseOwedMinor!, 0n);
    return [
      ...sorted.slice(0, 7).map((r, i) => ({ key: r.account.id, label: r.account.name, valueMinor: r.baseOwedMinor!, color: colors[i % colors.length]! })),
      ...(rest > 0n ? [{ key: 'rest', label: `Otros (${sorted.length - 7})`, valueMinor: rest, color: p.textFaint }] : []),
    ];
  };
  const debts = [...iOwe].sort((a, b) => Number(b.baseOwedMinor! - a.baseOwedMinor!));
  const allDebts = [...owing].sort((a, b) => Number(b.baseOwedMinor! - a.baseOwedMinor!));
  const pages = [
    ...(owedToMe.length > 0 ? [{ key: 'owed' as const, title: 'Quién te debe', total: 'Te deben', segments: donut(owedToMe) }] : []),
    ...(owing.length > 0 ? [{ key: 'owe' as const, title: 'A quién le debes', total: 'Debes', segments: donut(owing) }] : []),
  ];

  if (receivables.length === 0 && loans.length === 0 && cardsOwed.length === 0) {
    return <EmptyState title="Nada que resumir" message="Registra a alguien que te debe o una deuda tuya y aquí verás los totales y las gráficas." />;
  }
  return (
    <>
      <Card>
        <Text variant="label" tone="muted">Balance de deudas</Text>
        <Amount minor={net} currency={base} variant="title" tone={net > 0n ? 'positive' : net < 0n ? 'negative' : 'default'} signed />
        <Text variant="caption" tone="muted">{net > 0n ? 'Te deben más de lo que debes.' : net < 0n ? 'Debes más de lo que te deben.' : 'Lo que te deben y lo que debes está parejo.'}</Text>
        <View style={{ flexDirection: 'row', height: 12, borderRadius: 6, overflow: 'hidden', backgroundColor: p.surface2, marginTop: space.sm }}>
          {totalIn > 0n ? <View style={{ flex: Number(totalIn), backgroundColor: p.positive }} /> : null}
          {totalOut > 0n ? <View style={{ flex: Number(totalOut), backgroundColor: p.negative }} /> : null}
        </View>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: space.xs }}>
          <Text variant="caption" tone="muted">Te deben <Amount minor={totalIn} currency={base} variant="caption" tone="positive" /></Text>
          <Text variant="caption" tone="muted">Debes <Amount minor={totalOut} currency={base} variant="caption" tone="negative" /></Text>
        </View>
      </Card>

      <DonutPages pages={pages} base={base} onTab={onTab} />

      {lent > 0n && sameCurrency ? (
        <>
          <SectionTitle title="Lo que has prestado" />
          <Card>
            <BarList
              color={p.accent}
              currency={base}
              items={[
                { key: 'lent', label: 'Prestado en total', amountMinor: lent, share: '100%' },
                { key: 'repaid', label: 'Ya te pagaron', amountMinor: repaid, share: share(repaid, lent) },
                ...(forgiven > 0n ? [{ key: 'forgiven', label: 'Condonado', amountMinor: forgiven, share: share(forgiven, lent) }] : []),
                { key: 'pending', label: 'Falta que te paguen', amountMinor: totalIn, share: share(totalIn, lent) },
              ]}
            />
          </Card>
        </>
      ) : null}

      {allDebts.length > 0 ? (
        <>
          <SectionTitle title="Lo que debes" action={{ label: 'Ver lista', onPress: () => onTab('owe') }} />
          <Card>
            <BarList color={p.negative} currency={base} items={allDebts.map((l) => ({ key: l.account.id, label: l.account.name, amountMinor: l.baseOwedMinor!, share: share(l.baseOwedMinor!, totalOut) }))} />
          </Card>
        </>
      ) : null}
      {debts.length > 0 ? (
        <>
          <SectionTitle title="Cuánto llevas pagado" />
          <Card>
            {debts.map((l, i) => (
              <View key={l.account.id} style={{ gap: 4 }}>
                {i > 0 ? <Divider /> : null}
                <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                  <Text>{l.account.name}</Text>
                  <Text variant="caption" tone="muted">{l.progress !== null ? `${Math.round(l.progress * 100)}% pagado` : ''}{l.paymentsLeft !== null ? ` · ${l.paymentsLeft} ${l.paymentsLeft === 1 ? 'pago' : 'pagos'}` : ''}</Text>
                </View>
                {l.progress !== null ? <ProgressBar value={l.progress} /> : null}
              </View>
            ))}
          </Card>
        </>
      ) : null}
      {!sameCurrency || [...receivables, ...loans].some((x) => x.baseOwedMinor === null) ? (
        <Text variant="caption" tone="faint">Las cantidades en otras monedas se convierten a {base} con el tipo de cambio guardado.</Text>
      ) : null}
    </>
  );
}

/**
 * «Quién te debe» and «A quién le debes» as two donuts side by side: swipe
 * (or tap the dots) to switch. With only one of them, it is shown alone.
 */
function DonutPages({
  pages,
  base,
  onTab,
}: {
  pages: readonly { key: 'owed' | 'owe'; title: string; total: string; segments: Parameters<typeof DonutChart>[0]['segments'] }[];
  base: string;
  onTab: (t: Tab) => void;
}) {
  const p = usePalette();
  const [width, setWidth] = useState(0);
  const [index, setIndex] = useState(0);
  const [scroller, setScroller] = useState<ScrollView | null>(null);
  if (pages.length === 0) return null;
  const current = pages[Math.min(index, pages.length - 1)]!;
  return (
    <>
      <SectionTitle title={current.title} action={{ label: 'Ver lista', onPress: () => onTab(current.key) }} />
      <Card>
        <View onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
          {width > 0 ? (
            <ScrollView
              ref={setScroller}
              horizontal
              pagingEnabled
              showsHorizontalScrollIndicator={false}
              scrollEnabled={pages.length > 1}
              scrollEventThrottle={16}
              onScroll={(e) => {
                const next = Math.round(e.nativeEvent.contentOffset.x / width);
                if (next !== index) setIndex(next);
              }}
            >
              {pages.map((page) => (
                <View key={page.key} style={{ width }} accessibilityLabel={page.title}>
                  <DonutChart segments={page.segments} currency={base} totalLabel={page.total} />
                </View>
              ))}
            </ScrollView>
          ) : null}
        </View>
        {pages.length > 1 ? (
          <View style={{ flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: space.sm, marginTop: space.sm }}>
            {pages.map((page, i) => (
              <Pressable
                key={page.key}
                accessibilityRole="button"
                accessibilityLabel={`Ver ${page.title.toLowerCase()}`}
                accessibilityState={{ selected: i === index }}
                hitSlop={10}
                onPress={() => {
                  scroller?.scrollTo({ x: i * width, animated: true });
                  setIndex(i);
                }}
              >
                <View style={{ width: i === index ? 18 : 7, height: 7, borderRadius: 4, backgroundColor: i === index ? p.accentInk : p.textFaint }} />
              </Pressable>
            ))}
          </View>
        ) : null}
      </Card>
      {pages.length > 1 && index === 0 ? <Text variant="caption" tone="faint" style={{ textAlign: 'center', marginTop: -space.sm }}>Desliza para ver a quién le debes ›</Text> : null}
    </>
  );
}
