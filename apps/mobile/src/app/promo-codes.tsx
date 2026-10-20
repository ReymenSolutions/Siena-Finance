import { useState } from 'react';
import { View } from 'react-native';
import { errorMessage } from '../data/errors';
import { formatShortDate } from '../data/format';
import { useData } from '../data/session';
import type { PromoCode } from '../features/shortcuts-relay';
import { authCall } from '../features/shortcuts-relay';
import { CopyButton } from '../ui/copy-button';
import { ConfirmSheet, Sheet, useToast } from '../ui/feedback';
import { Banner, Button, Card, Chip, ChipGroup, Divider, EmptyState, Field, Input, LoadFailed, Loading, Row, Screen, Text } from '../ui/primitives';
import { space } from '../ui/theme';

const DAY_OPTIONS = [7, 30, 90, 365] as const;

/**
 * «Códigos promocionales» (administrators): codes that give days of Siena+,
 * how many times they can be used and until when. Share one; each account can
 * use it once.
 */
export default function PromoCodes() {
  const toast = useToast();
  const [version, setVersion] = useState(0);
  const { data, error, reload: reloadData } = useData(() => authCall<{ codes: PromoCode[] }>('/promo-codes'), [version]);
  const [creating, setCreating] = useState(false);
  const [created, setCreated] = useState<PromoCode | null>(null);
  const [disabling, setDisabling] = useState<PromoCode | null>(null);

  if (error) return <Screen back title="Códigos promocionales"><Banner tone="negative">{errorMessage(error)}</Banner></Screen>;
  if (!data) return <Screen back title="Códigos promocionales">{error ? <LoadFailed onRetry={reloadData} /> : <Loading />}</Screen>;

  return (
    <Screen back title="Códigos promocionales">
      <Text tone="muted">Cada código da días de Siena+. Compártelo con quien quieras; cada cuenta puede usarlo una vez, y se canjea en Más → Siena+.</Text>
      <Button icon="plus" label="Crear código" onPress={() => setCreating(true)} />
      {data.codes.length === 0 ? (
        <EmptyState title="Sin códigos todavía" message="Crea uno para regalar Siena+ a tus amigos o a quienes prueban Siena." />
      ) : (
        <Card>
          {data.codes.map((c, i) => (
            <View key={c.code} style={{ gap: 4, opacity: c.active ? 1 : 0.55 }}>
              {i > 0 ? <Divider /> : null}
              <Row style={{ justifyContent: 'space-between' }}>
                <Text variant="heading" style={{ fontFamily: 'monospace' }}>{c.code}</Text>
                <Text variant="caption" tone={c.active ? 'accent' : 'muted'}>{c.disabled ? 'Desactivado' : c.active ? 'Activo' : 'Agotado o vencido'}</Text>
              </Row>
              <Text variant="caption" tone="muted">
                {c.days} {c.days === 1 ? 'día' : 'días'} de Siena+ · {c.uses}
                {c.maxUses === null ? ' usos' : ` de ${c.maxUses} usos`}
                {c.expiresOn ? ` · vence el ${formatShortDate(c.expiresOn)}` : ''}
                {c.note ? ` · ${c.note}` : ''}
              </Text>
              {c.active ? (
                <Row>
                  <View style={{ flex: 1 }}>
                    <CopyButton text={c.code} label="Copiar" copiedLabel="Código copiado" />
                  </View>
                  <Button kind="ghost" label="Desactivar" onPress={() => setDisabling(c)} />
                </Row>
              ) : null}
            </View>
          ))}
        </Card>
      )}

      {creating ? (
        <CreateSheet
          onClose={() => setCreating(false)}
          onDone={(promo) => {
            setCreating(false);
            setCreated(promo);
            setVersion((v) => v + 1);
          }}
        />
      ) : null}
      <Sheet visible={created !== null} onClose={() => setCreated(null)} title="Código creado">
        <Text variant="display" style={{ textAlign: 'center', fontFamily: 'monospace' }}>{created?.code}</Text>
        <Text tone="muted" style={{ textAlign: 'center' }}>
          {created ? `${created.days} días de Siena+${created.maxUses === null ? '' : ` · hasta ${created.maxUses} ${created.maxUses === 1 ? 'uso' : 'usos'}`}` : ''}
        </Text>
        <CopyButton text={created?.code ?? ''} label="Copiar código" copiedLabel="Código copiado" />
      </Sheet>
      <ConfirmSheet
        visible={disabling !== null}
        title={`¿Desactivar ${disabling?.code ?? ''}?`}
        message="Ya no se podrá canjear. Quien ya lo usó conserva sus días de Siena+."
        confirmLabel="Desactivar"
        onClose={() => setDisabling(null)}
        onConfirm={() => {
          const code = disabling!.code;
          setDisabling(null);
          void authCall(`/promo-codes/${code}`, { method: 'DELETE' })
            .then(() => (setVersion((v) => v + 1), toast({ message: 'Código desactivado' })))
            .catch((e: unknown) => toast({ message: errorMessage(e) }));
        }}
      />
    </Screen>
  );
}

