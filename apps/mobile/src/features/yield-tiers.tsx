import type { Account } from '@siena/domain';
import { diffDays, estimateYield, formatMinor } from '@siena/domain';
import { View } from 'react-native';
import { formatLongDate } from '../data/format';
import { Amount, MoneyInput } from '../ui/money';
import { Banner, Button, Card, Divider, Field, IconButton, Input, Row, Text } from '../ui/primitives';
import { space } from '../ui/theme';
import { today } from './lookups';

/** A tier as the form edits it: «hasta» empty means no limit (only the last one). */
export interface TierDraft {
  readonly upTo: string;
  readonly rate: string;
}

const pct = (bps: number) => `${(bps / 100).toLocaleString('es-MX', { maximumFractionDigits: 2 })}%`;

export function draftsFrom(account: Account | undefined): TierDraft[] {
  return (account?.yieldTiers ?? []).map((t) => ({ upTo: t.upToMinor === null ? '' : formatMinor(t.upToMinor, account!.currency), rate: String(t.rateBps / 100) }));
}

/** For the service: null when nothing is filled in. */
export function tiersInput(drafts: readonly TierDraft[]): { upTo: string | null; rate: string }[] | null {
  const filled = drafts.filter((d) => d.rate.trim() !== '' || d.upTo.trim() !== '');
  if (filled.length === 0) return null;
  return filled.map((d) => ({ upTo: d.upTo.trim() === '' ? null : d.upTo, rate: d.rate.trim().replace(',', '.') }));
}

/**
 * «Rendimiento»: what the account pays, by balance tiers. Nu, for example:
 * up to $25,000 at 13%, the rest at 6.8%. Rates change: edit them here.
 */
export function YieldTiersEditor({ drafts, onChange, currency }: { drafts: TierDraft[]; onChange: (d: TierDraft[]) => void; currency: string }) {
  const set = (i: number, patch: Partial<TierDraft>) => onChange(drafts.map((d, j) => (j === i ? { ...d, ...patch } : d)));
  return (
    <View style={{ gap: space.sm }}>
      <Text variant="heading">Rendimiento anual</Text>
      <Text variant="caption" tone="muted">
        Por tramos, como lo pagan las SOFIPOs y bancos digitales. Ejemplo: hasta $25,000 al 13% y lo que pase de ahí al 6.8%. Deja «Hasta» vacío en el último tramo para
        «todo lo demás». Las tasas cambian: edítalas cuando tu institución las actualice.
      </Text>
      {drafts.map((d, i) => {
        const last = i === drafts.length - 1;
        return (
          <Card key={i}>
            <Row style={{ justifyContent: 'space-between' }}>
              <Text variant="label" tone="muted">Tramo {i + 1}</Text>
              <IconButton icon="trash" label={`Quitar tramo ${i + 1}`} onPress={() => onChange(drafts.filter((_, j) => j !== i))} />
            </Row>
            <Field label={i === 0 ? 'Hasta' : 'Hasta (saldo total)'} hint={last ? 'Vacío: sin límite, aplica a todo lo demás' : undefined}>
              <MoneyInput value={d.upTo} onChange={(v) => set(i, { upTo: v })} currency={currency} accessibilityLabel={`Hasta, tramo ${i + 1}`} />
            </Field>
            <Field label="Tasa anual %">
              <Input
                value={d.rate}
                onChangeText={(t) => set(i, { rate: t.replace(/[^\d.,]/g, '').slice(0, 6) })}
                keyboardType="decimal-pad"
                placeholder={i === 0 ? '13' : '6.8'}
                accessibilityLabel={`Tasa anual, tramo ${i + 1}`}
              />
            </Field>
          </Card>
        );
      })}
      {drafts.length < 5 ? (
        <Button kind="ghost" icon="plus" label={drafts.length === 0 ? 'Agregar tasa de rendimiento' : 'Agregar otro tramo'} onPress={() => onChange([...drafts, { upTo: '', rate: '' }])} />
      ) : null}
    </View>
  );
}

/** Estimated yield at today's balance, on the account screen. */
export function YieldCard({ account, balanceMinor, onEdit }: { account: Account; balanceMinor: bigint; onEdit: () => void }) {
  if (!account.yieldTiers) {
    return account.type === 'HIGH_YIELD' ? <Banner>Agrega la tasa de rendimiento (Editar cuenta) para ver cuánto te genera al mes.</Banner> : null;
  }
  const e = estimateYield(balanceMinor, account.yieldTiers);
  const age = account.yieldRatesOn ? diffDays(account.yieldRatesOn, today()) : null;
  return (
    <Card>
      <Text variant="label" tone="muted">Rendimiento estimado</Text>
      <Row style={{ alignItems: 'baseline', gap: space.xs }}>
        <Amount minor={e.monthlyMinor} currency={account.currency} variant="title" tone="positive" />
        <Text tone="muted">al mes</Text>
      </Row>
      <Text variant="caption" tone="muted">
        <Amount minor={e.annualMinor} currency={account.currency} variant="caption" tone="muted" /> al año · tasa efectiva {pct(e.effectiveRateBps)} sobre tu saldo
      </Text>
      <Divider />
      {e.tiers.map((t, i) => (
        <Row key={i} style={{ justifyContent: 'space-between' }}>
          <Text variant="caption" tone="muted">
            {t.toMinor === null ? (
              i === 0 ? 'Todo el saldo' : 'Lo demás'
            ) : (
              <>
                {i === 0 ? 'Hasta ' : 'De '}
                {i === 0 ? null : <Amount minor={t.fromMinor} currency={account.currency} variant="caption" tone="muted" />}
                {i === 0 ? null : ' a '}
                <Amount minor={t.toMinor} currency={account.currency} variant="caption" tone="muted" />
              </>
            )}{' '}
            al {pct(t.rateBps)}
          </Text>
          <Text variant="caption">
            <Amount minor={t.annualMinor} currency={account.currency} variant="caption" />/año
          </Text>
        </Row>
      ))}
      <Text variant="caption" tone="faint">
        Aproximado y antes de impuestos: tu institución calcula a diario y las tasas cambian.
        {account.yieldRatesOn ? ` Tasas capturadas el ${formatLongDate(account.yieldRatesOn)}.` : ''}
      </Text>
      {age !== null && age > 60 ? <Text variant="caption" tone="warning">Hace más de 2 meses que no actualizas estas tasas: revisa si cambiaron.</Text> : null}
      <Button kind="ghost" label="Actualizar tasas" onPress={onEdit} />
    </Card>
  );
}
