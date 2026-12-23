import { DEFAULT_LOCALE } from '@kp/shared';
import { headers } from 'next/headers';
import Link from 'next/link';
import { Header } from '../../lib/Header';
import { translator } from '../../lib/i18n';
import { isLocale } from '../../lib/locale';
import { signedIn } from '../../lib/session';

// A not-found page gets no params; the proxy passes the language on.
async function requestLocale() {
  const locale = (await headers()).get('x-locale');
  return isLocale(locale) ? locale : DEFAULT_LOCALE;
}

export default async function NotFound() {
  const locale = await requestLocale();
  const t = translator(locale);
  return (
    <>
      <Header locale={locale} signedIn={await signedIn()} />
      <main className="page">
        <h1>{t('screens.notFound')}</h1>
        <p>
          <Link className="target" href={`/${locale}`}>
            {t('tabs.home')}
          </Link>
        </p>
      </main>
    </>
  );
}
