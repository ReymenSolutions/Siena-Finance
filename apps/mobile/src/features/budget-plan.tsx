import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { errorMessage } from '../data/errors';
import { useReady } from '../data/session';
import { useToast } from '../ui/feedback';
import { Card, Row, Text, Toggle } from '../ui/primitives';

/**
 * «Considerar en presupuestos» for one commitment (`loan:<id>`): the same
 * switch as in «Recomendar presupuesto», saved with the account.
 */
export function ConsiderInBudgets({ commitmentKey, name }: { commitmentKey: string; name: string }) {
  const session = useReady();
  const toast = useToast();
  const [on, setOn] = useState<boolean | null>(null);
  useEffect(() => {
    void session.services.settings.getSettings(session.ctx).then((s) => setOn(!s.budgetPlan.excluded.includes(commitmentKey)));
  }, [session.services, session.ctx, commitmentKey]);
  if (on === null) return null;
  const change = async (next: boolean) => {
    setOn(next);
    try {
      const current = (await session.services.settings.getSettings(session.ctx)).budgetPlan.excluded;
      const excluded = next ? current.filter((k) => k !== commitmentKey) : [...new Set([...current, commitmentKey])];
      await session.services.settings.updateSettings(session.ctx, { budgetPlan: { excluded } });
      toast({ message: next ? `${name} se resta en tus presupuestos` : `${name} ya no se resta en tus presupuestos` });
    } catch (e) {
      setOn(!next);
      toast({ message: errorMessage(e) });
    }
  };
  return (
    <Card>
      <Row style={{ justifyContent: 'space-between' }}>
        <View style={{ flex: 1, gap: 2 }}>
          <Text>Considerar en presupuestos</Text>
          <Text variant="caption" tone="muted">Al recomendarte un presupuesto, restar su pago de tu ingreso. Apágalo si te lo descuentan de la nómina o lo paga alguien más.</Text>
        </View>
        <Toggle value={on} onValueChange={(v) => void change(v)} accessibilityLabel={`Considerar ${name} en presupuestos`} />
      </Row>
    </Card>
  );
}
