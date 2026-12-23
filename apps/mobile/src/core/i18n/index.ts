import 'intl-pluralrules';
import { brand } from '@kp/config';
import { NAMESPACES, resources } from '@kp/shared';
import { getLocales } from 'expo-localization';
import i18next from 'i18next';
import { initReactI18next } from 'react-i18next';
import { secureStore } from '../native/secureStore';
import { createValue } from '../store';
import { isLocale, resolveLocale, type LanguagePreference, type Locale } from './locale';

const KEY = 'kp.locale';
const deviceLanguages = () => getLocales().map((locale) => locale.languageCode);

export const languagePreference = createValue<LanguagePreference>('system');

void i18next.use(initReactI18next).init({
  resources,
  lng: resolveLocale('system', deviceLanguages()),
  fallbackLng: 'en',
  ns: NAMESPACES,
  defaultNS: 'common',
  initAsync: false,
  interpolation: { escapeValue: false, defaultVariables: { brand: brand.name } },
});

export const currentLocale = (): Locale => (isLocale(i18next.language) ? i18next.language : 'en');

export async function setLanguage(preference: LanguagePreference): Promise<void> {
  languagePreference.set(preference);
  await i18next.changeLanguage(resolveLocale(preference, deviceLanguages()));
  await secureStore.set(KEY, preference);
}

export async function loadLanguage(): Promise<void> {
  const stored = await secureStore.get(KEY);
  if (stored === 'system' || isLocale(stored)) await setLanguage(stored);
}

export default i18next;
