import { router } from 'expo-router';
import { View } from 'react-native';
import { errorMessage } from '../data/errors';
import { formatShortDate } from '../data/format';
import { useData } from '../data/session';
import { aiUsage } from '../features/shortcuts-relay';
import type { IconName } from '../ui/Icon';
import { Icon } from '../ui/Icon';
import { Banner, Button, Card, Divider, LoadFailed, Loading, ProgressBar, Row, Screen, SectionTitle, Text } from '../ui/primitives';
import { radius, space, usePalette } from '../ui/theme';

/**
 * «Uso de IA»: how many AI uses this account has left this month (counted by
 * the server), what counts and when it renews. Siena+ has more; in this phase
 * an administrator gives it.
 */
export default function AiUsageScreen() {
  const p = usePalette();
  const { data, error, reload: reloadData } = useData(() => aiUsage(), []);

  if (error) return <Screen back title="Uso de IA"><Banner tone="warning">{errorMessage(error)}</Banner></Screen>;
  if (!data) return <Screen back title="Uso de IA">{error ? <LoadFailed onRetry={reloadData} /> : <Loading />}</Screen>;

  const unlimited = data.quota === null;
  const ratio = unlimited || data.quota === 0 ? 0 : Math.min(1, data.used / data.quota!);
  const left = unlimited ? null : Math.max(0, data.quota! - data.used);
  const plus = data.plan === 'PLUS';
  const uses = (n: number) => (n === 1 ? '1 uso' : `${n} usos`);
  const items: { icon: IconName; title: string; body: string; cost: number }[] = [
    { icon: 'spark', title: 'Registro por frase', body: 'Escribe o dicta varios movimientos a la vez.', cost: data.costs.parse },
    { icon: 'doc', title: 'Escanear recibo', body: 'Foto de un ticket o factura (envía una imagen).', cost: data.costs.receipt },
    { icon: 'spark', title: 'Pregúntale a Siena', body: 'Cada pregunta al asistente.', cost: data.costs.ask },
    ...(data.costs.statement ? [{ icon: 'download' as IconName, title: 'Estado de cuenta en PDF', body: 'Leer los movimientos del PDF que descargas de tu banco.', cost: data.costs.statement }] : []),
  ];

  return (
    <Screen back title="Uso de IA">
      {!data.available ? <Banner tone="warning">Tu servidor aún no tiene la IA configurada.</Banner> : null}
      {data.paused ? <Banner tone="warning">🔒 La IA está en pausa temporalmente por quien administra el servidor. No se cuenta ningún uso mientras tanto.</Banner> : null}
      <Card>
        <Row style={{ justifyContent: 'space-between' }}>
          <Text variant="label" tone="muted">USO DE IA ESTE MES</Text>
          <View style={{ paddingHorizontal: 10, paddingVertical: 3, borderRadius: 999, backgroundColor: plus ? p.accent : p.surface2 }}>
            <Text variant="caption" style={{ fontWeight: '800', color: plus ? p.accentText : p.textMuted }}>{plus ? 'Siena+' : 'Plan gratis'}</Text>
          </View>
        </Row>
        {unlimited ? (
          <>
            <Text variant="display">Sin límite</Text>
            <Text tone="muted">Administras este servidor: tu uso de IA no tiene tope. Llevas {uses(data.used)} este mes.</Text>
          </>
        ) : (
          <>
            <Row style={{ alignItems: 'flex-end' }} gap={space.xs}>
              <Text variant="display">{data.used}</Text>
              <Text tone="muted" style={{ marginBottom: 6 }}>de {data.quota} usos</Text>
            </Row>
            <ProgressBar value={ratio} tone={ratio >= 1 ? 'negative' : ratio >= 0.8 ? 'warning' : 'accent'} />
            <Text tone={left === 0 ? 'negative' : 'muted'}>
              {left === 0 ? 'Ya usaste todos los de este mes.' : `Te quedan ${uses(left!)}.`} Se renuevan el {formatShortDate(data.resetsOn)}.
            </Text>
          </>
        )}
        {plus && data.planUntil ? <Text variant="caption" tone="muted">Siena+ activo hasta el {formatShortDate(data.planUntil)}.</Text> : null}
      </Card>

      <SectionTitle title="Qué cuenta" />
      <Card>
        {items.map((it, i) => (
          <View key={it.title}>
            {i > 0 ? <Divider /> : null}
            <Row style={{ paddingVertical: space.sm }} gap={space.md}>
              <View style={{ width: 40, height: 40, borderRadius: radius.md, backgroundColor: p.surface2, alignItems: 'center', justifyContent: 'center' }}>
                <Icon name={it.icon} color={p.accentInk} size={20} />
              </View>
              <View style={{ flex: 1 }}>
                <Text variant="label">{it.title}</Text>
                <Text variant="caption" tone="muted">{it.body}</Text>
              </View>
              <Text variant="label" tone="muted">{uses(it.cost)}</Text>
            </Row>
          </View>
        ))}
      </Card>
      <Text variant="caption" tone="faint">
        Todo lo demás es gratis y sin límite: registrar a mano, Gasto rápido, Frecuentes, compras de Apple Pay, la categorización automática (aprende de ti sin IA), presupuestos y reportes. Solo se cuenta cuántas veces usas la IA, nunca lo que escribes.
      </Text>

      {!unlimited && !plus ? (
        <Card>
          <Row gap={space.md}>
            <Icon name="spark" color={p.accentInk} />
            <Text variant="heading">Siena+</Text>
          </Row>
          <Text tone="muted">Más usos de IA cada mes para registrar por frase, escanear recibos y preguntarle a Siena.</Text>
          <Button icon="spark" label="Conocer Siena+" onPress={() => router.push('/siena-plus' as never)} />
        </Card>
      ) : null}
    </Screen>
  );
}
