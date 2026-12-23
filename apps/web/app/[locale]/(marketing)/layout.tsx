import { type ReactNode } from 'react';
import { Header } from '../../../lib/Header';
import { type Locale } from '../../../lib/locale';
import { signedIn } from '../../../lib/session';

export default async function Layout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  return (
    <>
      <Header locale={locale as Locale} signedIn={await signedIn()} />
      <main className="page">{children}</main>
    </>
  );
}
