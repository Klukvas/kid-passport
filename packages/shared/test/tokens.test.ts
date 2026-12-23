import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import * as tokens from '../src/tokens/index.js';
import { palettes, type ColorRole } from '../src/tokens/index.js';

const source = JSON.parse(
  readFileSync(new URL('../../../design/tokens/direction-1.json', import.meta.url), 'utf8'),
) as Record<string, unknown>;

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}

function contrast(a: string, b: string): number {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light! + 0.05) / (dark! + 0.05);
}

const TEXT_PAIRS: [ColorRole, ColorRole][] = [
  ['ink', 'bg'],
  ['ink', 'surface'],
  ['ink', 'surfaceAlt'],
  ['inkMuted', 'bg'],
  ['inkMuted', 'surface'],
  ['inkMuted', 'surfaceAlt'],
  ['primary', 'bg'],
  ['primary', 'surface'],
  ['onPrimary', 'primary'],
  ['onPrimarySoft', 'primarySoft'],
  ['onAccent', 'accent'],
  ['onAccentSoft', 'accentSoft'],
  ['danger', 'surface'],
  ['onDanger', 'danger'],
  ['ink', 'dangerSoft'],
  ['danger', 'dangerSoft'],
  ['success', 'surface'],
  ['success', 'successSoft'],
  ['stamp', 'surface'],
  ['stamp', 'stampSoft'],
];
const NON_TEXT_PAIRS: [ColorRole, ColorRole][] = [
  ['lineStrong', 'surface'],
  ['focus', 'bg'],
  ['focus', 'surface'],
];

describe('tokens', () => {
  it('match the design source', () => {
    const { id, name, color, ...rest } = source;
    void id;
    void name;
    expect(tokens.colors).toEqual(color);
    for (const [key, value] of Object.entries(rest)) {
      expect(tokens[key as keyof typeof tokens], key).toEqual(value);
    }
  });

  describe.each(['light', 'dark'] as const)('%s theme', (scheme) => {
    const palette = palettes[scheme];
    it.each(TEXT_PAIRS)('%s on %s reaches 4.5:1', (fg, bg) => {
      expect(contrast(palette[fg], palette[bg])).toBeGreaterThanOrEqual(4.5);
    });
    it.each(NON_TEXT_PAIRS)('%s on %s reaches 3:1', (fg, bg) => {
      expect(contrast(palette[fg], palette[bg])).toBeGreaterThanOrEqual(3);
    });
  });
});
