import type { AccountType } from '@siena/domain';
import { useState } from 'react';
import { useData } from '../data/session';
import { Chip, ChipGroup, Field, Input } from '../ui/primitives';

/**
 * Institutions to pick from. Only names: rates and limits are the person's to
 * enter, because they change. Anything else can be typed («Otra»), and every
 * name already used in an account shows up here next time.
 */
const DIGITAL = ['Nu', 'Revolut', 'Openbank', 'Klar', 'Mercado Pago', 'Stori', 'Ualá', 'Finsus', 'Kubo Financiero', 'Supertasas', 'Hey Banco', 'DiDi'];
const BANKS = ['BBVA', 'Banorte', 'Santander', 'Banamex', 'HSBC', 'Scotiabank', 'Inbursa', 'Banregio', 'Banco Azteca'];
const BROKERS = ['GBM', 'Cetes Directo', 'Interactive Brokers', 'Bursanet', 'Kuspit'];

function presetsFor(type: AccountType): string[] {
  if (type === 'HIGH_YIELD') return DIGITAL;
  if (type === 'BROKERAGE' || type === 'INVESTMENT') return BROKERS;
  if (type === 'CASH') return [];
  return [...BANKS, ...DIGITAL];
}

const key = (s: string) => s.trim().toLocaleLowerCase('es-MX');

export function InstitutionPicker({ type, value, onChange }: { type: AccountType; value: string; onChange: (v: string) => void }) {
  const { data: used } = useData(async (s) => {
    const accounts = await s.services.accounts.listAccounts(s.ctx, { includeArchived: true });
    return accounts.map((a) => a.institution?.trim() ?? '').filter(Boolean);
  }, []);
  const presets = presetsFor(type);
  // Presets first, then names you added yourself; no duplicates regardless of case.
  const seen = new Set<string>();
  const options = [...presets, ...(used ?? [])].filter((n) => {
    const k = key(n);
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  const current = value.trim();
  const isOption = current !== '' && options.some((n) => key(n) === key(current));
  const [other, setOther] = useState(current !== '' && !isOption);

  return (
    <Field label="Banco o institución" hint={other ? 'Escribe el nombre; la próxima vez aparecerá en la lista.' : 'Opcional'}>
      <ChipGroup>
        {options.map((n) => (
          <Chip key={n} label={n} selected={!other && key(n) === key(current)} onPress={() => (setOther(false), onChange(key(n) === key(current) ? '' : n))} />
        ))}
        <Chip label="Otra…" selected={other} onPress={() => (setOther(true), onChange(isOption ? '' : current))} />
      </ChipGroup>
      {other ? <Input value={value} onChangeText={onChange} placeholder="Nombre de la institución" autoCapitalize="words" autoFocus accessibilityLabel="Nombre de la institución" /> : null}
    </Field>
  );
}
