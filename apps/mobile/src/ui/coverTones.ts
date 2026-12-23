import { type ColorRole, type ColorScheme } from '@kp/shared';

export interface CoverTone {
  face: ColorRole;
  ink: ColorRole;
  spine: ColorRole;
}

/** Six looks, assigned by the child's position, so siblings never share a cover. */
export const COVER_TONES: readonly CoverTone[] = [
  { face: 'primary', ink: 'onPrimary', spine: 'accent' },
  { face: 'stamp', ink: 'surface', spine: 'primary' },
  { face: 'accent', ink: 'onAccent', spine: 'stamp' },
  { face: 'ink', ink: 'bg', spine: 'accent' },
  { face: 'success', ink: 'surface', spine: 'accent' },
  { face: 'primarySoft', ink: 'onPrimarySoft', spine: 'primary' },
];

/** `ink` is light in the dark theme, and a cover has to stay a cover. */
const DARK_INK_COVER: CoverTone = { face: 'surfaceAlt', ink: 'ink', spine: 'accent' };

export function coverTone(position: number, scheme: ColorScheme = 'light'): CoverTone {
  const tone = COVER_TONES[position % COVER_TONES.length] ?? (COVER_TONES[0] as CoverTone);
  return scheme === 'dark' && tone.face === 'ink' ? DARK_INK_COVER : tone;
}
