import { View } from 'react-native';
import { useSession } from '../data/session';
import { ADD_ACTIONS, DEFAULT_ADD_MENU } from '../features/add-menu';
import { Button, Card, Divider, IconButton, Row, Screen, Text, Toggle } from '../ui/primitives';

/** Show/hide and reorder the "+" menu actions (spec §7). Stored on this device. */
export default function AddMenuSettings() {
  const session = useSession();
  const order = session.prefs.addMenu ?? DEFAULT_ADD_MENU;
  const hidden = ADD_ACTIONS.filter((a) => !order.includes(a.id));
  const save = (next: string[]) => session.setPref('addMenu', next);
  const move = (id: string, delta: -1 | 1) => {
    const i = order.indexOf(id);
    const j = i + delta;
    if (j < 0 || j >= order.length) return;
    const next = [...order];
    [next[i], next[j]] = [next[j]!, next[i]!];
    save(next);
  };
  return (
    <Screen back title="Menú +">
      <Text tone="muted">Elige qué acciones aparecen al tocar + y en qué orden.</Text>
      <Card>
        {order.map((id, i) => {
          const a = ADD_ACTIONS.find((x) => x.id === id);
          if (!a) return null;
          return (
            <View key={id}>
              {i > 0 ? <Divider /> : null}
              <Row style={{ minHeight: 52 }}>
                <View style={{ flex: 1 }}>
                  <Text>{a.label}</Text>
                  {a.soon ? <Text variant="caption" tone="faint">{a.soon}</Text> : null}
                </View>
                <IconButton icon="up" label={`Subir ${a.label}`} onPress={() => move(id, -1)} />
                <IconButton icon="down" label={`Bajar ${a.label}`} onPress={() => move(id, 1)} />
                <Toggle value accessibilityLabel={`Mostrar ${a.label}`} disabled={order.length <= 1} onValueChange={() => save(order.filter((x) => x !== id))} />
              </Row>
            </View>
          );
        })}
      </Card>
      {hidden.length > 0 ? (
        <Card>
          <Text variant="label" tone="muted">Ocultas</Text>
          {hidden.map((a) => (
            <Row key={a.id} style={{ minHeight: 52 }}>
              <Text style={{ flex: 1 }}>{a.label}</Text>
              <Toggle value={false} accessibilityLabel={`Mostrar ${a.label}`} onValueChange={() => save([...order, a.id])} />
            </Row>
          ))}
        </Card>
      ) : null}
      <Button kind="ghost" label="Restablecer" onPress={() => session.setPref('addMenu', null)} />
    </Screen>
  );
}
