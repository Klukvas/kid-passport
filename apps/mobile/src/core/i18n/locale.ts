import { DEFAULT_LOCALE, LOCALES } from '@kp/shared';

export type Locale = (typeof LOCALES)[number];
export type LanguagePreference = Locale | 'system';

export const isLocale = (value: unknown): value is Locale =>
  (LOCALES as readonly unknown[]).includes(value);

/** The first device language we speak; Ukrainian otherwise, the home market. */
export function resolveLocale(
  preference: LanguagePreference,
  deviceLanguages: readonly (string | null)[],
): Locale {
  if (preference !== 'system') return preference;
  return deviceLanguages.find(isLocale) ?? DEFAULT_LOCALE;
}
