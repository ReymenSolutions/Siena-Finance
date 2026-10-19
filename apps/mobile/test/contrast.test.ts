/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

// UX-002: the text tokens used for information must reach 4.5:1 (WCAG AA, normal text) on every background of the
// palette. The palette lives in a React Native module, so its source is read as text here.
const source = readFileSync(resolve(__dirname, '../src/ui/theme.ts'), 'utf8');
function palette(name: 'light' | 'dark'): Record<string, string> {
  const start = source.indexOf(`export const ${name}: Palette`);
  const block = source.slice(start, source.indexOf('};', start));
  return Object.fromEntries([...block.matchAll(/^\s*(\w+): '(#[0-9A-Fa-f]{6})'/gm)].map((m) => [m[1]!, m[2]!]));
}
function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}
function ratio(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
}

describe.each(['light', 'dark'] as const)('contraste del tema %s', (name) => {
  const p = palette(name);
  it.each(['textMuted', 'textFaint'])('%s alcanza 4.5:1 sobre bg, surface y surface2', (token) => {
    for (const bg of ['bg', 'surface', 'surface2']) expect(ratio(p[token]!, p[bg]!), `${token} sobre ${bg}`).toBeGreaterThanOrEqual(4.5);
  });
  it.each(['accentInk', 'positive', 'negative', 'warning'])('%s alcanza 4.5:1 sobre bg y surface', (token) => {
    for (const bg of ['bg', 'surface']) expect(ratio(p[token]!, p[bg]!), `${token} sobre ${bg}`).toBeGreaterThanOrEqual(4.5);
  });
  it('textFaint sigue siendo más tenue que textMuted (jerarquía)', () => {
    expect(ratio(p.textFaint!, p.bg!)).toBeLessThan(ratio(p.textMuted!, p.bg!));
  });
});
