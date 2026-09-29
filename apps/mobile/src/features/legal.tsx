import { View } from 'react-native';
import { Card, Screen, Text } from '../ui/primitives';
import { space } from '../ui/theme';

/** When the terms and the privacy policy last changed. */
export const LEGAL_UPDATED = '29 de septiembre de 2026';
export const DEV_INSTAGRAM = 'https://www.instagram.com/reynol_1/';

export interface LegalSection {
  readonly title: string;
  readonly paragraphs: readonly string[];
}

export function LegalDocument({ title, intro, sections }: { title: string; intro: string; sections: readonly LegalSection[] }) {
  return (
    <Screen back title={title}>
      <Text variant="caption" tone="faint">Última actualización: {LEGAL_UPDATED}</Text>
      <Text tone="muted">{intro}</Text>
      {sections.map((s, i) => (
        <Card key={s.title} style={{ gap: space.sm }}>
          <Text variant="heading" accessibilityRole="header">
            {i + 1}. {s.title}
          </Text>
          <View style={{ gap: space.sm }}>
            {s.paragraphs.map((t) => (
              <Text key={t} tone="muted">{t}</Text>
            ))}
          </View>
        </Card>
      ))}
    </Screen>
  );
}
