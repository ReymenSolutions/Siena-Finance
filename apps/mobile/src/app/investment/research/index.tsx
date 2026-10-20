import { MultiSelect } from '../../../ui/select';
import { router } from 'expo-router';
import { useState } from 'react';
import { useData, useReady } from '../../../data/session';
import { errorMessage } from '../../../data/errors';
import { ResearchCandidateForm } from '../../../features/ResearchCandidateForm';
import { Banner, Button, Card, EmptyState, Input, LoadFailed, Loading, Screen, SectionTitle, Text } from '../../../ui/primitives';

export default function Research() {
  const session = useReady();
  const [query, setQuery] = useState('');
  const [accounts, setAccounts] = useState<string[]>([]);
  const { data, error, reload: reloadData } = useData((s) => s.services.finance.snapshot(s.ctx));
  if (session.workspace.kind !== 'PERSONAL') return <Screen back title="Investigación"><Banner tone="warning">Solo espacios personales.</Banner></Screen>;
  if (error) return <Screen back title="Investigación"><Banner tone="warning">{errorMessage(error)}</Banner></Screen>;
  if (!data) return <Screen back title="Investigación">{error ? <LoadFailed onRetry={reloadData} /> : <Loading />}</Screen>;
  const brokers = data.accounts.filter((a) => a.type === 'BROKERAGE' && a.archivedAt === null && a.deletedAt === null);
  const selected = accounts.filter((id) => brokers.some((a) => a.id === id));
  const assets = data.assets.filter((a) => a.deletedAt === null && `${a.symbol} ${a.name} ${a.identity?.originalMarket ?? a.exchange ?? ''} ${a.currency}`.toLowerCase().includes(query.toLowerCase()));
  return <Screen back title="Investigación">
    <Banner>Abrir Research consume 0 tokens AI. Elige explícitamente las cuentas BROKERAGE de contexto.</Banner>
    <Button label="Investigación temática" onPress={()=>router.push("/investment/research/thematic")}/>
    <ResearchCandidateForm onRegistered={() => setQuery('')} />
    <Button label="Acciones a monitorear" kind="secondary" onPress={() => router.push('/watchlist')} />
    <SectionTitle title="Cuentas" />
    <MultiSelect label="Cuentas de inversión" value={selected} onChange={setAccounts} options={brokers.map((a)=>({id:a.id,label:`${a.name} · ${a.currency}`}))}/>
    {!brokers.length ? <EmptyState title="Sin cuentas BROKERAGE" message="Research requiere una selección de cuentas de inversión personales." /> : null}
    <Input placeholder="Buscar símbolo, nombre o listing" accessibilityLabel="Buscar activo registrado" value={query} onChangeText={setQuery} />
    <Text variant="caption" tone="muted">Catálogo registrado en Siena. No es una búsqueda global del provider.</Text>
    {!assets.length ? <EmptyState title="Sin activos coincidentes" /> : null}
    {assets.map((a) => <Card key={a.id} onPress={selected.length ? () => router.push({ pathname: '/investment/research/[assetId]', params: { assetId: a.id, accounts: JSON.stringify(selected) } }) : undefined} accessibilityLabel={`Research ${a.symbol} ${a.identity?.originalMarket ?? a.exchange ?? 'listing sin resolver'} ${a.currency}`}>
      <Text variant="heading">{a.symbol} · {a.name}</Text><Text tone="muted">{a.identity?.originalMarket ?? a.exchange ?? 'Listing sin resolver'} · {a.currency}</Text>
      {!selected.length ? <Text variant="caption" tone="warning">Selecciona una cuenta para abrir Research.</Text> : null}
    </Card>)}
  </Screen>;
}
