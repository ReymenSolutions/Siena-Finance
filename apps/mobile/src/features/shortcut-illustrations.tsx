import { View } from 'react-native';
import { Text } from '../ui/primitives';
import { radius, space, usePalette } from '../ui/theme';

/**
 * Illustrations of the iOS Shortcuts screens for each step of the Apple Pay
 * guide: a simplified iPhone panel with the element to tap highlighted. Drawn
 * with views (no screenshots), so they follow the theme and Dynamic Type.
 */

interface MockRow {
  readonly label: string;
  readonly detail?: string;
  readonly on?: boolean;
  readonly check?: boolean;
  readonly highlight?: boolean;
}

interface Mock {
  readonly title: string;
  readonly rows?: readonly MockRow[];
  readonly tiles?: readonly MockRow[];
  readonly tabs?: readonly MockRow[];
  readonly caption: string;
}

export function shortcutMocks(triggerName: string, endpoint: string | null): Record<number, Mock> {
  return {
    1: {
      title: 'Pantalla de inicio',
      tiles: [{ label: 'Wallet' }, { label: 'Atajos', highlight: true }, { label: 'Siena' }, { label: 'Fotos' }],
      caption: 'Toca Atajos',
    },
    2: {
      title: 'Automatización',
      rows: [{ label: 'Nueva automatización', detail: '+', highlight: true }],
      tabs: [{ label: 'Atajos' }, { label: 'Automatización', highlight: true }, { label: 'Galería' }],
      caption: 'Pestaña Automatización → Nueva automatización',
    },
    3: {
      title: 'Nueva automatización',
      rows: [{ label: 'Hora del día' }, { label: 'Alarma' }, { label: triggerName, highlight: true }, { label: 'Correo' }, { label: 'Ejecutar inmediatamente', on: true, highlight: true }],
      caption: `Elige «${triggerName}» y «Ejecutar inmediatamente»`,
    },
    4: {
      title: triggerName,
      rows: [{ label: 'Tarjeta de débito', check: true, highlight: true }, { label: 'Tarjeta de crédito', check: true, highlight: true }, { label: 'Otra tarjeta' }],
      caption: 'Marca las tarjetas con las que pagas',
    },
    5: {
      title: 'Entrada del atajo',
      rows: [{ label: 'Importe', detail: 'variable', highlight: true }, { label: 'Comercio', detail: 'variable', highlight: true }, { label: 'Tarjeta', detail: 'no se envía' }, { label: 'Obtener ubicación actual', detail: 'opcional' }],
      caption: 'Usarás Importe y Comercio',
    },
    6: {
      title: 'Obtener contenido de URL',
      rows: [
        { label: 'URL', detail: endpoint ? endpoint.replace(/^https?:\/\//, '') : 'siena.tu-dominio/api/shortcuts/v1/transactions' },
        { label: 'Método', detail: 'POST', highlight: true },
        { label: 'Encabezados', detail: 'Authorization: Bearer …', highlight: true },
        { label: 'Cuerpo', detail: 'JSON', highlight: true },
      ],
      caption: 'Pega la URL, el token y el cuerpo',
    },
    7: {
      title: 'Siena · iOS Shortcuts',
      rows: [{ label: 'Estado', detail: 'Conectado' }, { label: 'Enviar gasto de prueba', highlight: true }],
      caption: 'Envía un gasto de prueba desde Siena',
    },
  };
}

export function ShortcutIllustration({ step, mock }: { step: number; mock: Mock }) {
  const p = usePalette();
  const ring = (on?: boolean) => (on ? { borderWidth: 2, borderColor: p.accent } : { borderWidth: 1, borderColor: 'transparent' });
  return (
    <View
      accessible
      accessibilityLabel={`Ilustración del paso ${step}: ${mock.caption}`}
      style={{ borderRadius: radius.lg, backgroundColor: p.surface2, padding: space.md, gap: space.sm }}
    >
      <View style={{ alignSelf: 'center', width: 64, height: 5, borderRadius: 3, backgroundColor: p.border }} />
      <Text variant="label">{mock.title}</Text>
      {mock.tiles ? (
        <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
          {mock.tiles.map((t) => (
            <View key={t.label} style={{ alignItems: 'center', gap: 4, width: '23%' }}>
              <View style={{ width: 48, height: 48, borderRadius: 12, backgroundColor: t.highlight ? p.accent : p.surface, ...ring(t.highlight) }} />
              <Text variant="caption" tone={t.highlight ? 'default' : 'muted'} numberOfLines={1}>{t.label}</Text>
            </View>
          ))}
        </View>
      ) : null}
      {mock.rows ? (
        <View style={{ borderRadius: radius.md, backgroundColor: p.surface, overflow: 'hidden' }}>
          {mock.rows.map((r, i) => (
            <View
              key={r.label}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                paddingHorizontal: space.md,
                paddingVertical: 10,
                gap: space.sm,
                borderTopWidth: i > 0 ? 1 : 0,
                borderTopColor: p.border,
                ...ring(r.highlight),
                borderRadius: r.highlight ? radius.sm : 0,
              }}
            >
              <Text style={{ flex: 1 }} numberOfLines={1}>{r.label}</Text>
              {r.detail ? <Text variant="caption" tone="muted" numberOfLines={1} style={{ maxWidth: '60%' }}>{r.detail}</Text> : null}
              {r.check ? <Text tone="accent">✓</Text> : null}
              {r.on !== undefined ? (
                <View style={{ width: 38, height: 22, borderRadius: 11, backgroundColor: r.on ? p.accent : p.border, padding: 2, alignItems: r.on ? 'flex-end' : 'flex-start' }}>
                  <View style={{ width: 18, height: 18, borderRadius: 9, backgroundColor: p.surface }} />
                </View>
              ) : null}
            </View>
          ))}
        </View>
      ) : null}
      {mock.tabs ? (
        <View style={{ flexDirection: 'row', justifyContent: 'space-around', paddingTop: space.xs }}>
          {mock.tabs.map((t) => (
            <View key={t.label} style={{ paddingHorizontal: space.sm, paddingVertical: 4, borderRadius: radius.sm, ...ring(t.highlight) }}>
              <Text variant="caption" tone={t.highlight ? 'default' : 'muted'}>{t.label}</Text>
            </View>
          ))}
        </View>
      ) : null}
      <Text variant="caption" tone="muted" style={{ textAlign: 'center' }}>{mock.caption}</Text>
    </View>
  );
}
