import { brand } from '@kp/config';
import { type Metadata } from 'next';
import { translator } from './i18n';
import { DEFAULT_LOCALE } from '@kp/shared';
import { isLocale } from './locale';

type Key = Parameters<ReturnType<typeof translator>>[0];

/** `generateMetadata` of a page: its own localised title. */
export const titled =
  (key: Key) =>
  async ({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> => {
    const { locale } = await params;
    const t = translator(isLocale(locale) ? locale : DEFAULT_LOCALE);
    return { title: `${String(t(key))} — ${brand.name}` };
  };
