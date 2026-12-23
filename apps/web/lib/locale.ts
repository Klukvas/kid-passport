import { DEFAULT_LOCALE, LOCALES } from '@kp/shared';

export type Locale = (typeof LOCALES)[number];

export const isLocale = (value: unknown): value is Locale =>
  (LOCALES as readonly unknown[]).includes(value);

/** The preferred language of the browser that we speak; Ukrainian otherwise. */
export function negotiateLocale(acceptLanguage: string | null): Locale {
  const wanted = (acceptLanguage ?? '')
    .split(',')
    .map((part) => {
      const [tag = '', ...params] = part.trim().split(';');
      const q = params.map((p) => p.trim()).find((p) => p.startsWith('q='));
      return { language: tag.slice(0, 2).toLowerCase(), weight: q ? Number(q.slice(2)) : 1 };
    })
    .filter((item) => item.weight > 0)
    .sort((a, b) => b.weight - a.weight);
  return wanted.map((item) => item.language).find(isLocale) ?? DEFAULT_LOCALE;
}

/** The same page in another language. */
export function switchLocale(pathname: string, locale: Locale): string {
  const [, first, ...rest] = pathname.split('/');
  return isLocale(first) ? ['', locale, ...rest].join('/') : `/${locale}${pathname}`;
}
