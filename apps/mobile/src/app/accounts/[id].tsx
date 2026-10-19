import { ACCOUNT_TYPE_LABELS, calculateAccountBalance, creditCardStatement, filterTransactions, formatMinor } from '@siena/domain';
import { Redirect, router, useLocalSearchParams } from 'expo-router';
import { goBack } from '../../features/navigation';
import { useState } from 'react';
import { View } from 'react-native';
import { errorMessage } from '../../data/errors';
import { useData, useReady } from '../../data/session';
import { AutoContributions } from '../../features/auto-contributions';
import { CardInstallmentsCard, CardStatementCard } from '../../features/card-statement';
import { PayCardSheet } from '../../features/pay-card';
import { canCountAsAvailable, LiquidityToggle } from '../../features/liquidity';
import { AccountForm } from '../../features/account-form';
import { buildLookups, today } from '../../features/lookups';
import { routeForAccount } from '../../features/obligations';
import { TransactionRow } from '../../features/rows';
import { YieldCard } from '../../features/yield-tiers';
import { ConfirmSheet, Sheet, useToast } from '../../ui/feedback';
import { Amount, MoneyInput } from '../../ui/money';
import { Banner, Button, Card, Divider, LoadFailed, Loading, ProgressBar, Row, Screen, SectionTitle, Text } from '../../ui/primitives';
import { space } from '../../ui/theme';

