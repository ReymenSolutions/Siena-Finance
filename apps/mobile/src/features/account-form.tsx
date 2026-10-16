import type { Account, AccountType } from '@siena/domain';
import { ACCOUNT_TYPE_LABELS, ACCOUNT_TYPES, canEarnYield, formatMinor, isLiquidByDefault } from '@siena/domain';
import { InstitutionPicker } from './institutions';
import { goBack } from './navigation';
import type { TierDraft } from './yield-tiers';
import { draftsFrom, tiersInput, YieldTiersEditor } from './yield-tiers';
import { useState } from 'react';
import { View } from 'react-native';
import { errorMessage } from '../data/errors';
import { useReady } from '../data/session';
import { hapticSuccess, useToast } from '../ui/feedback';
import { MoneyInput } from '../ui/money';
import { Banner, Button, Chip, ChipGroup, Field, Input, Row, Screen, Text, Toggle } from '../ui/primitives';
import { Select } from '../ui/select';
import { space } from '../ui/theme';

const CURRENCIES = ['MXN', 'USD', 'EUR'];

/** Accounts (spec §25, §26, §28, §61). Never asks for full card numbers, CVV or PINs. */
export function AccountForm({ existing, initialType }: { existing?: Account; initialType?: AccountType }) {
  const session = useReady();
  const toast = useToast();
  const base = session.workspace.baseCurrency;
  const [type, setType] = useState<AccountType>(existing?.type ?? initialType ?? 'DEBIT');
  const [name, setName] = useState(existing?.name ?? '');
  const [currency, setCurrency] = useState(existing?.currency ?? (initialType === 'BROKERAGE' ? 'USD' : base));
  const [opening, setOpening] = useState('');
  const [institution, setInstitution] = useState(existing?.institution ?? '');
  const [last4, setLast4] = useState(existing?.last4 ?? '');
  const [limit, setLimit] = useState(existing?.creditLimitMinor != null ? formatMinor(existing.creditLimitMinor, existing.currency) : '');
  const [statementDay, setStatementDay] = useState(existing?.statementDay ? String(existing.statementDay) : '');
  const [dueDay, setDueDay] = useState(existing?.paymentDueDay ? String(existing.paymentDueDay) : '');
  // For a card, the account's «regular payment» field holds the minimum payment of the statement (optional).
  const [minPayment, setMinPayment] = useState(existing?.type === 'CREDIT_CARD' && existing.installmentMinor != null ? formatMinor(existing.installmentMinor, existing.currency) : '');
  const [liquid, setLiquid] = useState(existing?.includeInLiquidity ?? isLiquidByDefault(type));
  const [liquidTouched, setLiquidTouched] = useState(!!existing);
  const [tiers, setTiers] = useState<TierDraft[]>(() => draftsFrom(existing));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const isCard = type === 'CREDIT_CARD';
  const earns = canEarnYield(type, existing?.purpose ?? null);

  const save = async () => {
    setBusy(true);
    setError(null);
    const day = (v: string) => (v ? Number(v) : null);
    const common = {
      name: name.trim(),
      includeInLiquidity: liquid,
      institution: institution.trim() || null,
      last4: last4 || null,
      creditLimit: isCard && limit ? limit : null,
      statementDay: isCard ? day(statementDay) : null,
      paymentDueDay: isCard ? day(dueDay) : null,
      ...(isCard ? { installment: minPayment || null } : {}),
      ...(earns ? { yieldTiers: tiersInput(tiers) } : {}),
    };
    try {
      if (existing) {
        await session.services.accounts.updateAccount(session.ctx, existing.id, common);
      } else {
        await session.services.accounts.createAccount(session.ctx, { ...common, type, currency, openingBalance: opening || '0' });
      }
      hapticSuccess();
      toast({ message: existing ? 'Cuenta actualizada' : 'Cuenta creada' });
      session.refresh();
      goBack();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen back title={existing ? 'Editar cuenta' : 'Nueva cuenta'} footer={<Button label="Guardar" busy={busy} disabled={!name.trim()} onPress={save} />}>
      {!existing ? (
        <Field label="Tipo">
          <Select
            label="Tipo de cuenta"
            value={type}
            onChange={(v) => {
              if (!v) return;
              const t = v as AccountType;
              setType(t);
              if (!liquidTouched) setLiquid(isLiquidByDefault(t));
              // SOFIPOs and digital savings: start with a tier to fill in.
              if (t === 'HIGH_YIELD' && tiers.length === 0) setTiers([{ upTo: '', rate: '' }]);
            }}
            options={ACCOUNT_TYPES.map((t) => ({ id: t, label: ACCOUNT_TYPE_LABELS[t] }))}
          />
        </Field>
      ) : null}
      <Field label="Nombre">
        <Input value={name} onChangeText={setName} autoFocus={!existing} placeholder={isCard ? 'American Express' : type === 'BROKERAGE' ? 'Interactive Brokers' : type === 'HIGH_YIELD' ? 'Nu Cajita' : 'BBVA Débito'} />
      </Field>
      {!existing ? (
        <>
          <Field label="Moneda">
            <ChipGroup>
              {CURRENCIES.map((c) => <Chip key={c} label={c} selected={currency === c} onPress={() => setCurrency(c)} />)}
            </ChipGroup>
          </Field>
          <Field label={isCard ? 'Saldo utilizado hoy' : type === 'BROKERAGE' ? 'Efectivo disponible en el broker' : 'Saldo actual'} hint={isCard ? 'Lo que debes hoy en la tarjeta.' : undefined}>
            <MoneyInput value={opening} onChange={setOpening} currency={currency} />
          </Field>
        </>
      ) : null}
      <InstitutionPicker type={type} value={institution} onChange={setInstitution} />
      {/* Minimization: new accounts no longer ask for card digits; an older value can be cleared. */}
      {existing?.last4 ? (
        <Field label="Últimos 4 dígitos" hint="Siena no los necesita: puedes borrarlos. Nunca pedimos el número completo, CVV ni NIP.">
          <Input value={last4} onChangeText={(t) => setLast4(t.replace(/\D/g, '').slice(0, 4))} keyboardType="number-pad" placeholder="1234" maxLength={4} />
        </Field>
      ) : null}
      {isCard ? (
        <>
          <Field label="Límite de crédito">
            <MoneyInput value={limit} onChange={setLimit} currency={currency} accessibilityLabel="Límite de crédito" />
          </Field>
          <Row gap={space.md}>
            <View style={{ flex: 1 }}>
              <Field label="Día de corte"><Input accessibilityLabel="Día de corte" value={statementDay} onChangeText={(t) => setStatementDay(t.replace(/\D/g, '').slice(0, 2))} keyboardType="number-pad" placeholder="18" /></Field>
            </View>
            <View style={{ flex: 1 }}>
              <Field label="Día límite de pago"><Input accessibilityLabel="Día límite de pago" value={dueDay} onChangeText={(t) => setDueDay(t.replace(/\D/g, '').slice(0, 2))} keyboardType="number-pad" placeholder="5" /></Field>
            </View>
          </Row>
          <Field label="Pago mínimo del estado de cuenta" hint="Opcional. Cópialo de tu banco: aparece como opción cuando pagas la tarjeta.">
            <MoneyInput value={minPayment} onChange={setMinPayment} currency={currency} accessibilityLabel="Pago mínimo" />
          </Field>
        </>
      ) : null}
      {!isCard ? (
        <Row style={{ justifyContent: 'space-between' }}>
          <View style={{ flex: 1 }}>
            <Text>Incluir en Balance disponible</Text>
            <Text variant="caption" tone="muted">Suma en tu Balance disponible y en Seguro para gastar. Apágalo para ahorro que no quieres tocar.</Text>
          </View>
          <Toggle value={liquid} onValueChange={(v) => (setLiquid(v), setLiquidTouched(true))} accessibilityLabel="Incluir en Balance disponible" />
        </Row>
      ) : null}
      {earns && (type === 'HIGH_YIELD' || type === 'SAVINGS' || type === 'DEBIT' || type === 'BANK' || type === 'DIGITAL_WALLET' || tiers.length > 0) ? (
        <YieldTiersEditor drafts={tiers} onChange={setTiers} currency={existing?.currency ?? currency} />
      ) : null}
      {error ? <Banner tone="negative">{error}</Banner> : null}
    </Screen>
  );
}
