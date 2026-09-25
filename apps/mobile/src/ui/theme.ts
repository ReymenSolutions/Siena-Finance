import { useColorScheme } from 'react-native';
import { useSession } from '../data/session';

/** Fintech premium minimalista (spec §106–§108). */
export interface Palette {
  readonly scheme: 'light' | 'dark';
  readonly bg: string;
  readonly surface: string;
  readonly surface2: string;
  readonly border: string;
  readonly text: string;
  readonly textMuted: string;
  readonly textFaint: string;
  /** Brand fill: primary buttons, the "+" button, progress bars. */
  readonly accent: string;
  /** Pressed state of accent fills (the "hover" swatch of the palette). */
  readonly accentPressed: string;
  /** Text and icons placed on an accent fill. */
  readonly accentText: string;
  /** Tinted background: selected chips, secondary accents. */
  readonly accentSoft: string;
  /** Accent used as foreground on bg/surface (text, links, icons, borders); always ≥ 4.5:1. */
  readonly accentInk: string;
  readonly positive: string;
  readonly warning: string;
  readonly negative: string;
  readonly overlay: string;
}

export const light: Palette = {
  scheme: 'light',
  bg: '#F7F6F3',
  surface: '#FFFFFF',
  surface2: '#F0EEE9',
  border: '#E6E2DA',
  text: '#1D2125',
  textMuted: '#5F6670',
  textFaint: '#8E949B',
  // Pistacho suave. #B7E000 is too light to be read as text (1.4:1 on bg),
  // so foreground uses accentInk, a darker pistachio of the same hue (5.0:1).
  accent: '#B7E000',
  accentPressed: '#9ACD00',
  accentText: '#1F2937',
  accentSoft: '#F0F9D7',
  accentInk: '#587300',
  positive: '#1F7A45',
  warning: '#A15C07',
  negative: '#C24141',
  overlay: 'rgba(20,22,24,0.38)',
};

export const dark: Palette = {
  scheme: 'dark',
  bg: '#0C0D0E',
  surface: '#16181A',
  surface2: '#1E2124',
  border: '#2A2E32',
  text: '#F1F1EE',
  textMuted: '#A3A9B0',
  textFaint: '#72787F',
  // Verde neón: readable as text on the dark surfaces (15.8:1), so it is also the ink.
  accent: '#A7FF3F',
  accentPressed: '#84E700',
  accentText: '#1F2937',
  accentSoft: 'rgba(167,255,63,0.14)',
  accentInk: '#A7FF3F',
  positive: '#5BD68A',
  warning: '#F4B740',
  negative: '#F08080',
  overlay: 'rgba(0,0,0,0.6)',
};

export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 } as const;
export const radius = { sm: 10, md: 14, lg: 20, pill: 999 } as const;

export function usePalette(): Palette {
  const system = useColorScheme();
  const { prefs } = useSession();
  const scheme = prefs.theme === 'system' ? (system === 'dark' ? 'dark' : 'light') : prefs.theme;
  return scheme === 'dark' ? dark : light;
}
