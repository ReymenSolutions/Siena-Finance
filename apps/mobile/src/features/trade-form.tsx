import type { SalePreview } from '@siena/domain';
import { isDomainError, multiplyToMinor, parseFixed8, parseMoney, positionKey, previewSale, quantityForAmount, replayPositions } from '@siena/domain';
import { router } from 'expo-router';
import { goBack } from './navigation';
import { useMemo, useState } from 'react';
import { View } from 'react-native';
import { errorMessage } from '../data/errors';
import { formatPercent, formatQuantity } from '../data/format';
import { useData, useReady } from '../data/session';
import { hapticSuccess, useToast } from '../ui/feedback';
import { Amount, MoneyInput, QuantityInput } from '../ui/money';
import { Select } from '../ui/select';
import { Banner, Button, Card, Chip, Field, Input, LoadFailed, Loading, Row, Screen, Segmented, Text } from '../ui/primitives';
import { space } from '../ui/theme';
import { today } from './lookups';
import { useTickerLookup } from './market';
import type { TickerOption } from './ticker-suggestions';
import { TickerSuggestions } from './ticker-suggestions';
import { AccountPicker, DatePicker } from './pickers';

/**
 * "Comprar acción" / "Vender acción" (spec §64–§72): ticker, quantity (or
 * amount), price, save. Siena is not a broker (spec §168): this only records
 * an operation that already happened.
 */
