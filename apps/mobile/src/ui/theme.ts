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
  readonly accent: string;
  readonly accentText: string;
  readonly accentSoft: string;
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
  accent: '#0F766E',
  accentText: '#FFFFFF',
  accentSoft: '#DDF1EC',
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
  accent: '#2DD4BF',
  accentText: '#062A26',
  accentSoft: 'rgba(45,212,191,0.14)',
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
