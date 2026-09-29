import * as Clipboard from 'expo-clipboard';
import { useEffect, useRef, useState } from 'react';
import { hapticSuccess } from './feedback';
import { Button } from './primitives';

/**
 * «Copiar …» that confirms on the button itself («✓ Copiado»): a toast would
 * stay hidden behind the sheet these buttons usually live in.
 */
export function CopyButton({ text, label, kind = 'secondary', copiedLabel = 'Copiado' }: { text: string; label: string; kind?: 'primary' | 'secondary' | 'ghost'; copiedLabel?: string }) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => (timer.current ? clearTimeout(timer.current) : undefined), []);
  return (
    <Button
      kind={kind}
      icon={copied ? 'check' : undefined}
      label={copied ? copiedLabel : label}
      onPress={() => {
        void Clipboard.setStringAsync(text).then(() => {
          hapticSuccess();
          setCopied(true);
          if (timer.current) clearTimeout(timer.current);
          timer.current = setTimeout(() => setCopied(false), 2500);
        });
      }}
    />
  );
}
