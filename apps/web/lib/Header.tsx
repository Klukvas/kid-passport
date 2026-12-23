'use client';

import { brand } from '@kp/config';
import { LOCALES, resources } from '@kp/shared';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { switchLocale, type Locale } from './locale';

export function Languages({ locale }: { locale: Locale }) {
  const pathname = usePathname();
  return (
    <nav>
      {LOCALES.map((other) => (
        <Link
          key={other}
          href={switchLocale(pathname, other)}
          hrefLang={other}
          lang={other}
          aria-current={other === locale}
        >
          {resources[locale].common.languages[other]}
        </Link>
      ))}
    </nav>
  );
}

export function Header({ locale, signedIn }: { locale: Locale; signedIn: boolean }) {
  const { auth, common } = resources[locale];
  return (
    <header className="header">
      <Link className="brand" href={`/${locale}`}>
        {brand.name}
      </Link>
      <Languages locale={locale} />
      {signedIn ? (
        <Link href={`/${locale}/account`}>{common.screens.account}</Link>
      ) : (
        <Link href={`/${locale}/sign-in`}>{auth.signIn}</Link>
      )}
    </header>
  );
}
