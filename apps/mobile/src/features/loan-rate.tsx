import { View } from 'react-native';
import { Field, Input, Row, Text, Toggle } from '../ui/primitives';

/** Annual rate and IVA of a loan: with them, each automatic payment first adds the period's interest. */
export function LoanRateFields({ rate, onRate, vat, onVat }: { rate: string; onRate: (v: string) => void; vat: boolean; onVat: (v: boolean) => void }) {
  return (
    <>
      <Field label="Tasa de interés anual (%)" hint="Opcional. Con ella cada pago automático suma primero los intereses del periodo y el saldo sigue al del banco.">
        <Input value={rate} onChangeText={(t) => onRate(t.replace(/[^\d.]/g, '').slice(0, 6))} keyboardType="decimal-pad" placeholder="Ej. 15.49" accessibilityLabel="Tasa de interés anual" />
      </Field>
      {rate ? (
        <Row style={{ justifyContent: 'space-between' }}>
          <View style={{ flex: 1 }}>
            <Text>Cobra IVA sobre intereses</Text>
            <Text variant="caption" tone="muted">Lo usual en créditos automotrices y personales en México (16%).</Text>
          </View>
          <Toggle value={vat} onValueChange={onVat} accessibilityLabel="Cobra IVA sobre intereses" />
        </Row>
      ) : null}
    </>
  );
}

/** 1549 → "15.49". */
export const rateText = (bps: number | null) => (bps === null ? '' : (bps / 100).toFixed(2).replace(/\.?0+$/, ''));
