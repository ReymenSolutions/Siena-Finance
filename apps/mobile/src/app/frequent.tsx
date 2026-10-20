import { formatMinor, frequentTemplates, fuelCategoryIds, parseMoney } from '@siena/domain';
import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { errorMessage } from '../data/errors';
import { formatMoney } from '../data/format';
import type { FrequentItem } from '../data/frequents';
import { mergeFrequents, useFrequentPrefs } from '../data/frequents';
import { useData, useReady } from '../data/session';
import { buildLookups, categoryLabel, today } from '../features/lookups';
import { hapticSuccess, Sheet, useToast } from '../ui/feedback';
import { Amount } from '../ui/money';
import { Banner, Button, Card, Divider, EmptyState, IconButton, ListItem, LoadFailed, Loading, Row, Screen, Text } from '../ui/primitives';
import { space } from '../ui/theme';

interface Resolved {
  readonly item: FrequentItem;
  readonly type: 'EXPENSE' | 'INCOME';
  readonly title: string;
  readonly amountMinor: bigint;
  readonly currency: string;
  readonly accountId: string;
  readonly categoryId: string | null;
  readonly merchantName: string | null;
  readonly count: number | null;
}

/**
 * "Frecuentes" (spec §38): one tap registers the movement for today. Detected
 * from what you repeat, plus the ones you add by hand; «⋯» edits or removes.
 */
export default function Frequent() {
  const session = useReady();
  const toast = useToast();
  const day = today();
  const [error, setError] = useState<string | null>(null);
  const [menu, setMenu] = useState<Resolved | null>(null);
  const [prefs, savePrefs] = useFrequentPrefs(session.workspace.id);
  const { data, error: dataError, reload: reloadData } = useData(async (s) => {
    const snapshot = await s.services.finance.snapshot(s.ctx);
    return { templates: frequentTemplates(snapshot.transactions, day, { byCategory: fuelCategoryIds(snapshot.categories) }), lookups: buildLookups(snapshot) };
  }, [day]);

  if (!data) return <Screen back title="Frecuentes">{dataError ? <LoadFailed onRetry={reloadData} /> : <Loading />}</Screen>;
  const items: Resolved[] = mergeFrequents(data.templates, prefs).flatMap((item): Resolved[] => {
    if (item.kind === 'auto') {
      const t = item.template;
      return [{ item, type: t.type, title: t.merchantName ?? categoryLabel(t.categoryId, data.lookups), amountMinor: t.amountMinor, currency: t.currency, accountId: t.accountId, categoryId: t.categoryId, merchantName: t.merchantName, count: t.count }];
    }
    const c = item.custom;
    const account = data.lookups.accounts.get(c.accountId as never);
    if (!account) return [];
    try {
      return [{ item, type: c.type, title: c.name, amountMinor: parseMoney(c.amount, account.currency).amountMinor, currency: account.currency, accountId: c.accountId, categoryId: c.categoryId, merchantName: c.name, count: null }];
    } catch {
      return [];
    }
  });

  const register = async (r: Resolved) => {
    try {
      const input = { accountId: r.accountId, amount: formatMinor(r.amountMinor, r.currency), categoryId: r.categoryId, merchantName: r.merchantName };
      const tx = r.type === 'INCOME' ? await session.services.transactions.recordIncome(session.ctx, input) : await session.services.transactions.recordExpense(session.ctx, input);
      hapticSuccess();
      toast({ message: `Registrado · ${r.title}`, action: { label: 'Deshacer', onPress: () => void session.services.transactions.deleteTransaction(session.ctx, tx.id).then(session.refresh) } });
      session.refresh();
    } catch (e) {
      setError(errorMessage(e));
    }
  };
  const otherAmount = (r: Resolved) =>
    router.push({
      pathname: r.type === 'INCOME' ? '/income/new' : '/expense/new',
      params: {
        amount: formatMinor(r.amountMinor, r.currency),
        accountId: r.accountId,
        ...(r.merchantName ? { merchant: r.merchantName } : {}),
        ...(r.categoryId ? { categoryId: r.categoryId } : {}),
      },
    } as never);
  const edit = (r: Resolved) =>
    router.push({
      pathname: '/frequent-edit',
      params:
        r.item.kind === 'custom'
          ? { id: r.item.custom.id }
          : { autoKey: r.item.key, type: r.type, name: r.title, amount: formatMinor(r.amountMinor, r.currency), accountId: r.accountId, ...(r.categoryId ? { categoryId: r.categoryId } : {}) },
    } as never);
  const remove = (r: Resolved) => {
    savePrefs(
      r.item.kind === 'custom'
        ? { ...prefs, custom: prefs.custom.filter((c) => c.id !== (r.item as { custom: { id: string } }).custom.id) }
        : { ...prefs, hidden: [...prefs.hidden, r.item.key] },
    );
    toast({ message: `«${r.title}» quitado de frecuentes` });
  };

  return (
    <Screen back title="Frecuentes">
      <Text tone="muted">Toca uno para registrarlo hoy con su monto. Con «⋯» puedes registrarlo con otro monto, editarlo o quitarlo.</Text>
      <Button kind="secondary" icon="plus" label="Agregar frecuente" onPress={() => router.push('/frequent-edit')} />
      {items.length === 0 ? (
        <EmptyState title="Aún no hay frecuentes" message="Agrega uno a mano, o registra dos veces un gasto en el mismo comercio (o categoría) y cuenta: aparecerá aquí solo." />
      ) : (
        <Card>
          {items.map((r, i) => (
            <View key={r.item.key}>
              {i > 0 ? <Divider /> : null}
              <Row gap={0}>
                <View style={{ flex: 1 }}>
                  <ListItem
                    title={r.title}
                    subtitle={`${categoryLabel(r.categoryId, data.lookups)} · ${data.lookups.accounts.get(r.accountId as never)?.name ?? ''}${r.count !== null ? ` · ${r.count} veces` : ' · agregado por ti'}`}
                    accessibilityLabel={`Registrar ${r.title} por ${formatMoney(r.amountMinor, r.currency)}`}
                    right={<Amount minor={r.type === 'EXPENSE' ? -r.amountMinor : r.amountMinor} currency={r.currency} signed />}
                    onLongPress={() => setMenu(r)}
                    onPress={() => void register(r)}
                  />
                </View>
                <IconButton icon="more" label={`Opciones de ${r.title}`} onPress={() => setMenu(r)} />
              </Row>
            </View>
          ))}
        </Card>
      )}
      {error ? <Banner tone="negative">{error}</Banner> : null}
      <Sheet visible={menu !== null} onClose={() => setMenu(null)} title={menu?.title}>
        {menu ? (
          <View style={{ gap: space.sm }}>
            <Button label="Registrar con otro monto" onPress={() => (setMenu(null), otherAmount(menu))} />
            <Button kind="secondary" label="Editar frecuente" onPress={() => (setMenu(null), edit(menu))} />
            <Button kind="danger" label="Quitar de frecuentes" onPress={() => (setMenu(null), remove(menu))} />
            {menu.item.kind === 'auto' ? <Text variant="caption" tone="faint">Tus movimientos no se borran; solo deja de sugerirse aquí.</Text> : null}
          </View>
        ) : null}
      </Sheet>
    </Screen>
  );
}
