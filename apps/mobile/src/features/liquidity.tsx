import type { Account } from '@siena/domain';
import { useState } from 'react';
import { View } from 'react-native';
import { errorMessage } from '../data/errors';
import { useData, useReady } from '../data/session';
import { useToast } from '../ui/feedback';
import { Divider, Row, Text, Toggle } from '../ui/primitives';

/** Accounts that can count as money available: not cards, debts, receivables or goals. */
export function canCountAsAvailable(a: Account): boolean {
  return a.purpose === null && a.type !== 'CREDIT_CARD' && a.archivedAt === null && a.deletedAt === null;
}

/** «Incluir en Balance disponible» for one account: it also feeds Seguro para gastar. */
export function LiquidityToggle({ account, title }: { account: Account; title?: string }) {
  const session = useReady();
  const toast = useToast();
  const [value, setValue] = useState(account.includeInLiquidity);
  const change = async (on: boolean) => {
    setValue(on);
    try {
      await session.services.accounts.updateAccount(session.ctx, account.id, { includeInLiquidity: on });
      toast({ message: on ? `${account.name} cuenta en tu Balance disponible` : `${account.name} ya no cuenta en tu Balance disponible` });
      session.refresh();
    } catch (e) {
      setValue(!on);
      toast({ message: errorMessage(e) });
    }
  };
  return (
    <Row style={{ justifyContent: 'space-between' }}>
      <View style={{ flex: 1, gap: 2 }}>
        <Text>{title ?? 'Incluir en Balance disponible'}</Text>
        {title ? null : <Text variant="caption" tone="muted">También cuenta para Seguro para gastar. Apágalo para ahorro que no quieres tocar.</Text>}
      </View>
      <Toggle value={value} onValueChange={(v) => void change(v)} accessibilityLabel={`Incluir ${account.name} en Balance disponible`} />
    </Row>
  );
}

/** Every account that could count, each with its switch (inside «¿Cómo se calculó?»). */
export function LiquidityAccounts() {
  const { data } = useData(async (s) => (await s.services.finance.snapshot(s.ctx)).accounts.filter(canCountAsAvailable));
  if (!data || data.length === 0) return null;
  return (
    <View style={{ gap: 8 }}>
      <Text variant="label">Cuentas que suman</Text>
      {data.map((a, i) => (
        <View key={a.id} style={{ gap: 8 }}>
          {i > 0 ? <Divider /> : null}
          <LiquidityToggle account={a} title={a.name} />
        </View>
      ))}
    </View>
  );
}
