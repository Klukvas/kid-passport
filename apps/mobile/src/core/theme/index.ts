import { colors, motion, radii, spacing, touch, type ColorScheme, type Palette } from '@kp/shared';
import { useEffect, useState } from 'react';
import { AccessibilityInfo, useColorScheme, useWindowDimensions } from 'react-native';
import { secureStore } from '../native/secureStore';
import { createValue } from '../store';

export type ThemePreference = 'system' | ColorScheme;
export const THEME_PREFERENCES: readonly ThemePreference[] = ['system', 'light', 'dark'];

const KEY = 'kp.theme';
export const themePreference = createValue<ThemePreference>('system');
/** Stands in for the system font size on the web test build, which has none. */
export const textScaleOverride = createValue<number | null>(null);

export async function setTheme(preference: ThemePreference): Promise<void> {
  themePreference.set(preference);
  await secureStore.set(KEY, preference);
}

export async function loadTheme(): Promise<void> {
  const stored = await secureStore.get(KEY);
  if (stored === 'light' || stored === 'dark' || stored === 'system') themePreference.set(stored);
}

export interface Theme {
  scheme: ColorScheme;
  colors: Palette;
  fontScale: number;
  /** From 1.3x two-column grids become one column. */
  stacked: boolean;
}

export function useTheme(): Theme {
  const system = useColorScheme();
  const preference = themePreference.use();
  const override = textScaleOverride.use();
  const window = useWindowDimensions();
  const scheme: ColorScheme =
    preference === 'system' ? (system === 'dark' ? 'dark' : 'light') : preference;
  const fontScale = override ?? window.fontScale;
  return { scheme, colors: colors[scheme], fontScale, stacked: fontScale >= 1.3 };
}

export function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    let mounted = true;
    void AccessibilityInfo.isReduceMotionEnabled().then((value) => mounted && setReduced(value));
    const listener = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduced);
    return () => {
      mounted = false;
      listener.remove();
    };
  }, []);
  return reduced;
}

export { motion, radii, spacing, touch };
