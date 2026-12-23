import { brand } from '@kp/config';
import { LOCALES } from '@kp/shared';
import { type Metadata } from 'next';
import localFont from 'next/font/local';
import { headers } from 'next/headers';
import { notFound } from 'next/navigation';
import { type ReactNode } from 'react';
import { isLocale } from '../../lib/locale';
import { themeCss } from '../../lib/theme';
import '../globals.css';

const onest = localFont({
  variable: '--font-onest',
  src: [
    { path: '../fonts/Onest_400Regular.ttf', weight: '400' },
    { path: '../fonts/Onest_500Medium.ttf', weight: '500' },
    { path: '../fonts/Onest_600SemiBold.ttf', weight: '600' },
    { path: '../fonts/Onest_700Bold.ttf', weight: '700' },
    { path: '../fonts/Onest_800ExtraBold.ttf', weight: '800' },
  ],
});

// Nothing is indexed while the pages are placeholders.
export const metadata: Metadata = { title: brand.name, robots: { index: false, follow: false } };

export default async function LocaleLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  if (!isLocale(locale) || !LOCALES.includes(locale)) notFound();
  // Reading the request makes pages dynamic, which the per-request nonce needs.
  const nonce = (await headers()).get('x-nonce') ?? undefined;

  return (
    <html lang={locale} className={onest.variable}>
      <head>
        <style nonce={nonce}>{themeCss}</style>
      </head>
      <body>{children}</body>
    </html>
  );
}
