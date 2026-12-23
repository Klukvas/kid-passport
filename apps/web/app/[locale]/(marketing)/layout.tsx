import { type ReactNode } from 'react';
import { Header } from '../../../lib/Header';
import { type Locale } from '../../../lib/locale';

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
      <Header locale={locale as Locale} />
      <main className="page">{children}</main>
    </>
  );
}