function CreateSheet({ onClose, onDone }: { onClose: () => void; onDone: (p: PromoCode) => void }) {
  const [days, setDays] = useState('30');
  const [maxUses, setMaxUses] = useState('');
  const [expiresOn, setExpiresOn] = useState('');
  const [code, setCode] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const daysOk = /^\d{1,4}$/.test(days.trim()) && Number(days) > 0;
  const usesOk = maxUses.trim() === '' || (/^\d{1,6}$/.test(maxUses.trim()) && Number(maxUses) > 0);
  const dateOk = expiresOn.trim() === '' || /^\d{4}-\d{2}-\d{2}$/.test(expiresOn.trim());
  const codeOk = code.trim() === '' || /^[A-Za-z0-9-]{4,32}$/.test(code.trim());
  const create = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await authCall<{ promo: PromoCode }>('/promo-codes', {
        method: 'POST',
        body: {
          days: Number(days),
          maxUses: maxUses.trim() ? Number(maxUses) : null,
          expiresOn: expiresOn.trim() || null,
          note: note.trim() || null,
          ...(code.trim() ? { code: code.trim() } : {}),
        },
      });
      onDone(r.promo);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Sheet visible onClose={onClose} title="Crear código">
      <Field label="Días de Siena+">
        <ChipGroup>
          {DAY_OPTIONS.map((d) => (
            <Chip key={d} label={d === 365 ? '1 año' : `${d} días`} selected={days === String(d)} onPress={() => setDays(String(d))} />
          ))}
        </ChipGroup>
        <Input value={days} onChangeText={setDays} keyboardType="number-pad" accessibilityLabel="Días de Siena+" style={{ marginTop: space.sm }} />
      </Field>
      <Field label="Usos máximos (opcional)" hint="Cuántas cuentas pueden canjearlo. Vacío: sin límite." error={usesOk ? undefined : 'Escribe un número entero'}>
        <Input value={maxUses} onChangeText={setMaxUses} keyboardType="number-pad" placeholder="Sin límite" accessibilityLabel="Usos máximos" />
      </Field>
      <Field label="Vence (opcional)" hint="AAAA-MM-DD. Después ya no se puede canjear." error={dateOk ? undefined : 'Usa el formato AAAA-MM-DD'}>
        <Input value={expiresOn} onChangeText={setExpiresOn} placeholder="2026-12-31" autoCapitalize="none" accessibilityLabel="Vence" />
      </Field>
      <Field label="Código propio (opcional)" hint="Vacío: se genera uno como SIENA-7KQ2MX." error={codeOk ? undefined : 'De 4 a 32 letras, números o guiones'}>
        <Input value={code} onChangeText={(t) => setCode(t.toUpperCase())} placeholder="BIENVENIDA" autoCapitalize="characters" autoCorrect={false} accessibilityLabel="Código propio" />
      </Field>
      <Field label="Nota (opcional)" hint="Para ti: a quién se lo diste.">
        <Input value={note} onChangeText={setNote} placeholder="Amigos de la oficina" maxLength={80} accessibilityLabel="Nota" />
      </Field>
      {error ? <Banner tone="negative">{error}</Banner> : null}
      <Button label="Crear código" busy={busy} disabled={!daysOk || !usesOk || !dateOk || !codeOk || busy} onPress={() => void create()} />
    </Sheet>
  );
}
