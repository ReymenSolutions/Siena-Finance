import type { Account } from '@siena/domain';
import { AccountPicker } from './pickers';
import { Field, Row, Text, Toggle } from '../ui/primitives';

/**
 * Which account a quick expense / income goes to: the saved one is preselected; picking another is for this
 * entry only, unless «Usar siempre esta cuenta» is on (then it becomes the saved one).
 */
export function QuickAccountChooser({
  label,
  accounts,
  savedId,
  value,
  onChange,
  always,
  onAlways,
}: {
  label: string;
  accounts: readonly Account[];
  /** The account used when nothing is picked. */
  savedId: string | null;
  value: string | null;
  onChange: (id: string) => void;
  always: boolean;
  onAlways: (v: boolean) => void;
}) {
  const chosen = value ?? savedId;
  return (
    <Field label={label}>
      <AccountPicker accounts={accounts} value={chosen} onChange={onChange} />
      {chosen && chosen !== savedId ? (
        <Row style={{ justifyContent: 'space-between' }}>
          <Text variant="caption" tone="muted" style={{ flex: 1 }}>Usar siempre esta cuenta</Text>
          <Toggle value={always} onValueChange={onAlways} accessibilityLabel="Usar siempre esta cuenta" />
        </Row>
      ) : null}
    </Field>
  );
}
