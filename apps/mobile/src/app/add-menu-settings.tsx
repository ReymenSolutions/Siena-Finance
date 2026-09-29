import { View } from 'react-native';
import { useSession } from '../data/session';
import { ADD_ACTIONS, addMenuOrder, addMenuToSave } from '../features/add-menu';
import { Button, Card, IconButton, Row, Screen, Text, Toggle } from '../ui/primitives';
import { ReorderList } from '../ui/ReorderList';

/** Show/hide and reorder the "+" menu actions (spec §7). Stored on this device. */
export default function AddMenuSettings() {
  const session = useSession();
  const order = addMenuOrder(session.prefs.addMenu);
  const hidden = ADD_ACTIONS.filter((a) => !order.includes(a.id));
  const save = (next: string[]) => session.setPref('addMenu', addMenuToSave(next));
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
      <Text variant="caption" tone="faint">Arrastra ≡ para cambiar el orden.</Text>
      <Card>
        <ReorderList
          items={order.filter((id) => ADD_ACTIONS.some((a) => a.id === id))}
          keyOf={(id) => id}
          labelOf={(id) => ADD_ACTIONS.find((a) => a.id === id)!.label}
          onMove={(from, to) => {
            const next = order.filter((id) => ADD_ACTIONS.some((a) => a.id === id));
            const [moved] = next.splice(from, 1);
            next.splice(to, 0, moved!);
            save(next);
          }}
          renderRow={(id) => {
            const a = ADD_ACTIONS.find((x) => x.id === id)!;
            return (
              <Row>
                <View style={{ flex: 1 }}>
                  <Text>{a.label}</Text>
                  {a.soon ? <Text variant="caption" tone="faint">{a.soon}</Text> : null}
                </View>
                <IconButton icon="up" label={`Subir ${a.label}`} onPress={() => move(id, -1)} />
                <IconButton icon="down" label={`Bajar ${a.label}`} onPress={() => move(id, 1)} />
                <Toggle value accessibilityLabel={`Mostrar ${a.label}`} disabled={order.length <= 1} onValueChange={() => save(order.filter((x) => x !== id))} />
              </Row>
            );
          }}
        />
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
