import { useState } from 'react';
import { assetIdentitySchema, DomainError } from '@siena/domain';
import { useReady } from '../data/session';
import { errorMessage } from '../data/errors';
import { Banner, Button, Card, Chip, ChipGroup, Input, Text } from '../ui/primitives';

/** Catalog registration only: no trade, quote, provider mapping or model call. */
export function ResearchCandidateForm({ onRegistered }: { onRegistered?: (assetId: string) => void }) {
  const session = useReady();
  const [open, setOpen] = useState(false);
  const [symbol, setSymbol] = useState('');
  const [name, setName] = useState('');
  const [market, setMarket] = useState('');
  const [currency, setCurrency] = useState('');
  const [isin, setIsin] = useState('');
  const [assetType, setAssetType] = useState<'STOCK' | 'ETF'>('STOCK');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  async function register() {
    if (busy || session.workspace.kind !== 'PERSONAL') return;
    setBusy(true);
    setMessage(null);
    try {
      const ticker = symbol.trim().toUpperCase();
      if (market.trim().toUpperCase() === 'SIC') throw new DomainError('VALIDATION_FAILED', 'Indica la bolsa original. SIC es un mecanismo de operación, no una bolsa original.');
      const parsed = assetIdentitySchema.safeParse({ originalMarket: market, originalTicker: ticker,
        underlyingCurrency: currency.trim().toUpperCase(), isin: isin.trim().toUpperCase() || null,
        providerMappings: [], holdings: [] });
      if (!parsed.success) throw new DomainError('VALIDATION_FAILED', 'Revisa ticker, bolsa original, moneda e ISIN. No se registró la candidata.');
      const identity = parsed.data;
      // Never rewrite an existing holding's name, identity, mappings or venue via this form.
      const existing = (await session.services.investments.listAssets(session.ctx)).find(a =>
        a.symbol === ticker && a.currency === identity.underlyingCurrency &&
        (a.exchange === identity.originalMarket || a.exchange === null));
      if (existing) throw new DomainError('CONFLICT', 'Este activo ya está registrado. Selecciónalo en el catálogo; su identidad debe revisarse por separado.');
      const asset = await session.services.investments.upsertAsset(session.ctx, {
        symbol: ticker, name: name.trim() || ticker, assetType, currency: identity.underlyingCurrency, identity,
      });
      session.refresh();
      onRegistered?.(asset.id);
      setOpen(false);
      setSymbol(''); setName(''); setMarket(''); setCurrency(''); setIsin('');
      setMessage(`${asset.symbol} registrado para investigación. No se registró una compra ni un precio. Sincroniza para utilizarlo en el relay.`);
    } catch (error) {
      setMessage(errorMessage(error, 'No pudimos registrar la candidata. Revisa ticker, bolsa original, moneda e ISIN.'));
    } finally { setBusy(false); }
  }

  if (session.workspace.kind !== 'PERSONAL') return null;
  return <Card>
    <Text variant="heading">Candidatas fuera del portafolio</Text>
    <Text tone="muted">Registra acciones o ETFs para investigar sin comprarlos. La identidad es declarada por ti; no equivale a datos verificados de un proveedor.</Text>
    {message ? <Banner>{message}</Banner> : null}
    {!open ? <Button label="Añadir candidata sin compra" kind="secondary" onPress={() => { setMessage(null); setOpen(true); }} /> : <>
      <Input accessibilityLabel="Ticker de candidata" placeholder="Ticker original" value={symbol} onChangeText={setSymbol} editable={!busy} />
      <Input accessibilityLabel="Nombre de candidata" placeholder="Nombre (opcional)" value={name} onChangeText={setName} editable={!busy} />
      <Input accessibilityLabel="Bolsa original de candidata" placeholder="Bolsa original, por ejemplo NASDAQ o BMV" value={market} onChangeText={setMarket} editable={!busy} />
      <Text variant="caption">SIC es un mecanismo de operación, no una bolsa original. Esta ficha registra el listado original; no crea una representación local SIC ni una posición.</Text>
      <Input accessibilityLabel="Moneda de candidata" placeholder="Moneda del listado original: USD, MXN…" value={currency} onChangeText={setCurrency} editable={!busy} />
      <Input accessibilityLabel="ISIN de candidata" placeholder="ISIN (opcional)" value={isin} onChangeText={setIsin} editable={!busy} />
      <ChipGroup>{(['STOCK', 'ETF'] as const).map(type => <Chip key={type} label={type === 'STOCK' ? 'Acción' : 'ETF'} selected={assetType === type} onPress={() => { if (!busy) setAssetType(type); }} />)}</ChipGroup>
      <Button label="Confirmar registro de candidata" busy={busy} disabled={!symbol.trim() || !market.trim() || !currency.trim()} onPress={() => void register()} />
      <Button label="Cancelar registro" kind="secondary" disabled={busy} onPress={() => setOpen(false)} />
    </>}
  </Card>;
}
