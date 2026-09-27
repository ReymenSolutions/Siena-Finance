import { View } from 'react-native';
import { Field, Input, Row, Text, Toggle } from '../ui/primitives';

/** Annual rate and IVA of a loan: with them, each automatic payment first adds the period's interest. */
export function LoanRateFields({
  rate,
  onRate,
  vat,
  onVat,
  vatRate,
  onVatRate,
}: {
  rate: string;
  onRate: (v: string) => void;
  vat: boolean;
  onVat: (v: boolean) => void;
  vatRate: string;
  onVatRate: (v: string) => void;
}) {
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
      {rate && vat ? (
        <Field label="IVA efectivo sobre el interés (%)" hint="El IVA se cobra sobre los intereses reales (menos inflación), así que suele ser menos de 16%. Calcúlalo de tu estado de cuenta: IVA ÷ interés × 100 (ej. 116.47 ÷ 1,116 = 10.44). Vacío: 16.">
          <Input value={vatRate} onChangeText={(t) => onVatRate(t.replace(/[^\d.]/g, '').slice(0, 5))} keyboardType="decimal-pad" placeholder="16" accessibilityLabel="IVA efectivo sobre el interés" />
        </Field>
      ) : null}
    </>
  );
}

/** 1549 → "15.49". */
export const rateText = (bps: number | null) => (bps === null ? '' : (bps / 100).toFixed(2).replace(/\.?0+$/, ''));
