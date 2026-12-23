import { brand } from '@kp/config';
import { type ReactNode } from 'react';
import { Languages } from '../../../lib/Header';
import { type Locale } from '../../../lib/locale';

/**
 * Pages opened from the Android app: no navigation that could lead to plans or payment,
 * not even through the header or footer.
 */
export default async function PlainLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  return (
    <>
      <header className="header">
        <span className="brand">{brand.name}</span>
        <Languages locale={locale as Locale} />
      </header>
      <main className="page">{children}</main>
    </>
  );
}