export default function AccountDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const session = useReady();
  const toast = useToast();
  const day = today();
  const [editing, setEditing] = useState(false);
  const [paying, setPaying] = useState(false);
  const [adjusting, setAdjusting] = useState(false);
  const [newBalance, setNewBalance] = useState('');
  const [confirm, setConfirm] = useState<'archive' | 'delete' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { data, error: dataError, reload: reloadData } = useData(async (s) => {
    const snapshot = await s.services.finance.snapshot(s.ctx);
    const account = snapshot.accounts.find((a) => a.id === id) ?? null;
    const balance = account ? calculateAccountBalance(account, snapshot.transactions, snapshot.investmentTransactions) : 0n;
    const lookups = buildLookups(snapshot);
    const txs = account ? filterTransactions(snapshot.transactions, { accountIds: [account.id] }, snapshot) : [];
    const statement = account ? creditCardStatement(account, snapshot.transactions, today(), snapshot.rules) : null;
    return { account, balance, lookups, txs, rules: snapshot.rules, transactions: snapshot.transactions, accounts: snapshot.accounts, statement };
  }, [id]);

  if (!data) return <Screen back title="Cuenta">{dataError ? <LoadFailed onRetry={reloadData} /> : <Loading />}</Screen>;
  const { account } = data;
  if (!account) return <Screen back title="Cuenta"><Text tone="muted">Esta cuenta ya no existe.</Text></Screen>;
  // Debts and goals have their own screens.
  if (account.purpose) return <Redirect href={routeForAccount(account) as never} />;
  if (editing) return <AccountForm existing={account} />;
  const isCard = account.type === 'CREDIT_CARD';
  const used = isCard && data.balance < 0n ? -data.balance : 0n;

  const adjust = async () => {
    setError(null);
    try {
      const tx = await session.services.transactions.recordAdjustment(session.ctx, { accountId: account.id, newBalance: isCard && !newBalance.startsWith('-') ? `-${newBalance}` : newBalance });
      setAdjusting(false);
      setNewBalance('');
      toast({ message: tx ? 'Saldo ajustado' : 'El saldo ya coincidía' });
      session.refresh();
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  const run = async (action: 'archive' | 'delete') => {
    setConfirm(null);
    try {
      if (action === 'archive') await session.services.accounts.setArchived(session.ctx, account.id, account.archivedAt === null);
      else await session.services.accounts.deleteAccount(session.ctx, account.id);
      session.refresh();
      goBack();
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  return (
    <Screen back title={session.prefs.privacy === 'full' ? ACCOUNT_TYPE_LABELS[account.type] : account.name}>
      <Card>
        <Text variant="label" tone="muted">{ACCOUNT_TYPE_LABELS[account.type]}{account.institution ? ` · ${account.institution}` : ''}{account.last4 ? ` · ${account.last4}` : ''}</Text>
        <Text variant="caption" tone="muted">{isCard ? 'Saldo utilizado' : account.type === 'BROKERAGE' ? 'Efectivo en broker' : 'Saldo'}</Text>
        <Amount minor={isCard ? used : data.balance} currency={account.currency} variant="display" />
        {isCard && account.creditLimitMinor !== null ? (
          <>
            <ProgressBar value={Number(used) / Number(account.creditLimitMinor || 1n)} tone={used > account.creditLimitMinor ? 'negative' : 'accent'} />
            <Row style={{ justifyContent: 'space-between' }}>
              <Text variant="caption" tone="muted">Disponible <Amount minor={account.creditLimitMinor - used} currency={account.currency} variant="caption" tone="muted" /></Text>
              <Text variant="caption" tone="muted">Límite <Amount minor={account.creditLimitMinor} currency={account.currency} variant="caption" tone="muted" /></Text>
            </Row>
          </>
        ) : null}
        {isCard && (account.statementDay || account.paymentDueDay) ? (
          <Text variant="caption" tone="muted">
            {account.statementDay ? `Corte: día ${account.statementDay}` : ''}
            {account.statementDay && account.paymentDueDay ? ' · ' : ''}
            {account.paymentDueDay ? `Pago: día ${account.paymentDueDay}` : ''}
          </Text>
        ) : null}
      </Card>
      {canCountAsAvailable(account) ? (
        <Card>
          <LiquidityToggle key={`${account.id}:${account.includeInLiquidity}`} account={account} />
        </Card>
      ) : null}
      {data.statement ? <CardStatementCard statement={data.statement} /> : null}
      {isCard ? <CardInstallmentsCard card={account} rules={data.rules} transactions={data.transactions} /> : null}
      <YieldCard account={account} balanceMinor={data.balance} onEdit={() => setEditing(true)} />
      {isCard && !account.statementDay ? <Banner>Agrega tu día de corte y de pago (Editar) para ver cuánto pagar para no generar intereses y recibir avisos.</Banner> : null}
      <Row gap={space.sm}>
        {isCard ? (
          <Button
            label="Pagar tarjeta"
            onPress={() => setPaying(true)}
            style={{ flex: 1 }}
          />
        ) : null}
        {account.type === 'BROKERAGE' ? <Button label="Depositar" onPress={() => router.push({ pathname: '/transfer/new', params: { to: account.id } } as never)} style={{ flex: 1 }} /> : null}
        <Button kind="secondary" label="Ajustar saldo" onPress={() => (setNewBalance(formatMinor(isCard ? used : data.balance, account.currency)), setAdjusting(true))} style={{ flex: 1 }} />
      </Row>
      {error ? <Banner tone="negative">{error}</Banner> : null}
      {account.type !== 'BROKERAGE' && account.type !== 'INVESTMENT' ? (
        <Button kind="ghost" icon="download" label="Importar estado de cuenta (CSV)" onPress={() => router.push({ pathname: '/import-statement', params: { account: account.id } } as never)} />
      ) : null}
      {isCard ? <AutoContributions account={account} rules={data.rules} accounts={data.accounts} suggestedAmountMinor={null} kind="card" /> : null}

      <SectionTitle title="Movimientos" />
      {data.txs.length === 0 ? (
        <Text tone="muted">Sin movimientos en esta cuenta.</Text>
      ) : (
        <Card>
          {data.txs.slice(0, 50).map((tx, i) => (
            <View key={tx.id}>
              {i > 0 ? <Divider /> : null}
              <TransactionRow tx={tx} lookups={data.lookups} today={day} />
            </View>
          ))}
        </Card>
      )}
      <Button kind="secondary" label="Editar cuenta" onPress={() => setEditing(true)} />
      <Button kind="ghost" label={account.archivedAt ? 'Reactivar cuenta' : 'Archivar cuenta'} onPress={() => setConfirm('archive')} />
      <Button kind="danger" label="Eliminar cuenta" onPress={() => setConfirm('delete')} />

      {isCard ? <PayCardSheet key={`${account.id}:${paying}`} visible={paying} onClose={() => setPaying(false)} statement={data.statement} card={account} accounts={data.accounts} /> : null}
      <Sheet visible={adjusting} onClose={() => setAdjusting(false)} title="Ajustar saldo">
        <Text tone="muted">Escribe el {isCard ? 'saldo utilizado' : 'saldo'} real. Siena registrará la diferencia como un ajuste; tu historial no se reescribe.</Text>
        <MoneyInput value={newBalance} onChange={setNewBalance} currency={account.currency} allowNegative={!isCard} autoFocus />
        <Button label="Guardar ajuste" onPress={adjust} />
      </Sheet>
      <ConfirmSheet
        visible={confirm !== null}
        title={confirm === 'delete' ? '¿Eliminar cuenta?' : account.archivedAt ? '¿Reactivar cuenta?' : '¿Archivar cuenta?'}
        message={
          confirm === 'delete'
            ? 'Solo se puede eliminar una cuenta sin movimientos. Si tiene historial, archívala para ocultarla sin perder datos.'
            : 'Una cuenta archivada conserva su historial pero no aparece en totales ni formularios.'
        }
        confirmLabel={confirm === 'delete' ? 'Eliminar' : 'Confirmar'}
        onClose={() => setConfirm(null)}
        onConfirm={() => void run(confirm!)}
      />
    </Screen>
  );
}
