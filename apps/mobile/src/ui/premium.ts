import type { ViewStyle } from 'react-native';
import type { Palette } from './theme';

/**
 * Premium surface tokens: the hero gradient, glass panels, shadows and glow.
 * Lime stays the brand/interaction colour (CTA, active tab, links); money
 * that matters uses `moneyPositive`, a mint green-teal.
 */

/** Siena gradient: lime on the left fading into mint and teal on the right. */
export const heroGradient = [
  { offset: 0, color: '#C4F739' },
  { offset: 0.3, color: '#B8F232' },
  { offset: 0.66, color: '#7EF0B8' },
  { offset: 0.86, color: '#54E4D3' },
  { offset: 1, color: '#2FD0C3' },
] as const;

/** Charcoal ink on the gradient (≥ 9:1 on its darkest stop, #2FD0C3). */
export const heroInk = {
  strong: '#15191B',
  soft: 'rgba(21,25,27,0.68)',
  faint: 'rgba(21,25,27,0.5)',
  /** Progress track, integrated into the gradient. */
  track: 'rgba(21,25,27,0.12)',
  /** Progress fill: deep green into charcoal. */
  fill: ['#0E4A38', '#15191B'] as const,
  /** Icon tints inside the glass panels: kept dark, only hinting direction. */
  up: '#0B6B4C',
  down: '#8A3A2A',
} as const;

export const glass = {
  /** Panels inside the hero card. */
  fill: 'rgba(255,255,255,0.26)',
  border: 'rgba(255,255,255,0.55)',
  highlight: 'rgba(255,255,255,0.42)',
  /** Card edge on the hero. */
  edge: 'rgba(255,255,255,0.5)',
} as const;

export const premiumRadius = { hero: 28, panel: 18, card: 22 } as const;

/** Mint green-teal for key positive amounts (Seguro para gastar). */
export function moneyPositive(p: Palette): string {
  // Light: 5.3:1 on white; dark: 10.4:1 on the dark surface.
  return p.scheme === 'dark' ? '#3FE0B0' : '#0A7A5C';
}

/**
 * Hero shadow + controlled glow. The glow is a soft lime/teal halo kept low
 * (≈ 20% below an intense version); depth comes mostly from the gradient.
 */
export function heroShadow(p: Palette): ViewStyle {
  return p.scheme === 'dark'
    ? { boxShadow: '0 0 22px 0 rgba(170,240,90,0.20), 0 0 40px 0 rgba(60,215,195,0.10), 0 14px 30px 0 rgba(0,0,0,0.45)' }
    : { boxShadow: '0 10px 26px 0 rgba(40,150,110,0.18), 0 2px 6px 0 rgba(20,60,40,0.08)' };
}

/** Quiet depth for regular cards next to the hero. */
export function cardShadow(p: Palette): ViewStyle {
  return p.scheme === 'dark'
    ? { boxShadow: 'inset 0 1px 0 0 rgba(255,255,255,0.04), 0 10px 24px 0 rgba(0,0,0,0.28)' }
    : { boxShadow: '0 1px 2px 0 rgba(20,22,24,0.04), 0 8px 22px 0 rgba(20,22,24,0.06)' };
}

/** Premium dark surface for secondary cards (subtle vertical sheen). */
export function cardSurface(p: Palette): readonly [string, string] {
  return p.scheme === 'dark' ? ['#1A1E20', '#141719'] : ['#FFFFFF', '#FCFBF8'];
}

/** Glass panel depth: inner top highlight + a very light drop. */
export const panelShadow: ViewStyle = { boxShadow: 'inset 0 1px 0 0 rgba(255,255,255,0.65), 0 4px 14px 0 rgba(20,70,50,0.10)' };