export function TradeForm({ side, initial }: { side: 'BUY' | 'SELL'; initial: Record<string, string> }) {
  const session = useReady();
  const toast = useToast();
  const day = today();
  const { data, error: dataError, reload: reloadData } = useData(async (s) => {
    const snapshot = await s.services.finance.snapshot(s.ctx);
    return snapshot;
  });
  const [symbol, setSymbol] = useState((initial.symbol ?? '').toUpperCase());
  const [mode, setMode] = useState<'quantity' | 'amount'>(initial.amount && !initial.quantity ? 'amount' : 'quantity');
  const [quantity, setQuantity] = useState(initial.quantity ?? '');
  const [amount, setAmount] = useState(initial.amount ?? '');
  const [price, setPrice] = useState(initial.price ?? '');
  const [fees, setFees] = useState(initial.fees ?? '');
  /** Correcting a recorded operation: saving replaces it. */
  const replaces = initial.replaces ?? null;
  const [pickedAccountId, setAccountId] = useState<string | null>(initial.accountId ?? null);
  const [date, setDate] = useState(initial.date ?? day);
  const [assetType, setAssetType] = useState<'STOCK' | 'ETF'>('STOCK');
  const [assetName, setAssetName] = useState<string | null>(null);
  const lookup = useTickerLookup(symbol, { search: side === 'BUY' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [cashWarning, setCashWarning] = useState<bigint | null>(null);

  const brokers = useMemo(() => (data?.accounts ?? []).filter((a) => (a.type === 'BROKERAGE' || a.type === 'INVESTMENT') && a.archivedAt === null), [data]);
  const accountId = pickedAccountId ?? brokers[0]?.id ?? null;

  if (!data) return <Screen back title="…">{dataError ? <LoadFailed onRetry={reloadData} /> : <Loading />}</Screen>;
  const account = brokers.find((a) => a.id === accountId);
  const currency = account?.currency ?? 'USD';
  const asset = data.assets.find((a) => a.symbol === symbol.trim().toUpperCase());
  // When correcting, the position is what it would be without the operation being replaced.
  const positions = replaces ? replayPositions(data.investmentTransactions.filter((t) => t.id !== replaces)) : data.positions;
  const position = asset && account ? positions.get(positionKey(account.id, asset.id)) : undefined;
  const heldAssets = [...data.positions.values()].filter((p) => p.quantity > 0n).map((p) => data.assets.find((a) => a.id === p.assetId)).filter(Boolean);
  const favorites = data.assets.filter((a) => a.isFavorite);
  const recent = [...new Set([...data.investmentTransactions].sort((a, b) => b.occurredAt.localeCompare(a.occurredAt)).map((t) => t.assetId))]
    .map((id) => data.assets.find((a) => a.id === id))
    .filter(Boolean)
    .slice(0, 6);
  const suggestions = side === 'SELL' ? heldAssets : [...new Map([...favorites, ...recent].map((a) => [a!.id, a!])).values()];
  // What the «Mis activos» list says while the typed ticker is not one of the person's assets.
  const typedTicker = symbol.trim().toUpperCase();
  const ownedHint = !typedTicker
    ? 'Elegir de mis activos…'
    : side === 'SELL'
      ? (heldAssets.some((a) => a!.symbol === typedTicker) ? 'Elegir de mis activos…' : 'No tienes este activo en tu portafolio')
      : asset
        ? 'Elegir de mis activos…'
        : 'Este activo aún no está en tu portafolio';
  // Under the ticker field: the person's own assets that fit what is typed, then the market's matches (no repeats).
  const typed = symbol.trim().toUpperCase();
  const tickerOptions: TickerOption[] = (() => {
    if (!typed) return [];
    const mine = data.assets
      .filter((a) => a.deletedAt === null && a.symbol !== typed && (a.symbol.startsWith(typed) || a.name.toUpperCase().includes(typed)))
      .slice(0, 3)
      .map((a) => ({ symbol: a.symbol, name: a.name, detail: null, mine: true, match: null }));
    const seen = new Set(mine.map((o) => o.symbol));
    const market = lookup.matches
      .filter((m) => !seen.has(m.symbol) && !(m.symbol === typed && assetName))
      .map((m) => ({ symbol: m.symbol, name: m.name, detail: [m.exchange, m.type].filter(Boolean).join(' · ') || null, mine: false, match: m }));
    return [...mine, ...market];
  })();

  let gross: bigint | null = null;
  let qty: bigint | null = null;
  let preview: SalePreview | null = null;
  let calcError: string | null = null;
  try {
    if (price) {
      const p = parseFixed8(price, 'Precio');
      if (mode === 'quantity' && quantity) {
        qty = parseFixed8(quantity);
        gross = multiplyToMinor(qty, p, currency);
      } else if (mode === 'amount' && amount) {
        gross = parseMoney(amount, currency).amountMinor;
        qty = quantityForAmount(gross, p, currency);
      }
    }
    if (side === 'SELL' && position && qty !== null && gross !== null) {
      preview = previewSale(position, qty, gross, fees ? parseMoney(fees, currency).amountMinor : 0n);
    }
  } catch (e) {
    calcError = isDomainError(e) ? e.message : null;
  }

  const save = async (allowNegativeCash = false) => {
    if (!accountId) return setError('Primero crea una cuenta de brokerage');
    setBusy(true);
    setError(null);
    try {
      const input = {
        accountId,
        symbol,
        unitPrice: price,
        fees: fees || '0',
        occurredOn: date,
        source: (initial.source === 'QUICK_ENTRY' ? 'QUICK_ENTRY' : 'MANUAL') as 'MANUAL',
        allowNegativeCash,
        assetType,
        ...(assetName ? { assetName } : {}),
        ...(mode === 'quantity' ? { quantity } : { amount }),
        ...(replaces ? { replacesId: replaces } : {}),
      };
      const tx = side === 'BUY' ? await session.services.investments.recordBuy(session.ctx, input) : await session.services.investments.recordSell(session.ctx, input);
      hapticSuccess();
      toast({
        message: `${side === 'BUY' ? 'Compra' : 'Venta'} ${replaces ? 'corregida' : 'registrada'} · ${symbol.toUpperCase()}`,
        ...(replaces ? {} : { action: { label: 'Deshacer', onPress: () => void session.services.investments.deleteTransaction(session.ctx, tx.id).then(session.refresh) } }),
      });
      session.refresh();
      goBack();
    } catch (e) {
      if (isDomainError(e, 'INSUFFICIENT_BROKER_CASH')) {
        setCashWarning(BigInt(String(e.details?.shortfallMinor ?? '0')));
      } else {
        setError(errorMessage(e));
      }
    } finally {
      setBusy(false);
    }
  };

  if (brokers.length === 0) {
    return (
      <Screen back title={side === 'BUY' ? 'Comprar acción' : 'Vender acción'}>
        <Card>
          <Text variant="heading">Necesitas una cuenta de inversión</Text>
          <Text tone="muted">Crea una cuenta tipo Brokerage (por ejemplo GBM o Interactive Brokers) para registrar compras y ventas.</Text>
          <Button label="Crear cuenta de brokerage" onPress={() => router.replace({ pathname: '/accounts/new', params: { type: 'BROKERAGE' } } as never)} />
        </Card>
      </Screen>
    );
  }

  const title = replaces ? (side === 'BUY' ? 'Corregir compra' : 'Corregir venta') : side === 'BUY' ? 'Comprar acción' : 'Vender acción';
  return (
    <Screen
      back
      title={title}
      footer={
        cashWarning !== null ? (
          <View style={{ gap: space.sm }}>
            <Banner tone="warning">
              El efectivo del broker quedaría negativo por{' '}
              <Amount minor={cashWarning} currency={currency} variant="caption" tone="warning" />. ¿Olvidaste registrar el depósito? Si es una posición previa, puedes registrarla de todos modos.
            </Banner>
            <Button label="Registrar de todos modos" busy={busy} onPress={() => void save(true)} />
            <Button kind="secondary" label="Registrar depósito primero" onPress={() => router.push({ pathname: '/transfer/new', params: { to: accountId ?? '' } } as never)} />
          </View>
        ) : (
          <Button label={replaces ? 'Guardar corrección' : side === 'BUY' ? 'Registrar compra' : 'Registrar venta'} busy={busy} disabled={!symbol || !price || (!quantity && !amount)} onPress={() => void save()} />
        )
      }
    >
      <Field label="Ticker">
        <Input value={symbol} onChangeText={(t) => (setSymbol(t.toUpperCase()), setAssetName(null))} autoFocus={!symbol} autoCapitalize="characters" autoCorrect={false} placeholder="NBIS" accessibilityLabel="Ticker" />
      </Field>
      {suggestions.length > 0 ? (
        <Select label="Mis activos" placeholder={ownedHint} value={suggestions.some((a) => a!.symbol === symbol) ? symbol : null} onChange={(v) => v && setSymbol(v)} options={suggestions.map((a) => ({ id: a!.symbol, label: `${a!.isFavorite ? '★ ' : ''}${a!.symbol}`, subtitle: a!.name }))} />
      ) : null}
      {side === 'BUY' && symbol.trim() && !asset && !assetName ? (
        <TickerSuggestions
          query={symbol.trim().toUpperCase()}
          options={tickerOptions}
          searching={lookup.searching}
          failed={lookup.searchFailed}
          paired={lookup.paired}
          onPick={(o) => {
            setSymbol(o.symbol);
            setAssetName(o.name);
            if (o.match?.type && /ETF|ETP/i.test(o.match.type)) setAssetType('ETF');
          }}
        />
      ) : null}
      {assetName && !asset ? <Text variant="caption" tone="muted">{assetName}</Text> : null}
      {lookup.quote && lookup.quote.currency === currency ? (
        <Row style={{ justifyContent: 'space-between' }}>
          <Text variant="caption" tone="muted" style={{ flex: 1 }}>
            Precio de mercado: ${lookup.quote.price} {lookup.quote.currency}
            {lookup.quote.changePercent != null ? ` (${lookup.quote.changePercent >= 0 ? '+' : ''}${lookup.quote.changePercent.toFixed(2)}% hoy)` : ''}
          </Text>
          <Chip label="Usar" selected={price === lookup.quote.price} onPress={() => setPrice(lookup.quote!.price)} />
        </Row>
      ) : null}
      {side === 'BUY' && symbol && !asset ? (
        <Field label="Tipo de activo" hint={`${symbol} se agregará a tus activos.`}>
          <Select label="Tipo de activo" value={assetType} onChange={(v) => v && setAssetType(v)} options={[{ id: 'STOCK' as const, label: 'Acción' }, { id: 'ETF' as const, label: 'ETF' }]} />
        </Field>
      ) : null}
      {side === 'SELL' && position ? (
        <Text variant="caption" tone="muted">Tienes {formatQuantity(position.quantity)} {symbol}.</Text>
      ) : null}
      {side === 'BUY' ? (
        <Segmented
          options={[
            { value: 'quantity', label: 'Por cantidad' },
            { value: 'amount', label: 'Por monto' },
          ]}
          value={mode}
          onChange={setMode}
        />
      ) : null}
      <Row gap={space.md}>
        <View style={{ flex: 1 }}>
          {mode === 'quantity' ? (
            <Field label="Cantidad">
              <QuantityInput value={quantity} onChange={setQuantity} />
            </Field>
          ) : (
            <Field label={`Monto (${currency})`}>
              <QuantityInput value={amount} onChange={setAmount} placeholder="200" accessibilityLabel="Monto a invertir" />
            </Field>
          )}
        </View>
        <View style={{ flex: 1 }}>
          <Field label={`Precio (${currency})`}>
            <QuantityInput value={price} onChange={setPrice} placeholder="239" accessibilityLabel="Precio por acción" />
          </Field>
        </View>
      </Row>
      {replaces ? <Banner tone="accent">Estás corrigiendo una operación: al guardar, reemplaza a la original.</Banner> : null}
      {side === 'SELL' && position ? <Button kind="ghost" label={`Vender todo (${formatQuantity(position.quantity)})`} onPress={() => setQuantity(formatQuantity(position.quantity).replace(/,/g, ''))} /> : null}
      <Field label="Comisión" hint="Opcional. Se suma al costo en compras y se descuenta en ventas.">
        <MoneyInput value={fees} onChange={setFees} currency={currency} accessibilityLabel="Comisión" />
      </Field>
      {brokers.length > 1 ? (
        <Field label="Cuenta">
          <AccountPicker accounts={brokers} value={accountId} onChange={setAccountId} />
        </Field>
      ) : null}
      <Field label="Fecha">
        <DatePicker value={date} onChange={setDate} today={day} />
      </Field>

      {gross !== null && qty !== null ? (
        <Card>
          <Text variant="label" tone="muted">Resumen</Text>
          <Text>
            {symbol} · {formatQuantity(qty)} × ${price} = <Amount minor={gross} currency={currency} />
          </Text>
          {side === 'BUY' && fees ? (
            <Text tone="muted">Desembolso total: <Amount minor={gross + (parseMoneySafe(fees, currency) ?? 0n)} currency={currency} /></Text>
          ) : null}
          {preview ? (
            <>
              <Text tone="muted">Costo FIFO correspondiente: <Amount minor={preview.costMinor} currency={currency} /></Text>
              <Text tone="muted">Venta neta: <Amount minor={preview.proceedsMinor} currency={currency} /></Text>
              <Text variant="heading" tone={preview.gainMinor < 0n ? 'negative' : 'positive'}>
                Ganancia: <Amount minor={preview.gainMinor} currency={currency} signed variant="heading" tone={preview.gainMinor < 0n ? 'negative' : 'positive'} /> ({formatPercent(preview.gainRatio)})
              </Text>
            </>
          ) : null}
        </Card>
      ) : null}
      {calcError ? <Banner tone="warning">{calcError}</Banner> : null}
      {error ? <Banner tone="negative">{error}</Banner> : null}
      <Text variant="caption" tone="faint">Siena registra operaciones que ya hiciste en tu broker; no ejecuta órdenes.</Text>
    </Screen>
  );
}

function parseMoneySafe(v: string, currency: string): bigint | null {
  try {
    return parseMoney(v, currency).amountMinor;
  } catch {
    return null;
  }
}
