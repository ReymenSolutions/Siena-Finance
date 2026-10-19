import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { errorMessage } from '../../data/errors';
import { formatDay } from '../../data/format';
import { useData, useReady } from '../../data/session';
import { today } from '../../features/lookups';
import { CategoryPicker } from '../../features/pickers';
import { hapticSuccess, useToast } from '../../ui/feedback';
import { Amount } from '../../ui/money';
import { Banner, Button, Card, Divider, Field, Input, LoadFailed, Loading, Row, Screen, Text } from '../../ui/primitives';
import { space } from '../../ui/theme';

/**
 * «Revisar compra»: what the Shortcut sent, the suggested category and the
 * account. One tap confirms; confirming teaches Siena this merchant.
 */
export default function ReviewPurchase() {
  const session = useReady();
  const toast = useToast();
  const { id } = useLocalSearchParams<{ id: string }>();
  const day = today();
  const { data, error: loadError, reload: reloadData } = useData(async (s) => {
    const [tx, record, categories, accounts] = await Promise.all([
      s.services.transactions.getTransaction(s.ctx, id as never),
      s.services.imports.forTransaction(s.ctx, id as never),
      s.services.categories.listCategories(s.ctx),
      s.services.accounts.listAccounts(s.ctx),
    ]);
    return { tx, record, categories, accounts };
  }, [id]);
  const [pickedCategory, setCategory] = useState<string | null | undefined>(undefined);
  const [editedMerchant, setMerchant] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (loadError) return <Screen back title="Revisar compra"><Banner tone="negative">No pudimos abrir esta compra.</Banner></Screen>;
  if (!data) return <Screen back title="Revisar compra">{loadError ? <LoadFailed onRetry={reloadData} /> : <Loading />}</Screen>;
  if (!data.tx) return <Screen back title="Revisar compra"><Banner tone="muted">Esta compra ya no existe (quizá la eliminaste).</Banner></Screen>;
  const { tx, record } = data;
  const categoryId = pickedCategory === undefined ? tx.categoryId ?? record?.suggestedCategoryId ?? null : pickedCategory;
  const merchant = editedMerchant ?? tx.merchantName ?? '';
  const account = data.accounts.find((a) => a.id === tx.accountId);
  const when = new Date(tx.occurredAt);
  const time = when.toLocaleTimeString('es-MX', { hour: 'numeric', minute: '2-digit' });
  const suggested = record?.suggestedCategoryId && categoryId === record.suggestedCategoryId && !tx.categoryId;
  const reviewed = !!record?.reviewedAt;

  const confirm = async () => {
    setBusy(true);
    setError(null);
    try {
      await session.services.imports.confirm(session.ctx, tx.id, { categoryId, merchantName: merchant.trim() || null });
      hapticSuccess();
      toast({ message: 'Compra confirmada' });
      session.refresh();
      if (router.canGoBack()) router.back();
      else router.replace('/');
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen
      back
      title="Revisar compra"
      footer={
        <Row gap={space.sm}>
          <Button kind="secondary" label="Editar" style={{ flex: 1 }} onPress={() => router.push({ pathname: '/transaction/[id]', params: { id: tx.id, edit: '1' } } as never)} />
          <Button label={reviewed ? 'Guardar' : 'Confirmar'} busy={busy} style={{ flex: 2 }} onPress={() => void confirm()} />
        </Row>
      }
    >
      <View style={{ alignItems: 'center', gap: space.xs, paddingVertical: space.md }}>
        <Amount minor={tx.amountMinor} currency={tx.currency} variant="display" />
        <Text variant="heading">{tx.merchantName ?? 'Comercio sin nombre'}</Text>
        <Text tone="muted">
          {formatDay(tx.occurredOn, day)} · {time}
        </Text>
        {record?.importStatus === 'NEEDS_REVIEW' && !reviewed ? <Text variant="caption" tone="warning">Por revisar: confirma la categoría</Text> : null}
      </View>
      <Card style={{ gap: space.md }}>
        <Field label="Comercio">
          <Input value={merchant} onChangeText={setMerchant} placeholder="¿Dónde compraste?" autoCapitalize="words" />
        </Field>
        <Field label={suggested ? 'Categoría sugerida' : 'Categoría'} hint={record?.categoryConfidence ? `Confianza de la sugerencia: ${Math.round(record.categoryConfidence * 100)}%` : undefined}>
          <CategoryPicker categories={data.categories} kind="EXPENSE" value={categoryId} onChange={setCategory} />
        </Field>
        <Divider />
        <Row style={{ justifyContent: 'space-between' }}>
          <Text tone="muted">Cuenta</Text>
          <Text variant="label">{account?.name ?? '—'}</Text>
        </Row>
        <Row style={{ justifyContent: 'space-between' }}>
          <Text tone="muted">Método</Text>
          <Text variant="label">{record?.paymentMethod === 'MANUAL' ? 'Atajo manual' : 'Apple Pay'}</Text>
        </Row>
        {record && record.latitude !== null ? (
          <Row style={{ justifyContent: 'space-between' }}>
            <Text tone="muted" style={{ flex: 1 }} numberOfLines={2}>
              Ubicación: {record.formattedAddress ?? `${record.latitude.toFixed(4)}, ${record.longitude?.toFixed(4)}`}
            </Text>
            <Button
              kind="ghost"
              label="Quitar"
              onPress={() =>
                void session.services.imports.clearLocation(session.ctx, tx.id).then(() => {
                  toast({ message: 'Ubicación eliminada' });
                  session.refresh();
                })
              }
            />
          </Row>
        ) : null}
      </Card>
      {error ? <Banner tone="negative">{error}</Banner> : null}
      <Text variant="caption" tone="faint">Al confirmar, Siena recordará esta categoría para tus próximas compras en este comercio.</Text>
    </Screen>
  );
}
