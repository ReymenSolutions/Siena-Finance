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
  /** Financial gains and income. Kept apart from the lime brand accent. */
  readonly positive: string;
  /** Decorative highlight, e.g. the quick-entry bolt. */
  readonly highlight: string;
  readonly warning: string;
  readonly negative: string;
  readonly overlay: string;
}

export const light: Palette = {
  scheme: 'light',
  bg: '#F7F5F0',
  surface: '#FFFFFF',
  surface2: '#EFECE6',
  border: '#E7E2DA',
  text: '#1D2022',
  textMuted: '#5F6670',
  // UX-002: 4.5:1 on bg, surface and surface2, so informative small text (captions, hints) is legible.
  textFaint: '#646A71',
  // Lima (pistacho). Too light to be read as text on cream, so accent-coloured
  // foreground uses accentInk, a deeper lime of the same hue (5.0:1).
  accent: '#A7DF00',
  accentPressed: '#95C900',
  accentText: '#1D2022',
  accentSoft: '#EFF8D1',
  accentInk: '#587300',
  // #22C77A family, deepened for text on cream (4.9:1; #22C77A itself is 2.0:1).
  positive: '#0F7A4B',
  highlight: '#F2B233',
  warning: '#A15C07',
  negative: '#C24141',
  overlay: 'rgba(20,22,24,0.38)',
};

export const dark: Palette = {
  scheme: 'dark',
  bg: '#0B0D0E',
  surface: '#171A1C',
  surface2: '#1F2325',
  border: '#2A2E31',
  text: '#F4F4F2',
  textMuted: '#A3A9B0',
  textFaint: '#868C93',
  // Lima neón: readable as text on the dark surfaces (15.9:1), so it is also the ink.
  accent: '#AFFF2F',
  accentPressed: '#9CE621',
  accentText: '#1D2022',
  accentSoft: '#223015',
  accentInk: '#AFFF2F',
  positive: '#22C77A',
  highlight: '#F2B233',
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
